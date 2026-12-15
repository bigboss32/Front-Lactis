import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { SugerenciaConductorTransporte, Vehiculo, Viaje } from '../../core/models';
import { dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SelectBuscable } from '../../shared/select-buscable';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { claveDeNombre } from './caja-calculos';
import { avisoConductorSinTelegram } from './nombres-conductor';
import { TelegramService } from './telegram.service';
import { VehiculosService } from './vehiculos.service';
import { pagoConductorSeDebe, tieneViaticosAnotados } from './viaje-cuentas';
import { ViajesService } from './viajes.service';

/** Con viáticos anotados el conductor no se puede borrar (ni dejar solo espacios, que es lo mismo). */
function conductorNoVacio(control: AbstractControl<string>): ValidationErrors | null {
  return (control.value ?? '').trim() ? null : { conViaticos: true };
}

export interface ViajeFormData {
  /** Viaje a editar; si falta, se crea uno nuevo. */
  item?: Viaje;
  /** Vehículo preseleccionado (arranque rápido desde la ficha del vehículo). */
  vehiculoId?: string;
}

/**
 * Crea o edita un viaje. Al crear, cierra devolviendo el viaje guardado para
 * que quien lo abrió navegue directo al detalle a cargar los fletes.
 *
 * Los campos van por parejas que se leen juntas (origen y destino; fecha y odómetro de salida;
 * conductor y su pago). Con un solo vehículo el campo «Vehículo» no se muestra: ver
 * `mostrarVehiculo`.
 */
@Component({
  selector: 'app-viaje-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatButtonModule, MatDatepickerModule, MatAutocompleteModule, MilesInputDirective, SelectBuscable,
    SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ data?.item ? 'Editar viaje' : 'Nuevo viaje' }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-viaje" (ngSubmit)="guardar()">
        @if (mostrarVehiculo()) {
          <app-select-buscable
            class="full"
            formControlName="vehiculo_id"
            [opciones]="opcionesVehiculos()"
            label="Vehículo"
          />
        }
        <!-- Origen y destino en la misma fila (también en el celular, con «mitad»): se leen juntos. -->
        <mat-form-field class="mitad">
          <mat-label>Origen</mat-label>
          <!-- cdkFocusInitial: el foco arranca aquí, no en el vehículo (que suele venir preseleccionado). -->
          <input matInput formControlName="origen" required maxlength="120" cdkFocusInitial />
        </mat-form-field>
        <mat-form-field class="mitad">
          <mat-label>Destino</mat-label>
          <input matInput formControlName="destino" required maxlength="120" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Fecha de salida</mat-label>
          <input matInput [matDatepicker]="pFecha" (click)="pFecha.open()" formControlName="fecha_salida" required />
          <mat-datepicker-toggle matSuffix [for]="pFecha" />
          <mat-datepicker #pFecha />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Odómetro de salida</mat-label>
          <!-- appMiles (km enteros): «130.000» son ciento treinta mil km, como se escribe todo lo demás.
               En un type="number" ese punto era decimal y se guardaban 130 km. -->
          <input matInput type="text" inputmode="numeric" appMiles formControlName="odometro_salida" />
          <span matTextSuffix>km</span>
        </mat-form-field>
        <!-- «dynamic» en las dos: sus pistas ocupan dos renglones y, con el espacio fijo de uno, el
             segundo renglón quedaba montado sobre «Observaciones». -->
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Conductor</mat-label>
          <!-- Autocompleta con los nombres de los viajes y de los vinculados a Telegram (U0): el bot
               encuentra el viaje del conductor por este nombre. Acepta un nombre nuevo y sigue
               siendo opcional. -->
          <input
            matInput
            formControlName="conductor_nombre"
            maxlength="150"
            autocomplete="off"
            [matAutocomplete]="autoConductor"
            [required]="conViaticos"
          />
          <mat-autocomplete #autoConductor="matAutocomplete">
            @for (s of conductoresFiltrados(); track s.nombre) {
              <mat-option [value]="s.nombre">
                {{ s.nombre }}
                @if (s.vinculado) {
                  <span class="nota-opcion"> · tiene Telegram</span>
                }
              </mat-option>
            }
          </mat-autocomplete>
          @if (avisoTelegram(); as aviso) {
            <!-- Reemplaza la pista de siempre (las dos piden escribir el nombre igual) para no sumar
                 un tercer renglón; como mat-hint, el lector de pantalla lo lee con el campo. -->
            <mat-hint class="aviso-telegram">{{ aviso }}</mat-hint>
          } @else {
            <mat-hint>Escríbalo siempre igual: lo que se le debe se junta por el nombre.</mat-hint>
          }
          @if (form.controls.conductor_nombre.hasError('conViaticos')) {
            <!-- La misma regla del servidor (MENSAJE_QUITAR_CONDUCTOR_CON_VIATICOS): cambiarlo por otro sí se puede. -->
            <mat-error>No se puede quitar el conductor: este viaje tiene viáticos anotados a su nombre.</mat-error>
          }
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Pago al conductor</mat-label>
          <input matInput type="text" inputmode="numeric" appMiles formControlName="pago_conductor" />
          <span matTextPrefix>$&nbsp;</span>
          <!-- Evita anotar el pago otra vez como gasto del viaje. Si el vehículo se lo queda debiendo
               (se le paga el mes), no sale de la caja: lo dice, con la misma regla del servidor. -->
          @if (pagoSeLeDebe()) {
            <mat-hint>Se le queda debiendo (se paga en «Caja y deudas») y cuenta como gasto del viaje.</mat-hint>
          } @else {
            <mat-hint>Sale de la caja y cuenta como gasto del viaje.</mat-hint>
          }
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>Observaciones</mat-label>
          <textarea matInput formControlName="observaciones" rows="2" maxlength="500"></textarea>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Cancelar</button>
      <button
        mat-flat-button
        type="submit"
        form="form-viaje"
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
    .nota-opcion { color: var(--mat-sys-on-surface-variant); font-size: 0.85rem; }
    /* Se nota más que la pista de siempre, pero no es rojo: el viaje se puede guardar igual. */
    .aviso-telegram { color: var(--mat-sys-on-surface); font-weight: 500; }
  `,
})
export class ViajeFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViajesService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly telegramService = inject(TelegramService);
  private readonly dialogRef = inject(MatDialogRef<ViajeFormDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<ViajeFormData | null>(MAT_DIALOG_DATA, { optional: true });
  /**
   * El viaje que se edita tiene viáticos anotados (entregas, gastos o devoluciones): el servidor no
   * deja quitarle el conductor (a él se le entregaron), así que el campo no puede quedar vacío.
   */
  readonly conViaticos = tieneViaticosAnotados(this.data?.item);
  readonly vehiculos = signal<Vehiculo[]>([]);
  readonly guardando = signal(false);

  readonly opcionesVehiculos = computed(() =>
    this.vehiculos().map((v) => ({
      id: v.id,
      nombre: v.nombre ? `${v.placa} — ${v.nombre}` : v.placa,
    })),
  );

  readonly form = this.fb.group({
    vehiculo_id: [
      (this.data?.item?.vehiculo_id ?? this.data?.vehiculoId ?? null) as string | null,
      Validators.required,
    ],
    fecha_salida: [
      this.data?.item ? (isoToDate(this.data.item.fecha_salida) ?? hoyDate()) : hoyDate(),
      Validators.required,
    ],
    origen: [this.data?.item?.origen ?? '', [Validators.required, Validators.minLength(2)]],
    destino: [this.data?.item?.destino ?? '', [Validators.required, Validators.minLength(2)]],
    conductor_nombre: [this.data?.item?.conductor_nombre ?? '', this.conViaticos ? [conductorNoVacio] : []],
    pago_conductor: [Number(this.data?.item?.pago_conductor ?? 0), [Validators.min(0)]],
    odometro_salida: [
      (this.data?.item?.odometro_salida !== null && this.data?.item?.odometro_salida !== undefined
        ? Number(this.data.item.odometro_salida)
        : null) as number | null,
      [Validators.min(0)],
    ],
    observaciones: [this.data?.item?.observaciones ?? ''],
  });

  /** Nombres de conductor de los viajes y de los vinculados a Telegram, para autocompletar (U0). */
  readonly conductores = signal<SugerenciaConductorTransporte[]>([]);
  private readonly conductorEscrito = toSignal(this.form.controls.conductor_nombre.valueChanges, {
    initialValue: this.form.controls.conductor_nombre.value,
  });
  /** Los que contienen lo escrito (sin mayúsculas ni espacios de sobra), máximo 20. */
  readonly conductoresFiltrados = computed(() => {
    const texto = claveDeNombre(this.conductorEscrito());
    const todos = this.conductores();
    return (texto ? todos.filter((s) => claveDeNombre(s.nombre).includes(texto)) : todos).slice(0, 20);
  });
  /**
   * «Ojo: ningún conductor vinculado a Telegram se llama así…»: con las mismas reglas de nombres
   * del bot (nombres-conductor.ts). No impide guardar.
   */
  readonly avisoTelegram = computed(() => avisoConductorSinTelegram(this.conductorEscrito(), this.conductores()));

  /** Ya llegó la lista de vehículos (o falló): hasta entonces no se sabe si hay que preguntar. */
  private readonly vehiculosCargados = signal(false);
  private readonly vehiculoElegido = toSignal(this.form.controls.vehiculo_id.valueChanges, {
    initialValue: this.form.controls.vehiculo_id.value,
  });

  /**
   * El vehículo se pregunta solo si hay de dónde escoger. Con uno solo (el caso real: la turbo) y
   * ya elegido, el campo sobra: no se muestra, y el valor sigue en el formulario y viaja igual. Si
   * el viaje que se edita es de otro vehículo (uno inactivo), sí se muestra. Mientras carga la
   * lista tampoco se pinta, para que no aparezca y desaparezca en un parpadeo.
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.vehiculosCargados()) return false;
    const lista = this.vehiculos();
    return !(lista.length === 1 && this.vehiculoElegido() === lista[0].id);
  });

  private readonly fechaSalida = toSignal(this.form.controls.fecha_salida.valueChanges, {
    initialValue: this.form.controls.fecha_salida.value,
  });

  /** ¿El pago de este viaje se le queda debiendo al conductor? (vehículo elegido + fecha de salida) */
  readonly pagoSeLeDebe = computed(() => {
    const vehiculo = this.vehiculos().find((v) => v.id === this.vehiculoElegido());
    const fecha = this.fechaSalida();
    return pagoConductorSeDebe(vehiculo?.pago_conductor_se_debe_desde, fecha ? dateToIso(fecha) : null);
  });

  constructor() {
    // Al cambiar de vehículo (creando) se sugiere su odómetro actual, salvo que
    // el usuario ya haya digitado uno a mano.
    this.form.controls.vehiculo_id.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((id) => this.sugerirOdometro(id));

    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => {
        this.vehiculos.set(pagina.items);
        const actual = this.form.controls.vehiculo_id.value;
        if (actual) {
          // Repinta el select buscable, que al construirse aún no tenía opciones.
          this.form.controls.vehiculo_id.setValue(actual, { emitEvent: false });
          if (!this.data?.item) this.sugerirOdometro(actual);
        } else if (!this.data?.item && pagina.items.length === 1) {
          // Con un solo vehículo (el caso real: la turbo) se preselecciona.
          this.form.controls.vehiculo_id.setValue(pagina.items[0].id);
        }
        this.vehiculosCargados.set(true);
      },
      // Sin la lista el campo se muestra igual (vacío), como antes: no se esconde lo que falta.
      () => this.vehiculosCargados.set(true),
    );

    // Sin sugerencias se escribe a mano, como antes: no vale la pena un error (un servidor de antes
    // no tiene la ruta, y sin la lista tampoco se avisa nada del Telegram).
    firstValueFrom(this.telegramService.sugerenciasConductores()).then(
      (r) => this.conductores.set(r.conductores ?? []),
      () => undefined,
    );

    protegerCambios(this.dialogRef, () => this.form);
  }

  private sugerirOdometro(vehiculoId: string | null): void {
    if (this.data?.item) return; // editando no se pisa lo registrado
    const control = this.form.controls.odometro_salida;
    if (control.dirty) return;
    const vehiculo = this.vehiculos().find((v) => v.id === vehiculoId);
    if (vehiculo) {
      control.setValue(Number(vehiculo.odometro_actual), { emitEvent: false });
    }
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const payload = {
        vehiculo_id: valores.vehiculo_id!,
        fecha_salida: dateToIso(valores.fecha_salida)!,
        origen: valores.origen.trim(),
        destino: valores.destino.trim(),
        conductor_nombre: valores.conductor_nombre.trim() || null,
        pago_conductor: Number(valores.pago_conductor || 0),
        odometro_salida: valores.odometro_salida === null ? null : Number(valores.odometro_salida),
        observaciones: valores.observaciones || null,
      };
      const guardado = this.data?.item
        ? await firstValueFrom(this.servicio.update(this.data.item.id, payload))
        : await firstValueFrom(this.servicio.create(payload));
      // Devuelve el viaje guardado: el listado navega al detalle con su id.
      this.dialogRef.close(guardado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el viaje');
    } finally {
      this.guardando.set(false);
    }
  }
}
