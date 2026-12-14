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
import { MatMenuModule } from '@angular/material/menu';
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
import { RangoRapido, rangoRapido } from '../../shared/rango-fechas-rapido';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { ordenarFilas } from '../../shared/ordenar-tabla';
import { motivoViajeConAdelantos } from './adelantos-conductor';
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
    MatInputModule, MatSelectModule, MatButtonModule, MatIconModule, MatMenuModule,
    MatProgressBarModule, MatTooltipModule, MatDatepickerModule,
    PageHeader, EstadoChip, MoneyPipe, HasPermissionDirective,
    MatSortModule, RouterLink,
  ],
  templateUrl: './viaje-list.page.html',
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, `
    .fila-click { cursor: pointer; }

    /* Lo que solo se ve en la ficha del celular (el Nº dentro del título, el conductor junto a la
       fecha): en el escritorio esos datos ya tienen su columna. (El conductor también sale bajo la
       fecha en una tablet parada: ver la tabla.) */
    .solo-celular { display: none; }

    /* ------------------------------------------------------------------ encabezado */
    /* Entre 701 y 900 px (una tablet parada) la hoja global apila el encabezado y estira cada botón a
       todo el ancho, pensando en pantallas con varios botones. Aquí hay uno solo y el «⋮»: caben junto
       al título, como en el escritorio, y el «⋮» no queda solo en un renglón. (El renglón y el título
       son del componente del encabezado: de ahí ::ng-deep.) */
    @media (min-width: 701px) and (max-width: 900px) {
      .pagina-transporte app-page-header ::ng-deep .encabezado {
        flex-direction: row;
        align-items: center;
      }
      .pagina-transporte app-page-header ::ng-deep .titulos { flex: 1 1 auto; min-width: 0; }
      .pagina-transporte app-page-header .accion-principal.accion-principal,
      .pagina-transporte app-page-header .boton-mas.boton-mas { flex: none; width: auto; }
    }

    /* --------------------------------------------------------- la plata de la turbo */
    /* Tres cifras a su medida (no estiradas a todo el ancho) y el enlace a «Caja y deudas», donde
       está el detalle: un resumen, no el protagonista de la pantalla. */
    .franja-caja {
      display: flex;
      flex-wrap: wrap;
      align-items: stretch;
      gap: 12px;
      margin-bottom: 16px;
    }
    /* Las tres del mismo ancho (180 px) mientras la cifra quepa; una cifra más larga ensancha su
       tarjeta en vez de salirse de ella. Así las tres y el enlace caben en un renglón desde una
       tablet parada. */
    .franja-item {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      flex: 0 0 auto;
      min-width: 180px;
      box-sizing: border-box;
      padding: 8px 14px;
    }
    .franja-item .titulo {
      font-size: 0.8rem;
      font-weight: 500;
      line-height: 1.3;
      color: var(--mat-sys-on-surface-variant);
    }
    .franja-item .valor {
      margin-top: 2px;
      font-size: 1.25rem;
      font-weight: 600;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
    }
    .franja-enlace { align-self: center; }
    .franja-aviso {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
    }

    /* ---------------------------------------------------------------------- tabla */
    /* La ruta no se parte en dos renglones: «Nápoles → Cali» se lee de un golpe. En el celular sí
       puede partirse: la ficha es angosta y un nombre largo no debe salirse de ella. */
    @media (min-width: 701px) {
      td[data-label='Ruta'] { white-space: nowrap; }
    }

    /* Las nueve columnas caben en el ancho de una pantalla de 1280 px (unos 980 px) sin barra
       horizontal, aun con un viaje como el de Gucamayas ($ 5.004.000, por cobrar $ 2.064.000): menos
       relleno a los lados de cada celda que el de Material. El relleno de arriba y abajo no cambia la
       altura de una fila normal; solo separa del borde una cifra con su nota partida en dos renglones. */
    @media (min-width: 701px) {
      .table-card th.mat-mdc-header-cell { padding: 0 10px; }
      .table-card td.mat-mdc-cell { padding: 6px 10px; }
    }

    /* En una tablet parada (701 a 900 px) la tabla también cabe, sin la barra de desplazamiento
       que escondía la utilidad y el estado: la tabla se ajusta al ancho (la hoja global la deja a
       su ancho natural), el conductor pasa a un renglón pequeño bajo la fecha, como en la ficha
       del celular, y las notas pueden partirse antes de la cifra. */
    @media (min-width: 701px) and (max-width: 900px) {
      .table-card table { width: 100%; }
      .table-card .mat-column-conductor { display: none; }
      .conductor-salida {
        display: block;
        font-size: 0.75rem;
        line-height: 1.3;
        color: var(--mat-sys-on-surface-variant);
      }
      .conductor-salida .separador { display: none; }
    }

    /* La utilidad, el resultado del viaje, un punto más marcada que las otras cifras. */
    .celda-utilidad { font-weight: 500; }

    /* Nota pequeña bajo una cifra: «por cobrar $ X» bajo Fletes, «conductor puso $ X» bajo Gastos.
       Es un dato, no un estado: sin fondo ni color, atenuada. Puede partirse (solo antes de la cifra,
       ver la plantilla): con fletes grandes o rutas largas la tabla sigue cabiendo en el ancho de la
       pantalla en vez de sacar una barra de desplazamiento que esconde el estado. */
    .nota {
      display: block;
      margin-top: 1px;
      font-size: 0.75rem;
      font-weight: 400;
      line-height: 1.3;
      color: var(--mat-sys-on-surface-variant);
    }

    /* La papelera no grita: una papelera oscura en cada fila pesaba más que las cifras. Gris claro
       (con el contraste que pide un control) y roja solo al apuntarle. */
    .table-card th.col-acciones,
    .table-card td.col-acciones { width: 56px; padding-right: 8px; }
    .table-card td.col-acciones button { color: var(--mat-sys-outline); }
    .table-card td.col-acciones button:hover,
    .table-card td.col-acciones button:focus-visible { color: var(--mat-sys-error); }

    /* ------------------------------------------------------------------- celular */
    @media (max-width: 700px) {
      /* El título y el «⋮» en un mismo renglón: «Nuevo viaje» es el botón flotante y no ocupa sitio
         en el encabezado. (El renglón del título es del componente del encabezado: de ahí ::ng-deep.) */
      .pagina-transporte app-page-header ::ng-deep .titulos { flex: 1 1 0; }
      .pagina-transporte app-page-header .boton-mas.boton-mas {
        flex: none;
        --mat-icon-button-state-layer-size: 44px;
      }

      /* Las tres cifras de la caja en un solo renglón, más pequeñas, y el enlace debajo. */
      .franja-caja {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 12px;
      }
      .franja-item { min-width: 0; padding: 8px 10px; }
      .franja-item .titulo { font-size: 0.72rem; line-height: 1.25; }
      .franja-item .valor { font-size: 0.95rem; overflow-wrap: anywhere; }
      .franja-enlace { grid-column: 1 / -1; justify-self: end; margin-top: -4px; }
      .franja-aviso { flex-wrap: wrap; }

      /* La ficha de cada viaje (ver el comentario de la tabla en la plantilla). La nota se parte en
         dos renglones («por cobrar» / «$ 200.000»): la casilla es un tercio de la ficha. */
      .solo-celular { display: inline; }
      .num-ficha {
        font-weight: 500;
        color: var(--mat-sys-on-surface-variant);
      }

      /* La papelera, discreta: al pie y a la derecha, sin la raya que separa el pie y sin agregar
         un renglón alto (el botón invade el relleno de la ficha, no las cifras). Sin permiso de
         eliminar la casilla queda vacía y no ocupa nada. */
      .table-card th.col-acciones,
      .table-card td.col-acciones { width: auto; padding-right: 0; }
      .pagina-transporte .table-card.fichas td.mat-mdc-cell.col-acciones.col-acciones {
        margin: -8px -10px -8px 0;
        padding: 0;
        border-top: 0;
      }
      .pagina-transporte .table-card.fichas td.mat-mdc-cell.col-acciones:empty { display: none; }
    }
  `, `
    /* ------------------------------------------------------- la tabla, más limpia */
    /* Las rayas entre filas, suaves: con la raya clara de Material cada fila parecía una caja. */
    .table-card { --mat-table-row-item-outline-color: var(--mat-sys-outline-variant); }

    /* El resultado del viaje con color: verde si dejó plata, rojo si perdió (como en el Resumen).
       «Por cobrar» en ámbar: es plata que falta, no un dato más. */
    .celda-utilidad.positiva { color: #2e7d32; }
    .nota-por-cobrar { color: #b26a00; }
    :host-context(html.dark) .celda-utilidad.positiva { color: #81c784; }
    :host-context(html.dark) .nota-por-cobrar { color: #ffb74d; }

    @media (min-width: 701px) {
      /* Encabezado como rótulo: pequeño, en mayúsculas y con fondo suave, para que no compita con
         los datos. El fondo es opaco: el encabezado queda fijo y las filas pasan por debajo. */
      .table-card th.mat-mdc-header-cell {
        height: 44px;
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--mat-sys-on-surface-variant);
        background: var(--mat-sys-surface-container-low);
      }
      /* Más aire arriba y abajo: las cifras con su nota debajo ya no se ven apretadas. */
      .table-card td.mat-mdc-cell { padding-top: 10px; padding-bottom: 10px; }

      /* La ruta es lo que se lee primero: más ancho y un punto más marcada. La fecha y la placa,
         datos de apoyo, en gris. */
      .table-card .mat-column-ruta { width: 26%; }
      td[data-label='Ruta'] { font-weight: 500; }
      .flecha { margin: 0 2px; color: var(--mat-sys-on-surface-variant); }
      td[data-label='Salida'],
      td[data-label='Vehículo'] { color: var(--mat-sys-on-surface-variant); }

      /* El Nº en una pastilla: se ubica de un vistazo sin pesar como una cifra. */
      .num-viaje {
        display: inline-block;
        min-width: 30px;
        box-sizing: border-box;
        padding: 2px 8px;
        border-radius: 999px;
        text-align: center;
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--mat-sys-on-surface-variant);
        background: var(--mat-sys-surface-container-high);
      }

      /* Las cifras un punto más marcadas que el texto; la utilidad, la que manda. */
      .table-card td.num { font-weight: 500; }
      .table-card td.celda-utilidad { font-weight: 600; }

      /* El estado separado de la utilidad: pegados, «$ 3.586.994En curso» se leía de corrido. */
      .table-card th.mat-column-estado,
      .table-card td.mat-column-estado { padding-left: 24px; }
    }

    /* La papelera, todavía más discreta donde hay cursor: se aviva al pasar por la fila. */
    @media (hover: hover) and (min-width: 701px) {
      .table-card td.col-acciones button { opacity: 0.5; transition: opacity 0.15s ease; }
      .table-card tr.mat-mdc-row:hover td.col-acciones button,
      .table-card td.col-acciones button:focus-visible { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      .table-card td.col-acciones button { transition: none; }
    }
  `, `
    /* ------------------------------------------------------ filtros como botones */
    /* Cada opción es un botón a la vista; el elegido, relleno y con ✓. Mismo botón en el celular. */
    .grupo-opciones { display: flex; align-items: center; gap: 12px; }
    .rotulo {
      flex: 0 0 56px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .opciones { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
    .opcion {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 32px;
      padding: 0 14px;
      box-sizing: border-box;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 0.85rem;
      font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }
    .opcion mat-icon { width: 18px; height: 18px; margin-left: -4px; font-size: 18px; }
    .opcion:hover { background: color-mix(in srgb, var(--mat-sys-on-surface) 7%, transparent); }
    .opcion:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 2px; }
    .opcion.activa {
      border-color: transparent;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    @media (prefers-reduced-motion: reduce) {
      .opcion { transition: none; }
    }

    /* Lo que se está viendo, en palabras, con «Quitar filtros» a la mano. */
    .resumen-filtros {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .resumen-filtros > mat-icon { flex: none; width: 18px; height: 18px; font-size: 18px; }
    .texto-resumen { flex: 1 1 auto; min-width: 0; }
    .resumen-filtros .btn-limpiar { flex: none; }

    /* Escritorio y tablet: un renglón por filtro, los botones alineados tras su rótulo. */
    @media (min-width: 701px) {
      .page-toolbar.barra-viajes {
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
        padding: 12px 16px;
      }
      .barra-viajes .mat-mdc-form-field.mat-mdc-form-field { flex: none; width: auto; }
      .fila-buscar { display: flex; align-items: center; gap: 12px; }
      .barra-viajes .fila-buscar .mat-mdc-form-field.campo-buscar { flex: 0 1 420px; }
      .fechas-a-mano { display: flex; gap: 12px; padding-left: 68px; }
      .barra-viajes .fechas-a-mano .mat-mdc-form-field.campo-fecha { flex: 0 1 180px; }
      /* Alineado con los botones, bajo su columna (no bajo los rótulos). */
      .barra-viajes .mat-mdc-form-field.campo-vehiculo { align-self: flex-start; width: 280px; margin-left: 68px; }
    }

    /* Celular: los filtros plegados en la cuadrícula de _transporte-movil.scss. El buscador y el
       botón «Filtros» siguen en un renglón; cada grupo de botones ocupa el ancho, con su rótulo
       arriba; Desde/Hasta van de a dos. */
    @media (max-width: 700px) {
      .fila-buscar,
      .fechas-a-mano { display: contents; }
      .grupo-opciones { flex-direction: column; align-items: flex-start; gap: 6px; }
      .rotulo { flex: none; }
      .opcion { height: 36px; }
      .resumen-filtros { flex-wrap: wrap; padding-top: 4px; border-top: 0; }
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
  readonly filas = signal<Viaje[]>([]);
  readonly orden = signal<Sort>({ active: '', direction: '' });
  readonly filasOrdenadas = computed(() =>
    ordenarFilas(this.filas(), this.orden(), {
      ruta: (f) => `${f.origen} ${f.destino}`,
      vehiculo: (f) => f.vehiculo_placa,
      conductor: (f) => f.conductor_nombre,
      ingresos: (f) => Number(f.total_ingresos),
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
  /**
   * Si ya se sabe qué vehículos hay. Mientras la lista llega, lo del vehículo no se pinta: con un
   * solo camión (lo de siempre) la columna y el filtro aparecerían y desaparecerían al instante. Si
   * la consulta falla se muestra todo, como con varios vehículos.
   */
  private readonly vehiculosSabidos = signal<'cargando' | 'listos' | 'fallo'>('cargando');
  readonly page = signal(1);
  readonly pageSize = signal(20);

  /**
   * ¿Se ven la columna «Vehículo» y el filtro? El dueño tiene un camión: con un solo vehículo, y
   * todos los viajes a la vista de él, la columna repetiría la misma placa en cada fila y el filtro
   * no tendría qué escoger. Con dos o más vehículos, o con algún viaje de otro (uno ya inactivo,
   * por ejemplo), todo vuelve a verse.
   */
  readonly mostrarVehiculo = computed(() => {
    const sabidos = this.vehiculosSabidos();
    if (sabidos === 'cargando') return false;
    if (sabidos === 'fallo') return true;
    const vehiculos = this.vehiculos();
    if (vehiculos.length !== 1) return true;
    return this.filas().some((fila) => fila.vehiculo_id !== vehiculos[0].id);
  });

  /**
   * Las columnas que dicen algo en las filas a la vista. «Cobrado» ya no está: lo que se mira de un
   * vistazo es lo que FALTA cobrar, y va como una línea pequeña bajo Fletes, solo en el viaje que
   * lo tiene. «Vehículo» sale con más de un vehículo (ver `mostrarVehiculo`) y «Conductor» si algún
   * viaje a la vista lo tiene anotado. Nº, salida, ruta, las cifras, el estado y las acciones se ven
   * siempre.
   */
  readonly columnas = computed(() => {
    const filas = this.filas();
    const columnas = ['numero', 'fecha_salida', 'ruta'];
    if (this.mostrarVehiculo()) columnas.push('vehiculo');
    // Sin filas (cargando, o sin viajes) se deja: no tiene que aparecer de golpe al llegar los viajes.
    if (filas.length === 0 || filas.some((fila) => !!fila.conductor_nombre?.trim())) {
      columnas.push('conductor');
    }
    columnas.push('ingresos', 'gastos', 'utilidad', 'estado', 'acciones');
    return columnas;
  });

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

  /** Los botones de estado, en el orden en que vive un viaje. «Todos» quita el filtro. */
  readonly opcionesEstado: readonly { valor: string | null; etiqueta: string }[] = [
    { valor: null, etiqueta: 'Todos' },
    { valor: 'en_curso', etiqueta: 'En curso' },
    { valor: 'finalizado', etiqueta: 'Finalizados' },
    { valor: 'anulado', etiqueta: 'Anulados' },
  ];

  /** Los botones de fechas de salida: los rangos de siempre. Cualquier otro va por «Otras fechas». */
  readonly opcionesPeriodo: readonly { valor: 'todo' | RangoRapido; etiqueta: string }[] = [
    { valor: 'todo', etiqueta: 'Todas las fechas' },
    { valor: 'hoy', etiqueta: 'Hoy' },
    { valor: 'quincena', etiqueta: 'Esta quincena' },
    { valor: 'mes', etiqueta: 'Este mes' },
    { valor: 'mesPasado', etiqueta: 'Mes pasado' },
  ];

  /** Si se tocó «Otras fechas»: Desde/Hasta a la vista aunque todavía no haya fecha puesta. */
  readonly fechasAbiertas = signal(false);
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
      (pagina) => {
        this.vehiculos.set(pagina.items);
        this.vehiculosSabidos.set('listos');
      },
      () => this.vehiculosSabidos.set('fallo'),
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
    // Las fechas cuentan como UN filtro: «Este mes» es una sola cosa puesta, no dos.
    const fechas = this.desde.value !== null || this.hasta.value !== null;
    return [this.estado.value, this.vehiculoId.value].filter((valor) => valor !== null && valor !== '')
      .length + (fechas ? 1 : 0);
  }

  /**
   * Qué botones de fechas cuadran con las casillas Desde/Hasta (no con lo último que se tocó): así
   * también se marcan bien unas fechas que quedaron de otra visita. Sin fechas, «Todas las fechas»;
   * con unas que no son ningún rango de los botones, «otro» (las de «Otras fechas»). Puede cuadrar
   * más de uno: en la primera quincena «Esta quincena» y «Este mes» son del 1 a hoy, y se marcan los dos.
   */
  periodosPuestos(): ('todo' | RangoRapido | 'otro')[] {
    const desde = dateToIso(this.desde.value);
    const hasta = dateToIso(this.hasta.value);
    if (!desde && !hasta) return ['todo'];
    const hoy = hoyDate();
    const cuadran: RangoRapido[] = [];
    for (const opcion of this.opcionesPeriodo) {
      if (opcion.valor === 'todo') continue;
      const rango = rangoRapido(opcion.valor, hoy);
      if (dateToIso(rango.desde) === desde && dateToIso(rango.hasta) === hasta) cuadran.push(opcion.valor);
    }
    return cuadran.length > 0 ? cuadran : ['otro'];
  }

  /** ¿Va marcado este botón de fechas? */
  periodoPuesto(valor: 'todo' | RangoRapido | 'otro'): boolean {
    return this.periodosPuestos().includes(valor);
  }

  /** El período para decirlo en palabras: si cuadran varios, el más amplio («de este mes»). */
  periodoActivo(): 'todo' | RangoRapido | 'otro' {
    const puestos = this.periodosPuestos();
    return puestos[puestos.length - 1];
  }

  /** Desde/Hasta se ven al tocar «Otras fechas», o si las fechas puestas no son un rango de los botones. */
  verFechas(): boolean {
    return this.fechasAbiertas() || this.periodoActivo() === 'otro';
  }

  abrirFechas(): void {
    this.fechasAbiertas.set(true);
  }

  elegirEstado(valor: string | null): void {
    if (this.estado.value !== valor) this.estado.setValue(valor);
  }

  /** Pone las dos fechas del botón y recarga UNA vez (no una por casilla). */
  elegirPeriodo(periodo: 'todo' | RangoRapido): void {
    this.fechasAbiertas.set(false);
    const rango = periodo === 'todo' ? { desde: null, hasta: null } : rangoRapido(periodo, hoyDate());
    if (dateToIso(rango.desde) === dateToIso(this.desde.value) && dateToIso(rango.hasta) === dateToIso(this.hasta.value)) {
      return;
    }
    this.limpiando = true;
    try {
      this.desde.setValue(rango.desde);
      this.hasta.setValue(rango.hasta);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
  }

  /**
   * Lo que se está viendo, en palabras: «en curso · de este mes · que digan "Cali"». null sin
   * ningún filtro (no hay nada que decir ni que quitar).
   */
  resumenFiltros(): string | null {
    const partes: string[] = [];
    const estado = this.opcionesEstado.find((o) => o.valor === this.estado.value && o.valor !== null);
    if (estado) partes.push(estado.etiqueta.toLowerCase());
    const periodo = this.periodoActivo();
    if (periodo === 'otro') {
      const desde = this.desde.value ? comoFecha(dateToIso(this.desde.value) ?? '') : null;
      const hasta = this.hasta.value ? comoFecha(dateToIso(this.hasta.value) ?? '') : null;
      if (desde && hasta) partes.push(`que salieron del ${desde} al ${hasta}`);
      else if (desde) partes.push(`que salieron desde el ${desde}`);
      else if (hasta) partes.push(`que salieron hasta el ${hasta}`);
    } else if (periodo !== 'todo') {
      const frases: Record<RangoRapido, string> = {
        hoy: 'que salieron hoy',
        quincena: 'de esta quincena',
        mes: 'de este mes',
        mesPasado: 'del mes pasado',
      };
      partes.push(frases[periodo]);
    }
    if (this.vehiculoId.value) {
      const vehiculo = this.vehiculos().find((v) => v.id === this.vehiculoId.value);
      partes.push(`del vehículo ${vehiculo?.placa ?? 'elegido'}`);
    }
    const buscado = this.buscar.value.trim();
    if (buscado) partes.push(`que digan «${buscado}»`);
    return partes.length > 0 ? partes.join(' · ') : null;
  }

  /**
   * El filtro «Vehículo» se esconde junto con la columna… salvo que tenga uno puesto (de otra
   * visita, por ejemplo): escondido no se podría ver ni quitar, y cambia la lista y la caja de arriba.
   */
  mostrarFiltroVehiculo(): boolean {
    return this.mostrarVehiculo() || !!this.vehiculoId.value;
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
      this.fechasAbiertas.set(false);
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

  /** La utilidad que dejó plata va en verde; en cero no se pinta (no ganó ni perdió). */
  positivo(valor: Monto): boolean {
    return centavos(aNumero(valor)) > 0;
  }

  /**
   * Lo que los clientes todavía deben de ESTE viaje: `saldo_cartera`, que el servidor suma flete
   * por flete (lo pendiente y lo abonado a medias). El queso propio no se cobra y un flete anulado
   * ya no se debe, así que no entran; un viaje anulado da 0 (sus fletes quedan anulados). No se
   * calcula «ingresos − cobrado»: esa resta contaría el queso propio como plata por cobrar.
   */
  porCobrar(viaje: Viaje): number {
    return aNumero(viaje.saldo_cartera);
  }

  /** La nota «por cobrar» sale solo si falta cobrar algo: un «por cobrar $ 0» no dice nada. */
  hayPorCobrar(viaje: Viaje): boolean {
    return centavos(this.porCobrar(viaje)) > 0;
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
   * Lo que explica cada nota de quién puso la plata («conductor puso», «quesera puso», «fiado»). La
   * cifra de la nota es lo que se puso EN EL VIAJE, no lo que se debe hoy: pudo devolverse después
   * con «Pagar deuda». Por eso el texto no afirma una deuda vigente y manda a «Caja y deudas», que
   * es donde está. En un viaje anulado lo dice: ahí esos gastos ya no cuentan en las deudas de la
   * turbo.
   */
  ayudaQuienPuso(viaje: Viaje, quien: 'chofer' | 'quesera' | 'fiado'): string {
    if (viaje.estado === 'anulado') {
      const que = {
        chofer: 'lo que puso el conductor',
        quesera: 'lo que puso la quesera',
        fiado: 'lo que quedó fiado',
      }[quien];
      return `Viaje anulado: ${que} ya no cuenta en las deudas de la turbo`;
    }
    const dondeVer = 'Lo que la turbo todavía le deba se ve en «Caja y deudas»';
    switch (quien) {
      case 'chofer':
        return `El conductor puso esta plata de su bolsillo: no salió de la caja. ${dondeVer}`;
      case 'quesera':
        return `La quesera puso esta plata directamente: no salió de la caja. ${dondeVer}`;
      case 'fiado':
        return (
          'Gastos que quedaron fiados (la bomba, el taller…): no salieron de la caja y quedaron ' +
          'como deuda de la turbo. Si ya se pagaron, se ve en «Caja y deudas»'
        );
    }
  }

  /**
   * Lo que el conductor tiene de viáticos sin gastar, según lo anotado: solo en un viaje
   * FINALIZADO (en curso es lo normal, todavía lo va a gastar; un anulado no puede tenerlo).
   * 0 con un servidor de antes de los viáticos.
   */
  viaticosSinGastar(viaje: Viaje): number {
    return viaje.estado === 'finalizado' ? aNumero(viaje.viaticos_por_devolver) : 0;
  }

  /** Lo que el conductor puso de su bolsillo en viáticos y la turbo todavía le debe (no en un anulado). */
  viaticosPuestoDeMas(viaje: Viaje): number {
    return viaje.estado === 'anulado' ? 0 : aNumero(viaje.viaticos_puesto_de_mas);
  }

  /** ¿Tiene viáticos anotados (entregas, gastos o devoluciones)? El servidor no deja borrarlo. */
  tieneViaticos(viaje: Viaje): boolean {
    return (
      centavos(aNumero(viaje.viaticos_entregados)) > 0 ||
      centavos(aNumero(viaje.viaticos_gastados)) > 0 ||
      centavos(aNumero(viaje.viaticos_devueltos)) > 0
    );
  }

  /** Lo que explica cada nota de viáticos («según lo anotado»: es lo que dicen los registros). */
  ayudaViaticos(viaje: Viaje, que: 'sin_gastar' | 'puso'): string {
    const quien = viaje.conductor_nombre?.trim() || 'El conductor';
    if (que === 'sin_gastar') {
      return (
        `Según lo anotado, ${quien} tiene esta plata de viáticos sin gastar. Si la devolvió, anote ` +
        'la devolución en «Viáticos del viaje»; si la gastó, anote en qué'
      );
    }
    return (
      `Según lo anotado, ${quien} gastó en viáticos esta plata más de lo que se le entregó: la turbo ` +
      'se la debe. Se le paga desde «Viáticos del viaje»'
    );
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
    const porAdelantos = motivoViajeConAdelantos(viaje, 'eliminar');
    if (porAdelantos) {
      // La misma guardia de ViajeService.validar_eliminar: en vez de un «¿Eliminar?» que el servidor
      // siempre rechaza, se dice por qué y se ofrece ir al viaje (allá se eliminan los adelantos).
      this.dialog
        .open(ConfirmDialog, {
          data: { titulo: 'No se puede eliminar', mensaje: porAdelantos, accion: 'Ver el viaje', peligro: false },
        })
        .afterClosed()
        .subscribe((ver) => {
          if (ver) this.abrirDetalle(viaje);
        });
      return;
    }
    if (this.tieneViaticos(viaje)) {
      this.noSePuedeEliminarPorViaticos(viaje);
      return;
    }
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
   * Un viaje con viáticos no se borra (la misma guardia de ViajeService.validar_eliminar): en vez
   * de un «¿Eliminar?» que el servidor siempre rechaza, se dice por qué y se ofrece ir a verlos. Un
   * viaje anulado ya no deja tocar sus viáticos: allá solo se pueden ver.
   */
  private noSePuedeEliminarPorViaticos(viaje: Viaje): void {
    const quien = viaje.conductor_nombre?.trim() || 'el conductor';
    const mensaje =
      viaje.estado === 'anulado'
        ? `El viaje Nº ${viaje.numero} está anulado, pero a ${quien} se le entregaron ` +
          `${pesosExactos(aNumero(viaje.viaticos_entregados))} de viáticos y los devolvió: esa plata sí ` +
          'pasó por la caja en sus fechas. Por eso el viaje no se puede eliminar: la caja dejaría de mostrarla.'
        : `El viaje Nº ${viaje.numero} tiene viáticos anotados (entregas, gastos o devoluciones): es plata ` +
          'que de verdad se movió. Para eliminar el viaje, elimine primero sus viáticos en «Viáticos del viaje».';
    this.dialog
      .open(ConfirmDialog, {
        data: { titulo: 'No se puede eliminar', mensaje, accion: 'Ver viáticos del viaje', peligro: false },
      })
      .afterClosed()
      .subscribe((ver) => {
        if (ver) void this.router.navigate(['/transporte/viajes', viaje.id, 'viaticos']);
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
        `de la caja (pago al conductor y gastos pagados con ella). ${resto}`
      );
    }
    if (caja < 0) {
      return (
        `La caja de la turbo sube ${pesosExactos(-caja / 100)}: vuelve lo que el viaje sacó de la caja ` +
        `(pago al conductor y gastos pagados con ella) menos lo cobrado. ${resto}`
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
