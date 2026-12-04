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
import { claveDeNombre, ETIQUETAS_PAGADOR, pagadorLlevaNombre } from './caja-calculos';
import { CajaTurboService } from './caja.service';

/**
 * El nombre no puede quedar vacío ni de puros espacios cuando hace falta: el del chofer que puso la
 * plata, o el de a quién se le quedó debiendo lo fiado.
 */
export function nombreDeChoferObligatorio(control: AbstractControl): ValidationErrors | null {
  return String(control.value ?? '').trim() ? null : { required: true };
}

/**
 * Lo que dice el servidor si falta a quién se le quedó debiendo (la MISMA pregunta que su guardia):
 * la pantalla lo muestra bajo el campo antes de que se intente guardar.
 */
export const MENSAJE_FALTA_PROVEEDOR =
  'Escriba a quién se le quedó debiendo (la bomba, el taller…): así se sabe a quién se le debe';

let contador = 0;

/**
 * «¿Quién puso la plata?» de un gasto, un mantenimiento o un documento del vehículo.
 *
 *   · Caja de la turbo (lo de siempre): sale de la caja.
 *   · El conductor, de su bolsillo: la turbo le queda debiendo; pide su nombre, porque así se sabe a
 *     quién se le devuelve.
 *   · La quesera: la turbo le queda debiendo a la quesera.
 *   · Fiado: la turbo quedó debiendo: nadie lo pagó todavía (la bomba, el taller…); no sale de la caja y
 *     la turbo le queda debiendo a ese proveedor. Pide a quién, porque así se sabe a quién pagarle.
 *
 * Los dos controles (`pagadoPor` y `nombre`) viven en el formulario de quien lo usa: así el
 * formulario sabe si hay cambios sin guardar y si es válido. Este componente solo los pinta y
 * mantiene la regla del nombre (obligatorio únicamente si pagó el chofer o si quedó fiado).
 *
 * El nombre del chofer se sugiere con el conductor del viaje y con los choferes a quienes la turbo
 * ya les debe; el de lo fiado, con los proveedores que ya le han fiado (todos se consultan para el
 * vehículo dado). Lo fiado NUNCA se llena con el conductor del viaje: el chofer no es la bomba. Si
 * esa consulta falla no pasa nada: son solo sugerencias, el nombre se puede escribir igual.
 *
 * Se mete dentro de un `.form-grid` con `display: contents`, para que sus campos sean celdas de
 * la rejilla del formulario como cualquier otro.
 *
 * Una sola pista, bajo el selector, y de un renglón: dice qué pasa con la plata según la opción.
 * Los campos del nombre no repiten esa cuenta (antes «A este chofer se le debe devolver la plata»
 * decía lo mismo dos veces); el ejemplo de lo fiado va como texto de ejemplo dentro del campo.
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
        <mat-label>Nombre del conductor</mat-label>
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
      </mat-form-field>
    } @else if (quien() === 'proveedor') {
      <mat-form-field class="full campo-nombre-proveedor">
        <mat-label>¿A quién se le quedó debiendo?</mat-label>
        <input
          matInput
          [formControl]="nombre()"
          maxlength="150"
          autocomplete="off"
          placeholder="Ej.: Bomba Texaco, Taller Don José"
          [attr.list]="idListaProveedores"
        />
        <datalist [id]="idListaProveedores">
          @for (sugerido of sugerenciasProveedor(); track sugerido) {
            <option [value]="sugerido"></option>
          }
        </datalist>
        <mat-error>{{ mensajeFaltaProveedor }}</mat-error>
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
  /** Vehículo del egreso: de él salen las deudas con choferes y con proveedores que se sugieren. */
  readonly vehiculoId = input<string | null>(null);
  /** Conductor del viaje (gasto de viaje): es el primer nombre que se sugiere. */
  readonly conductorDelViaje = input<string | null>(null);
  /**
   * Primer nombre que se sugiere si quedó fiado (el taller de un mantenimiento). Solo se sugiere:
   * nunca se escribe solo en el campo.
   */
  readonly proveedorSugerido = input<string | null>(null);

  readonly opciones = (Object.keys(ETIQUETAS_PAGADOR) as Pagador[]).map((valor) => ({
    valor,
    etiqueta: ETIQUETAS_PAGADOR[valor],
  }));
  readonly idLista = `choferes-con-deuda-${++contador}`;
  readonly idListaProveedores = `proveedores-con-deuda-${contador}`;
  readonly mensajeFaltaProveedor = MENSAJE_FALTA_PROVEEDOR;

  /** Lo que vale el selector hoy (el control no es reactivo para las señales). */
  readonly quien = signal<Pagador>('caja');
  private readonly choferesConDeuda = signal<string[]>([]);
  private readonly proveedoresConocidos = signal<string[]>([]);
  private consulta = 0;

  readonly sugerencias = computed(() =>
    sinRepetir([this.conductorDelViaje(), ...this.choferesConDeuda()]),
  );

  /** A quién se le ha fiado antes en este vehículo: así se escribe igual y queda en la misma deuda. */
  readonly sugerenciasProveedor = computed(() =>
    sinRepetir([this.proveedorSugerido(), ...this.proveedoresConocidos()]),
  );

  /**
   * Qué pasa con la plata según quién la puso, en un renglón (≤ 70 letras: cabe bajo el selector en
   * el PC). Dónde se devuelve o se paga no se repite aquí: es «Pagar deuda», en «Caja y deudas».
   */
  readonly ayuda = computed(() => {
    switch (this.quien()) {
      case 'conductor':
        return 'La turbo le queda debiendo este valor al conductor.';
      case 'quesera':
        return 'La turbo le queda debiendo este valor a la quesera.';
      case 'proveedor':
        return 'No sale de la caja: la turbo le queda debiendo a quien se lo fió.';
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
   * Deja el nombre obligatorio solo si pagó el chofer o si quedó fiado; al cambiar de quién pagó,
   * lo reajusta. El nombre de uno no sirve para el otro (el chofer no es la bomba), así que al
   * pasar de uno a otro se empieza de nuevo: el chofer arranca con el conductor del viaje y lo
   * fiado, vacío.
   *
   * La obligatoriedad vive en los validadores del control y NO en un atributo `required` del
   * input: ese atributo mete su propio validador mientras el input existe, y al quitarse el
   * input (pagó la caja o la quesera) Angular lo saca del control SIN volver a validar, así que
   * el control se quedaba inválido para siempre y el formulario no dejaba guardar. Con
   * `Validators.required` el campo igual muestra su asterisco.
   */
  private aplicar(valor: Pagador, cambio: boolean): void {
    const antes = this.quien();
    this.quien.set(valor);
    const nombre = this.nombre();
    if (pagadorLlevaNombre(valor)) {
      nombre.addValidators([Validators.required, nombreDeChoferObligatorio]);
    } else {
      nombre.removeValidators([Validators.required, nombreDeChoferObligatorio]);
    }
    if (cambio && antes !== valor) {
      nombre.setValue(valor === 'conductor' ? (this.conductorDelViaje() ?? '') : '');
    } else if (cambio && valor === 'conductor' && !nombre.value.trim()) {
      nombre.setValue(this.conductorDelViaje() ?? '');
    }
    nombre.updateValueAndValidity({ emitEvent: false });
  }

  private async cargarChoferes(vehiculo: string | null): Promise<void> {
    const mia = ++this.consulta;
    if (!vehiculo) {
      this.choferesConDeuda.set([]);
      this.proveedoresConocidos.set([]);
      return;
    }
    try {
      const estado = await firstValueFrom(this.caja.estado(null, vehiculo));
      if (mia !== this.consulta) return;
      const nombresDe = (contraparte: string): string[] =>
        estado.deudas
          .filter((d) => d.contraparte === contraparte && d.nombre)
          .map((d) => d.nombre as string);
      this.choferesConDeuda.set(nombresDe('conductor'));
      this.proveedoresConocidos.set(nombresDe('proveedor'));
    } catch {
      // Son solo sugerencias: sin ellas el nombre se escribe a mano.
      if (mia === this.consulta) {
        this.choferesConDeuda.set([]);
        this.proveedoresConocidos.set([]);
      }
    }
  }
}

/** Nombres sin espacios de sobra y sin repetir ("Yojan" y "yojan  " son el mismo). */
function sinRepetir(nombres: (string | null | undefined)[]): string[] {
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const nombre of nombres) {
    const limpio = (nombre ?? '').split(/\s+/).filter(Boolean).join(' ');
    const clave = claveDeNombre(limpio);
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push(limpio);
  }
  return lista;
}
