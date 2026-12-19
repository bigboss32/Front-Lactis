import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { Vehiculo } from '../../core/models';
import { dateToIso, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { VehiculoPayload, VehiculosService } from './vehiculos.service';

/**
 * Crea o edita un vehículo. Arriba lo que se usa todos los días (placa y nombre, la tarifa de la
 * que salen los fletes y el odómetro); debajo los datos de la ficha (marca, línea, año, capacidad).
 *
 * Sin pistas a la vista: la de la capacidad solo aparece si se escribe un cero (es la única que
 * evita un error), y para qué sirven la tarifa y el odómetro va plegado al final. Antes cada campo
 * llevaba su renglón y varios se partían en dos y se montaban sobre el campo de abajo.
 */
@Component({
  selector: 'app-vehiculo-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatButtonModule, MatSelectModule, MatDatepickerModule, MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ data?.item ? 'Editar vehículo' : 'Nuevo vehículo' }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-vehiculo" (ngSubmit)="guardar()">
        <mat-form-field>
          <mat-label>Placa</mat-label>
          <input matInput formControlName="placa" required maxlength="10" cdkFocusInitial />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Nombre</mat-label>
          <!-- El alias con que lo conocen: el ejemplo va dentro del campo, no como un renglón más. -->
          <input matInput formControlName="nombre" maxlength="80" placeholder="Ej.: la turbo" />
        </mat-form-field>
        <!-- CON DECIMALES: es una TARIFA por kilo, la misma naturaleza que la del
             transportador de leche ($242,76 el litro), y de ella salen todos los
             fletes del vehículo. -->
        <mat-form-field>
          <mat-label>Tarifa por kilo</mat-label>
          <input matInput type="text" inputmode="decimal" appMiles [decimales]="2"
                 formControlName="tarifa_kilo" />
          <span matTextPrefix>$&nbsp;</span>
          <span matTextSuffix>/kg</span>
        </mat-form-field>
        <!-- appMiles y km ENTEROS: "130.000" son ciento treinta mil km, como en la plata. Con un
             campo numérico del navegador ese punto se leía como decimal y quedaban 130 km. -->
        <mat-form-field>
          <mat-label>Odómetro actual</mat-label>
          <input matInput type="text" inputmode="numeric" appMiles formControlName="odometro_actual" />
          <span matTextSuffix>km</span>
        </mat-form-field>
        <mat-form-field class="mitad">
          <mat-label>Marca</mat-label>
          <input matInput formControlName="marca" maxlength="60" />
        </mat-form-field>
        <mat-form-field class="mitad">
          <mat-label>Línea</mat-label>
          <input matInput formControlName="linea" maxlength="60" />
        </mat-form-field>
        <mat-form-field class="mitad">
          <mat-label>Año</mat-label>
          <input matInput type="number" min="1950" max="2100" step="1" formControlName="anio" />
        </mat-form-field>
        <!-- «dynamic»: el aviso solo ocupa sitio cuando aparece, y si se parte en dos renglones el
             campo le hace sitio en vez de montarlo sobre las observaciones. -->
        <mat-form-field class="mitad" subscriptSizing="dynamic">
          <mat-label>Capacidad</mat-label>
          <!-- min="0" es solo para las flechas del navegador (con 0,01 subirían a 10,01, 20,01…);
               el cero lo rechaza el validador del formulario, igual que el backend. -->
          <input matInput type="number" min="0" step="10" formControlName="capacidad_kg" />
          <span matTextSuffix>kg</span>
          <mat-error>Mayor que cero, o vacía si no se sabe</mat-error>
        </mat-form-field>
        <!-- Cómo se le paga al conductor: por viaje (sale de la caja el día de salida) o se le queda
             debiendo desde una fecha (p. ej., se le paga el mes completo de una vez). -->
        <mat-form-field [class.full]="pagoActual() !== 'se_debe'">
          <mat-label>Pago del conductor</mat-label>
          <mat-select formControlName="pago_conductor">
            <mat-option value="al_salir">Por viaje, sale de la caja</mat-option>
            <mat-option value="se_debe">Se le queda debiendo</mat-option>
          </mat-select>
        </mat-form-field>
        @if (pagoActual() === 'se_debe') {
          <mat-form-field>
            <mat-label>Se le debe desde</mat-label>
            <input matInput [matDatepicker]="pDesde" (click)="pDesde.open()" formControlName="se_debe_desde" required />
            <mat-datepicker-toggle matSuffix [for]="pDesde" />
            <mat-datepicker #pDesde />
          </mat-form-field>
        }
        <!-- La cuota mensual de la turbo (la del crédito): cuánto y cuándo vence la próxima. Desde esa
             fecha, cada mes, «Mantenimiento» avisa la cuota que falta por pagar. -->
        <mat-form-field [class.full]="cuotaActual() !== 'mensual'">
          <mat-label>Cuota de la turbo</mat-label>
          <mat-select formControlName="cuota">
            <mat-option value="no">No tiene</mat-option>
            <mat-option value="mensual">Se paga cada mes</mat-option>
          </mat-select>
        </mat-form-field>
        @if (cuotaActual() === 'mensual') {
          <mat-form-field>
            <mat-label>Valor de la cuota</mat-label>
            <input matInput type="text" inputmode="numeric" appMiles formControlName="cuota_valor" required />
            <span matTextPrefix>$&nbsp;</span>
            <mat-error>Mayor que cero</mat-error>
          </mat-form-field>
          <mat-form-field class="full" subscriptSizing="dynamic">
            <mat-label>Vence la próxima cuota el</mat-label>
            <input matInput [matDatepicker]="pCuota" (click)="pCuota.open()" formControlName="cuota_desde" required />
            <mat-datepicker-toggle matSuffix [for]="pCuota" />
            <mat-datepicker #pCuota />
            <mat-hint>Ese día de cada mes vence la cuota</mat-hint>
          </mat-form-field>
        }
        <mat-form-field class="full">
          <mat-label>Observaciones</mat-label>
          <textarea matInput formControlName="observaciones" rows="2" maxlength="500"></textarea>
        </mat-form-field>
      </form>
      <details class="explicacion">
        <summary>¿Para qué sirven la tarifa, el odómetro, la cuota y el pago del conductor?</summary>
        <p>
          La tarifa por kilo se sugiere en los fletes, para lo que se cobra por kilo; en cada flete se
          puede cambiar. Admite centavos con coma (1.200,50).
        </p>
        <p>
          El odómetro se actualiza solo con el de regreso de los viajes y el de los gastos y
          mantenimientos, cuando es mayor que el actual. Aquí se corrige a mano.
        </p>
        <p>
          Cuota de la turbo: la que se paga cada mes. Desde la fecha de la próxima cuota, cinco días antes de cada
          vencimiento sale el aviso en «Mantenimiento» hasta que se anote el pago con «Pagar cuota» (queda como un
          gasto general «Cuota de la turbo»).
        </p>
        <p>
          Pago del conductor: «por viaje» sale de la caja el día que sale el viaje. «Se le queda debiendo» (por
          ejemplo, se le paga el mes completo de una vez): el pago de cada viaje que salga desde esa fecha queda en
          «Caja y deudas» como lo que la turbo le debe, y la caja baja el día que se le paga con «Pagar deuda». La
          utilidad de los viajes es la misma.
        </p>
      </details>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Cancelar</button>
      <button
        mat-flat-button
        type="submit"
        form="form-vehiculo"
        [disabled]="form.invalid || guardando()"
      >
        @if (guardando()) {
          <app-spinner-boton /> Guardando…
        } @else {
          Guardar
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    // Cada campo con su alto natural, arriba de su celda. La capacidad no reserva renglón para su
    // aviso («dynamic»): sin esto la rejilla la estiraba al alto del año y su caja salía más alta.
    .form-grid { align-items: start; }
  `,
})
export class VehiculoFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(VehiculosService);
  private readonly dialogRef = inject(MatDialogRef<VehiculoFormDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<{ item?: Vehiculo } | null>(MAT_DIALOG_DATA, { optional: true });
  readonly guardando = signal(false);

  readonly form = this.fb.group({
    placa: [this.data?.item?.placa ?? '', [Validators.required, Validators.minLength(3)]],
    nombre: [this.data?.item?.nombre ?? '', [Validators.maxLength(80)]],
    marca: [this.data?.item?.marca ?? ''],
    linea: [this.data?.item?.linea ?? ''],
    anio: [(this.data?.item?.anio ?? null) as number | null, [Validators.min(1950)]],
    capacidad_kg: [
      (this.data?.item?.capacidad_kg !== null && this.data?.item?.capacidad_kg !== undefined
        ? Number(this.data.item.capacidad_kg)
        : null) as number | null,
      // El backend exige capacidad mayor que cero (o ninguna): un 0 siempre lo rechazaría.
      [Validators.min(0.01)],
    ],
    tarifa_kilo: [Number(this.data?.item?.tarifa_kilo ?? 0), [Validators.min(0)]],
    // Obligatorio: vaciarlo no puede mandar un 0 callado que deje el odómetro en cero.
    odometro_actual: [
      Number(this.data?.item?.odometro_actual ?? 0) as number | null,
      [Validators.required, Validators.min(0)],
    ],
    observaciones: [this.data?.item?.observaciones ?? '', [Validators.maxLength(500)]],
    pago_conductor: [this.data?.item?.pago_conductor_se_debe_desde ? 'se_debe' : 'al_salir'],
    se_debe_desde: [isoToDate(this.data?.item?.pago_conductor_se_debe_desde ?? null) as Date | null],
    cuota: [this.data?.item?.cuota_desde ? 'mensual' : 'no'],
    cuota_valor: [
      (this.data?.item?.cuota_valor != null ? Number(this.data.item.cuota_valor) : null) as number | null,
    ],
    cuota_desde: [isoToDate(this.data?.item?.cuota_desde ?? null) as Date | null],
  });

  readonly cuotaActual = toSignal(this.form.controls.cuota.valueChanges, {
    initialValue: this.form.controls.cuota.value,
  });

  readonly pagoActual = toSignal(this.form.controls.pago_conductor.valueChanges, {
    initialValue: this.form.controls.pago_conductor.value,
  });

  constructor() {
    // La fecha solo hace falta (y solo se valida) si el pago se le queda debiendo
    this.form.controls.pago_conductor.valueChanges.subscribe((modo) => {
      const fecha = this.form.controls.se_debe_desde;
      fecha.setValidators(modo === 'se_debe' ? [Validators.required] : []);
      fecha.updateValueAndValidity();
    });
    if (this.form.controls.pago_conductor.value === 'se_debe') {
      this.form.controls.se_debe_desde.setValidators([Validators.required]);
    }
    // Con cuota, el valor (mayor que cero, como pide el servidor) y la fecha son obligatorios
    const validarCuota = (modo: string): void => {
      const conCuota = modo === 'mensual';
      const { cuota_valor, cuota_desde } = this.form.controls;
      cuota_valor.setValidators(conCuota ? [Validators.required, Validators.min(1)] : []);
      cuota_desde.setValidators(conCuota ? [Validators.required] : []);
      cuota_valor.updateValueAndValidity();
      cuota_desde.updateValueAndValidity();
    };
    this.form.controls.cuota.valueChanges.subscribe(validarCuota);
    validarCuota(this.form.controls.cuota.value);
    protegerCambios(this.dialogRef, () => this.form);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const payload: VehiculoPayload = {
        // El backend normaliza (mayúsculas, sin espacios) y valida el único por empresa.
        placa: valores.placa.trim(),
        nombre: valores.nombre.trim() || null,
        marca: valores.marca.trim() || null,
        linea: valores.linea.trim() || null,
        anio: valores.anio === null ? null : Number(valores.anio),
        capacidad_kg: valores.capacidad_kg === null ? null : Number(valores.capacidad_kg),
        tarifa_kilo: Number(valores.tarifa_kilo || 0),
        observaciones: valores.observaciones || null,
      };
      // Al editar, el odómetro solo se manda si se corrigió AQUÍ: lo suben solos los viajes que se
      // finalizan (y los gastos con odómetro), y mandar el de la lista ya cargada lo devolvería a
      // un valor viejo si mientras tanto se finalizó un viaje en otro equipo.
      if (!this.data?.item || this.form.controls.odometro_actual.dirty) {
        payload.odometro_actual = Number(valores.odometro_actual ?? 0);
      }
      // Igual con el pago del conductor: solo si se tocó aquí (o al crear, si se puso)
      const desde = valores.pago_conductor === 'se_debe' ? dateToIso(valores.se_debe_desde) : null;
      const tocoPago =
        this.form.controls.pago_conductor.dirty || this.form.controls.se_debe_desde.dirty;
      if (this.data?.item ? tocoPago : desde !== null) {
        payload.pago_conductor_se_debe_desde = desde;
      }
      // La cuota, igual: solo si se tocó aquí (o al crear, si se puso). «No tiene» la quita.
      const conCuota = valores.cuota === 'mensual';
      const { cuota, cuota_valor, cuota_desde } = this.form.controls;
      const tocoCuota = cuota.dirty || cuota_valor.dirty || cuota_desde.dirty;
      if (this.data?.item ? tocoCuota : conCuota) {
        payload.cuota_desde = conCuota ? dateToIso(valores.cuota_desde) : null;
        payload.cuota_valor = conCuota ? Number(valores.cuota_valor) : null;
      }
      if (this.data?.item) {
        await firstValueFrom(this.servicio.update(this.data.item.id, payload));
      } else {
        await firstValueFrom(this.servicio.create(payload));
      }
      this.dialogRef.close(true);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el vehículo');
    } finally {
      this.guardando.set(false);
    }
  }
}
