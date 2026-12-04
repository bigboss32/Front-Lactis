import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { ViajeDetalle } from '../../core/models';
import { dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { CantidadPipe } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { pesosCts, viaticosDelViaje } from './viaje-cuentas';
import { ViajesService } from './viajes.service';

/**
 * La nota de viáticos al finalizar, desde los campos del viaje (null = no hay nada que decir). No
 * bloquea: los viáticos se siguen anotando con el viaje finalizado. Lo que el conductor tiene o
 * puso es «según lo anotado».
 */
export function notaViaticosAlFinalizar(viaje: ViajeDetalle): string | null {
  const r = viaticosDelViaje(viaje);
  if (!r || !r.hay) return null;
  const quien = viaje.conductor_nombre?.trim() || 'el conductor';
  if (r.porDevolverCts > 0) {
    const p = pesosCts(r.porDevolverCts);
    if (r.gastadoCts === 0) {
      return (
        `Todavía no se ha anotado ningún gasto de los viáticos: según lo anotado, ${quien} tiene ` +
        `${p} sin gastar. Puede finalizar igual y anotar después, en «Viáticos del viaje», en qué ` +
        'los gastó o la devolución.'
      );
    }
    return (
      `Según lo anotado, ${quien} tiene ${p} de viáticos sin gastar. Si gastó más, anote en qué; si ` +
      'los devolvió, anote la devolución. Las dos cosas se pueden hacer también después de ' +
      'finalizar, en «Viáticos del viaje».'
    );
  }
  if (r.puestoDeMasCts > 0) {
    return (
      `Según lo anotado, ${quien} puso ${pesosCts(r.puestoDeMasCts)} de su bolsillo en viáticos: la ` +
      'turbo se los debe. Puede finalizar igual y pagárselos después, en «Viáticos del viaje».'
    );
  }
  return null;
}

/**
 * Finaliza el viaje capturando la fecha de regreso y el odómetro de llegada.
 * Con el odómetro el backend actualiza el del vehículo y el resumen puede
 * calcular los kilómetros. La fecha es obligatoria (arranca en hoy); el
 * odómetro es opcional. Cierra devolviendo el detalle actualizado del viaje.
 *
 * Lo que pasa al finalizar (qué se bloquea, que se puede reabrir) va a la vista debajo de los
 * campos, y si el viaje no tiene pago al conductor anotado se avisa (sin impedir finalizar). Lo
 * mismo con los viáticos: lo que el conductor tiene sin gastar o puso de más (notaViaticosAlFinalizar).
 */
@Component({
  selector: 'app-viaje-finalizar',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatDatepickerModule, MatButtonModule, SpinnerBoton, MilesInputDirective, CantidadPipe,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>Finalizar viaje Nº {{ data.viaje.numero }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-finalizar" (ngSubmit)="finalizar()">
        <mat-form-field>
          <mat-label>Fecha de regreso</mat-label>
          <!-- Obligatoria: sin ella el servidor ponía la fecha de su reloj, que de noche ya es mañana. -->
          <input
            matInput
            [matDatepicker]="pFecha"
            (click)="pFecha.open()"
            formControlName="fecha_regreso"
            required
          />
          <mat-datepicker-toggle matSuffix [for]="pFecha" />
          <mat-datepicker #pFecha />
          @if (form.controls.fecha_regreso.hasError('required')) {
            <mat-error>Indique la fecha de regreso</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Odómetro de regreso</mat-label>
          <!-- appMiles (km enteros): «130.000» son ciento treinta mil km, no 130. -->
          <input
            matInput
            type="text"
            inputmode="numeric"
            appMiles
            formControlName="odometro_regreso"
            cdkFocusInitial
          />
          <span matTextSuffix>km</span>
          @if (data.viaje.odometro_salida !== null) {
            <mat-hint>Salió con {{ data.viaje.odometro_salida | cantidad: 'km' : 2 }}</mat-hint>
          }
        </mat-form-field>
      </form>
      <p class="aviso-finalizar">
        Después de finalizar, los fletes y los gastos quedan bloqueados; para corregirlos hay que
        reabrir el viaje. Los abonos y los viáticos se pueden seguir anotando.
      </p>
      @if (sinPagoConductor) {
        <p class="aviso-finalizar">
          Este viaje no tiene pago al conductor anotado. Si se le pagó, cancele y anótelo con «Editar».
        </p>
      }
      @if (notaViaticos) {
        <p class="aviso-finalizar nota-viaticos">{{ notaViaticos }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Cancelar</button>
      <button
        mat-flat-button
        type="submit"
        form="form-finalizar"
        [disabled]="form.invalid || guardando()"
      >
        @if (guardando()) {
          <app-spinner-boton /> Finalizando…
        } @else {
          Finalizar viaje
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .aviso-finalizar {
      margin: 8px 0 0;
      font-size: 0.88rem;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ViajeFinalizarDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViajesService);
  private readonly dialogRef = inject(MatDialogRef<ViajeFinalizarDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<{ viaje: ViajeDetalle }>(MAT_DIALOG_DATA);
  readonly guardando = signal(false);
  /** Aviso, no bloqueo: un viaje puede no llevar pago al conductor, pero conviene notarlo antes de cerrar. */
  readonly sinPagoConductor = Number(this.data.viaje.pago_conductor ?? 0) <= 0;
  /** Lo que queda de los viáticos (sin gastar o puesto de más), desde los campos del viaje. */
  readonly notaViaticos = notaViaticosAlFinalizar(this.data.viaje);

  readonly form = this.fb.group({
    // Obligatoria: si se borra, el botón no deja finalizar (antes se mandaba null y el servidor
    // ponía la fecha de su reloj, que entre las 7 y las 12 de la noche ya es la de mañana).
    fecha_regreso: [isoToDate(this.data.viaje.fecha_regreso) ?? hoyDate(), Validators.required],
    odometro_regreso: [
      (this.data.viaje.odometro_regreso !== null
        ? Number(this.data.viaje.odometro_regreso)
        : null) as number | null,
      [Validators.min(0)],
    ],
  });

  constructor() {
    protegerCambios(this.dialogRef, () => this.form);
  }

  async finalizar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const actualizado = await firstValueFrom(
        this.servicio.finalizar(this.data.viaje.id, {
          fecha_regreso: dateToIso(valores.fecha_regreso),
          odometro_regreso:
            valores.odometro_regreso === null ? null : Number(valores.odometro_regreso),
        }),
      );
      this.dialogRef.close(actualizado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible finalizar el viaje');
    } finally {
      this.guardando.set(false);
    }
  }
}
