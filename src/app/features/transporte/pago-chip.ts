import { Component, computed, input } from '@angular/core';

import { etiquetaPagador, explicacionPagador } from './caja-calculos';

/**
 * El chip "Pagó" de las tablas de gastos, mantenimientos y documentos: dice quién puso la plata
 * cuando NO fue la caja de la turbo ("Chofer: Yojan", "La quesera") o a quién se le quedó
 * debiendo ("Fiado: Bomba Texaco"). Si pagó la caja (lo normal) no pinta nada: no hace falta
 * decirlo en cada renglón.
 */
@Component({
  selector: 'app-pago-chip',
  template: `
    @if (texto(); as t) {
      <span class="chip-pago" [attr.title]="explicacion()">{{ t }}</span>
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
    /* En el celular la casilla «Pagó» es un tercio de la ficha (~100 px a 375 px): un nombre de
       negocio largo («Fiado: Taller Don José») se parte en vez de pasarse del borde de la tarjeta. */
    @media (max-width: 700px) {
      .chip-pago {
        white-space: normal;
        max-width: 100%;
        overflow-wrap: anywhere;
      }
    }
  `,
})
export class PagoChip {
  readonly pagadoPor = input<string | null | undefined>(null);
  readonly nombre = input<string | null | undefined>(null);

  readonly texto = computed(() => etiquetaPagador(this.pagadoPor(), this.nombre()));
  /** Lo fiado no lo «puso» nadie: su explicación es otra (ver `explicacionPagador`). */
  readonly explicacion = computed(() => explicacionPagador(this.pagadoPor(), this.nombre()));
}
