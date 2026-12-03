import { Component, input } from '@angular/core';

import { LineaServicio } from '../../core/models';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { infoUnidad } from './lineas-servicio';

/**
 * Los productos de un flete, uno por renglón: «Cajas de tomate · 200 cajas × $5.000 = $1.000.000».
 * Las cifras salen tal cual las guardó el servidor (el valor de cada renglón ya viene redondeado).
 */
@Component({
  selector: 'app-productos-flete',
  imports: [MoneyPipe, CantidadPipe],
  template: `
    @for (l of lineas(); track l.id) {
      <span class="producto">
        <span class="nombre">{{ l.descripcion }}</span>
        <span class="cuenta">
          @if (l.unidad === 'fijo') {
            Valor fijo
          } @else {
            {{ l.cantidad | cantidad: corta(l.unidad) : 2 }} × {{ l.precio_unitario | money: true }}
          }
          = <strong>{{ l.valor | money: true }}</strong>
        </span>
      </span>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .producto { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .nombre { font-weight: 600; overflow-wrap: anywhere; }
    .cuenta { font-size: 0.85em; color: var(--mat-sys-on-surface-variant); font-variant-numeric: tabular-nums; }
    .cuenta strong { color: var(--mat-sys-on-surface); }
  `,
})
export class ProductosFlete {
  readonly lineas = input.required<readonly LineaServicio[]>();

  corta(unidad: string): string {
    return infoUnidad(unidad).corta;
  }
}
