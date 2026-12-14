import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { AdelantoConductorPayload, Viaje } from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { pagoDelConductor } from './adelantos-conductor';
import { CajaTurboService } from './caja.service';
import { cts, pesosCts } from './viaje-cuentas';
import { ViajesService } from './viajes.service';

export interface AdelantoConductorData {
  viaje: Pick<
    Viaje,
    'id' | 'vehiculo_id' | 'conductor_nombre' | 'pago_conductor' | 'adelantado_conductor' | 'pago_conductor_restante'
  >;
}

/**
 * «Adelanto a Yojan»: una parte de su pago del viaje que se le da antes. Sale de la caja el día del
 * adelanto; el resto del pago, el día de salida. El tope es lo que falta del pago (la misma
 * pregunta del servidor); la fecha no puede ser futura. Si el servidor rechaza, su mensaje se
 * muestra tal cual. Cierra con el adelanto guardado.
 */
@Component({
  selector: 'app-adelanto-conductor',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatDatepickerModule,
    MatButtonModule, MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>Adelanto a {{ conductor }}</h2>
    <mat-dialog-content>
      @for (t of textos; track $index) {
        <p class="texto-fijo">{{ t }}</p>
      }
      @if (textoCaja(); as tc) {
        <p class="texto-fijo texto-caja">{{ tc }}</p>
      }
      <form [formGroup]="form" class="form-grid" id="form-adelanto-conductor" (ngSubmit)="guardar()">
        <mat-form-field class="mitad">
          <mat-label>Valor del adelanto</mat-label>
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
            <mat-error>No puede ser más de lo que falta del pago ({{ faltaTexto }})</mat-error>
          } @else if (form.controls.valor.invalid) {
            <mat-error>Escriba cuánto se le adelantó</mat-error>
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
          } @else {
            <mat-hint>¿Se le dio otro día? Cámbiela.</mat-hint>
          }
        </mat-form-field>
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
      <button mat-flat-button type="submit" form="form-adelanto-conductor" [disabled]="form.invalid || guardando()">
        @if (guardando()) {
          <app-spinner-boton /> Registrando…
        } @else {
          Registrar adelanto
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .texto-fijo { margin: 0 0 8px; font-size: 0.92rem; line-height: 1.45; }
    .texto-caja { color: var(--mat-sys-on-surface-variant); }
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
    .vista-previa { margin: 12px 0 0; font-size: 0.88rem; color: var(--mat-sys-on-surface-variant); }
  `,
})
export class AdelantoConductorDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly viajes = inject(ViajesService);
  private readonly caja = inject(CajaTurboService);
  private readonly dialogRef = inject(MatDialogRef<AdelantoConductorDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<AdelantoConductorData>(MAT_DIALOG_DATA);
  readonly guardando = signal(false);
  /** Tope del calendario: plata que ya se movió. */
  readonly hoy = hoyDate();

  private readonly pago = pagoDelConductor(this.data.viaje);
  readonly conductor = this.data.viaje.conductor_nombre?.trim() || 'el conductor';
  readonly faltaTexto = pesosCts(this.pago.restanteCts);
  readonly textos: string[];

  readonly form = this.fb.group({
    valor: [
      null as number | null,
      [Validators.required, Validators.min(0.01), Validators.max(this.pago.restanteCts / 100)],
    ],
    fecha: [hoyDate(), Validators.required],
    concepto: [''],
  });

  private readonly valor = toSignal(this.form.controls.valor.valueChanges, { initialValue: this.form.controls.valor.value });

  /** Cómo queda el pago con lo que se está escribiendo. */
  readonly vistaPrevia = computed(() => {
    const valor = Number(this.valor());
    if (!Number.isFinite(valor) || valor <= 0) return null;
    const v = Math.round(valor * 100);
    if (v > this.pago.restanteCts) return null; // el error del campo ya lo dice
    const falta = this.pago.restanteCts - v;
    const adelantado = this.pago.adelantadoCts + v;
    return falta === 0
      ? `Después: se le habrá adelantado todo el pago (${pesosCts(adelantado)}).`
      : `Después: adelantado ${pesosCts(adelantado)} · falta ${pesosCts(falta)}.`;
  });

  /** Lo que hay HOY en la caja de la turbo, en centavos; null mientras se consulta o si falla. */
  readonly cajaCts = signal<number | null>(null);

  readonly textoCaja = computed(() => {
    const c = this.cajaCts();
    if (c === null) return null;
    return c >= 0
      ? `Según lo anotado, hoy hay ${pesosCts(c)} en la caja de la turbo.`
      : `Según lo anotado, la caja de la turbo hoy no tiene plata: le faltan ${pesosCts(-c)}.`;
  });

  /** Si la plata no alcanza: casi siempre la puso la quesera, y eso es un préstamo que se anota primero. */
  readonly avisoCaja = computed(() => {
    const c = this.cajaCts();
    const valor = Number(this.valor());
    if (c === null || !Number.isFinite(valor) || valor <= 0) return null;
    const faltan = Math.round(valor * 100) - c;
    if (faltan <= 0) return null;
    return `Con este adelanto a la caja de la turbo le faltarían ${pesosCts(faltan)}. Si la plata la puso la quesera, anote primero el préstamo en «Caja y deudas».`;
  });

  constructor() {
    const c = this.conductor;
    const p = this.pago;
    this.textos = [
      p.adelantadoCts > 0
        ? `El pago de ${c} en este viaje es ${pesosCts(p.pagoCts)}. Ya se le adelantaron ${pesosCts(p.adelantadoCts)}: falta ${pesosCts(p.restanteCts)}.`
        : `El pago de ${c} en este viaje es ${pesosCts(p.pagoCts)}.`,
      'El adelanto sale de la caja de la turbo el día que se le da; el resto del pago, el día de salida. La utilidad del viaje no cambia.',
    ];
    protegerCambios(this.dialogRef, () => this.form, { ocupado: () => this.guardando() });
    void this.consultarCaja();
  }

  private async consultarCaja(): Promise<void> {
    try {
      const estado = await firstValueFrom(this.caja.estado(null, this.data.viaje.vehiculo_id));
      this.cajaCts.set(cts(estado.caja));
    } catch {
      this.cajaCts.set(null);
    }
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const v = this.form.getRawValue();
      const cuerpo: AdelantoConductorPayload = {
        fecha: dateToIso(v.fecha)!,
        valor: Number(v.valor),
        concepto: v.concepto.trim() || null,
      };
      const guardado = await firstValueFrom(this.viajes.adelantarAlConductor(this.data.viaje.id, cuerpo));
      this.dialogRef.close(guardado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible registrar el adelanto');
    } finally {
      this.guardando.set(false);
    }
  }
}
