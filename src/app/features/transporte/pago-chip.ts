import { Component, computed, input } from '@angular/core';

import { etiquetaPagador } from './caja-calculos';

/**
 * El chip "Pagó" de las tablas de gastos, mantenimientos y documentos: dice quién puso la plata
 * cuando NO fue la caja de la turbo ("Chofer: Yojan", "La quesera"). Si pagó la caja (lo normal)
 * no pinta nada: no hace falta decirlo en cada renglón.
 */
@Component({
  selector: 'app-pago-chip',
  template: `
    @if (texto(); as t) {
      <span class="chip-pago" [attr.title]="'Esta plata la puso: ' + t">{{ t }}</span>
    }
  `,
  styles: `
    .chip-pago {
      display: inline-block;
      padding: 2px 10px;
      border-radius: 12px;
      font-size: 0.78rem;
      line-height: 1.5;
      white-space: nowrap;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
  `,
})
export class PagoChip {
  readonly pagadoPor = input<string | null | undefined>(null);
  readonly nombre = input<string | null | undefined>(null);

  readonly texto = computed(() => etiquetaPagador(this.pagadoPor(), this.nombre()));
}
