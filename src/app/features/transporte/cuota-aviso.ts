import { Component, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { AlertaCuota } from '../../core/models';
import { comoFecha } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { VehiculoGastoFormDialog, VehiculoGastoFormData } from './vehiculo-gasto-form.dialog';
import { VehiculosService } from './vehiculos.service';

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** «Cuota de diciembre de 2026», del vencimiento '2026-12-15'. */
export function conceptoCuota(vencimiento: string): string {
  const [anio, mes] = vencimiento.split('-');
  return `Cuota de ${MESES[Number(mes) - 1]} de ${anio}`;
}

/** Lo que dice el aviso de una cuota: cuándo vence (o venció), cuánto es y cuántas faltan. */
export function textoCuota(alerta: AlertaCuota): string {
  const fecha = comoFecha(alerta.fecha_vencimiento);
  const dias = alerta.dias_restantes;
  let cuando: string;
  if (dias === 0) cuando = `vence hoy (${fecha})`;
  else if (dias === 1) cuando = `vence mañana (${fecha})`;
  else if (dias > 1) cuando = `vence el ${fecha}, en ${dias} días`;
  else if (dias === -1) cuando = `venció ayer (${fecha})`;
  else cuando = `venció el ${fecha}, hace ${-dias} días`;
  const valor = alerta.valor_cuota != null ? ` · ${pesosExactos(alerta.valor_cuota)}` : '';
  const faltan =
    alerta.cuotas_sin_pagar > 1 ? ` · faltan ${alerta.cuotas_sin_pagar} cuotas por pagar` : '';
  return `${cuando}${valor}${faltan}`;
}

/**
 * Aviso de la cuota mensual de la turbo: sale desde 5 días antes de cada vencimiento mientras falte el
 * pago (lo decide el servidor en GET /transporte/alertas). «Pagar cuota» abre el gasto general ya
 * listo como «Cuota de la turbo», con su valor y el mes. Si la consulta falla, no sale nada: es un
 * aviso, la página sigue funcionando sin él.
 */
@Component({
  selector: 'app-cuota-aviso',
  imports: [MatButtonModule, MatIconModule, HasPermissionDirective],
  template: `
    @for (alerta of alertas(); track alerta.vehiculo_id) {
      <div class="aviso-cuota" [class.vencido]="alerta.estado === 'vencido'" role="alert">
        <mat-icon aria-hidden="true">{{ alerta.estado === 'vencido' ? 'error' : 'event' }}</mat-icon>
        <p>
          <strong>Cuota de {{ nombre(alerta) }}:</strong>
          {{ texto(alerta) }}
        </p>
        <button mat-flat-button type="button" *hasPermission="'transporte:crear'" (click)="pagar(alerta)">
          <mat-icon>payments</mat-icon> Pagar cuota
        </button>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .aviso-cuota {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin: 0 0 12px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, #b26a00 35%, transparent);
      background: color-mix(in srgb, #b26a00 12%, transparent);
      color: #b26a00;
      font-size: 0.9rem;
      line-height: 1.5;

      mat-icon { flex-shrink: 0; }
      p { flex: 1 1 260px; margin: 0; }
      strong { font-weight: 600; }
    }
    .aviso-cuota.vencido {
      color: var(--mat-sys-error);
      border-color: color-mix(in srgb, var(--mat-sys-error) 35%, transparent);
      background: color-mix(in srgb, var(--mat-sys-error) 10%, transparent);
    }
    :host-context(html.dark) .aviso-cuota:not(.vencido) {
      color: #ffb74d;
      border-color: color-mix(in srgb, #ffb74d 35%, transparent);
    }
  `,
})
export class CuotaAviso {
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);

  /** Se anotó un pago de la cuota: la página recarga los gastos generales. */
  readonly pagada = output<void>();
  readonly alertas = signal<AlertaCuota[]>([]);
  private turno = 0;

  constructor() {
    this.cargar();
  }

  cargar(): void {
    const mio = ++this.turno;
    firstValueFrom(this.vehiculosService.alertas())
      .then((alertas) => {
        if (mio === this.turno) this.alertas.set(alertas.cuotas ?? []);
      })
      .catch(() => {
        if (mio === this.turno) this.alertas.set([]);
      });
  }

  nombre(alerta: AlertaCuota): string {
    return alerta.vehiculo_nombre?.trim()
      ? `${alerta.vehiculo_nombre.trim()} (${alerta.vehiculo_placa})`
      : alerta.vehiculo_placa;
  }

  texto(alerta: AlertaCuota): string {
    return textoCuota(alerta);
  }

  pagar(alerta: AlertaCuota): void {
    const data: VehiculoGastoFormData = {
      vehiculoId: alerta.vehiculo_id,
      cuota: {
        valor: alerta.valor_cuota != null ? Number(alerta.valor_cuota) : null,
        concepto: conceptoCuota(alerta.fecha_vencimiento),
      },
    };
    this.dialog
      .open(VehiculoGastoFormDialog, { data, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (!guardado) return;
        this.snackbar.open('Cuota anotada', 'OK', { duration: 3000 });
        this.cargar();
        this.pagada.emit();
      });
  }
}
