import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, firstValueFrom } from 'rxjs';

import { ViaticoMovimiento, ViaticoMovimientoPayload, ViaticosDelViaje } from '../../core/models';
import { comoFecha, dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { cts } from './viaje-cuentas';
import { CajaTurboService } from './caja.service';
import { conductorDe, despuesDelCambio, fechaInicialEntrega, pesosDeCts } from './viaticos-calculos';
import { ViaticosService } from './viaticos.service';

/**
 * - entrega: la caja le entrega plata al conductor (sale de la caja ese día).
 * - pago: «Pagarle» lo que puso de su bolsillo. Para el servidor es UNA ENTREGA MÁS (primero
 *   cubre lo que él puso), con la nota «Se le pagó lo que puso de su bolsillo».
 * - devolucion: el conductor devolvió lo que le quedaba (vuelve a la caja ese día).
 * - pasar: lo que le queda de este viaje pasa al siguiente. La caja no cambia.
 * - traer: lo mismo, visto desde el viaje nuevo: trae lo que le quedó del anterior.
 */
export type ModoMovimientoViatico = 'entrega' | 'pago' | 'devolucion' | 'pasar' | 'traer';

export interface ViaticosMovimientoData {
  modo: ModoMovimientoViatico;
  resumen: ViaticosDelViaje;
}

/** La nota con que se guarda un pago de lo que el conductor puso de su bolsillo. */
export const CONCEPTO_PAGO_DE_BOLSILLO = 'Se le pagó lo que puso de su bolsillo';

/**
 * «Entregar viáticos», «Pagarle a Yojan lo que puso de su bolsillo» y «Registrar devolución»: el
 * mismo formulario (fecha, valor y una nota opcional) con sus textos y su tope. La fecha no puede
 * ser futura: es plata que ya se movió. El tope de la devolución es lo que le queda según lo
 * anotado; el del pago, lo que puso de su bolsillo (para darle más plata está «Entregar más»). Si
 * el servidor rechaza (p. ej. una devolución con una fecha en que no tenía tanta plata), su
 * mensaje se muestra tal cual.
 */
@Component({
  selector: 'app-viaticos-movimiento',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatDatepickerModule,
    MatButtonModule, MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ titulo }}</h2>
    <mat-dialog-content>
      @for (t of textos; track $index) {
        <p class="texto-fijo">{{ t }}</p>
      }
      @if (avisoViejos) {
        <p class="aviso" role="note">{{ avisoViejos }}</p>
      }
      @if (textoCaja(); as tc) {
        <p class="texto-fijo texto-caja">{{ tc }}</p>
      }
      <form [formGroup]="form" class="form-grid" id="form-viatico-movimiento" (ngSubmit)="guardar()">
        <mat-form-field class="mitad">
          <mat-label>Valor</mat-label>
          <!-- Con centavos: lo que puso de su bolsillo (o lo que le queda) puede traerlos, y el
               último peso se tiene que poder escribir. -->
          <input
            matInput
            type="text"
            inputmode="decimal"
            appMiles
            [decimales]="2"
            formControlName="valor"
            required
            cdkFocusInitial
          />
          <span matTextPrefix>$&nbsp;</span>
          @if (form.controls.valor.hasError('max')) {
            <mat-error>{{ errorTope }}</mat-error>
          } @else if (form.controls.valor.invalid) {
            <mat-error>{{ errorValor }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field class="mitad">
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
          @if (form.controls.fecha.hasError('matDatepickerMax')) {
            <mat-error>La fecha no puede ser futura</mat-error>
          } @else if (pistaFecha) {
            <mat-hint>{{ pistaFecha }}</mat-hint>
          }
        </mat-form-field>
        @if (diasRapidos.length > 1) {
          <div class="full fichas-rapidas" role="group" aria-label="Fechas rápidas">
            @for (d of diasRapidos; track d.iso) {
              <button type="button" class="ficha-rapida" [attr.aria-pressed]="fechaIso() === d.iso" (click)="ponerFecha(d.iso)">
                {{ d.etiqueta }}
              </button>
            }
          </div>
        }
        <mat-form-field class="full">
          <mat-label>Nota (opcional)</mat-label>
          <input matInput formControlName="concepto" maxlength="200" placeholder="Ej.: en efectivo, por Nequi" />
        </mat-form-field>
      </form>
      @if (vistaPrevia(); as vp) {
        <p class="vista-previa" aria-live="polite">{{ vp }}</p>
      }
      @if (avisoCaja(); as ac) {
        <p class="aviso" role="note">{{ ac }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
      <button mat-flat-button type="submit" form="form-viatico-movimiento" [disabled]="form.invalid || guardando()">
        @if (guardando()) {
          <app-spinner-boton /> {{ textoGuardando }}
        } @else {
          {{ textoBoton }}
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .texto-fijo { margin: 0 0 8px; font-size: 0.92rem; line-height: 1.45; }
    .aviso {
      margin: 4px 0 8px;
      padding: 8px 12px;
      border-radius: 10px;
      border-left: 4px solid var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
      font-size: 0.85rem;
      line-height: 1.4;
    }
    .form-grid { row-gap: 18px; }
    .fichas-rapidas { display: flex; flex-wrap: wrap; gap: 8px; margin-top: -6px; }
    .ficha-rapida {
      min-height: 36px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 18px;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .ficha-rapida[aria-pressed='true'] {
      border-color: var(--mat-sys-primary);
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .ficha-rapida:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 1px; }
    .texto-caja { color: var(--mat-sys-on-surface-variant); }
    .vista-previa { margin: 12px 0 0; font-size: 0.88rem; color: var(--mat-sys-on-surface-variant); }
    @media (max-width: 700px) { .ficha-rapida { min-height: 44px; } }
  `,
})
export class ViaticosMovimientoDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViaticosService);
  private readonly dialogRef = inject(MatDialogRef<ViaticosMovimientoDialog>);
  private readonly snackbar = inject(MatSnackBar);
  private readonly caja = inject(CajaTurboService);

  readonly data = inject<ViaticosMovimientoData>(MAT_DIALOG_DATA);
  readonly guardando = signal(false);
  /** Tope del calendario: plata que ya se movió. */
  readonly hoy = hoyDate();
  private readonly hoyIso = dateToIso(this.hoy);

  private readonly r = this.data.resumen;
  private readonly conductor = conductorDe(this.r) ?? 'el conductor';
  private readonly porDevolverCts = cts(this.r.por_devolver);
  private readonly puestoCts = cts(this.r.puesto_de_mas);
  /** El otro viaje de un traspaso (null en los demás modos). */
  private readonly otro =
    (this.data.modo === 'pasar' ? this.r.siguiente : this.data.modo === 'traer' ? this.r.anterior : null) ?? null;
  /** Lo que se puede pasar: lo que le queda en el viaje de donde sale. */
  private readonly porPasarCts = this.data.modo === 'traer' ? cts(this.otro?.por_devolver) : this.porDevolverCts;

  /** El tope del valor, en pesos (null = sin tope: una entrega puede ser de cualquier valor). */
  private readonly tope: number | null =
    this.data.modo === 'devolucion'
      ? this.porDevolverCts / 100
      : this.otro
        ? this.porPasarCts / 100
        : this.data.modo === 'pago' ? this.puestoCts / 100 : null;

  readonly titulo: string;
  readonly textos: string[];
  readonly textoBoton: string;
  readonly textoGuardando: string;
  readonly errorValor: string;
  readonly errorTope: string;
  readonly pistaFecha: string | null;
  readonly avisoViejos: string | null;
  readonly diasRapidos: { iso: string; etiqueta: string }[];

  readonly form = this.fb.group({
    valor: [
      (this.tope ?? null) as number | null,
      [Validators.required, Validators.min(0.01), ...(this.tope !== null ? [Validators.max(this.tope)] : [])],
    ],
    fecha: [this.fechaInicial(), Validators.required],
    concepto: [this.data.modo === 'pago' ? CONCEPTO_PAGO_DE_BOLSILLO : ''],
  });

  private readonly valor = toSignal(this.form.controls.valor.valueChanges, { initialValue: this.form.controls.valor.value });
  private readonly fecha = toSignal(this.form.controls.fecha.valueChanges, { initialValue: this.form.controls.fecha.value });
  readonly fechaIso = computed(() => dateToIso(this.fecha()));

  /** Cómo queda la cuenta con lo que se está escribiendo (sobre las cifras del servidor). */
  readonly vistaPrevia = computed(() => {
    const valor = Number(this.valor());
    if (!Number.isFinite(valor) || valor <= 0) return null;
    const v = Math.round(valor * 100);
    const saldo = cts(this.r.saldo) + (this.data.modo === 'devolucion' || this.data.modo === 'pasar' ? -v : v);
    return `Después${this.otro ? ', en este viaje' : ''}: ${despuesDelCambio(saldo, this.r)}.`;
  });

  /**
   * Lo que hay HOY en la caja de la turbo del vehículo, en centavos (sin corte de fecha, según lo
   * anotado). Solo para una entrega o un pago, que sacan plata de la caja; null mientras se consulta
   * o si la consulta falla (entonces no se dice nada: el servidor no rechaza por eso).
   */
  readonly cajaCts = signal<number | null>(null);

  readonly textoCaja = computed(() => {
    const c = this.cajaCts();
    if (c === null) return null;
    return c >= 0
      ? `Según lo anotado, hoy hay ${pesosDeCts(c)} en la caja de la turbo.`
      : `Según lo anotado, la caja de la turbo hoy no tiene plata: le faltan ${pesosDeCts(-c)}.`;
  });

  /**
   * Si la plata no alcanza: casi siempre es porque la puso la quesera, y eso es un préstamo que se
   * anota primero en «Caja y deudas» (si no, la caja queda debiendo sin explicación).
   */
  readonly avisoCaja = computed(() => {
    const c = this.cajaCts();
    const valor = Number(this.valor());
    if (c === null || !Number.isFinite(valor) || valor <= 0) return null;
    const faltan = Math.round(valor * 100) - c;
    if (faltan <= 0) return null;
    const que = this.data.modo === 'pago' ? 'este pago' : 'esta entrega';
    return `Con ${que} a la caja de la turbo le faltarían ${pesosDeCts(faltan)}. Si la plata la puso la quesera, anote primero el préstamo en «Caja y deudas».`;
  });

  constructor() {
    const c = this.conductor;
    const salida = this.r.fecha_salida;
    if (this.data.modo === 'devolucion') {
      this.titulo = `Registrar devolución de ${c}`;
      this.textos = [
        `Según lo anotado, a ${c} le quedan ${pesosDeCts(this.porDevolverCts)} de los viáticos.`,
        'Esta plata vuelve a entrar a la caja de la turbo el día de la devolución.',
      ];
      this.textoBoton = 'Registrar devolución';
      this.textoGuardando = 'Registrando…';
      this.errorValor = 'Escriba cuánto devolvió';
      this.errorTope = `No puede ser más de lo que le queda (${pesosDeCts(this.porDevolverCts)})`;
    } else if (this.otro) {
      const n = this.otro.numero;
      const x = pesosDeCts(this.porPasarCts);
      const pasar = this.data.modo === 'pasar';
      this.titulo = pasar ? `Pasar lo que sobró al viaje Nº ${n}` : `Traer lo que sobró del viaje Nº ${n}`;
      this.textos = [
        pasar
          ? `Según lo anotado, a ${c} le quedan ${x} de los viáticos de este viaje.`
          : `Según lo anotado, a ${c} le quedaron ${x} de los viáticos del viaje Nº ${n}.`,
        `Sigue teniendo la plata, pero cuenta en los viáticos ${pasar ? `del viaje Nº ${n}` : 'de este viaje'}. La caja de la turbo no cambia.`,
      ];
      this.textoBoton = pasar ? `Pasar al viaje Nº ${n}` : 'Traer a este viaje';
      this.textoGuardando = 'Pasando…';
      this.errorValor = 'Escriba cuánto pasa de un viaje al otro';
      this.errorTope = `No puede ser más de lo que ${pasar ? 'le queda' : 'le quedó'} (${x})`;
    } else if (this.data.modo === 'pago') {
      this.titulo = `Pagarle a ${c} lo que puso de su bolsillo`;
      this.textos = [
        `${c} puso ${pesosDeCts(this.puestoCts)} de su bolsillo en los viáticos de este viaje.`,
        'Esta plata sale de la caja de la turbo el día del pago. Se anota como una entrega de viáticos.',
      ];
      this.textoBoton = 'Pagar';
      this.textoGuardando = 'Pagando…';
      this.errorValor = 'Escriba cuánto se le pagó';
      this.errorTope = `No puede ser más de lo que puso (${pesosDeCts(this.puestoCts)}). Para darle más plata, use «Entregar más».`;
    } else {
      const yaHubo = cts(this.r.entregado) > 0;
      this.titulo = yaHubo ? `Entregar más viáticos a ${c}` : `Entregar viáticos a ${c}`;
      this.textos = ['Esta plata sale de la caja de la turbo el día de la entrega.'];
      if (this.puestoCts > 0) {
        this.textos.push(
          `${c} puso ${pesosDeCts(this.puestoCts)} de su bolsillo: esta entrega primero le paga eso, y lo demás le queda para gastar o devolver.`,
        );
      }
      this.textoBoton = 'Entregar';
      this.textoGuardando = 'Entregando…';
      this.errorValor = 'Escriba cuánto se le entregó';
      this.errorTope = '';
    }

    // La primera entrega abre con el día de salida (si ya pasó): avisar que se puede cambiar.
    const fechaIni = dateToIso(this.form.controls.fecha.value);
    this.pistaFecha =
      this.data.modo === 'entrega' && fechaIni !== this.hoyIso ? '¿Se le entregó otro día? Cámbiela.' : null;

    // En la entrega, fichas «Hoy» y «Día de salida» (si la salida ya pasó): se entrega al salir y
    // a veces se anota días después. Una devolución o un pago se anotan el día que pasan.
    this.diasRapidos = [{ iso: this.hoyIso, etiqueta: 'Hoy' }];
    if (this.data.modo === 'entrega' && salida < this.hoyIso) {
      this.diasRapidos.push({ iso: salida, etiqueta: `Día de salida (${comoFecha(salida).slice(0, 5)})` });
    }

    const viejo = cts(this.r.viaticos_como_gasto_normal);
    this.avisoViejos =
      this.data.modo === 'entrega' && viejo > 0
        ? `Ojo: este viaje ya tiene ${pesosDeCts(viejo)} anotados como gasto normal «Viáticos». Si es esta misma plata, no la entregue otra vez: quedaría anotada dos veces.`
        : null;

    protegerCambios(this.dialogRef, () => this.form, { ocupado: () => this.guardando() });

    if (this.data.modo !== 'devolucion' && !this.otro) void this.consultarCaja();
  }

  private async consultarCaja(): Promise<void> {
    try {
      const estado = await firstValueFrom(this.caja.estado(null, this.r.vehiculo_id));
      this.cajaCts.set(cts(estado.caja));
    } catch {
      this.cajaCts.set(null);
    }
  }

  private fechaInicial(): Date {
    const iso =
      this.data.modo === 'entrega'
        ? fechaInicialEntrega(this.data.resumen, dateToIso(hoyDate())!)
        : (this.otro?.fecha_sugerida ?? null);
    return (iso && isoToDate(iso)) || hoyDate();
  }

  ponerFecha(iso: string): void {
    this.form.controls.fecha.setValue(isoToDate(iso) ?? hoyDate());
    this.form.controls.fecha.markAsDirty();
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const v = this.form.getRawValue();
      const cuerpo: ViaticoMovimientoPayload = {
        fecha: dateToIso(v.fecha)!,
        valor: Number(v.valor),
        concepto: v.concepto.trim() || null,
      };
      const otro = this.otro;
      const [sale, llega] =
        this.data.modo === 'traer' ? [otro?.viaje_id, this.r.viaje_id] : [this.r.viaje_id, otro?.viaje_id];
      const peticion: Observable<ViaticoMovimiento> =
        this.data.modo === 'devolucion'
          ? this.servicio.devolver(this.r.viaje_id, cuerpo)
          : sale && llega
            ? this.servicio.traspasar(sale, { ...cuerpo, destino_viaje_id: llega })
            : this.servicio.entregar(this.r.viaje_id, cuerpo);
      const guardado = await firstValueFrom(peticion);
      this.dialogRef.close(guardado);
    } catch (err) {
      const respaldo =
        this.data.modo === 'devolucion'
          ? 'No fue posible registrar la devolución'
          : this.data.modo === 'pago'
            ? 'No fue posible registrar el pago'
            : this.otro
              ? 'No fue posible pasar la plata al otro viaje'
              : 'No fue posible registrar la entrega';
      avisarErrorAlGuardar(this.snackbar, err, respaldo);
    } finally {
      this.guardando.set(false);
    }
  }
}
