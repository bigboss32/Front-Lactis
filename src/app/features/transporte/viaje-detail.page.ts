import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { Monto, MovimientoTurbo, VehiculoGasto, ViajeDetalle, ViajeServicio } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoChip } from '../../shared/estado-chip';
import { PageHeader } from '../../shared/page-header';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { AbonoFleteFormDialog } from './abono-flete-form.dialog';
import { AbonosFleteListDialog } from './abonos-flete-list.dialog';
import { aNumero, choferQuePusoMas, deudaCon, etiquetaPagador, hayPagoAjeno } from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { PagoChip } from './pago-chip';
import { ProductosFlete } from './productos-flete';
import { ETIQUETAS_CATEGORIA_GASTO, TransporteGastosService } from './transporte-gastos.service';
import { VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { ViajeFinalizarDialog } from './viaje-finalizar.dialog';
import { ViajeFormDialog } from './viaje-form.dialog';
import { ViajeServicioFormDialog } from './viaje-servicio-form.dialog';
import { ETIQUETAS_ESTADO_VIAJE, ViajesService } from './viajes.service';

/**
 * Detalle del viaje: la pantalla de trabajo del módulo. Aquí se cargan los
 * fletes (servicios) y los gastos, se cobra la cartera y se cierra el viaje.
 * Es el reporte de rentabilidad por viaje: los totales los calcula el backend.
 */
@Component({
  selector: 'app-viaje-detail',
  imports: [
    DatePipe, RouterLink,
    MatCardModule, MatTableModule, MatButtonModule, MatIconModule,
    MatProgressBarModule, MatTooltipModule,
    PageHeader, EstadoChip, MoneyPipe, CantidadPipe, HasPermissionDirective, PagoChip, ProductosFlete,
  ],
  templateUrl: './viaje-detail.page.html',
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, `
    /* La plata del viaje: la cuenta que suma el total de gastos, de arriba abajo. */
    .plata-card {
      margin-bottom: 16px;
      padding: 18px;
      border-radius: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      box-shadow: none;
    }
    .plata-card h3 { margin: 0 0 8px; font-size: 0.95rem; font-weight: 500; }
    table.plata { width: 100%; border-collapse: collapse; }
    table.plata th, table.plata td { padding: 5px 0; font-size: 0.9rem; font-weight: 400; text-align: left; }
    table.plata td { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    table.plata tr.total th, table.plata tr.total td {
      font-weight: 600;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    table.plata tr.separado th, table.plata tr.separado td { padding-top: 14px; }
    table.plata .accion { display: block; margin-top: 4px; text-align: right; }
    .plata-nota { margin: 10px 0 0; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }

    .ficha {
      margin-bottom: 16px;
      padding: 18px;
      border-radius: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      box-shadow: none;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;

      div { display: flex; flex-direction: column; gap: 2px; }
      .etq { font-size: 0.75rem; color: var(--mat-sys-on-surface-variant); }
    }
    /* En el celular la ficha del viaje va en dos columnas y más compacta. */
    @media (max-width: 700px) {
      .ficha { padding: 14px; margin-bottom: 12px; border-radius: 14px; }
      .info-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
      .info-grid .etq { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.04em; }
      .plata-card { border-radius: 14px; }
      table.plata th, table.plata td { padding: 6px 0; }
      table.plata th { padding-right: 10px; }
    }
    .observaciones {
      margin: 12px 0 0;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
      white-space: pre-line;
    }
    .seccion-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 20px 0 8px;

      h2 { margin: 0; font-size: 1.1rem; font-weight: 500; }
    }
    .tabla-seccion { margin-bottom: 8px; }
    .chip-sentido {
      display: inline-block;
      padding: 2px 10px;
      border-radius: 12px;
      font-size: 0.75rem;
      font-weight: 500;
      white-space: nowrap;
      background: color-mix(in srgb, currentColor 10%, transparent);
      color: var(--mat-sys-on-surface-variant);
    }
    .cliente-directorio {
      display: inline-flex;
      align-items: center;
      gap: 4px;

      mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--mat-sys-on-surface-variant); }
    }
    .mat-mdc-footer-cell { font-weight: 600; }

    // El atributo [hidden] lo esconde el navegador con display:none, pero
    // cualquier regla de Material sobre la fila gana por especificidad. Se
    // reafirma aquí para que ocultar el pie sin filas funcione siempre.
    tr[hidden] { display: none; }
  `],
})
export class ViajeDetailPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly gastosService = inject(TransporteGastosService);
  private readonly cajaTurbo = inject(CajaTurboService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);

  /** Id del viaje, enlazado desde la ruta /transporte/viajes/:id. */
  readonly id = input.required<string>();

  readonly uploadsBase = UPLOADS_BASE;
  readonly etiquetasCategoria = ETIQUETAS_CATEGORIA_GASTO;
  readonly columnasServicios = [
    'sentido', 'cliente', 'descripcion', 'cobro', 'valor', 'abonado', 'saldo',
    'estado', 'acciones',
  ];
  readonly viaje = signal<ViajeDetalle | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);

  /** La columna «Pagó» solo sale cuando algún gasto del viaje no lo pagó la caja de la turbo. */
  readonly columnasGastos = computed(() => {
    const base = ['fecha', 'categoria', 'concepto', 'valor'];
    if (hayPagoAjeno(this.viaje()?.gastos ?? [])) base.push('pago');
    return [...base, 'odometro', 'adjunto', 'acciones'];
  });
  /** Columnas que ocupa el relleno del pie de gastos (todo lo que queda a la derecha del valor). */
  readonly rellenoPie = computed(() => this.columnasGastos().length - 4);

  /** Lo que el chofer puso de su bolsillo en este viaje (la turbo se lo debe). */
  readonly puestoPorChofer = computed(() => aNumero(this.viaje()?.puesto_por_conductor));

  /**
   * A quién habría que reintegrarle: el chofer que más puso en este viaje o, si ningún gasto
   * trae su nombre, el conductor del viaje.
   */
  private readonly choferAReintegrar = computed(() => {
    const viaje = this.viaje();
    if (!viaje) return null;
    return choferQuePusoMas(viaje.gastos)?.nombre ?? viaje.conductor_nombre ?? null;
  });

  /**
   * Lo que la turbo le debe HOY a ese chofer, sumando todos sus viajes y restando lo que ya se
   * le devolvió (el viaje solo sabe lo que puso, no si ya se le reintegró). `null` = no se pudo
   * consultar. El botón «Reintegrar» se ofrece con esta cifra: un botón que abre un diálogo sin
   * nada que pagar sería un botón que el servidor siempre rechaza.
   */
  readonly deudaConElChofer = signal<number | null>(null);
  private readonly deudaConsultada = signal(false);
  private consultaDeuda = 0;

  /** ¿Tiene sentido ofrecer «Reintegrar al chofer»? Si la consulta falló, se deja al diálogo decidir. */
  readonly puedeReintegrar = computed(() => {
    if (this.puestoPorChofer() <= 0 || !this.deudaConsultada()) return false;
    const deuda = this.deudaConElChofer();
    return deuda === null || deuda > 0;
  });

  readonly enCurso = computed(() => this.viaje()?.estado === 'en_curso');
  readonly estadoEtiqueta = computed(() => {
    const estado = this.viaje()?.estado ?? '';
    return ETIQUETAS_ESTADO_VIAJE[estado] ?? estado;
  });
  /** Abonado total de los servicios no anulados (el resto lo trae el backend). */
  readonly totalAbonado = computed(() =>
    (this.viaje()?.servicios ?? [])
      .filter((s) => s.estado !== 'anulada')
      .reduce((acum, s) => acum + Number(s.abonado), 0),
  );

  ngOnInit(): void {
    this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      this.viaje.set(await firstValueFrom(this.servicio.detalle(this.id())));
      void this.consultarDeudaConElChofer();
    } catch (err) {
      this.viaje.set(null);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudo cargar el viaje. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** Trae lo que la turbo debe hoy al chofer del viaje (solo si puso plata de su bolsillo). */
  private async consultarDeudaConElChofer(): Promise<void> {
    const mia = ++this.consultaDeuda;
    this.deudaConsultada.set(false);
    this.deudaConElChofer.set(null);
    const viaje = this.viaje();
    const nombre = this.choferAReintegrar();
    if (!viaje || this.puestoPorChofer() <= 0) return;
    let deuda: number | null = null;
    try {
      const estado = await firstValueFrom(this.cajaTurbo.estado(null, viaje.vehiculo_id));
      deuda = deudaCon(estado, 'conductor', nombre);
    } catch {
      deuda = null; // sin respuesta: el diálogo vuelve a consultar y decide
    }
    if (mia !== this.consultaDeuda) return;
    this.deudaConElChofer.set(deuda);
    this.deudaConsultada.set(true);
  }

  negativo(valor: Monto): boolean {
    return Number(valor) < 0;
  }

  /** ¿Pagó alguien distinto de la caja de la turbo? Si no, la casilla «Pagó» no dice nada (y en el celular se oculta). */
  pagoAjeno(gasto: { pagado_por?: string | null; pagado_por_nombre?: string | null }): boolean {
    return etiquetaPagador(gasto.pagado_por, gasto.pagado_por_nombre) !== null;
  }

  etiquetaCategoria(categoria: string): string {
    return this.etiquetasCategoria[categoria] ?? categoria;
  }

  // ---------------------------------------------------------- acciones viaje
  editar(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeFormDialog, { data: { item: viaje }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Viaje actualizado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  finalizar(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeFinalizarDialog, { data: { viaje }, width: '520px' })
      .afterClosed()
      .subscribe((actualizado?: ViajeDetalle) => {
        if (actualizado) {
          this.viaje.set(actualizado);
          this.snackbar.open('Viaje finalizado', 'OK', { duration: 3000 });
        }
      });
  }

  reabrir(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Reabrir viaje',
          mensaje: `¿Reabrir el viaje Nº ${viaje.numero} para corregir servicios o gastos?`,
          accion: 'Reabrir',
          peligro: false,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          this.viaje.set(await firstValueFrom(this.servicio.reabrir(viaje.id)));
          this.snackbar.open('Viaje reabierto', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible reabrir el viaje');
        }
      });
  }

  anular(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Anular viaje',
          mensaje: `¿Anular el viaje Nº ${viaje.numero}? Se anulan también sus servicios y deja de contar en los reportes. Solo es posible si no tiene abonos.`,
          accion: 'Anular',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          this.viaje.set(await firstValueFrom(this.servicio.anular(viaje.id)));
          this.snackbar.open('Viaje anulado', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anular el viaje');
        }
      });
  }

  // --------------------------------------------------------------- servicios
  agregarServicio(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeServicioFormDialog, { data: { viaje }, width: '720px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Servicio guardado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  editarServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeServicioFormDialog, {
        data: { viaje, servicio: servicioFlete },
        width: '720px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Servicio actualizado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  eliminarServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar servicio',
          mensaje: `¿Eliminar el flete "${servicioFlete.descripcion}"? Solo es posible si no tiene abonos.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarServicio(viaje.id, servicioFlete.id));
          this.snackbar.open('Servicio eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el servicio');
        }
      });
  }

  anularServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Anular servicio',
          mensaje: `¿Anular el flete "${servicioFlete.descripcion}"? Deja de contar en los ingresos y en la cartera.`,
          accion: 'Anular',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.anularServicio(viaje.id, servicioFlete.id));
          this.snackbar.open('Servicio anulado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anular el servicio');
        }
      });
  }

  abonar(servicioFlete: ViajeServicio): void {
    this.dialog
      .open(AbonoFleteFormDialog, {
        data: {
          servicioId: servicioFlete.id,
          titulo: `Abonar a "${servicioFlete.descripcion}"`,
          saldo: servicioFlete.saldo,
        },
        width: '520px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Abono registrado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  verAbonos(servicioFlete: ViajeServicio): void {
    this.dialog
      .open(AbonosFleteListDialog, {
        data: {
          titulo: `Abonos de "${servicioFlete.descripcion}"`,
          servicioId: servicioFlete.id,
          abonos: servicioFlete.abonos,
        },
        width: '640px',
      })
      .afterClosed()
      .subscribe((cambiado) => {
        if (cambiado) this.cargar();
      });
  }

  puedeAbonar(servicioFlete: ViajeServicio): boolean {
    return (
      !servicioFlete.es_interno &&
      ['pendiente', 'parcial'].includes(servicioFlete.estado) &&
      Number(servicioFlete.saldo) > 0
    );
  }

  // ------------------------------------------------------ reintegro al chofer
  /**
   * Abre el pago de una deuda ya llenado: el chofer que puso la plata (con su nombre) y el
   * vehículo del viaje. El diálogo consulta lo que de verdad se le debe hoy y no deja pagar más.
   */
  reintegrarAlChofer(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    const quien = choferQuePusoMas(viaje.gastos);
    this.dialog
      .open(MovimientoFormDialog, {
        width: '600px',
        maxWidth: '95vw',
        data: {
          tipo: 'pago',
          vehiculoId: viaje.vehiculo_id,
          contraparte: 'conductor',
          contraparteNombre: this.choferAReintegrar(),
          // El diálogo recorta este valor a lo que de verdad se le debe
          valor: quien?.total ?? this.puestoPorChofer(),
        },
      })
      .afterClosed()
      .subscribe((movimiento?: MovimientoTurbo) => {
        if (!movimiento) return;
        this.snackbar.open('Reintegro registrado', 'OK', { duration: 3000 });
        this.cargar();
      });
  }

  // ------------------------------------------------------------------ gastos
  agregarGasto(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(VehiculoGastoFormDialog, { data: { viaje }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Gasto guardado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  editarGasto(gasto: VehiculoGasto): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(VehiculoGastoFormDialog, { data: { viaje, item: gasto }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Gasto actualizado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  eliminarGasto(gasto: VehiculoGasto): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar gasto',
          mensaje: `¿Eliminar el gasto de ${this.etiquetasCategoria[gasto.categoria] ?? gasto.categoria}? El registro quedará inactivo.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.gastosService.remove(gasto.id));
          this.snackbar.open('Gasto eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el gasto');
        }
      });
  }
}
