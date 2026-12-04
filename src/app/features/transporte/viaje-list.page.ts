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
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { debounceTime, firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { EstadoCajaTurbo, Monto, MovimientoTurbo, Vehiculo, Viaje } from '../../core/models';
import { EstadoChip } from '../../shared/estado-chip';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { PageHeader } from '../../shared/page-header';
import { MoneyPipe, pesosExactos } from '../../shared/pipes';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { ordenarFilas } from '../../shared/ordenar-tabla';
import { ESTILOS_BARRA_FILTROS, ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { aNumero, centavos } from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';
import { ViajeFormDialog } from './viaje-form.dialog';
import { ETIQUETAS_ESTADO_VIAJE, ViajesService } from './viajes.service';

@Component({
  selector: 'app-viaje-list',
  imports: [
    ReactiveFormsModule, DatePipe,
    MatCardModule, MatTableModule, MatPaginatorModule, MatFormFieldModule,
    MatInputModule, MatSelectModule, MatButtonModule, MatIconModule,
    MatProgressBarModule, MatTooltipModule, MatDatepickerModule,
    PageHeader, EstadoChip, MoneyPipe, HasPermissionDirective,
    RangoFechasRapido, MatSortModule, RouterLink,
  ],
  templateUrl: './viaje-list.page.html',
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, `
    .fila-click { cursor: pointer; }

    /* La plata de la turbo de un vistazo, arriba de la lista de viajes. */
    .franja-caja {
      display: flex;
      flex-wrap: wrap;
      align-items: stretch;
      gap: 12px;
      margin-bottom: 16px;
    }
    .franja-item {
      flex: 1 1 200px;
      padding: 10px 14px 10px 22px;
      color: inherit;
      text-decoration: none;

      .titulo {
        display: block;
        padding-right: 44px;
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--mat-sys-on-surface-variant);
      }
      .valor {
        display: block;
        margin-top: 2px;
        font-size: 1.35rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .icono { top: 50%; transform: translateY(-50%); }
    }
    .franja-enlace { align-self: center; }

    /* La ruta no se parte en dos renglones: «Nápoles → Cali» se lee de un golpe. En el celular
       sí puede partirse: la ficha es angosta y un nombre largo no debe salirse de ella. */
    @media (min-width: 701px) {
      td[data-label='Ruta'] { white-space: nowrap; }
    }

    /* Filtros plegables: en escritorio todo a la vista (el contenedor no genera caja) y sin el
       botón «Filtros»; en el celular lo gobierna _transporte-movil.scss. */
    .filtros-extra { display: contents; }
    .btn-filtros { display: none; }
    .btn-filtros .contador-filtros {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      margin-left: 6px;
      padding: 0 6px;
      border-radius: 10px;
      font-size: 0.72rem;
      font-weight: 700;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }

    /* En el celular la franja de la caja va en dos columnas (la cuarta casilla es el enlace). */
    @media (max-width: 700px) {
      .franja-caja {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 12px;
      }
      .franja-item { padding: 10px 10px 9px 16px; }
      .franja-item .titulo { padding-right: 30px; font-size: 0.64rem; letter-spacing: 0.04em; }
      .franja-item .valor { font-size: 1.12rem; overflow-wrap: anywhere; }
      .franja-enlace {
        align-self: stretch;
        justify-content: center;
        min-height: 56px;
        border-radius: 14px;
        border: 1px dashed var(--mat-sys-outline-variant);
      }
      .franja-aviso { flex-wrap: wrap; }
      .chip-puso { margin: 3px 0 0; white-space: normal; }
    }

    /* El botón de eliminar no grita: gris hasta que se le acerca el cursor. */
    .table-card th.col-acciones,
    .table-card td.col-acciones { width: 56px; padding-right: 8px; }
    .table-card td.col-acciones button { color: var(--mat-sys-on-surface-variant); }
    .table-card td.col-acciones button:hover,
    .table-card td.col-acciones button:focus-visible { color: var(--mat-sys-error); }
    /* En el celular la fila es una tarjeta: el botón vuelve a ocupar su ancho y queda a la derecha. */
    @media (max-width: 700px) {
      .table-card th.col-acciones,
      .table-card td.col-acciones { width: auto; padding-right: 0; }
    }
    .negativa { color: var(--mat-sys-error); }
    .franja-aviso {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
    }

    /* "Chofer puso $X": en el viaje alguien puso plata que no salió de la caja (o quedó fiada). */
    .chip-puso {
      display: inline-block;
      margin: 2px 0 0 6px;
      padding: 1px 9px;
      border-radius: 12px;
      font-size: 0.75rem;
      line-height: 1.5;
      white-space: nowrap;
      font-weight: 500;
      /* Ámbar suave: avisa sin gritar, y se lee igual en claro y en oscuro. */
      background: color-mix(in srgb, #d99a00 20%, transparent);
      color: color-mix(in srgb, #b07c00 62%, var(--mat-sys-on-surface));
    }
  `],
})
export class ViajeListPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly cajaService = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  readonly etiquetasEstado = ETIQUETAS_ESTADO_VIAJE;
  readonly columnas = [
    'numero', 'fecha_salida', 'ruta', 'vehiculo', 'conductor',
    'ingresos', 'cobrado', 'gastos', 'utilidad', 'estado', 'acciones',
  ];
  readonly filas = signal<Viaje[]>([]);
  readonly orden = signal<Sort>({ active: '', direction: '' });
  readonly filasOrdenadas = computed(() =>
    ordenarFilas(this.filas(), this.orden(), {
      ruta: (f) => `${f.origen} ${f.destino}`,
      vehiculo: (f) => f.vehiculo_placa,
      conductor: (f) => f.conductor_nombre,
      ingresos: (f) => Number(f.total_ingresos),
      cobrado: (f) => Number(f.total_cobrado ?? 0),
      gastos: (f) => Number(f.total_gastos_viaje),
      utilidad: (f) => Number(f.utilidad),
    }),
  );
  readonly total = signal(0);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el
   * estado vacío: un fallo de red no es lo mismo que no tener viajes.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly vehiculos = signal<Vehiculo[]>([]);
  readonly page = signal(1);
  readonly pageSize = signal(20);

  /**
   * La caja de la turbo HOY (con el filtro de vehículo): se pinta arriba de la lista para ver de
   * un vistazo cuánta plata hay y cuánto se debe. Si la consulta falla se dice, sin tumbar la lista.
   */
  readonly estadoCaja = signal<EstadoCajaTurbo | null>(null);
  readonly errorCaja = signal(false);
  private turnoCaja = 0;

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly estado = new FormControl<string | null>(null);
  readonly vehiculoId = new FormControl<string | null>(null);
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
    const filtros: AbstractControl[] = [this.estado, this.vehiculoId, this.desde, this.hasta];
    for (const control of filtros) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    }
    // La franja de la caja solo depende del vehículo, no de las fechas ni del estado del viaje.
    this.vehiculoId.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.cargarCaja());
    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => this.vehiculos.set(pagina.items),
    );
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.viajes',
      {
        buscar: this.buscar,
        estado: this.estado,
        vehiculoId: this.vehiculoId,
        desde: this.desde,
        hasta: this.hasta,
      },
      this.destroyRef,
    );
    this.cargar();
    void this.cargarCaja();
  }

  /** Caja, deudas y cartera de la turbo al día de hoy. */
  async cargarCaja(): Promise<void> {
    const mia = ++this.turnoCaja;
    this.errorCaja.set(false);
    try {
      const estado = await firstValueFrom(
        this.cajaService.estado(dateToIso(hoyDate()), this.vehiculoId.value),
      );
      if (mia === this.turnoCaja) this.estadoCaja.set(estado);
    } catch {
      // Cifras de antes no se dejan a la vista: serían de otro vehículo u otro momento.
      if (mia === this.turnoCaja) {
        this.estadoCaja.set(null);
        this.errorCaja.set(true);
      }
    }
  }

  registrarPrestamo(): void {
    this.abrirMovimiento('prestamo');
  }

  pagarDeuda(): void {
    this.abrirMovimiento('pago');
  }

  private abrirMovimiento(tipo: 'prestamo' | 'pago'): void {
    this.dialog
      .open(MovimientoFormDialog, {
        width: '600px',
        maxWidth: '95vw',
        data: { tipo, vehiculoId: this.vehiculoId.value },
      })
      .afterClosed()
      .subscribe((movimiento?: MovimientoTurbo) => {
        if (!movimiento) return;
        this.snackbar.open('Movimiento registrado', 'OK', { duration: 3000 });
        void this.cargarCaja();
      });
  }

  recargar(): void {
    if (this.limpiando) return;
    this.page.set(1);
    this.cargar();
  }

  /** Cuántos de los filtros plegables (estado, vehículo, fechas) están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.estado.value, this.vehiculoId.value, this.desde.value, this.hasta.value].filter(
      (valor) => valor !== null && valor !== '',
    ).length;
  }

  /** Vuelve a la lista completa: sin búsqueda, estado, vehículo ni fechas. */
  limpiarFiltros(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.estado.setValue(null);
      this.vehiculoId.setValue(null);
      this.desde.setValue(null);
      this.hasta.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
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
          vehiculo_id: this.vehiculoId.value,
          desde: dateToIso(this.desde.value),
          hasta: dateToIso(this.hasta.value),
        }),
      );
      this.filas.set(respuesta.items);
      this.total.set(respuesta.total);
    } catch (err) {
      // Se limpia lo anterior: cifras viejas se leerían como si fueran de hoy.
      this.filas.set([]);
      this.total.set(0);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudieron cargar los viajes. Revise la conexión e intente de nuevo.',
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

  negativo(valor: Monto): boolean {
    return Number(valor) < 0;
  }

  /** Lo que el chofer puso de su bolsillo en el viaje (lo que puso, no lo que se le debe hoy). */
  puestoPorChofer(viaje: Viaje): number {
    return aNumero(viaje.puesto_por_conductor);
  }

  puestoPorQuesera(viaje: Viaje): number {
    return aNumero(viaje.puesto_por_quesera);
  }

  /** Lo que quedó fiado en el viaje (0 si el servidor no lo manda: uno de antes de lo fiado). */
  puestoPorProveedor(viaje: Viaje): number {
    return aNumero(viaje.puesto_por_proveedor);
  }

  /**
   * Lo que explica cada chip («Chofer puso», «Quesera puso», «Fiado»). La cifra del chip es lo que
   * se puso EN EL VIAJE, no lo que se debe hoy: pudo devolverse después con «Pagar deuda». Por eso
   * el texto no afirma una deuda vigente y manda a «Caja y deudas», que es donde está. En un viaje
   * anulado lo dice: ahí esos gastos ya no cuentan en las deudas de la turbo.
   */
  ayudaChip(viaje: Viaje, quien: 'chofer' | 'quesera' | 'fiado'): string {
    if (viaje.estado === 'anulado') {
      const que = {
        chofer: 'lo que puso el chofer',
        quesera: 'lo que puso la quesera',
        fiado: 'lo que quedó fiado',
      }[quien];
      return `Viaje anulado: ${que} ya no cuenta en las deudas de la turbo`;
    }
    const dondeVer = 'Lo que la turbo todavía le deba se ve en «Caja y deudas»';
    switch (quien) {
      case 'chofer':
        return `El chofer puso esta plata de su bolsillo: no salió de la caja. ${dondeVer}`;
      case 'quesera':
        return `La quesera puso esta plata directamente: no salió de la caja. ${dondeVer}`;
      case 'fiado':
        return (
          'Gastos que quedaron fiados (la bomba, el taller…): no salieron de la caja y quedaron ' +
          'como deuda de la turbo. Si ya se pagaron, se ve en «Caja y deudas»'
        );
    }
  }

  /** La caja en rojo no se pinta como una cifra más. */
  cajaNegativa(estado: EstadoCajaTurbo): boolean {
    return centavos(aNumero(estado.caja)) < 0;
  }

  etiquetaEstado(estado: string): string {
    return this.etiquetasEstado[estado] ?? estado;
  }

  nuevoViaje(): void {
    this.dialog
      .open(ViajeFormDialog, { width: '640px' })
      .afterClosed()
      .subscribe((viaje?: Viaje) => {
        if (!viaje) return;
        this.snackbar.open('Viaje registrado', 'OK', { duration: 3000 });
        // Directo al detalle: lo que sigue es cargarle los fletes y los gastos.
        this.router.navigate(['/transporte/viajes', viaje.id]);
      });
  }

  abrirDetalle(viaje: Viaje): void {
    this.router.navigate(['/transporte/viajes', viaje.id]);
  }

  /**
   * «Eliminar» de una fila. Pide confirmar y, si el viaje ya tiene plata cobrada, lo dice con la
   * cifra: esa plata es un registro de caja y se borra junto con el viaje, así que NO se pide el
   * borrado «con sus abonos» sin que quien confirma lo haya leído. Si el servidor se opone (por
   * ejemplo, hay un gasto del chofer que ya se le pagó) se muestra su motivo tal cual.
   */
  eliminarViaje(viaje: Viaje, evento?: Event): void {
    evento?.stopPropagation(); // la fila entera abre el detalle
    const cobrado = aNumero(viaje.total_cobrado);
    const conAbonos = centavos(cobrado) > 0;
    const que = `el viaje Nº ${viaje.numero} (${viaje.origen} → ${viaje.destino}, ${comoFecha(viaje.fecha_salida)})`;
    const mensaje = conAbonos
      ? `¿Eliminar ${que}? Tiene ${pesosExactos(cobrado)} cobrados en abonos: también se borran. ` +
        this.efectoEnCaja(viaje)
      : `¿Eliminar ${que}? ${this.efectoEnCaja(viaje)}`;
    this.dialog
      .open(ConfirmDialog, {
        data: { titulo: 'Eliminar viaje', mensaje, accion: 'Eliminar', peligro: true },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminar(viaje.id, conAbonos));
          this.snackbar.open('Viaje eliminado', 'OK', { duration: 3000 });
          void this.cargarCaja();
          await this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el viaje');
        }
      });
  }

  /**
   * Qué le pasa a la caja de la turbo si se borra el viaje, con la cifra EXACTA y su signo.
   *
   * Borrado, el viaje deja de contar entero: sus abonos (que habían entrado a la caja), pero también
   * el pago del conductor y los gastos que pagó la caja (que habían salido de ella). Así que la caja
   * se mueve en `caja_del_viaje` (lo cobrado menos lo que el viaje sacó de la caja), no en lo
   * cobrado: si el viaje sacó más de lo que cobró, la caja SUBE. Un viaje anulado ya no cuenta en
   * la caja, y con un servidor viejo (sin `caja_del_viaje`) no se afirma ninguna cifra.
   */
  private efectoEnCaja(viaje: Viaje): string {
    if (viaje.estado === 'anulado') {
      return 'Está anulado: ya no cuenta en la caja de la turbo, así que la caja no cambia.';
    }
    const resto = 'El viaje deja de contar en la caja, la cartera y los resúmenes.';
    if (viaje.caja_del_viaje === undefined || viaje.caja_del_viaje === null) return resto;
    if (viaje.fecha_salida > dateToIso(hoyDate())!) {
      // La caja de hoy no lo cuenta todavía (su pago al conductor y su contado entran el día de
      // salida): una cifra de «sube» o «baja» no se vería en la caja de hoy.
      return `Sale el ${comoFecha(viaje.fecha_salida)}: la caja de hoy todavía no lo cuenta, así que no cambia. ${resto}`;
    }
    const caja = centavos(aNumero(viaje.caja_del_viaje));
    if (caja > 0) {
      return (
        `La caja de la turbo baja ${pesosExactos(caja / 100)}: lo cobrado menos lo que el viaje sacó ` +
        `de la caja (pago del conductor y gastos pagados con ella). ${resto}`
      );
    }
    if (caja < 0) {
      return (
        `La caja de la turbo sube ${pesosExactos(-caja / 100)}: vuelve lo que el viaje sacó de la caja ` +
        `(pago del conductor y gastos pagados con ella) menos lo cobrado. ${resto}`
      );
    }
    if (centavos(aNumero(viaje.total_cobrado)) === 0) {
      // Lo común: un viaje creado por error, sin cobros ni pagos con la caja
      return `No movió plata de la caja: la caja de la turbo no cambia. ${resto}`;
    }
    return (
      'La caja de la turbo queda igual (lo cobrado es lo mismo que el viaje sacó de la caja). ' +
      resto
    );
  }
}
