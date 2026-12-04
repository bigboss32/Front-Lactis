import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { Monto } from '../../core/models';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { MoneyPipe } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { ViajesService } from './viajes.service';

export interface AbonoFleteDialogData {
  servicioId: string;
  titulo: string;
  saldo: Monto;
}

/** Registra un abono (pago parcial) a un servicio de flete. */
@Component({
  selector: 'app-abono-flete-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatDatepickerModule, MatButtonModule, MoneyPipe,
    MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ data.titulo }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-abono-flete" (ngSubmit)="guardar()">
        <mat-form-field>
          <mat-label>Fecha</mat-label>
          <!-- [max]: un abono es plata que YA entró; con fecha futura la caja de hoy no lo cuenta y
               la cartera sí lo da por cobrado. -->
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
            <mat-error>La fecha del abono no puede ser futura</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Valor</mat-label>
          <!-- cdkFocusInitial: el foco arranca en el valor, no en la fecha (que se llena con el calendario).
               CON DECIMALES: el saldo de un flete por kilo trae centavos (100,5 kg a $242,76), y en
               pesos enteros el campo y la pista mostraban otra cifra y el último peso no se podía pagar. -->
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
          <mat-hint>Falta por cobrar {{ data.saldo | money: true }}. Si abonó menos, cambie el valor.</mat-hint>
          @if (form.controls.valor.hasError('max')) {
            <mat-error>No puede pasar de lo que falta por cobrar ({{ data.saldo | money: true }})</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Método</mat-label>
          <mat-select formControlName="metodo">
            <mat-option value="efectivo">Efectivo</mat-option>
            <mat-option value="transferencia">Transferencia</mat-option>
            <mat-option value="otro">Otro</mat-option>
          </mat-select>
        </mat-form-field>
        <!-- Sin pista: qué va aquí lo dice el texto de ayuda que aparece al tocar el campo. Los dos
             campos de texto dicen «(opcional)»: si solo uno lo dijera, el otro parecería obligatorio. -->
        <mat-form-field>
          <mat-label>Referencia (opcional)</mat-label>
          <input matInput formControlName="referencia" maxlength="100" placeholder="Nº de la transferencia" />
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>Observaciones (opcional)</mat-label>
          <textarea matInput formControlName="observaciones" rows="2" maxlength="300"></textarea>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Cancelar</button>
      <button
        mat-flat-button
        type="submit"
        form="form-abono-flete"
        [disabled]="form.invalid || guardando()"
      >
        @if (guardando()) {
          <app-spinner-boton /> Registrando abono…
        } @else {
          Registrar abono
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    // Espacio extra entre filas: la pista del valor, el aviso de un valor que pasa de lo que falta por
    // cobrar, o el de una fecha futura, pueden ocupar dos renglones en la media columna y se meterían
    // en el campo de abajo.
    .form-grid { row-gap: 22px; }
  `,
})
export class AbonoFleteFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViajesService);
  private readonly dialogRef = inject(MatDialogRef<AbonoFleteFormDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<AbonoFleteDialogData>(MAT_DIALOG_DATA);
  readonly guardando = signal(false);
  /** Tope del calendario: no se anotan abonos con fecha futura. */
  readonly hoy = hoyDate();

  readonly form = this.fb.group({
    fecha: [hoyDate(), Validators.required],
    valor: [
      Number(this.data.saldo),
      [Validators.required, Validators.min(0.01), Validators.max(Number(this.data.saldo))],
    ],
    metodo: ['efectivo' as 'efectivo' | 'transferencia' | 'otro', Validators.required],
    referencia: [''],
    observaciones: [''],
  });

  constructor() {
    protegerCambios(this.dialogRef, () => this.form);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const actualizado = await firstValueFrom(
        this.servicio.registrarAbono(this.data.servicioId, {
          fecha: dateToIso(valores.fecha)!,
          valor: Number(valores.valor),
          metodo: valores.metodo,
          referencia: valores.referencia.trim() || null,
          observaciones: valores.observaciones || null,
        }),
      );
      this.dialogRef.close(actualizado);
    } catch (err) {
      // Cuando no se sabe si el abono entró (tiempo agotado, 5xx, señal caída
      // con el celular en línea) el aviso dura mucho más y hay que cerrarlo a
      // mano: es el mensaje que evita que el dueño lo registre dos veces.
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible registrar el abono');
    } finally {
      this.guardando.set(false);
    }
  }
}
