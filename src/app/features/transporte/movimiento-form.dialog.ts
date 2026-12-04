import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, startWith } from 'rxjs';

import {
  ContraparteTurbo,
  DeudaTurbo,
  EstadoCajaTurbo,
  MovimientoTurboPayload,
  TipoMovimientoTurbo,
  Vehiculo,
} from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { MoneyPipe } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { fechaIlegible } from '../../shared/rango-de-fechas';
import { SpinnerBoton } from '../../shared/spinner-boton';
import {
  ETIQUETAS_MOVIMIENTO,
  FRASES_MOVIMIENTO,
  aNumero,
  claveDeNombre,
  contraparteLlevaNombre,
  deudaCon,
  deudasDeViaticosPendientes,
  deudasPendientes,
  llaveDeDeuda,
  mensajeDelProblema,
  nombreDeLaContraparte,
  problemaDelPago,
  tipoLlevaContraparte,
} from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { VehiculosService } from './vehiculos.service';

export interface MovimientoFormData {
  /** Qué se registra. Sin esto arranca en «Le presté plata a la turbo». */
  tipo?: TipoMovimientoTurbo;
  vehiculoId?: string | null;
  /** A quién se le paga o se le debe (por ejemplo, al abrir desde «Pagar» de una deuda). */
  contraparte?: ContraparteTurbo;
  contraparteNombre?: string | null;
  /** Valor propuesto. En un pago se recorta a lo que de verdad se debe. */
  valor?: number | null;
}

const METODOS = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  { valor: 'otro', etiqueta: 'Otro' },
];

/**
 * La ayuda de cada opción, más corta que la de `FRASES_MOVIMIENTO` para que en el celular quepa en
 * un renglón. Dice lo mismo: «la caja» es la de la turbo, que es de lo único que trata este diálogo
 * (la propia frase del retiro ya dice «Saqué plata de la caja»).
 */
const AYUDA_CORTA: Record<TipoMovimientoTurbo, string> = {
  prestamo: 'Entra a la caja y la turbo queda debiéndola.',
  pago: 'Sale de la caja y baja la deuda.',
  aporte: 'Entra a la caja y no queda como deuda.',
  retiro: 'Sale de la caja; no es el pago de una deuda.',
};

/**
 * Registra un movimiento de la cuenta de la turbo, con frases en vez de términos de contador:
 *   · «Le presté plata a la turbo»  → entra a la caja y la turbo queda debiendo.
 *   · «La turbo paga lo que debe»   → sale de la caja y baja la deuda.
 *   · «Puse plata que no se devuelve» → aporte: entra a la caja, sin deuda.
 *   · «Saqué plata de la caja»        → retiro: sale de la caja, sin deuda.
 *
 * Cada opción empieza con el nombre con que sale en la lista de movimientos («Aporte: Puse plata…»).
 *
 * En un PAGO solo se puede elegir a quien la turbo le debe de verdad (se consulta la deuda real,
 * sin corte de fecha: es la misma pregunta que se hace el servidor), el diálogo dice cuánto debe,
 * ofrece «Pagar todo» y no deja guardar un valor por encima de la deuda. Esa regla vive en
 * `problemaDelPago` (caja-calculos.ts) y es la única: la usa el botón y el aviso. Entre esas
 * deudas están los proveedores que le fiaron a la turbo («Bomba Texaco (fiado)»), cada uno por su
 * nombre; a un proveedor solo se le paga, por eso no aparece en «¿Quién presta?».
 */
@Component({
  selector: 'app-movimiento-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatRadioModule, MatButtonModule, MatIconModule, MatDatepickerModule,
    MilesInputDirective, MoneyPipe, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ titulo() }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-movimiento" (ngSubmit)="guardar()">
        <p class="full pregunta-tipo" id="pregunta-tipo">¿Qué pasó con la plata?</p>
        <mat-radio-group class="full tipos" formControlName="tipo" aria-labelledby="pregunta-tipo">
          @for (opcion of frases; track opcion.tipo) {
            <mat-radio-button [value]="opcion.tipo" class="opcion-tipo">
              <span class="frase"><strong>{{ etiquetas[opcion.tipo] }}:</strong> {{ opcion.frase }}</span>
              <span class="ayuda-tipo">{{ opcion.ayuda }}</span>
            </mat-radio-button>
          }
        </mat-radio-group>

        <!-- Con un solo camión no hay nada que elegir: ver mostrarVehiculo. -->
        @if (mostrarVehiculo()) {
          <mat-form-field>
            <mat-label>Vehículo</mat-label>
            <mat-select formControlName="vehiculo_id" required>
              @for (vehiculo of vehiculos(); track vehiculo.id) {
                <mat-option [value]="vehiculo.id">
                  {{ vehiculo.placa }}{{ vehiculo.nombre ? ' — ' + vehiculo.nombre : '' }}
                </mat-option>
              }
            </mat-select>
          </mat-form-field>
        }

        <!-- Primero lo que hay que decir (quién y cuánto); la fecha y el método, que casi siempre se
             quedan como vienen (hoy, en efectivo), van después. -->
        @if (tipoActual() === 'pago') {
          @if (cargandoEstado()) {
            <p class="full nota" role="status">Consultando lo que debe la turbo…</p>
          } @else if (errorEstado(); as error) {
            <div class="full aviso aviso-error" role="alert">
              <span>{{ error }}</span>
              <button mat-stroked-button type="button" (click)="cargarEstado(vehiculoActual())">
                <mat-icon>refresh</mat-icon> Reintentar
              </button>
            </div>
          } @else if (vehiculoActual() && pendientes().length === 0) {
            <!-- «No le debe nada a nadie» solo si es verdad: lo que se le debe a un conductor por los
                 viáticos de un viaje no se paga aquí (el servidor lo rechaza), pero sí se debe. -->
            @if (textoViaticosPendientes(); as viaticos) {
              <p class="full aviso aviso-viaticos" role="status">
                Aquí no hay deudas que pagar. {{ viaticos }}
              </p>
            } @else {
              <p class="full aviso" role="status">
                La turbo no le debe nada a nadie en este vehículo: no hay nada que pagar.
              </p>
            }
          } @else if (vehiculoActual()) {
            <!-- Sin pista: lo que se debe ya se lee en la opción elegida («… — se le debe $X») y otra vez
                 debajo del valor, que es donde evita pagar de más. -->
            <mat-form-field class="full">
              <mat-label>¿A quién le paga la turbo?</mat-label>
              <mat-select formControlName="deuda" required>
                @for (deuda of pendientes(); track llave(deuda)) {
                  <mat-option [value]="llave(deuda)">
                    {{ nombreDe(deuda) }} — se le debe {{ deuda.saldo | money: true }}
                  </mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (avisoSinDeuda(); as aviso) {
              <p class="full aviso" role="status">{{ aviso }}</p>
            }
            @if (textoViaticosPendientes(); as viaticos) {
              <p class="full nota nota-viaticos">{{ viaticos }}</p>
            }
          }
        } @else if (tipoActual() === 'prestamo') {
          <mat-form-field>
            <mat-label>¿Quién presta?</mat-label>
            <mat-select formControlName="contraparte" required>
              <mat-option value="quesera">La quesera</mat-option>
              <mat-option value="conductor">Un conductor</mat-option>
              <mat-option value="admin">El administrador</mat-option>
            </mat-select>
          </mat-form-field>
          @if (contraparteActual() === 'conductor') {
            <mat-form-field>
              <mat-label>Nombre del conductor</mat-label>
              <input
                matInput
                formControlName="contraparte_nombre"
                maxlength="150"
                autocomplete="off"
                list="choferes-del-prestamo"
                required
              />
              <datalist id="choferes-del-prestamo">
                @for (nombre of choferesConocidos(); track nombre) {
                  <option [value]="nombre"></option>
                }
              </datalist>
            </mat-form-field>
          }
        }

        <mat-form-field>
          <mat-label>Valor</mat-label>
          <input
            matInput
            type="text"
            inputmode="decimal"
            appMiles
            [decimales]="2"
            formControlName="valor"
            required
          />
          <span matTextPrefix>$&nbsp;</span>
          @if (tipoActual() === 'pago' && deudaElegida()) {
            <mat-hint>La turbo le debe {{ deudaActual() | money: true }}</mat-hint>
          }
        </mat-form-field>
        @if (tipoActual() === 'pago' && deudaElegida() && deudaActual() > 0) {
          <div class="pagar-todo">
            <button mat-stroked-button type="button" (click)="pagarTodo()">
              <mat-icon>done_all</mat-icon> Pagar todo
            </button>
          </div>
        }

        @if (mensajeProblema(); as mensaje) {
          <p class="full aviso aviso-error" role="alert">{{ mensaje }}</p>
        }

        <mat-form-field>
          <mat-label>Fecha</mat-label>
          <input matInput [matDatepicker]="pFecha" (click)="pFecha.open()" formControlName="fecha" required />
          <mat-datepicker-toggle matSuffix [for]="pFecha" />
          <mat-datepicker #pFecha />
        </mat-form-field>

        <mat-form-field>
          <mat-label>Método</mat-label>
          <mat-select formControlName="metodo">
            @for (metodo of metodos; track metodo.valor) {
              <mat-option [value]="metodo.valor">{{ metodo.etiqueta }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <mat-form-field class="full">
          <mat-label>Concepto (opcional)</mat-label>
          <input matInput formControlName="concepto" maxlength="300" />
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <!-- Mientras guarda no se cierra: cerrar no detiene el registro, que igual quedaría guardado sin
           que la pantalla de la caja se enterara (y quien lo registró lo repetiría). -->
      <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
      <button mat-flat-button type="submit" form="form-movimiento" [disabled]="!puedeGuardar()">
        @if (guardando()) {
          <app-spinner-boton /> Guardando…
        } @else {
          Guardar
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    // (Sin espacio extra entre las filas del formulario: la única pista, «La turbo le debe $X» debajo
    // del valor, cabe en un renglón.)
    .pregunta-tipo { margin: 0; font-weight: 500; }
    .tipos { display: grid; gap: 4px; }
    .opcion-tipo { display: block; }
    .frase { display: block; font-weight: 500; }
    .ayuda-tipo {
      display: block;
      font-size: 0.78rem;
      color: var(--mat-sys-on-surface-variant);
    }

    .nota { margin: 0; color: var(--mat-sys-on-surface-variant); }
    .nota-viaticos { font-size: 0.82rem; }

    .aviso {
      margin: 0;
      padding: 10px 12px;
      border-radius: 8px;
      font-size: 0.88rem;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
    }
    .aviso-error {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    div.aviso { display: flex; align-items: center; justify-content: space-between; gap: 12px; }

    .pagar-todo { display: flex; align-items: center; }

    /* Celular (hoja inferior): las opciones de «¿Qué pasó con la plata?» son fichas que se tocan
       enteras, y los botones sueltos del formulario miden lo que un dedo. */
    @media (max-width: 700px) {
      .tipos { gap: 8px; }
      .opcion-tipo {
        box-sizing: border-box;
        border: 1px solid var(--mat-sys-outline-variant);
        border-radius: 14px;
        padding: 2px 12px 2px 2px;
      }
      .opcion-tipo.mat-mdc-radio-checked {
        border-color: var(--mat-sys-primary);
        background: color-mix(in srgb, var(--mat-sys-primary) 10%, transparent);
      }
      /* El «Reintentar» baja debajo del mensaje, a ancho completo. */
      div.aviso { flex-direction: column; align-items: stretch; }
      div.aviso button { min-height: 48px; }
      .pagar-todo button { width: 100%; min-height: 48px; }
    }
  `,
})
export class MovimientoFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly caja = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialogRef = inject(MatDialogRef<MovimientoFormDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<MovimientoFormData>(MAT_DIALOG_DATA, { optional: true }) ?? {};
  readonly frases = FRASES_MOVIMIENTO.map((opcion) => ({ ...opcion, ayuda: AYUDA_CORTA[opcion.tipo] }));
  readonly metodos = METODOS;
  /** El nombre de cada tipo en la lista de movimientos («Préstamo», «Aporte»…): encabeza su opción. */
  readonly etiquetas = ETIQUETAS_MOVIMIENTO;

  readonly vehiculos = signal<Vehiculo[]>([]);
  /** Ya llegó la lista de vehículos (o falló): mientras tanto no se le pide a nadie que elija. */
  readonly vehiculosCargados = signal(false);
  readonly guardando = signal(false);
  /** Cómo está la turbo hoy (sin corte de fecha) para el vehículo elegido. */
  readonly estado = signal<EstadoCajaTurbo | null>(null);
  readonly cargandoEstado = signal(false);
  readonly errorEstado = signal<string | null>(null);
  /** Se pidió pagarle a alguien a quien la turbo hoy no le debe nada. */
  readonly avisoSinDeuda = signal<string | null>(null);
  private consulta = 0;

  readonly form = this.fb.group({
    tipo: [(this.data.tipo ?? 'prestamo') as TipoMovimientoTurbo, Validators.required],
    vehiculo_id: [(this.data.vehiculoId ?? null) as string | null, Validators.required],
    fecha: [hoyDate() as Date | null, Validators.required],
    // Solo para el préstamo (en un pago manda la deuda elegida): un proveedor no presta, así que si
    // se abrió para pagarle a uno, el préstamo arranca en la quesera, que es lo que se ve.
    contraparte: [prestamista(this.data.contraparte)],
    // El nombre de un proveedor no es el de un chofer: no se ofrece para un préstamo.
    contraparte_nombre: [this.data.contraparte === 'proveedor' ? '' : (this.data.contraparteNombre ?? '')],
    /** Solo en un pago: la deuda elegida (ver `llaveDeDeuda`). */
    deuda: [null as string | null],
    valor: [(this.data.valor ?? null) as number | null, [Validators.required, Validators.min(0.01)]],
    metodo: ['efectivo'],
    concepto: [''],
  });

  // Los controles no son reactivos para los signals: se espejan para los `computed`.
  readonly tipoActual = this.comoSenal(this.form.controls.tipo);
  readonly vehiculoActual = this.comoSenal(this.form.controls.vehiculo_id);
  readonly contraparteActual = this.comoSenal(this.form.controls.contraparte);
  private readonly nombreActual = this.comoSenal(this.form.controls.contraparte_nombre);
  private readonly deudaClave = this.comoSenal(this.form.controls.deuda);
  readonly valorActual = this.comoSenal(this.form.controls.valor);
  private readonly fechaActual = this.comoSenal(this.form.controls.fecha);

  readonly titulo = computed(
    () => `Registrar ${ETIQUETAS_MOVIMIENTO[this.tipoActual()].toLowerCase()}`,
  );

  /**
   * El campo «Vehículo» solo se ve si hay algo que elegir. Con un solo vehículo (el caso real: la
   * turbo) y ese mismo puesto, sobra. Se ve si hay dos o más, si no hay ninguno puesto, o si el que
   * vino de la pantalla no es el de la lista (uno inactivo): no se registra plata a un vehículo que
   * no está a la vista. Mientras llega la lista no se ve, para que no aparezca y desaparezca.
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.vehiculosCargados()) return false;
    const lista = this.vehiculos();
    return !(lista.length === 1 && this.vehiculoActual() === lista[0].id);
  });

  /**
   * A quienes la turbo SÍ les debe hoy y se les puede pagar aquí. La deuda de los viáticos de un viaje
   * no está (se paga con una entrega en «Viáticos del viaje»: el servidor rechaza un pago suelto).
   */
  readonly pendientes = computed(() => deudasPendientes(this.estado()));

  /**
   * Si la turbo le debe a algún conductor por los viáticos de un viaje, dónde se le paga: así la lista
   * de «¿A quién le paga la turbo?» no se lee como si fuera todo lo que se debe.
   */
  readonly textoViaticosPendientes = computed(() => {
    const viaticos = deudasDeViaticosPendientes(this.estado());
    if (viaticos.length === 0) return null;
    if (viaticos.length > 1) {
      return 'Lo que la turbo les debe a los conductores por los viáticos de sus viajes se les paga desde «Viáticos del viaje», no aquí.';
    }
    const deuda = viaticos[0];
    const viaje =
      deuda.viaje_numero === null || deuda.viaje_numero === undefined
        ? 'de su viaje'
        : `del viaje Nº ${deuda.viaje_numero}`;
    const nombre = deuda.nombre?.trim();
    const quien = nombre ? `a ${nombre} por los viáticos ${viaje}` : `al conductor por los viáticos ${viaje}`;
    return `Lo que la turbo le debe ${quien} se le paga desde «Viáticos del viaje», no aquí.`;
  });

  /** La deuda que eligió quien paga (null si aún no eligió). */
  readonly deudaElegida = computed<DeudaTurbo | null>(() => {
    const clave = this.deudaClave();
    if (!clave) return null;
    return this.pendientes().find((d) => this.llave(d) === clave) ?? null;
  });

  /** Lo que la turbo debe a la contraparte elegida. */
  readonly deudaActual = computed(() => {
    const elegida = this.deudaElegida();
    return elegida ? deudaCon(this.estado(), elegida.contraparte, elegida.nombre) : 0;
  });

  /** Choferes conocidos, para sugerir al registrar un préstamo de un chofer. */
  readonly choferesConocidos = computed(() => {
    const nombres = (this.estado()?.deudas ?? [])
      .filter((d) => d.contraparte === 'conductor' && d.nombre)
      .map((d) => d.nombre as string);
    if (this.data.contraparteNombre && this.data.contraparte !== 'proveedor') {
      nombres.push(this.data.contraparteNombre);
    }
    const vistos = new Set<string>();
    return nombres.filter((n) => {
      const clave = claveDeNombre(n);
      if (!clave || vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });
  });

  /** El problema del pago, según LA regla compartida; null si no es un pago o está bien. */
  private readonly problema = computed(() =>
    this.tipoActual() === 'pago' && this.deudaElegida()
      ? problemaDelPago(this.valorActual(), this.deudaActual())
      : null,
  );

  readonly mensajeProblema = computed(() => {
    const elegida = this.deudaElegida();
    if (!elegida) return null;
    return mensajeDelProblema(
      this.problema(),
      this.deudaActual(),
      nombreDeLaContraparte(elegida.contraparte, elegida.nombre),
      elegida.contraparte === 'proveedor',
    );
  });

  readonly puedeGuardar = computed(() => {
    if (this.guardando() || !this.valorActual() || !this.fechaValida()) return false;
    if (!this.vehiculoActual()) return false;
    const tipo = this.tipoActual();
    if (tipo === 'pago') {
      // Sin la deuda a la vista no se puede saber si el pago es válido: no se deja guardar a ciegas.
      if (this.cargandoEstado() || this.errorEstado() || !this.deudaElegida()) return false;
      return this.problema() === null;
    }
    if (tipo === 'prestamo' && this.contraparteActual() === 'conductor') {
      return this.nombreActual().trim().length > 0;
    }
    return true;
  });

  /**
   * La fecha sirve si hay una y se entiende: si lo escrito no es una fecha, el control queda en
   * null (y `fechaIlegible` caza también la fecha de un año absurdo).
   */
  private readonly fechaValida = computed(
    () => this.fechaActual() !== null && !fechaIlegible(this.form.controls.fecha),
  );

  constructor() {
    // Cada vez que cambia el vehículo se consulta lo que debe la turbo.
    effect(() => {
      const vehiculo = this.vehiculoActual();
      untracked(() => void this.cargarEstado(vehiculo));
    });

    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => {
        this.vehiculos.set(pagina.items);
        const actual = this.form.controls.vehiculo_id.value;
        // Con un solo vehículo (el caso real: la turbo) se preselecciona.
        if (!actual && pagina.items.length === 1) {
          this.form.controls.vehiculo_id.setValue(pagina.items[0].id);
        }
        this.vehiculosCargados.set(true);
      },
      (err: unknown) => {
        this.vehiculos.set([]);
        this.vehiculosCargados.set(true);
        // Sin la lista no se puede elegir el vehículo: se dice por qué, no un «Sin resultados».
        avisarErrorAlGuardar(this.snackbar, err, 'No fue posible cargar los vehículos');
      },
    );

    // Al cambiar de tipo, lo elegido para otro tipo ya no aplica.
    this.form.controls.tipo.valueChanges.subscribe(() => this.avisoSinDeuda.set(null));

    // Mientras guarda, el clic afuera y Escape tampoco cierran (igual que «Cancelar», apagado).
    protegerCambios(this.dialogRef, () => this.form, { ocupado: () => this.guardando() });
  }

  llave(deuda: DeudaTurbo): string {
    return llaveDeDeuda(deuda.contraparte, deuda.nombre);
  }

  nombreDe(deuda: DeudaTurbo): string {
    return nombreDeLaContraparte(deuda.contraparte, deuda.nombre);
  }

  /** Pone en el valor todo lo que se debe a la contraparte elegida. */
  pagarTodo(): void {
    const deuda = this.deudaActual();
    if (deuda <= 0) return;
    this.form.controls.valor.setValue(deuda);
    this.form.controls.valor.markAsDirty();
  }

  /**
   * Consulta cómo está la turbo para ese vehículo, SIN corte de fecha (lo mismo que valida el
   * servidor al recibir el pago). Si falla se dice, y un pago no se deja guardar a ciegas.
   */
  async cargarEstado(vehiculo: string | null): Promise<void> {
    const mia = ++this.consulta;
    this.estado.set(null);
    this.errorEstado.set(null);
    this.avisoSinDeuda.set(null);
    this.form.controls.deuda.setValue(null);
    if (!vehiculo) {
      this.cargandoEstado.set(false);
      return;
    }
    this.cargandoEstado.set(true);
    try {
      const estado = await firstValueFrom(this.caja.estado(null, vehiculo));
      if (mia !== this.consulta) return;
      this.estado.set(estado);
      this.preseleccionarDeuda(estado);
    } catch (err) {
      if (mia !== this.consulta) return;
      this.errorEstado.set(
        detalleDeError(
          err,
          'No se pudo consultar lo que debe la turbo. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      if (mia === this.consulta) this.cargandoEstado.set(false);
    }
  }

  /** Elige la deuda que se pidió (o la única que hay) y propone un valor que no pase de lo debido. */
  private preseleccionarDeuda(estado: EstadoCajaTurbo): void {
    const pendientes = deudasPendientes(estado);
    let elegida: DeudaTurbo | undefined;
    if (this.data.contraparte) {
      const clave = llaveDeDeuda(this.data.contraparte, this.data.contraparteNombre ?? null);
      elegida = pendientes.find((d) => this.llave(d) === clave);
      if (!elegida && this.tipoActual() === 'pago') {
        this.avisoSinDeuda.set(
          `La turbo hoy no le debe nada a ${nombreDeLaContraparte(
            this.data.contraparte,
            this.data.contraparteNombre ?? null,
          )}. Elija a quién le paga.`,
        );
      }
    } else if (pendientes.length === 1) {
      elegida = pendientes[0];
    }
    if (!elegida) return;
    this.form.controls.deuda.setValue(this.llave(elegida));
    const propuesto = this.data.valor;
    if (propuesto !== null && propuesto !== undefined && this.form.controls.valor.value === propuesto) {
      // Lo propuesto no puede pasar de lo que de verdad se debe.
      this.form.controls.valor.setValue(Math.min(propuesto, aNumero(elegida.saldo)));
    }
  }

  async guardar(): Promise<void> {
    if (!this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      const movimiento = await firstValueFrom(this.caja.registrarMovimiento(this.armarPayload()));
      this.dialogRef.close(movimiento);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible registrar el movimiento');
      this.guardando.set(false);
    }
    // Si se guardó, sigue «ocupado» a propósito: el diálogo ya se está cerrando con el
    // movimiento, y un Escape durante la animación no debe preguntar por «cambios sin
    // guardar» ni cerrarlo otra vez sin resultado (la pantalla no recargaría).
  }

  /**
   * Lo que se manda al servidor. Aporte y retiro son siempre de la quesera. El nombre viaja solo
   * con un chofer o un proveedor (lo fiado): cada uno es una deuda aparte por su nombre.
   */
  private armarPayload(): MovimientoTurboPayload {
    const v = this.form.getRawValue();
    let contraparte: ContraparteTurbo = 'quesera';
    let nombre: string | null = null;
    if (v.tipo === 'pago') {
      const elegida = this.deudaElegida();
      contraparte = (elegida?.contraparte as ContraparteTurbo) ?? 'quesera';
      nombre = elegida?.nombre ?? null;
    } else if (tipoLlevaContraparte(v.tipo) && v.contraparte === 'conductor') {
      contraparte = 'conductor';
      nombre = v.contraparte_nombre.split(/\s+/).filter(Boolean).join(' ') || null;
    } else if (tipoLlevaContraparte(v.tipo) && v.contraparte === 'admin') {
      contraparte = 'admin';
    }
    return {
      vehiculo_id: v.vehiculo_id!,
      fecha: dateToIso(v.fecha)!,
      tipo: v.tipo,
      contraparte,
      contraparte_nombre: contraparteLlevaNombre(contraparte) ? nombre : null,
      valor: Number(v.valor),
      metodo: v.metodo,
      concepto: v.concepto.trim() || null,
    };
  }

  private comoSenal<T>(control: FormControl<T>) {
    return toSignal(control.valueChanges.pipe(startWith(control.value)), {
      initialValue: control.value,
    });
  }
}

/** Quién puede prestarle a la turbo: la quesera, un chofer o el administrador (nunca un proveedor). */
function prestamista(contraparte: ContraparteTurbo | undefined): ContraparteTurbo {
  return contraparte === 'conductor' || contraparte === 'admin' ? contraparte : 'quesera';
}
