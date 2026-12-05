import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

import { VehiculoGasto } from '../../core/models';
import { MoneyPipe } from '../../shared/pipes';

/**
 * La marca «· por Telegram» de un gasto que anotó el bot con lo que mandó el conductor (diseño
 * §6.3). Va junto a la fecha, sin columna nueva, y trae un botón de texto «Ver mensaje» con lo que
 * mandó tal cual: así el dueño revisa lo que leyó el bot sin salir de la tabla. Es un botón y no
 * un tooltip porque en el celular no hay «pasar el mouse».
 */

/** Un servidor de antes no manda `origen`: entonces es de Lactis. */
export function esDeTelegram(gasto: Pick<VehiculoGasto, 'origen'> | null | undefined): boolean {
  return (gasto?.origen ?? 'lactis') === 'telegram';
}

/** Lo que oye un lector de pantalla (y el title en el PC). Sin conductor no se inventa uno. */
export function etiquetaMarcaTelegram(gasto: Pick<VehiculoGasto, 'reportado_por'>): string {
  const quien = (gasto.reportado_por ?? '').trim();
  return quien ? `Anotado por Telegram por ${quien}` : 'Anotado por Telegram';
}

/** El mensaje que mandó, o null si no hay nada que mostrar (entonces no sale «Ver mensaje»). */
export function mensajeOriginal(gasto: Pick<VehiculoGasto, 'mensaje_original'>): string | null {
  const texto = (gasto.mensaje_original ?? '').trim();
  return texto || null;
}

/**
 * Para el renglón «Pagado con viáticos (N gastos)» del detalle del viaje, donde los gastos del
 * bot no salen uno a uno: cuántos de esos llegaron por Telegram. '' si ninguno.
 */
export function textoGastosPorTelegram(gastos: readonly Pick<VehiculoGasto, 'origen'>[]): string {
  const deTelegram = gastos.filter((g) => esDeTelegram(g)).length;
  if (!deTelegram) return '';
  if (deTelegram === gastos.length) return gastos.length === 1 ? 'por Telegram' : 'todos por Telegram';
  return `${deTelegram} por Telegram`;
}

export interface MensajeTelegramData {
  gasto: VehiculoGasto;
}

/** El diálogo pequeño de «Ver mensaje»: quién lo mandó, el mensaje tal cual y cómo está anotado. */
@Component({
  selector: 'app-mensaje-telegram-dialog',
  imports: [DatePipe, MatDialogModule, MatButtonModule, MoneyPipe],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>Mensaje de Telegram</h2>
    <mat-dialog-content>
      <p class="quien">{{ quien }}</p>
      <blockquote class="mensaje">{{ mensaje }}</blockquote>
      <!-- «Así está anotado» y no «así se anotó»: si alguien lo corrigió en Lactis, esto es lo de ahora. -->
      <p class="anotado">
        Así está anotado: {{ gasto.concepto || '—' }}, {{ gasto.valor | money: true }}, con fecha
        {{ gasto.fecha | date: 'dd/MM/yyyy' }}.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button" cdkFocusInitial>Cerrar</button>
    </mat-dialog-actions>
  `,
  styles: `
    .quien { margin: 0 0 8px; font-size: 0.9rem; color: var(--mat-sys-on-surface-variant); }
    .mensaje {
      margin: 0 0 12px;
      padding: 10px 14px;
      border-left: 4px solid var(--mat-sys-outline);
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: 1.45;
    }
    .anotado { margin: 0; font-size: 0.85rem; line-height: 1.4; }
  `,
})
export class MensajeTelegramDialog {
  readonly gasto = inject<MensajeTelegramData>(MAT_DIALOG_DATA).gasto;
  readonly mensaje = mensajeOriginal(this.gasto) ?? '';
  readonly quien = (this.gasto.reportado_por ?? '').trim()
    ? `Lo mandó ${this.gasto.reportado_por!.trim()} por Telegram:`
    : 'Llegó por Telegram:';
}

/** `<app-marca-telegram [gasto]="g" />`: no pinta nada si el gasto no es de Telegram. */
@Component({
  selector: 'app-marca-telegram',
  imports: [MatIconModule, MatButtonModule],
  template: `
    @if (deTelegram()) {
      <span class="marca" role="img" [attr.aria-label]="etiqueta()" [attr.title]="etiqueta()"
        >· <mat-icon aria-hidden="true">send</mat-icon> por Telegram</span
      >
      @if (mensaje()) {
        <button
          mat-button
          type="button"
          class="ver-mensaje"
          [attr.aria-label]="textoBoton()"
          (click)="verMensaje()"
        >
          Ver mensaje
        </button>
      }
    }
  `,
  styles: `
    :host { display: inline; }
    .marca {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      margin-left: 4px;
      font-size: 0.8rem;
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
      vertical-align: middle;
    }
    .marca mat-icon { width: 14px; height: 14px; font-size: 14px; }
    .ver-mensaje {
      min-width: 0;
      height: 28px;
      margin-left: 4px;
      padding: 0 6px;
      font-size: 0.8rem;
      vertical-align: middle;
    }
    @media (max-width: 700px) {
      .ver-mensaje { height: 44px; }
    }
  `,
})
export class MarcaTelegram {
  private readonly dialog = inject(MatDialog);

  readonly gasto = input.required<VehiculoGasto>();

  readonly deTelegram = computed(() => esDeTelegram(this.gasto()));
  readonly etiqueta = computed(() => etiquetaMarcaTelegram(this.gasto()));
  readonly mensaje = computed(() => mensajeOriginal(this.gasto()));
  readonly textoBoton = computed(() => {
    const quien = (this.gasto().reportado_por ?? '').trim();
    // Empieza con el texto visible «Ver mensaje» (WCAG 2.5.3): así «clic en Ver mensaje» por voz lo encuentra.
    return quien ? `Ver mensaje de ${quien} por Telegram` : 'Ver mensaje que llegó por Telegram';
  });

  verMensaje(): void {
    this.dialog.open<MensajeTelegramDialog, MensajeTelegramData>(MensajeTelegramDialog, {
      data: { gasto: this.gasto() },
      width: '440px',
    });
  }
}
