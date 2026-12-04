import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, startWith } from 'rxjs';

import { CuadreCajaPayload, Vehiculo } from '../../core/models';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { pesosExactos } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { fechaIlegible } from '../../shared/rango-de-fechas';
import { SpinnerBoton } from '../../shared/spinner-boton';
import {
  CuadreCalculado,
  MAX_VALOR_CAJA,
  ajusteDemasiadoGrande,
  calcularCuadre,
  centavos,
  textoDelCuadre,
} from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { VehiculosService } from './vehiculos.service';

export interface CuadreCajaData {
  /** El vehículo del filtro de la pantalla (si hay uno). Sin él, se elige el único que haya. */
  vehiculoId?: string | null;
}

/** La caja que Lactis le mostró al usuario: de QUÉ vehículo y a QUÉ fecha. */
interface CajaVista {
  vehiculo: string;
  fecha: string;
  /** En pesos, exacta al centavo: es lo que se mostró y lo que viaja como `caja_vista`. */
  valor: number;
  /**
   * La fecha ('yyyy-MM-dd') del último cuadre con el banco de ese vehículo POSTERIOR a `fecha`, o
   * null. Si hay uno, el servidor no deja cuadrar este día: el ajuste nuevo descuadraría aquel.
   */
  cuadrePosterior: string | null;
}

/** El día siguiente a una fecha 'yyyy-MM-dd' (con fin de mes y de año). */
function diaSiguiente(iso: string): string {
  const [anio, mes, dia] = iso.split('-').map(Number);
  return dateToIso(new Date(anio, mes - 1, dia + 1));
}

/**
 * «Cuadrar con el banco»: cuando en el banco hay otra plata que la que dice Lactis (por ejemplo, al
 * recibir la turbo con los datos de otra persona), se anota la diferencia como un AJUSTE que solo
 * mueve la caja. No cambia la utilidad de los viajes ni las deudas.
 *
 * El diálogo hace la misma cuenta que el servidor, con la misma cifra:
 *   1. Con vehículo y fecha pregunta GET /transporte/caja/estado?hasta=fecha&vehiculo_id= (es la
 *      misma función con la que el servidor calcula la caja al guardar) y muestra «Lactis dice que
 *      debería haber $X».
 *   2. Con lo que hay en el banco ($Y) dice en palabras la diferencia (`calcularCuadre`, en
 *      centavos) y qué ajuste se anotará.
 *   3. Al guardar manda `caja_vista` = la $X mostrada: si mientras tanto alguien registró algo y la
 *      caja ya es otra, el servidor no ajusta a ciegas y lo dice.
 * No deja guardar mientras consulta, si la consulta falla, si ya cuadra, con fecha futura, sin
 * vehículo o si ya hay un cuadre de un día posterior: el servidor rechazaría todo eso.
 */
@Component({
  selector: 'app-cuadre-caja',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatIconModule, MatDatepickerModule, MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>Cuadrar con el banco</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-cuadre" (ngSubmit)="guardar()">
        <p class="full explica">
          Si sabe qué fue lo que no se anotó (un gasto, un préstamo, un retiro), es mejor registrarlo.
          Si no, aquí se anota la diferencia para que la caja quede igual a lo que hay en el banco.
          Si después aparece qué fue, elimine el ajuste y registre lo que fue.
        </p>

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

        <mat-form-field>
          <mat-label>Fecha</mat-label>
          <input
            matInput
            [matDatepicker]="pFecha"
            [max]="hoy"
            (click)="pFecha.open()"
            formControlName="fecha"
            required
          />
          <mat-datepicker-toggle matSuffix [for]="pFecha" />
          <mat-datepicker #pFecha />
          <mat-hint>Lo que había en el banco al final de ese día</mat-hint>
        </mat-form-field>

        @if (fechaFutura()) {
          <p class="full aviso aviso-error" role="alert">La fecha del cuadre no puede ser futura.</p>
        }

        <mat-form-field class="full">
          <mat-label>¿Cuánto hay de verdad en el banco?</mat-label>
          <input
            matInput
            type="text"
            inputmode="decimal"
            appMiles
            [decimales]="2"
            formControlName="saldo_real"
            required
          />
          <span matTextPrefix>$&nbsp;</span>
        </mat-form-field>

        @if (saldoDemasiadoGrande()) {
          <p class="full aviso aviso-error" role="alert">Esa cifra es demasiado grande: revise los ceros.</p>
        }

        <!-- Con fecha futura no hay cuenta que mostrar: ya lo dice el aviso de arriba. -->
        <div class="full cuenta" aria-live="polite" [hidden]="fechaFutura()">
          @if (!vehiculoActual()) {
            <p class="nota">Elija el vehículo para ver cuánto dice Lactis.</p>
          } @else if (!fechaConsulta()) {
            <p class="nota">Ponga la fecha para ver cuánto dice Lactis.</p>
          } @else if (cargando()) {
            <p class="nota" role="status">Consultando cuánto dice Lactis…</p>
          } @else if (errorCaja(); as error) {
            <div class="aviso aviso-error" role="alert">
              <span>{{ error }}</span>
              <button mat-stroked-button type="button" (click)="reintentar()">
                <mat-icon>refresh</mat-icon> Reintentar
              </button>
            </div>
          } @else if (vista(); as v) {
            <p class="renglon lactis">
              Lactis dice que debería haber <strong>{{ pesos(v.valor) }}</strong> al {{ fecha(v.fecha) }}.
            </p>
            @if (v.valor < 0) {
              <p class="nota">Está en rojo: según lo anotado, ha salido más plata de la que ha entrado.</p>
            }
            @if (v.cuadrePosterior; as posterior) {
              <!-- Lo mismo que respondería el servidor: no se ofrece guardar lo que va a rechazar. -->
              <p class="aviso aviso-error" role="alert">
                Ya hay un cuadre con el banco del {{ fecha(posterior) }}. Si anota este, la caja de ese día
                dejará de cuadrar. Elimine primero ese ajuste o cuadre con una fecha igual o posterior.
              </p>
            } @else if (cuadre(); as c) {
              <p class="renglon banco">En el banco hay <strong>{{ pesos(c.cajaDespues) }}</strong>.</p>
              @if (diferenciaDemasiadoGrande()) {
                <p class="aviso aviso-error" role="alert">
                  La diferencia con el banco ({{ pesos(c.valor) }}) es demasiado grande para anotarla en
                  un solo ajuste. Revise la cifra del banco.
                </p>
              } @else {
                <p
                  class="diferencia"
                  [class.falta]="c.tipo === 'ajuste_sale'"
                  [class.sobra]="c.tipo === 'ajuste_entra'"
                >
                  {{ textoCuadre() }}
                </p>
                <p class="nota quedara">
                  La caja quedará en {{ pesos(c.cajaDespues) }} al {{ fecha(v.fecha) }}.
                  No cambia la utilidad de los viajes ni las deudas.
                </p>
              }
            }
          }
        </div>

        <mat-form-field class="full">
          <mat-label>Nota</mat-label>
          <input matInput formControlName="concepto" maxlength="300" />
          <mat-hint>Opcional. Si la deja vacía, se anota cuánto había en el banco y cuánto decía Lactis.</mat-hint>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <!-- Mientras guarda no se cierra: cerrar no detiene el ajuste, que igual quedaría anotado sin que
           la pantalla de la caja se enterara. -->
      <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
      <button mat-flat-button type="submit" form="form-cuadre" [disabled]="!puedeGuardar()">
        @if (guardando()) {
          <app-spinner-boton /> Guardando…
        } @else {
          Guardar ajuste
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    // Espacio extra entre filas: las pistas ocupan una línea más.
    .form-grid { row-gap: 22px; }

    .explica, .nota { margin: 0; font-size: 0.88rem; color: var(--mat-sys-on-surface-variant); }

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

    // La cuenta del cuadre, de arriba abajo: lo que dice Lactis, lo que hay en el banco, la
    // diferencia en palabras y cómo queda la caja.
    .cuenta {
      display: grid;
      gap: 8px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--mat-sys-surface-container-high);
      // Las cifras no se parten a la mitad, pero una frase larga sí baja de renglón.
      overflow-wrap: anywhere;
    }
    .cuenta[hidden] { display: none; }
    .cuenta strong { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .renglon { margin: 0; font-size: 0.95rem; line-height: 1.4; }
    .diferencia { margin: 0; font-size: 0.95rem; font-weight: 600; line-height: 1.4; }
    .diferencia.falta { color: var(--mat-sys-error); }
    .diferencia.sobra { color: var(--mat-sys-primary); }

    // Celular (hoja inferior): el «Reintentar» baja debajo del mensaje, a ancho completo, y mide lo
    // que un dedo.
    @media (max-width: 700px) {
      div.aviso { flex-direction: column; align-items: stretch; }
      div.aviso button { min-height: 48px; }
      .cuenta { padding: 12px; }
    }
  `,
})
export class CuadreCajaDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly caja = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialogRef = inject(MatDialogRef<CuadreCajaDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<CuadreCajaData>(MAT_DIALOG_DATA, { optional: true }) ?? {};

  /** El calendario no deja elegir días que todavía no llegan. */
  readonly hoy = hoyDate();

  readonly vehiculos = signal<Vehiculo[]>([]);
  readonly guardando = signal(false);
  /** Lo que dice Lactis para el vehículo y la fecha elegidos (null mientras no se sepa). */
  readonly vista = signal<CajaVista | null>(null);
  readonly cargando = signal(false);
  readonly errorCaja = signal<string | null>(null);
  /** Contador de consultas: la respuesta de una consulta vieja no pisa la de la última. */
  private consulta = 0;

  readonly form = this.fb.group({
    vehiculo_id: [(this.data.vehiculoId ?? null) as string | null, Validators.required],
    fecha: [hoyDate() as Date | null, Validators.required],
    saldo_real: [
      null as number | null,
      [Validators.required, Validators.min(0), Validators.max(MAX_VALOR_CAJA)],
    ],
    concepto: [''],
  });

  // Los controles no son reactivos para los signals: se espejan para los `computed`.
  readonly vehiculoActual = this.comoSenal(this.form.controls.vehiculo_id);
  private readonly fechaActual = this.comoSenal(this.form.controls.fecha);
  private readonly saldoActual = this.comoSenal(this.form.controls.saldo_real);

  /** La fecha elegida como 'yyyy-MM-dd' si se entiende (aunque sea futura); null si no hay. */
  private readonly fechaElegida = computed(() => {
    const fecha = this.fechaActual();
    if (!fecha || fechaIlegible(this.form.controls.fecha)) return null;
    return dateToIso(fecha);
  });

  /** Es la misma pregunta que se hace el servidor: el cuadre no puede ser de un día que no ha llegado. */
  readonly fechaFutura = computed(() => {
    const fecha = this.fechaElegida();
    return fecha !== null && fecha > dateToIso(hoyDate());
  });

  /** La fecha con la que se consulta y se guarda: null si falta, no se entiende o es futura. */
  readonly fechaConsulta = computed(() => (this.fechaFutura() ? null : this.fechaElegida()));

  /** Lo escrito en «¿Cuánto hay de verdad en el banco?» si sirve; null si no. */
  private readonly saldoBanco = computed(() => {
    const saldo = this.saldoActual();
    if (saldo === null || saldo === undefined || !Number.isFinite(saldo)) return null;
    if (saldo < 0 || saldo > MAX_VALOR_CAJA) return null;
    return saldo;
  });

  readonly saldoDemasiadoGrande = computed(() => {
    const saldo = this.saldoActual();
    return saldo !== null && saldo !== undefined && saldo > MAX_VALOR_CAJA;
  });

  /** La cuenta del cuadre (null hasta saber lo que dice Lactis y lo que hay en el banco). */
  readonly cuadre = computed<CuadreCalculado | null>(() => {
    const vista = this.vista();
    const saldo = this.saldoBanco();
    if (!vista || saldo === null) return null;
    return calcularCuadre(vista.valor, saldo);
  });

  /** La misma pregunta que el servidor: ¿la diferencia cabe en un solo ajuste? */
  readonly diferenciaDemasiadoGrande = computed(() => {
    const cuadre = this.cuadre();
    return cuadre !== null && ajusteDemasiadoGrande(cuadre);
  });

  readonly textoCuadre = computed(() => {
    const cuadre = this.cuadre();
    return cuadre ? textoDelCuadre(cuadre) : '';
  });

  /**
   * Solo se guarda lo que el servidor va a aceptar: con lo que dice Lactis a la vista y vigente
   * (del vehículo y la fecha que están puestos) y con una diferencia que ajustar.
   */
  readonly puedeGuardar = computed(() => {
    if (this.guardando() || this.cargando() || this.errorCaja()) return false;
    const vista = this.vista();
    if (!vista || !this.vehiculoActual() || !this.fechaConsulta()) return false;
    if (vista.vehiculo !== this.vehiculoActual() || vista.fecha !== this.fechaConsulta()) return false;
    if (vista.cuadrePosterior) return false;
    const cuadre = this.cuadre();
    return cuadre !== null && cuadre.tipo !== null && !this.diferenciaDemasiadoGrande();
  });

  constructor() {
    // Cada vez que cambian el vehículo o la fecha se pregunta de nuevo lo que dice Lactis.
    effect(() => {
      const vehiculo = this.vehiculoActual();
      const fecha = this.fechaConsulta();
      untracked(() => void this.cargarCaja(vehiculo, fecha));
    });

    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => {
        this.vehiculos.set(pagina.items);
        // Con un solo vehículo (el caso real: la turbo) se preselecciona.
        if (!this.form.controls.vehiculo_id.value && pagina.items.length === 1) {
          this.form.controls.vehiculo_id.setValue(pagina.items[0].id);
        }
      },
      (err: unknown) => {
        this.vehiculos.set([]);
        // Sin la lista no se puede elegir el vehículo: se dice por qué, no un «Sin resultados».
        avisarErrorAlGuardar(this.snackbar, err, 'No fue posible cargar los vehículos');
      },
    );

    // Mientras guarda, el clic afuera y Escape tampoco cierran (igual que «Cancelar», apagado).
    protegerCambios(this.dialogRef, () => this.form, { ocupado: () => this.guardando() });
  }

  pesos(valor: number): string {
    return pesosExactos(valor);
  }

  fecha(iso: string): string {
    return comoFecha(iso);
  }

  reintentar(): void {
    void this.cargarCaja(this.vehiculoActual(), this.fechaConsulta());
  }

  /**
   * Lo que dice Lactis de la caja de ese vehículo al cierre de esa fecha. Mientras llega (o si
   * falla) no hay cifra a la vista y no se deja guardar.
   */
  async cargarCaja(vehiculo: string | null, fecha: string | null): Promise<void> {
    const mia = ++this.consulta;
    this.vista.set(null);
    this.errorCaja.set(null);
    if (!vehiculo || !fecha) {
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    try {
      // Las dos preguntas que se hace el servidor al guardar: cuánto dice Lactis ese día y si ya hay
      // un cuadre de un día posterior (el listado viene del más nuevo al más viejo).
      const [estado, posteriores] = await Promise.all([
        firstValueFrom(this.caja.estado(fecha, vehiculo)),
        firstValueFrom(
          this.caja.movimientos({
            vehiculo_id: vehiculo,
            tipo: 'ajuste',
            desde: diaSiguiente(fecha),
            page_size: 1,
          }),
        ),
      ]);
      if (mia !== this.consulta) return;
      const valor = Number(estado.caja);
      if (estado.caja === null || estado.caja === undefined || estado.caja === '' || !Number.isFinite(valor)) {
        // Sin cifra legible no se muestra un «$ 0» que nadie dijo.
        this.errorCaja.set('Lactis no devolvió la caja de ese día. Intente de nuevo.');
        return;
      }
      const cts = centavos(valor);
      this.vista.set({
        vehiculo,
        fecha,
        valor: cts === 0 ? 0 : cts / 100,
        cuadrePosterior: posteriores.items[0]?.fecha ?? null,
      });
    } catch (err) {
      if (mia !== this.consulta) return;
      this.errorCaja.set(
        detalleDeError(
          err,
          'No se pudo consultar cuánto dice Lactis. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      if (mia === this.consulta) this.cargando.set(false);
    }
  }

  async guardar(): Promise<void> {
    if (!this.puedeGuardar()) return;
    const vista = this.vista()!;
    const cuadre = this.cuadre()!;
    const payload: CuadreCajaPayload = {
      vehiculo_id: vista.vehiculo,
      fecha: vista.fecha,
      saldo_real: cuadre.cajaDespues,
      // La misma cifra que se mostró: si el servidor calcula otra, no ajusta a ciegas.
      caja_vista: vista.valor,
      concepto: this.form.controls.concepto.value.trim() || null,
    };
    this.guardando.set(true);
    try {
      const resultado = await firstValueFrom(this.caja.cuadrar(payload));
      this.dialogRef.close(resultado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anotar el ajuste');
      // Lo más probable es que la caja haya cambiado mientras tanto (o que el ajuste sí se haya
      // guardado y solo se perdiera la respuesta): se vuelve a preguntar lo que dice Lactis, para
      // que la cuenta de la pantalla sea la de ahora y no se anote dos veces.
      void this.cargarCaja(this.vehiculoActual(), this.fechaConsulta());
      this.guardando.set(false);
    }
    // Si se guardó, sigue «ocupado» a propósito: el diálogo ya se está cerrando con el
    // resultado, y un Escape durante la animación no debe preguntar por «cambios sin
    // guardar» ni cerrarlo otra vez sin resultado (la pantalla no recargaría).
  }

  private comoSenal<T>(control: FormControl<T>) {
    return toSignal(control.valueChanges.pipe(startWith(control.value)), {
      initialValue: control.value,
    });
  }
}
