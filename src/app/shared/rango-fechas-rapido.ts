import { Component, input, output } from '@angular/core';
import { FormControl } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

export type RangoRapido = 'hoy' | 'quincena' | 'mes' | 'mesPasado';

/**
 * Las fechas de cada rango rápido, contadas desde `hoy`. «Esta quincena» y «Este mes» llegan hasta
 * hoy; «Mes pasado», hasta su último día. Lo usan los chips de abajo y las pantallas que marcan
 * cuál rango está puesto (la lista de viajes).
 */
export function rangoRapido(rango: RangoRapido, hoy: Date = new Date()): { desde: Date; hasta: Date } {
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  switch (rango) {
    case 'hoy':
      return { desde: hoy, hasta: hoy };
    case 'quincena':
      return { desde: new Date(y, m, hoy.getDate() <= 15 ? 1 : 16), hasta: hoy };
    case 'mes':
      return { desde: new Date(y, m, 1), hasta: hoy };
    case 'mesPasado':
      // Del 1 al último día del mes pasado (el día 0 de este mes).
      return { desde: new Date(y, m - 1, 1), hasta: new Date(y, m, 0) };
  }
}

/**
 * Chips para fijar rápido el rango de fechas de un listado/reporte.
 * Uso: <app-rango-fechas-rapido [desde]="desde" [hasta]="hasta" />
 * (desde/hasta son los mismos FormControl<Date|null> de la pantalla).
 * Con [conHistorial]="true" sale además «Todo el historial»: la pantalla recibe (historial) y pone
 * ella las fechas, porque solo ella sabe desde cuándo hay algo anotado.
 */
@Component({
  selector: 'app-rango-fechas-rapido',
  imports: [MatButtonModule],
  template: `
    <div class="rangos">
      <span class="etiqueta">Rápido:</span>
      <button mat-stroked-button type="button" (click)="aplicar('hoy')">Hoy</button>
      <button mat-stroked-button type="button" (click)="aplicar('quincena')">Esta quincena</button>
      <button mat-stroked-button type="button" (click)="aplicar('mes')">Este mes</button>
      <button mat-stroked-button type="button" (click)="aplicar('mesPasado')">Mes pasado</button>
      @if (conHistorial()) {
        <button mat-stroked-button type="button" [disabled]="buscandoHistorial()" (click)="historial.emit()">
          Todo el historial
        </button>
      }
    </div>
  `,
  styles: `
    .rangos {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .etiqueta {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.8rem;
      margin-right: 2px;
    }
    button {
      --mat-standard-button-toggle-height: 32px;
      line-height: 30px;
      padding: 0 12px;
      min-width: 0;
    }
  `,
})
export class RangoFechasRapido {
  readonly desde = input.required<FormControl<Date | null>>();
  readonly hasta = input.required<FormControl<Date | null>>();
  readonly conHistorial = input(false);
  readonly buscandoHistorial = input(false);
  readonly historial = output<void>();

  aplicar(rango: RangoRapido): void {
    const { desde, hasta } = rangoRapido(rango);
    this.desde().setValue(desde);
    this.hasta().setValue(hasta);
  }
}
