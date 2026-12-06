import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { firstValueFrom } from 'rxjs';

import { TelegramGastoIa, TelegramGastoIaPeriodo } from '../../core/models';
import { TelegramService } from './telegram.service';

// ------------------------------------------------------------------------ textos puros

const ENTERO = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

/** «US$0,0071», «US$1,25» o «menos de US$0,0001». */
export function textoDolares(usd: number): string {
  if (usd === 0) return 'US$0';
  if (usd < 0.0001) return 'menos de US$0,0001';
  const decimales = usd < 1 ? 4 : 2;
  return `US$${new Intl.NumberFormat('es-CO', { maximumFractionDigits: decimales }).format(usd)}`;
}

/** «$352», «menos de $1» o «$0». */
export function textoPesos(cop: number): string {
  if (cop === 0) return '$0';
  if (cop < 1) return 'menos de $1';
  return `$${ENTERO.format(Math.round(cop))}`;
}

/**
 * El costo de una celda. null = hubo uso y no se puede calcular: lo dice, NUNCA «US$0». Si el número
 * es un piso (una parte del uso no entró), «Al menos …».
 */
export function textoCosto(usd: number | null, cop: number | null, completo = true): string {
  if (usd === null) return 'No se puede calcular';
  const base = cop === null ? `${textoDolares(usd)} (sin tasa de cambio)` : `${textoDolares(usd)} · ${textoPesos(cop)}`;
  return completo ? base : `Al menos ${base}`;
}

/** «1 min 5 s», «45 s» o «0 s». */
export function textoSegundos(segundos: number): string {
  const min = Math.floor(segundos / 60);
  const s = segundos % 60;
  if (min === 0) return `${s} s`;
  return s ? `${min} min ${s} s` : `${min} min`;
}

/** «vie 5 dic» de un 'YYYY-MM-DD'. */
export function textoDia(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(/\./g, '')
    .replace(/,/g, '');
}

const plural = (n: number, uno: string, varios: string): string => `${ENTERO.format(n)} ${n === 1 ? uno : varios}`;

interface FilaGasto {
  servicio: string;
  hoy: string;
  hoyDetalle: string;
  mes: string;
  mesDetalle: string;
}

/** Las filas de la tabla «Hoy / Este mes», una por servicio y la del total. */
export function filasGastoIa(g: TelegramGastoIa): FilaGasto[] {
  const lecturas = (p: TelegramGastoIaPeriodo): string => {
    const x = p.gemini;
    return textoCosto(x.lecturas_usd, copDe(x.lecturas_usd, g), x.lecturas_sin_tokens === 0 && x.lecturas_sin_precio === 0);
  };
  const detalleLecturas = (p: TelegramGastoIaPeriodo): string => {
    const x = p.gemini;
    const partes = [plural(x.lecturas, 'lectura', 'lecturas')];
    if (x.tokens_entrada || x.tokens_cache || x.tokens_salida) {
      partes.push(
        `${ENTERO.format(x.tokens_entrada)} tokens de entrada, ${ENTERO.format(x.tokens_cache)} de caché y ` +
          `${ENTERO.format(x.tokens_salida)} de salida`,
      );
    }
    if (x.lecturas_sin_tokens > 0) {
      partes.push(`${plural(x.lecturas_sin_tokens, 'lectura no guardó', 'lecturas no guardaron')} sus tokens`);
    }
    if (x.lecturas_sin_precio > 0) {
      partes.push(`${plural(x.lecturas_sin_precio, 'lectura', 'lecturas')} sin precio`);
    }
    return partes.join(' · ');
  };
  const voz = (p: TelegramGastoIaPeriodo): string =>
    textoCosto(p.gemini.voz_usd, copDe(p.gemini.voz_usd, g), p.gemini.voz_completa ?? true);
  const habla = (p: TelegramGastoIaPeriodo): string => textoCosto(p.elevenlabs.usd, p.elevenlabs.cop);
  const total = (p: TelegramGastoIaPeriodo): string => textoCosto(p.total_usd, p.total_cop, p.completo);
  return [
    {
      servicio: `Lecturas de gastos · ${g.ia_servicio ?? 'IA'}`,
      hoy: lecturas(g.hoy),
      hoyDetalle: detalleLecturas(g.hoy),
      mes: lecturas(g.mes),
      mesDetalle: detalleLecturas(g.mes),
    },
    {
      servicio: `Notas de voz a texto · ${g.voz_servicio ?? 'sin servicio'}`,
      hoy: voz(g.hoy),
      hoyDetalle: `${textoSegundos(g.hoy.gemini.segundos_voz)} de audio`,
      mes: voz(g.mes),
      mesDetalle: `${textoSegundos(g.mes.gemini.segundos_voz)} de audio`,
    },
    {
      servicio: 'Respuestas en voz · ElevenLabs',
      hoy: habla(g.hoy),
      hoyDetalle:
        `${plural(g.hoy.elevenlabs.caracteres, 'carácter', 'caracteres')} de ` +
        `${ENTERO.format(g.habla_tope_dia)} que permite el tope diario`,
      mes: habla(g.mes),
      mesDetalle:
        plural(g.mes.elevenlabs.creditos, 'crédito', 'créditos') +
        (g.habla_creditos_mes > 0 ? ` de ${ENTERO.format(g.habla_creditos_mes)} del plan del mes` : ''),
    },
    { servicio: 'Total', hoy: total(g.hoy), hoyDetalle: '', mes: total(g.mes), mesDetalle: '' },
  ];
}

/** Pesos de una parte que el servidor solo manda en dólares. */
function copDe(usd: number | null, g: TelegramGastoIa): number | null {
  if (usd === null || !(g.tasa_cop_por_usd > 0)) return null;
  return usd * g.tasa_cop_por_usd;
}

/**
 * «Gasto en IA»: cuánto se está gastando en la IA del bot, hoy, en el mes y en los últimos días, por
 * servicio. Es un ESTIMADO con los precios que tiene configurados el servidor: la tarjeta lo dice
 * siempre, y lo que no se puede calcular sale como «No se puede calcular», nunca como cero. Va
 * aparte del resto de la página: si estas cuentas fallan, lo demás sigue sirviendo.
 */
@Component({
  selector: 'app-telegram-gasto-ia',
  imports: [MatCardModule, MatButtonModule, MatProgressBarModule],
  template: `
    <mat-card class="tarjeta gasto-ia" aria-labelledby="titulo-gasto-ia">
      <h2 id="titulo-gasto-ia">Gasto en IA</h2>
      <p class="nota estimado">
        Es un <strong>estimado</strong> con los precios que Lactis tiene configurados. Lo que se cobra de verdad está en
        la factura de Google y en la de ElevenLabs.
      </p>
      @if (cargando()) {
        <mat-progress-bar mode="indeterminate" aria-label="Cargando el gasto en IA" />
      }
      @if (error()) {
        <p role="alert">No se pudo cargar el gasto en IA.</p>
        <div class="acciones-tarjeta">
          <button mat-button type="button" (click)="cargar()">Reintentar</button>
        </div>
      }
      @if (gasto(); as g) {
        <div class="tabla-gasto">
          <table>
            <thead>
              <tr>
                <th scope="col">Servicio</th>
                <th scope="col">Hoy</th>
                <th scope="col">Este mes</th>
              </tr>
            </thead>
            <tbody>
              @for (f of filas(); track f.servicio) {
                <tr [class.total]="f.servicio === 'Total'">
                  <th scope="row">{{ f.servicio }}</th>
                  <td>
                    <span class="costo">{{ f.hoy }}</span>
                    @if (f.hoyDetalle) { <span class="detalle">{{ f.hoyDetalle }}</span> }
                  </td>
                  <td>
                    <span class="costo">{{ f.mes }}</span>
                    @if (f.mesDetalle) { <span class="detalle">{{ f.mesDetalle }}</span> }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <h3>Últimos días</h3>
        <div class="tabla-gasto">
          <table class="dias">
            <thead>
              <tr>
                <th scope="col">Día</th>
                <th scope="col">{{ g.ia_servicio ?? 'IA' }}</th>
                <th scope="col">ElevenLabs</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              @for (d of g.dias; track d.desde) {
                <tr>
                  <th scope="row">{{ textoDia(d.desde) }}</th>
                  <td>{{ textoCosto(d.gemini.usd, d.gemini.cop, d.gemini.completo) }}</td>
                  <td>{{ textoCosto(d.elevenlabs.usd, d.elevenlabs.cop) }}</td>
                  <td>{{ textoCosto(d.total_usd, d.total_cop, d.completo) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <ul class="nota notas-gasto">
          <li>El mes va del {{ textoDia(g.mes.desde) }} a hoy, en hora de Colombia.</li>
          @if (g.motivo_sin_precio_lecturas) {
            <li>{{ g.motivo_sin_precio_lecturas }}</li>
          }
          @if (hayLecturasSinTokens()) {
            <li>Algunas lecturas se cobraron pero no guardaron sus tokens (reintentos o fallas): no entran en el estimado, por eso dice «al menos».</li>
          }
          @if (g.motivo_sin_precio_voz) {
            <li>{{ g.motivo_sin_precio_voz }}</li>
          } @else if (g.modelo_voz) {
            <li>Las notas de voz se estiman por los segundos de audio con el precio de {{ g.modelo_voz }}, sin contar el texto que devuelve.</li>
          }
          @if (g.habla_creditos_mes > 0) {
            <li>
              ElevenLabs se paga con un plan fijo de {{ textoDolares(g.habla_plan_usd_mes) }} al mes por
              {{ entero(g.habla_creditos_mes) }} créditos; el costo es la parte del plan que se gastó. Ese cupo es de
              toda la cuenta de Lactis, no solo de esta empresa.
            </li>
          } @else {
            <li>Falta configurar el plan de ElevenLabs: su costo no se puede calcular.</li>
          }
          @if (g.tasa_cop_por_usd > 0) {
            <li>Pesos calculados a {{ textoPesos(g.tasa_cop_por_usd) }} por dólar.</li>
          }
        </ul>
      }
    </mat-card>
  `,
  styles: [`
    .tarjeta {
      margin: 0 0 16px;
      padding: 16px 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      box-shadow: none;
    }
    h2 { margin: 0 0 8px; font-size: 1.1rem; font-weight: 500; }
    h3 { margin: 16px 0 6px; font-size: 0.95rem; font-weight: 500; }
    p { margin: 0 0 6px; font-size: 0.92rem; line-height: 1.45; }
    .nota { font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
    .acciones-tarjeta { display: flex; gap: 8px; margin-top: 8px; }
    .tabla-gasto { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { padding: 6px 8px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    thead th { font-weight: 500; color: var(--mat-sys-on-surface-variant); }
    tbody th { font-weight: 400; }
    tr.total th, tr.total td { font-weight: 500; border-bottom: none; }
    .costo { display: block; font-variant-numeric: tabular-nums; }
    .detalle { display: block; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }
    table.dias td { font-variant-numeric: tabular-nums; }
    .notas-gasto { margin: 12px 0 0; padding-left: 20px; }
    .notas-gasto li { margin-bottom: 2px; }
    @media (max-width: 700px) {
      .tarjeta { padding: 14px; }
      th, td { padding: 6px 4px; }
    }
  `],
})
export class TelegramGastoIaCard implements OnInit {
  private readonly servicio = inject(TelegramService);

  readonly gasto = signal<TelegramGastoIa | null>(null);
  readonly cargando = signal(false);
  readonly error = signal(false);
  readonly filas = computed(() => {
    const g = this.gasto();
    return g ? filasGastoIa(g) : [];
  });
  readonly hayLecturasSinTokens = computed(() => {
    const g = this.gasto();
    return !!g && (g.mes.gemini.lecturas_sin_tokens > 0 || g.dias.some((d) => d.gemini.lecturas_sin_tokens > 0));
  });

  /** Para la plantilla. */
  readonly textoCosto = textoCosto;
  readonly textoDia = textoDia;
  readonly textoDolares = textoDolares;
  readonly textoPesos = textoPesos;
  readonly entero = (n: number): string => ENTERO.format(n);

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(false);
    try {
      this.gasto.set(await firstValueFrom(this.servicio.gastoIa()));
    } catch {
      // Sin números viejos al lado del error: no se sabe si siguen valiendo.
      this.gasto.set(null);
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }
}
