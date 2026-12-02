import { Component, DestroyRef, OnInit, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import { Pagador } from '../../core/models';
import { claveDeNombre, ETIQUETAS_PAGADOR } from './caja-calculos';
import { CajaTurboService } from './caja.service';

/** El nombre del chofer no puede quedar vacío ni de puros espacios cuando es quien puso la plata. */
export function nombreDeChoferObligatorio(control: AbstractControl): ValidationErrors | null {
  return String(control.value ?? '').trim() ? null : { required: true };
}

let contador = 0;

/**
 * «¿Quién puso la plata?» de un gasto, un mantenimiento o un documento del vehículo.
 *
 *   · Caja de la turbo (lo de siempre): sale de la caja.
 *   · El chofer, de su bolsillo: la turbo le queda debiendo; pide su nombre, porque así se sabe a
 *     quién se le devuelve.
 *   · La quesera: la turbo le queda debiendo a la quesera.
 *
 * Los dos controles (`pagadoPor` y `nombre`) viven en el formulario de quien lo usa: así el
 * formulario sabe si hay cambios sin guardar y si es válido. Este componente solo los pinta y
 * mantiene la regla del nombre (obligatorio únicamente si pagó el chofer).
 *
 * El nombre se sugiere con el conductor del viaje y con los choferes a quienes la turbo ya les
 * debe (se consultan para el vehículo dado). Si esa consulta falla no pasa nada: son solo
 * sugerencias, el nombre se puede escribir igual.
 *
 * Se mete dentro de un `.form-grid` con `display: contents`, para que sus campos sean celdas de
 * la rejilla del formulario como cualquier otro.
 */
@Component({
  selector: 'app-pagador-campos',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `
    <mat-form-field class="full campo-pagador">
      <mat-label>¿Quién puso la plata?</mat-label>
      <mat-select [formControl]="pagadoPor()">
        @for (opcion of opciones; track opcion.valor) {
          <mat-option [value]="opcion.valor">{{ opcion.etiqueta }}</mat-option>
        }
      </mat-select>
      <mat-hint>{{ ayuda() }}</mat-hint>
    </mat-form-field>
    @if (quien() === 'conductor') {
      <mat-form-field class="full campo-nombre-chofer">
        <mat-label>Nombre del chofer</mat-label>
        <input
          matInput
          [formControl]="nombre()"
          maxlength="150"
          autocomplete="off"
          [attr.list]="idLista"
        />
        <datalist [id]="idLista">
          @for (sugerido of sugerencias(); track sugerido) {
            <option [value]="sugerido"></option>
          }
        </datalist>
        <mat-hint>A este chofer se le debe devolver la plata</mat-hint>
      </mat-form-field>
    }
  `,
  styles: `
    :host { display: contents; }
  `,
})
export class PagadorCampos implements OnInit {
  private readonly caja = inject(CajaTurboService);
  private readonly destroyRef = inject(DestroyRef);

  readonly pagadoPor = input.required<FormControl<Pagador>>();
  readonly nombre = input.required<FormControl<string>>();
  /** Vehículo del egreso: de él salen las deudas con choferes que se sugieren. */
  readonly vehiculoId = input<string | null>(null);
  /** Conductor del viaje (gasto de viaje): es el primer nombre que se sugiere. */
  readonly conductorDelViaje = input<string | null>(null);

  readonly opciones = (Object.keys(ETIQUETAS_PAGADOR) as Pagador[]).map((valor) => ({
    valor,
    etiqueta: ETIQUETAS_PAGADOR[valor],
  }));
  readonly idLista = `choferes-con-deuda-${++contador}`;

  /** Lo que vale el selector hoy (el control no es reactivo para las señales). */
  readonly quien = signal<Pagador>('caja');
  private readonly choferesConDeuda = signal<string[]>([]);
  private consulta = 0;

  readonly sugerencias = computed(() => {
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const nombre of [this.conductorDelViaje(), ...this.choferesConDeuda()]) {
      const limpio = (nombre ?? '').split(/\s+/).filter(Boolean).join(' ');
      const clave = claveDeNombre(limpio);
      if (!clave || vistos.has(clave)) continue;
      vistos.add(clave);
      lista.push(limpio);
    }
    return lista;
  });

  readonly ayuda = computed(() => {
    switch (this.quien()) {
      case 'conductor':
        return 'La turbo le queda debiendo este valor al chofer; se le devuelve desde «Caja y deudas».';
      case 'quesera':
        return 'La turbo le queda debiendo este valor a la quesera.';
      default:
        return 'Sale de la caja de la turbo.';
    }
  });

  constructor() {
    effect(() => {
      const vehiculo = this.vehiculoId();
      untracked(() => void this.cargarChoferes(vehiculo));
    });
  }

  ngOnInit(): void {
    const pagador = this.pagadoPor();
    this.aplicar(pagador.value, false);
    pagador.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((valor) => this.aplicar(valor, true));
  }

  /**
   * Deja el nombre obligatorio solo si pagó el chofer; al cambiar de quién pagó, lo reajusta.
   *
   * La obligatoriedad vive en los validadores del control y NO en un atributo `required` del
   * input: ese atributo mete su propio validador mientras el input existe, y al quitarse el
   * input (pagó la caja o la quesera) Angular lo saca del control SIN volver a validar, así que
   * el control se quedaba inválido para siempre y el formulario no dejaba guardar. Con
   * `Validators.required` el campo igual muestra su asterisco.
   */
  private aplicar(valor: Pagador, cambio: boolean): void {
    this.quien.set(valor);
    const nombre = this.nombre();
    if (valor === 'conductor') {
      nombre.addValidators([Validators.required, nombreDeChoferObligatorio]);
      if (cambio && !nombre.value.trim()) nombre.setValue(this.conductorDelViaje() ?? '');
    } else {
      nombre.removeValidators([Validators.required, nombreDeChoferObligatorio]);
      if (cambio) nombre.setValue('');
    }
    nombre.updateValueAndValidity({ emitEvent: false });
  }

  private async cargarChoferes(vehiculo: string | null): Promise<void> {
    const mia = ++this.consulta;
    if (!vehiculo) {
      this.choferesConDeuda.set([]);
      return;
    }
    try {
      const estado = await firstValueFrom(this.caja.estado(null, vehiculo));
      if (mia !== this.consulta) return;
      this.choferesConDeuda.set(
        estado.deudas
          .filter((d) => d.contraparte === 'conductor' && d.nombre)
          .map((d) => d.nombre as string),
      );
    } catch {
      // Son solo sugerencias: sin ellas el nombre se escribe a mano.
      if (mia === this.consulta) this.choferesConDeuda.set([]);
    }
  }
}
