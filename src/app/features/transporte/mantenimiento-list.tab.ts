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
import { AlertaMantenimiento, Vehiculo, VehiculoMantenimiento } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoChip } from '../../shared/estado-chip';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MoneyPipe } from '../../shared/pipes';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import { dateToIso, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { etiquetaPagador, hayPagoAjeno } from './caja-calculos';
import { MantenimientoFormDialog } from './mantenimiento-form.dialog';
import { ETIQUETAS_TIPO_MANTENIMIENTO, MantenimientosService } from './mantenimientos.service';
import { PagoChip } from './pago-chip';
import { VehiculosService } from './vehiculos.service';

/** Pestaña de mantenimientos del vehículo, con chip de urgencia del "próximo". */
@Component({
  selector: 'app-mantenimiento-list-tab',
  imports: [
    ReactiveFormsModule, DatePipe, MatCardModule, MatTableModule, MatPaginatorModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule,
    MatIconModule, MatProgressBarModule, MatTooltipModule, MatDatepickerModule,
    EstadoChip, MoneyPipe, HasPermissionDirective, RangoFechasRapido, PagoChip,
  ],
  templateUrl: './mantenimiento-list.tab.html',
  styles: `
    :host { display: block; padding-top: 8px; }

    // El texto del próximo y su chip de urgencia van uno bajo el otro.
    .proximo {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      font-variant-numeric: tabular-nums;
    }

    @media (max-width: 700px) {
      :host { padding-top: 2px; }
      // En la ficha el «próximo» cabe en un renglón: la fecha/odómetro y, al lado, su aviso.
      .proximo { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
      // El valor es la cifra que se busca al recorrer la lista: arriba a la derecha, sin partirse.
      .table-card.fichas td.cifra-ficha.mat-mdc-cell { white-space: nowrap; font-size: 1rem; font-weight: 700; }
    }
  `,
})
export class MantenimientoListTab implements OnInit {
  private readonly servicio = inject(MantenimientosService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly uploadsBase = UPLOADS_BASE;
  readonly etiquetasTipo = ETIQUETAS_TIPO_MANTENIMIENTO;
  readonly filas = signal<VehiculoMantenimiento[]>([]);
  /** La columna «Pagó» solo sale cuando alguna fila no la pagó la caja de la turbo. */
  readonly columnas = computed(() => {
    const base = ['fecha', 'vehiculo', 'tipo', 'descripcion', 'taller', 'odometro', 'valor'];
    if (hayPagoAjeno(this.filas())) base.push('pago');
    return [...base, 'proximo', 'adjunto', 'acciones'];
  });
  readonly total = signal(0);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el
   * estado vacío: un fallo de red no es lo mismo que no tener mantenimientos.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly page = signal(1);
  readonly pageSize = signal(20);
  readonly vehiculos = signal<Vehiculo[]>([]);

  /**
   * Los mantenimientos vencidos o por vencer según las alertas del backend, que solo vigilan
   * el ÚLTIMO por (vehículo, tipo) que anuncia el próximo. Null mientras no se sabe (o si la
   * consulta falló): entonces no se marca ninguno como vencido ni por vencer.
   */
  private readonly alertados = signal<ReadonlyMap<string, AlertaMantenimiento['estado']> | null>(
    null,
  );
  private turnoAlertas = 0;

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly vehiculoId = new FormControl<string | null>(null);
  readonly tipo = new FormControl<string | null>(null);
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
    const filtros: AbstractControl[] = [this.vehiculoId, this.tipo, this.desde, this.hasta];
    for (const control of filtros) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    }
    // Todos los vehículos (también inactivos): resuelven la placa de registros viejos.
    firstValueFrom(this.vehiculosService.list({ page_size: 100 })).then((pagina) =>
      this.vehiculos.set(pagina.items),
    );
    this.cargarAlertas();
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.mantenimientos',
      {
        buscar: this.buscar,
        vehiculoId: this.vehiculoId,
        tipo: this.tipo,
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

  /** Cuántos de los filtros plegables (vehículo, tipo, fechas) están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.vehiculoId.value, this.tipo.value, this.desde.value, this.hasta.value].filter(
      (valor) => valor !== null && valor !== '',
    ).length;
  }

  /** Vuelve a la lista completa: sin búsqueda, vehículo, tipo ni fechas. */
  limpiarFiltros(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.vehiculoId.setValue(null);
      this.tipo.setValue(null);
      this.desde.setValue(null);
      this.hasta.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
  }

  /** Quién puso la plata cuando NO fue la caja de la turbo (vacío si la pagó la caja). */
  textoPago(mantenimiento: VehiculoMantenimiento): string | null {
    return etiquetaPagador(mantenimiento.pagado_por, mantenimiento.pagado_por_nombre);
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
          tipo: this.tipo.value,
          desde: dateToIso(this.desde.value),
          hasta: dateToIso(this.hasta.value),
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
          'No se pudieron cargar los mantenimientos. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** «Reintentar» tras un fallo de red: también las alertas, si fallaron junto con la lista. */
  reintentar(): void {
    this.cargar();
    if (this.alertados() === null) this.cargarAlertas();
  }

  /** Las alertas solo deciden el chip de urgencia: si la consulta falla, la lista sale sin él. */
  private cargarAlertas(): void {
    const mio = ++this.turnoAlertas;
    firstValueFrom(this.vehiculosService.alertas())
      .then((alertas) => {
        if (mio !== this.turnoAlertas) return;
        this.alertados.set(
          new Map(alertas.mantenimientos.map((alerta) => [alerta.mantenimiento_id, alerta.estado])),
        );
      })
      .catch(() => {
        if (mio === this.turnoAlertas) this.alertados.set(null);
      });
  }

  cambiarPagina(evento: PageEvent): void {
    this.page.set(evento.pageIndex + 1);
    this.pageSize.set(evento.pageSize);
    this.cargar();
  }

  etiquetaTipo(tipo: string): string {
    return this.etiquetasTipo[tipo] ?? tipo;
  }

  placaDe(vehiculoId: string): string {
    const vehiculo = this.vehiculos().find((v) => v.id === vehiculoId);
    return vehiculo?.placa ?? '—';
  }

  kilometros(valor: unknown): string {
    return `${Number(valor).toLocaleString('es-CO')} km`;
  }

  /** "Próximo" del mantenimiento, para la celda: fecha y/o odómetro. */
  proximoTexto(mantenimiento: VehiculoMantenimiento): string {
    const partes: string[] = [];
    if (mantenimiento.proxima_fecha) {
      partes.push(mantenimiento.proxima_fecha.slice(0, 10).split('-').reverse().join('/'));
    }
    if (mantenimiento.proximo_odometro !== null) {
      partes.push(this.kilometros(mantenimiento.proximo_odometro));
    }
    return partes.join(' · ');
  }

  /**
   * Urgencia del próximo mantenimiento, con los mismos umbrales de las alertas
   * del backend (30 días / 500 km): vencido si ya se pasó la fecha o el
   * odómetro, "por vencer" si está cerca, vigente si no.
   *
   * Vencido y por vencer SOLO se marcan en el mantenimiento que vigilan las
   * alertas del backend: el último por (vehículo, tipo). Un registro viejo cuyo
   * «próximo» ya se hizo (hay otro más reciente del mismo vehículo y tipo) no
   * lleva chip; si no, diría para siempre «vencido» de algo que ya se hizo. No
   * se deduce de la página que se ve: el más reciente puede estar en otra página
   * o fuera de los filtros.
   *
   * Null cuando no hay chip que poner: el registro no tiene "próximo" definido
   * (no hay qué vigilar), ya lo reemplazó otro, o aún no se sabe.
   */
  urgenciaDe(mantenimiento: VehiculoMantenimiento): string | null {
    // El servidor sabe (con todos los registros, no solo esta página) si ya lo reemplazó otro:
    // entonces no es «vencido» ni tampoco «vigente».
    if (mantenimiento.reemplazado) return null;
    let dias: number | null = null;
    if (mantenimiento.proxima_fecha) {
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      const proxima = isoToDate(mantenimiento.proxima_fecha);
      if (proxima) dias = Math.round((proxima.getTime() - hoy.getTime()) / 86_400_000);
    }
    let km: number | null = null;
    if (mantenimiento.proximo_odometro !== null) {
      const vehiculo = this.vehiculos().find((v) => v.id === mantenimiento.vehiculo_id);
      if (vehiculo) {
        km = Number(mantenimiento.proximo_odometro) - Number(vehiculo.odometro_actual);
      }
    }
    // Lo que dicen las alertas manda: las calcula el backend con el odómetro de este momento.
    const alerta = this.alertados()?.get(mantenimiento.id);
    if (alerta !== undefined) return alerta === 'vencido' ? 'vencido' : 'por vencer';
    if (dias === null && km === null) return null;
    const atrasado = (dias !== null && dias < 0) || (km !== null && km < 0);
    const cerca = (dias !== null && dias <= 30) || (km !== null && km <= 500);
    // Vencido o cerca pero sin alerta: ya lo reemplazó otro más reciente (o aún no se sabe).
    if (atrasado || cerca) return null;
    return 'vigente';
  }

  abrirFormulario(item?: VehiculoMantenimiento): void {
    this.dialog
      .open(MantenimientoFormDialog, {
        data: { item, vehiculoId: this.vehiculoId.value ?? undefined },
        width: '720px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Mantenimiento guardado', 'OK', { duration: 3000 });
          this.cargar();
          this.cargarAlertas();
        }
      });
  }

  eliminar(item: VehiculoMantenimiento): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar mantenimiento',
          mensaje: `¿Eliminar el mantenimiento "${item.descripcion}"? El registro quedará inactivo.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.remove(item.id));
          this.snackbar.open('Mantenimiento eliminado', 'OK', { duration: 3000 });
          this.cargar();
          this.cargarAlertas();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el mantenimiento');
        }
      });
  }
}
