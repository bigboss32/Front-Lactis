import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { Vehiculo, VehiculoGasto } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MoneyPipe } from '../../shared/pipes';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import { dateToIso } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { etiquetaPagador, explicacionPagador, hayPagoAjeno } from './caja-calculos';
import { ESTILOS_BARRA_FILTROS, ESTILOS_TABLAS } from './estilos-transporte';
import { ESTILOS_PESTANA_MANTENIMIENTO } from './mantenimiento-list.tab';
import {
  CATEGORIAS_GASTO_VEHICULO,
  ETIQUETAS_CATEGORIA_GASTO,
  TransporteGastosService,
} from './transporte-gastos.service';
import { VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * Pestaña de gastos generales del vehículo: los que no pertenecen a ningún
 * viaje (parqueadero del mes, lavadas, multas…). Los gastos de un viaje se
 * registran y se ven en el detalle del propio viaje.
 */
@Component({
  selector: 'app-gasto-general-list-tab',
  imports: [
    ReactiveFormsModule, DatePipe, MatCardModule, MatTableModule, MatPaginatorModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule,
    MatIconModule, MatProgressBarModule, MatTooltipModule, MatDatepickerModule,
    MoneyPipe, HasPermissionDirective, RangoFechasRapido,
  ],
  templateUrl: './gasto-general-list.tab.html',
  styles: [ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, ESTILOS_PESTANA_MANTENIMIENTO, `
    :host { display: block; padding-top: 8px; }

    @media (max-width: 700px) {
      :host { padding-top: 2px; }
      // El valor es la cifra que se busca al recorrer la lista: arriba a la derecha, sin partirse.
      .table-card.fichas td.cifra-ficha.mat-mdc-cell { white-space: nowrap; font-size: 1rem; font-weight: 700; }
    }
  `],
})
export class GastoGeneralListTab implements OnInit {
  private readonly servicio = inject(TransporteGastosService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly uploadsBase = UPLOADS_BASE;
  readonly categorias = CATEGORIAS_GASTO_VEHICULO;
  readonly etiquetasCategoria = ETIQUETAS_CATEGORIA_GASTO;
  readonly filas = signal<VehiculoGasto[]>([]);
  /**
   * Las columnas que dicen algo en las filas a la vista. El concepto, el odómetro y el adjunto que
   * nadie llenó no salen: una columna entera de «—» solo estorba. «Vehículo» no sale con un solo
   * vehículo, y «Quién puso la plata» solo cuando alguna fila no la pagó la caja de la turbo. Fecha, categoría,
   * valor y acciones se ven siempre.
   */
  readonly columnas = computed(() => {
    const filas = this.filas();
    const columnas = ['fecha'];
    if (this.mostrarVehiculo()) columnas.push('vehiculo');
    columnas.push('categoria');
    if (filas.some((fila) => !!fila.concepto?.trim())) columnas.push('concepto');
    columnas.push('valor');
    if (hayPagoAjeno(filas)) columnas.push('pago');
    if (filas.some((fila) => fila.odometro != null)) columnas.push('odometro');
    if (filas.some((fila) => !!fila.adjunto_url)) columnas.push('adjunto');
    columnas.push('acciones');
    return columnas;
  });
  readonly total = signal(0);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el
   * estado vacío: un fallo de red no es lo mismo que no tener gastos.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly page = signal(1);
  readonly pageSize = signal(20);
  /**
   * El paginador solo hace falta si no caben todos en una página: con todo a la vista solo diría
   * «1 – 3 de 3» (y sin resultados, «0 de 0»). Si se quedó en una página después de la primera
   * (se borró lo último de la última), sale para poder volver.
   */
  readonly hayVariasPaginas = computed(() => this.total() > this.pageSize() || this.page() > 1);
  readonly vehiculos = signal<Vehiculo[]>([]);
  /** Ya llegó la lista de vehículos: hasta entonces no se sabe si hay uno o varios. */
  private readonly vehiculosCargados = signal(false);

  /**
   * ¿Se ven el filtro y la columna «Vehículo»? El dueño tiene un camión: con un solo vehículo, y
   * todas las filas de él, la columna repetiría la misma placa en cada renglón y el filtro no
   * tendría qué elegir. Con dos o más vehículos, o con alguna fila de otro, se ven. Mientras la
   * lista no llega tampoco (sin ella no hay placas que mostrar).
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.vehiculosCargados()) return false;
    const vehiculos = this.vehiculos();
    if (vehiculos.length > 1) return true;
    // Sin ningún vehículo registrado tampoco hay qué elegir (a menos que una fila sea de otro).
    const unico = vehiculos[0]?.id;
    return this.filas().some((fila) => fila.vehiculo_id !== unico);
  });

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly vehiculoId = new FormControl<string | null>(null);
  readonly categoria = new FormControl<string | null>(null);
  readonly desde = new FormControl<Date | null>(null);
  readonly hasta = new FormControl<Date | null>(null);

  /** En el celular los filtros (menos el buscador) van plegados hasta que se toca «Filtros». */
  readonly filtrosAbiertos = signal(false);
  /** Mientras se limpian los filtros no se recarga por cada uno: se recarga una sola vez al final. */
  private limpiando = false;

  constructor() {
    this.buscar.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.recargar());
    const filtros: AbstractControl[] = [this.vehiculoId, this.categoria, this.desde, this.hasta];
    for (const control of filtros) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    }
    // Todos los vehículos (también inactivos): resuelven la placa de registros viejos. Si la lista
    // no llega, la columna y el filtro «Vehículo» no salen: no habría placas que mostrar.
    firstValueFrom(this.vehiculosService.list({ page_size: 100 }))
      .then((pagina) => {
        this.vehiculos.set(pagina.items);
        this.vehiculosCargados.set(true);
      })
      .catch(() => undefined);
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.gastosGenerales',
      {
        buscar: this.buscar,
        vehiculoId: this.vehiculoId,
        categoria: this.categoria,
        desde: this.desde,
        hasta: this.hasta,
      },
      this.destroyRef,
    );
    this.cargar();
  }

  recargar(): void {
    if (this.limpiando) return;
    this.page.set(1);
    this.cargar();
  }

  /** Cuántos de los filtros plegables (vehículo, categoría, fechas) están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.vehiculoId.value, this.categoria.value, this.desde.value, this.hasta.value].filter(
      (valor) => valor !== null && valor !== '',
    ).length;
  }

  /** Vuelve a la lista completa: sin búsqueda, vehículo, categoría ni fechas. */
  limpiarFiltros(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.vehiculoId.setValue(null);
      this.categoria.setValue(null);
      this.desde.setValue(null);
      this.hasta.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
  }

  /**
   * El filtro «Vehículo» también sale si quedó puesto (de otra visita, p. ej.) aunque haya un solo
   * vehículo: escondido no se podría ver ni quitar.
   */
  mostrarFiltroVehiculo(): boolean {
    return this.mostrarVehiculo() || this.vehiculoId.value !== null;
  }

  /** Quién puso la plata cuando NO fue la caja de la turbo (vacío si la pagó la caja). */
  textoPago(gasto: VehiculoGasto): string | null {
    return etiquetaPagador(gasto.pagado_por, gasto.pagado_por_nombre);
  }

  /** Lo que dice «Quién puso la plata» al pasar el mouse (lo fiado no lo «puso» nadie: quedó como deuda). */
  explicacionPago(gasto: VehiculoGasto): string | null {
    return explicacionPagador(gasto.pagado_por, gasto.pagado_por_nombre);
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const respuesta = await firstValueFrom(
        this.servicio.filtrar({
          page: this.page(),
          page_size: this.pageSize(),
          search: this.buscar.value || null,
          vehiculo_id: this.vehiculoId.value,
          categoria: this.categoria.value,
          desde: dateToIso(this.desde.value),
          hasta: dateToIso(this.hasta.value),
          // Solo los gastos sin viaje: los del viaje se manejan en su detalle.
          solo_generales: true,
        }),
      );
      this.filas.set(respuesta.items);
      this.total.set(respuesta.total);
    } catch (err) {
      // Se limpia lo anterior: las filas del filtro de antes se leerían como el resultado nuevo.
      this.filas.set([]);
      this.total.set(0);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudieron cargar los gastos generales. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  cambiarPagina(evento: PageEvent): void {
    this.page.set(evento.pageIndex + 1);
    this.pageSize.set(evento.pageSize);
    this.cargar();
  }

  etiquetaCategoria(categoria: string): string {
    return this.etiquetasCategoria[categoria] ?? categoria;
  }

  placaDe(vehiculoId: string): string {
    const vehiculo = this.vehiculos().find((v) => v.id === vehiculoId);
    return vehiculo?.placa ?? '—';
  }

  kilometros(valor: unknown): string {
    return `${Number(valor).toLocaleString('es-CO')} km`;
  }

  abrirFormulario(item?: VehiculoGasto): void {
    this.dialog
      .open(VehiculoGastoFormDialog, {
        // Sin vehículo del filtro, el propio formulario lo pregunta.
        data: { item, vehiculoId: this.vehiculoId.value ?? undefined },
        width: '640px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Gasto guardado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  eliminar(item: VehiculoGasto): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar gasto',
          mensaje: `¿Eliminar el gasto de ${this.etiquetaCategoria(item.categoria)}? El registro quedará inactivo.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.remove(item.id));
          this.snackbar.open('Gasto eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el gasto');
        }
      });
  }
}
