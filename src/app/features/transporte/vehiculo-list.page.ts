import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { AlertasTransporte, Vehiculo } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoChip } from '../../shared/estado-chip';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { PageHeader } from '../../shared/page-header';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { ESTILOS_BARRA_FILTROS, ESTILOS_TABLAS } from './estilos-transporte';
import { VehiculoDetailDialog } from './vehiculo-detail.dialog';
import { VehiculoFormDialog } from './vehiculo-form.dialog';
import { VehiculosService } from './vehiculos.service';

/** Conteo de alertas de documentos de un vehículo (para los badges). */
interface ConteoDocumentos {
  vencidos: number;
  porVencer: number;
}

/** El vehículo tiene anotada la marca, la línea o el año (lo que sale en «Marca / línea»). */
function tieneMarca(vehiculo: Vehiculo): boolean {
  return !!(vehiculo.marca || vehiculo.linea || vehiculo.anio);
}

/** El vehículo tiene anotada la capacidad (es opcional: muchos no la registran). */
function tieneCapacidad(vehiculo: Vehiculo): boolean {
  return vehiculo.capacidad_kg !== null && vehiculo.capacidad_kg !== undefined && vehiculo.capacidad_kg !== '';
}

@Component({
  selector: 'app-vehiculo-list',
  imports: [
    ReactiveFormsModule, MatCardModule, MatTableModule, MatPaginatorModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule,
    MatIconModule, MatMenuModule, MatProgressBarModule, MatTooltipModule,
    PageHeader, EstadoChip, MoneyPipe, CantidadPipe, HasPermissionDirective,
  ],
  templateUrl: './vehiculo-list.page.html',
  styles: [ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, `
    .fila-click { cursor: pointer; }
    /* Solo donde hay cursor: en pantalla táctil el «hover» se queda pegado tras tocar una ficha. */
    @media (hover: hover) {
      .fila-click:hover td { background: color-mix(in srgb, currentColor 5%, transparent); }
    }

    // Badges de documentos: son estados (vencido / por vencer), por eso llevan color; mismo molde
    // que el chip de estado.
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 12px;
      font-size: 0.75rem;
      font-weight: 500;
      white-space: nowrap;
    }
    .badge + .badge { margin-left: 4px; }
    .badge.rojo  { background: color-mix(in srgb, #c62828 18%, transparent); color: #c62828; }
    .badge.ambar { background: color-mix(in srgb, #b26a00 18%, transparent); color: #b26a00; }
    :host-context(html.dark) {
      .badge.rojo  { color: #e57373; }
      .badge.ambar { color: #ffb74d; }
    }

    // En la ficha del celular los avisos de documentos van uno al lado del otro y, si no caben,
    // el segundo baja sin quedar sangrado; algo más grandes para leerse de un vistazo.
    @media (max-width: 700px) {
      .avisos { display: flex; flex-wrap: wrap; gap: 6px; }
      .badge { padding: 3px 10px; font-size: 0.8rem; }
      .badge + .badge { margin-left: 0; }
    }
  `],
})
export class VehiculoListPage implements OnInit {
  private readonly servicio = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);

  readonly filas = signal<Vehiculo[]>([]);
  readonly total = signal(0);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el
   * estado vacío: un fallo de red no es lo mismo que no tener vehículos.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly page = signal(1);
  readonly pageSize = signal(20);
  /** El paginador solo hace falta si no caben todos en una página (o si ya se está en otra). */
  readonly hayVariasPaginas = computed(() => this.total() > this.pageSize() || this.page() > 1);

  private readonly alertas = signal<AlertasTransporte | null>(null);
  /** Función de consulta: badges de documentos vencidos / por vencer por vehículo. */
  readonly documentosDe = computed(() => {
    const mapa = new Map<string, ConteoDocumentos>();
    for (const documento of this.alertas()?.documentos ?? []) {
      const conteo = mapa.get(documento.vehiculo_id) ?? { vencidos: 0, porVencer: 0 };
      if (documento.estado === 'vencido') conteo.vencidos++;
      else conteo.porVencer++;
      mapa.set(documento.vehiculo_id, conteo);
    }
    return (id: string): ConteoDocumentos => mapa.get(id) ?? { vencidos: 0, porVencer: 0 };
  });

  /** Algún vehículo de la lista tiene anotada la capacidad. */
  readonly hayCapacidad = computed(() => this.filas().some(tieneCapacidad));

  /**
   * Las columnas a la vista. Marca / línea, Capacidad y Documentos son opcionales: si ningún
   * vehículo de la lista tiene el dato (o ningún documento está vencido ni por vencer), la columna
   * entera solo diría «—» y no sale. En cuanto uno lo tiene, vuelve. La placa, el nombre, la
   * tarifa, el odómetro, el estado y las acciones salen siempre.
   */
  readonly columnas = computed(() => {
    const filas = this.filas();
    const documentosDe = this.documentosDe();
    const columnas = ['placa', 'nombre'];
    if (filas.some(tieneMarca)) columnas.push('marca');
    if (this.hayCapacidad()) columnas.push('capacidad');
    columnas.push('tarifa_kilo', 'odometro');
    const hayAvisos = filas.some((fila) => {
      const docs = documentosDe(fila.id);
      return docs.vencidos > 0 || docs.porVencer > 0;
    });
    if (hayAvisos) columnas.push('documentos');
    columnas.push('estado', 'acciones');
    return columnas;
  });

  /** El «⋮» de cada fila (editar / eliminar) solo sale si el usuario puede hacer alguna de las dos. */
  readonly puedeEditarOEliminar = computed(
    () =>
      this.auth.hasPermission('transporte', 'editar') ||
      this.auth.hasPermission('transporte', 'eliminar'),
  );

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly estado = new FormControl<string | null>(null);

  /** En el celular el filtro de estado va plegado hasta que se toca «Filtros». */
  readonly filtrosAbiertos = signal(false);
  /** Mientras se limpian los filtros no se recarga por cada uno: se recarga una sola vez al final. */
  private limpiando = false;

  constructor() {
    this.buscar.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.recargar());
    this.estado.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    this.cargarAlertas();
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.vehiculos',
      { buscar: this.buscar, estado: this.estado },
      this.destroyRef,
    );
    this.cargar();
  }

  recargar(): void {
    if (this.limpiando) return;
    this.page.set(1);
    this.cargar();
  }

  /** Cuántos de los filtros plegables (el estado) están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.estado.value].filter((valor) => valor !== null && valor !== '').length;
  }

  /** Vuelve a la lista completa: sin búsqueda ni estado. */
  limpiarFiltros(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.estado.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
  }

  /** El vehículo no tiene documentos vencidos ni por vencer (en la ficha del celular no se pinta el «—»). */
  sinAvisosDeDocumentos(id: string): boolean {
    const docs = this.documentosDe()(id);
    return docs.vencidos === 0 && docs.porVencer === 0;
  }

  tieneMarca(vehiculo: Vehiculo): boolean {
    return tieneMarca(vehiculo);
  }

  tieneCapacidad(vehiculo: Vehiculo): boolean {
    return tieneCapacidad(vehiculo);
  }

  /** «Chevrolet NPR (2015)»: lo que haya de marca, línea y año; «—» si no hay nada. */
  marcaDe(vehiculo: Vehiculo): string {
    const nombre = [vehiculo.marca, vehiculo.linea].filter(Boolean).join(' ');
    if (!vehiculo.anio) return nombre || '—';
    return nombre ? `${nombre} (${vehiculo.anio})` : String(vehiculo.anio);
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const respuesta = await firstValueFrom(
        this.servicio.list({
          page: this.page(),
          page_size: this.pageSize(),
          search: this.buscar.value || null,
          estado: this.estado.value,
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
          'No se pudieron cargar los vehículos. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** Los badges son informativos: si la consulta falla, la lista sale sin ellos. */
  private cargarAlertas(): void {
    firstValueFrom(this.servicio.alertas())
      .then((alertas) => this.alertas.set(alertas))
      .catch(() => undefined);
  }

  cambiarPagina(evento: PageEvent): void {
    this.page.set(evento.pageIndex + 1);
    this.pageSize.set(evento.pageSize);
    this.cargar();
  }

  abrirFormulario(item?: Vehiculo): void {
    this.dialog
      .open(VehiculoFormDialog, { data: { item }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Vehículo guardado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  abrirFicha(vehiculo: Vehiculo): void {
    this.dialog
      // Es una consulta, no un formulario: el foco va al diálogo y no a «Nuevo viaje», que se veía
      // resaltado como si ya estuviera escogido.
      .open(VehiculoDetailDialog, { data: { vehiculo }, width: '760px', autoFocus: 'dialog' })
      .afterClosed()
      .subscribe((huboCambios) => {
        if (huboCambios) {
          this.cargar();
          this.cargarAlertas();
        }
      });
  }

  eliminar(item: Vehiculo): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar vehículo',
          // Las mismas condiciones que revisa el backend: un vehículo con plata registrada no se
          // borra, porque esa plata seguiría contando en la caja sin vehículo que la explique.
          mensaje:
            `¿Eliminar el vehículo "${item.placa}"? Solo es posible si no tiene viajes, ` +
            'movimientos de caja (préstamos, pagos, aportes, retiros o cuadres con el banco) ni gastos, ' +
            'mantenimientos o documentos con valor; si los tiene, primero hay que eliminarlos. ' +
            'El registro quedará inactivo.',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.remove(item.id));
          this.snackbar.open('Vehículo eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el vehículo');
        }
      });
  }
}
