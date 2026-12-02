import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { debounceTime, firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import {
  CajaTurbo,
  ContraparteTurbo,
  DeudaTurbo,
  GranularidadCaja,
  Monto,
  MovimientoTurbo,
  TipoMovimientoTurbo,
  Vehiculo,
} from '../../core/models';
import { AppChart } from '../../shared/chart';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { comoFecha, dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { PageHeader } from '../../shared/page-header';
import { MoneyPipe, pesosExactos } from '../../shared/pipes';
import { ProblemaDelRango, RangoDeFechas, problemaDelRango } from '../../shared/rango-de-fechas';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import {
  ETIQUETAS_MOVIMIENTO,
  aNumero,
  centavos,
  datosCajaYDeuda,
  datosEntradasSalidas,
  entraALaCaja,
  llaveDeDeuda,
  nombreDeLaContraparte,
  opcionesDePesos,
  resumenDeDeudas,
  rotuloDelSaldo,
  sumarMontos,
} from './caja-calculos';
import { ESTILOS_BARRA_FILTROS, ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { CajaTurboService } from './caja.service';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';

/** Primer día del mes actual: el rango por defecto es "este mes". */
function primerDiaDelMes(): Date {
  const hoy = hoyDate();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}

const TRAMO: Record<GranularidadCaja, string> = {
  // Se leen detrás de "cada": «cada día», «cada semana (desde el lunes)», «cada mes».
  dia: 'día',
  semana: 'semana (desde el lunes)',
  mes: 'mes',
};

/**
 * Caja y deudas de la turbo: cuánta plata hay en la caja, a quién se le debe y cuánto, qué
 * entró y qué salió en el período, y los préstamos, pagos, aportes y retiros registrados.
 *
 * Toda cifra sale de una sola lista de hechos en el servidor, así que los desgloses SUMAN EXACTO
 * la cifra grande: caja final = caja inicial + entradas − salidas, y el saldo de cada deuda =
 * prestado + gastos que puso − lo ya pagado. Un saldo negativo (la turbo le pagó de más a alguien)
 * se muestra tal cual, rotulado "a favor de la turbo": nunca se esconde.
 */
@Component({
  selector: 'app-caja-turbo',
  imports: [
    ReactiveFormsModule, RouterLink, DatePipe,
    MatCardModule, MatTableModule, MatPaginatorModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule,
    MatMenuModule,
    PageHeader, AppChart, MoneyPipe, HasPermissionDirective, RangoDeFechas, RangoFechasRapido,
  ],
  template: `
    <div class="page">
      <app-page-header
        titulo="Caja y deudas"
        subtitulo="La plata de la turbo: lo que hay en caja, lo que debe y lo que le deben"
      >
        <button mat-flat-button *hasPermission="'transporte:crear'" (click)="registrarPrestamo()">
          <mat-icon>add</mat-icon> Registrar préstamo
        </button>
        <button mat-stroked-button *hasPermission="'transporte:crear'" (click)="pagarDeuda()">
          <mat-icon>payments</mat-icon> Pagar deuda
        </button>
        <button
          mat-stroked-button
          *hasPermission="'transporte:crear'"
          [matMenuTriggerFor]="otros"
          aria-label="Otros movimientos"
        >
          Otros movimientos <mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
        </button>
        <mat-menu #otros="matMenu">
          <button mat-menu-item type="button" (click)="otroMovimiento('aporte')">
            <mat-icon>savings</mat-icon> Puse plata que no se devuelve
          </button>
          <button mat-menu-item type="button" (click)="otroMovimiento('retiro')">
            <mat-icon>output</mat-icon> Saqué utilidades de la caja
          </button>
        </mat-menu>
      </app-page-header>

      <div class="page-toolbar">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Vehículo</mat-label>
          <mat-select [formControl]="vehiculoId">
            <mat-option [value]="null">Todos</mat-option>
            @for (vehiculo of vehiculos(); track vehiculo.id) {
              <mat-option [value]="vehiculo.id">
                {{ vehiculo.placa }}{{ vehiculo.nombre ? ' — ' + vehiculo.nombre : '' }}
              </mat-option>
            }
          </mat-select>
        </mat-form-field>
        <app-rango-de-fechas [desde]="desde" [hasta]="hasta" />
        <app-rango-fechas-rapido [desde]="desde" [hasta]="hasta" />
      </div>

      @if (cargando()) {
        <mat-progress-bar mode="indeterminate" class="barra-carga" />
      }

      @if (errorCarga(); as error) {
        <div class="error-state" role="alert">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          <p>{{ error }}</p>
          <p class="aclara">Esto no quiere decir que la caja esté en cero: la consulta no alcanzó a llegar.</p>
          <button mat-stroked-button type="button" (click)="cargar()">
            <mat-icon>refresh</mat-icon> Reintentar
          </button>
        </div>
      }

      @if (caja(); as c) {
        <div class="kpi-grid">
          <mat-card class="total-card tono-caja">
            <mat-icon class="icono" aria-hidden="true">account_balance_wallet</mat-icon>
            <p class="titulo">Caja de la turbo</p>
            <p class="valor" [class.negativa]="negativo(c.estado.caja)">{{ c.estado.caja | money: true }}</p>
            <p class="sub">
              @if (negativo(c.estado.caja)) {
                En rojo: la turbo ha pagado más de lo que le ha entrado.
              } @else {
                Efectivo que debería haber al {{ fechaCorta(c.hasta) }}
              }
            </p>
          </mat-card>

          <mat-card class="total-card tono-deuda">
            <mat-icon class="icono" aria-hidden="true">money_off</mat-icon>
            <p class="titulo">Debe la turbo</p>
            <p class="valor">{{ c.estado.total_deuda | money: true }}</p>
            <p class="sub">
              A la quesera {{ deudas().quesera | money: true }} ·
              @if (deudas().administrador !== 0) {
                al administrador {{ deudas().administrador | money: true }} ·
              }
              a choferes {{ deudas().choferes | money: true }}
            </p>
          </mat-card>

          <a class="kpi-enlace" routerLink="/transporte/cartera" matTooltip="Abrir la cartera de fletes">
            <mat-card class="total-card tono-cobrar">
              <mat-icon class="icono" aria-hidden="true">request_quote</mat-icon>
              <p class="titulo">Por cobrar</p>
              <p class="valor">{{ c.estado.por_cobrar | money: true }}</p>
              <p class="sub">Fletes que los clientes aún deben</p>
            </mat-card>
          </a>

          <mat-card class="total-card tono-neto">
            <mat-icon class="icono" aria-hidden="true">account_balance</mat-icon>
            <p class="titulo">Posición neta</p>
            <p class="valor" [class.negativa]="negativo(c.estado.posicion_neta)">
              {{ c.estado.posicion_neta | money: true }}
            </p>
            <p class="sub">Caja + por cobrar − lo que debe la turbo</p>
          </mat-card>
        </div>

        <div class="chart-grid fila-flujo">
          <mat-card class="flujo-card">
            <h3>Cómo se movió la caja</h3>
            <p class="chart-sub">Del {{ fechaCorta(c.desde) }} al {{ fechaCorta(c.hasta) }}</p>
            <table class="flujo">
              <tbody>
                <tr class="total">
                  <th scope="row">Caja al empezar</th>
                  <td>{{ c.caja_inicial | money: true }}</td>
                </tr>
                <tr class="grupo"><th colspan="2">Entradas</th></tr>
                <tr><th scope="row">Cobros de fletes</th><td>{{ c.entradas.cobros_fletes | money: true }}</td></tr>
                <tr><th scope="row">Préstamos recibidos</th><td>{{ c.entradas.prestamos | money: true }}</td></tr>
                <tr><th scope="row">Aportes (plata que no se devuelve)</th><td>{{ c.entradas.aportes | money: true }}</td></tr>
                <tr class="subtotal entra"><th scope="row">Total entradas</th><td>+ {{ c.entradas.total | money: true }}</td></tr>
                <tr class="grupo"><th colspan="2">Salidas</th></tr>
                <tr><th scope="row">Gastos del vehículo</th><td>{{ c.salidas.gastos | money: true }}</td></tr>
                <tr><th scope="row">Pago a conductores</th><td>{{ c.salidas.pago_conductores | money: true }}</td></tr>
                <tr><th scope="row">Mantenimientos</th><td>{{ c.salidas.mantenimientos | money: true }}</td></tr>
                <tr><th scope="row">Documentos</th><td>{{ c.salidas.documentos | money: true }}</td></tr>
                <tr><th scope="row">Pagos de deudas (quesera y choferes)</th><td>{{ c.salidas.pagos_deudas | money: true }}</td></tr>
                <tr><th scope="row">Retiros de utilidades</th><td>{{ c.salidas.retiros | money: true }}</td></tr>
                <tr class="subtotal sale"><th scope="row">Total salidas</th><td>− {{ c.salidas.total | money: true }}</td></tr>
                <tr class="total final">
                  <th scope="row">Caja al final</th>
                  <td [class.negativa]="negativo(c.caja_final)">{{ c.caja_final | money: true }}</td>
                </tr>
              </tbody>
            </table>
            <p class="nota-flujo">
              Caja al final = caja al empezar + entradas − salidas.
              Lo que puso el chofer o la quesera de su bolsillo no sale de la caja: queda como deuda.
            </p>
          </mat-card>

          <mat-card class="flujo-card">
            <h3>¿Quién puso la plata de los gastos?</h3>
            <p class="chart-sub">Gastos, conductores, mantenimientos y documentos del período</p>
            <table class="flujo">
              <tbody>
                <tr><th scope="row">La caja de la turbo</th><td>{{ c.egresos_por_pagador.caja | money: true }}</td></tr>
                <tr><th scope="row">Los choferes, de su bolsillo</th><td>{{ c.egresos_por_pagador.conductor | money: true }}</td></tr>
                <tr><th scope="row">La quesera</th><td>{{ c.egresos_por_pagador.quesera | money: true }}</td></tr>
                <tr class="total final"><th scope="row">Total de gastos</th><td>{{ c.egresos_por_pagador.total | money: true }}</td></tr>
              </tbody>
            </table>
          </mat-card>
        </div>

        <mat-card class="table-card deudas-card tarjetas">
          <div class="cabeza-tabla">
            <h3>Lo que debe la turbo al {{ fechaCorta(c.hasta) }}</h3>
            <p class="chart-sub">
              Saldo = lo que prestó + los gastos que puso de su bolsillo − lo que ya se le pagó
            </p>
          </div>
          @if (c.estado.deudas.length > 0) {
            <table mat-table [dataSource]="c.estado.deudas">
              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>A quién</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'A quién'">{{ nombreDeuda(fila) }}</td>
                <td mat-footer-cell *matFooterCellDef>Total</td>
              </ng-container>

              <ng-container matColumnDef="prestado">
                <th mat-header-cell *matHeaderCellDef class="num">Prestó</th>
                <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Prestó'">{{ fila.prestado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num">{{ totales().prestado | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="gastos">
                <th mat-header-cell *matHeaderCellDef class="num">Gastos que puso</th>
                <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Gastos que puso'">{{ fila.gastos_pagados | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num">{{ totales().gastos | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="pagado">
                <th mat-header-cell *matHeaderCellDef class="num">Ya se le pagó</th>
                <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Ya se le pagó'">{{ fila.pagado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num">{{ totales().pagado | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="saldo">
                <th mat-header-cell *matHeaderCellDef class="num">Saldo</th>
                <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Saldo'">
                  <span [class.a-favor]="rotulo(fila).aFavor">{{ fila.saldo | money: true }}</span>
                  @if (rotulo(fila).aFavor) {
                    <span class="rotulo-saldo">{{ rotulo(fila).texto }}</span>
                  }
                </td>
                <td mat-footer-cell *matFooterCellDef class="num">{{ c.estado.total_deuda | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let fila" class="col-acciones">
                  @if (puedePagarse(fila)) {
                    <button
                      mat-stroked-button
                      type="button"
                      *hasPermission="'transporte:crear'"
                      (click)="pagarDeuda(fila)"
                    >
                      Pagar
                    </button>
                  }
                </td>
                <td mat-footer-cell *matFooterCellDef class="col-acciones"></td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columnasDeudas"></tr>
              <tr mat-row *matRowDef="let fila; columns: columnasDeudas"></tr>
              <tr mat-footer-row *matFooterRowDef="columnasDeudas"></tr>
            </table>
          } @else {
            <div class="empty-state">
              <mat-icon>handshake</mat-icon>
              <p>La turbo no le debe nada a nadie</p>
            </div>
          }
        </mat-card>

        @if (c.serie.length > 0) {
          <div class="chart-grid">
            <mat-card class="chart-card">
              <h3>Caja de la turbo y lo que debe</h3>
              <p class="chart-sub">Al cierre de cada {{ tramo(c.granularidad) }}</p>
              <div role="img" aria-label="Línea de la caja de la turbo y línea de lo que debe, al cierre de cada tramo del período">
                <app-chart type="line" [data]="cajaChart()" [options]="opcionesLinea" />
              </div>
            </mat-card>

            <mat-card class="chart-card">
              <h3>Entradas y salidas de la caja</h3>
              <p class="chart-sub">Por cada {{ tramo(c.granularidad) }}</p>
              <div role="img" aria-label="Barras de lo que entró y lo que salió de la caja en cada tramo del período">
                <app-chart type="bar" [data]="flujoChart()" [options]="opcionesBarras" />
              </div>
            </mat-card>
          </div>
        }
      } @else if (!cargando() && !errorCarga()) {
        <div class="empty-state">
          <mat-icon>savings</mat-icon>
          <p>{{ problemaDeFechas() ? 'Corrija las fechas para consultar la caja' : 'Elija el rango de fechas para consultar la caja' }}</p>
        </div>
      }

      <h2 class="titulo-seccion">Préstamos, pagos, aportes y retiros</h2>
      <div class="page-toolbar">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Buscar</mat-label>
          <input matInput [formControl]="buscar" placeholder="Concepto o nombre del chofer…" />
          @if (buscar.value) {
            <button matSuffix mat-icon-button aria-label="Limpiar" (click)="buscar.setValue('')">
              <mat-icon>close</mat-icon>
            </button>
          } @else {
            <mat-icon matSuffix>search</mat-icon>
          }
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Qué fue</mat-label>
          <mat-select [formControl]="tipo">
            <mat-option [value]="null">Todos</mat-option>
            <mat-option value="prestamo">Préstamos</mat-option>
            <mat-option value="pago">Pagos de deuda</mat-option>
            <mat-option value="aporte">Aportes</mat-option>
            <mat-option value="retiro">Retiros</mat-option>
          </mat-select>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Con quién</mat-label>
          <mat-select [formControl]="contraparte">
            <mat-option [value]="null">Todos</mat-option>
            <mat-option value="quesera">La quesera</mat-option>
            <mat-option value="admin">El administrador</mat-option>
            <mat-option value="conductor">Choferes</mat-option>
          </mat-select>
        </mat-form-field>
      </div>

      <mat-card class="table-card tarjetas alto-limitado">
        @if (cargandoMovimientos()) {
          <mat-progress-bar mode="indeterminate" />
        }

        @if (!errorMovimientos()) {
          <div class="zona-tabla">
            <table mat-table [dataSource]="movimientos()">
              <ng-container matColumnDef="fecha">
                <th mat-header-cell *matHeaderCellDef>Fecha</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Fecha'">{{ fila.fecha | date: 'dd/MM/yyyy' }}</td>
              </ng-container>

              <ng-container matColumnDef="tipo">
                <th mat-header-cell *matHeaderCellDef>Qué fue</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Qué fue'">
                  {{ etiquetaTipo(fila.tipo) }}
                  <span class="sentido" [class.entra]="entra(fila.tipo)">
                    {{ entra(fila.tipo) ? 'Entra a la caja' : 'Sale de la caja' }}
                  </span>
                </td>
              </ng-container>

              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>Con quién</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Con quién'">{{ nombreMovimiento(fila) }}</td>
              </ng-container>

              <ng-container matColumnDef="vehiculo">
                <th mat-header-cell *matHeaderCellDef>Vehículo</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Vehículo'">{{ fila.vehiculo_placa ?? '—' }}</td>
              </ng-container>

              <ng-container matColumnDef="valor">
                <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Valor'">{{ fila.valor | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="metodo">
                <th mat-header-cell *matHeaderCellDef>Método</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Método'">{{ fila.metodo }}</td>
              </ng-container>

              <ng-container matColumnDef="concepto">
                <th mat-header-cell *matHeaderCellDef>Concepto</th>
                <td mat-cell *matCellDef="let fila" [attr.data-label]="'Concepto'">{{ fila.concepto ?? '—' }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let fila" class="col-acciones">
                  <button
                    mat-icon-button
                    *hasPermission="'transporte:eliminar'"
                    matTooltip="Eliminar"
                    aria-label="Eliminar el movimiento"
                    (click)="eliminar(fila)"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                </td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columnasMovimientos; sticky: true"></tr>
              <tr mat-row *matRowDef="let fila; columns: columnasMovimientos"></tr>
            </table>
          </div>
        }

        @if (errorMovimientos(); as error) {
          <div class="error-state" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <p>{{ error }}</p>
            <p class="aclara">Esto no quiere decir que no haya movimientos: la consulta no alcanzó a llegar.</p>
            <button mat-stroked-button type="button" (click)="cargarMovimientos()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        }

        @if (!cargandoMovimientos() && !errorMovimientos() && movimientos().length === 0) {
          <div class="empty-state">
            <mat-icon>receipt_long</mat-icon>
            <p>No hay movimientos para los filtros seleccionados</p>
          </div>
        }

        <mat-paginator
          [length]="totalMovimientos()"
          [pageIndex]="pagina() - 1"
          [pageSize]="tamanoPagina()"
          [pageSizeOptions]="[10, 20, 50, 100]"
          (page)="cambiarPagina($event)"
          showFirstLastButtons
        />
      </mat-card>
    </div>
  `,
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, `
    .barra-carga { margin-bottom: 16px; }

    .chart-card, .flujo-card, .deudas-card {
      padding: 18px;
      border-radius: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      box-shadow: none;
    }
    .deudas-card { margin-bottom: 24px; }
    /* La tabla de deudas toma el color de su tarjeta: sin una caja blanca dentro de otra gris. */
    .deudas-card table.mat-mdc-table { background: transparent; }
    .fila-flujo { margin-bottom: 24px; align-items: start; }

    h3 { margin: 0; font-size: 0.95rem; font-weight: 500; }
    .chart-sub {
      margin: 2px 0 12px;
      font-size: 0.78rem;
      color: var(--mat-sys-on-surface-variant);
    }

    .titulo-seccion { margin: 24px 0 12px; font-size: 1.1rem; font-weight: 500; }

    /* La tabla de entradas y salidas: una cuenta que se lee de arriba abajo. */
    table.flujo { width: 100%; border-collapse: collapse; }
    table.flujo th, table.flujo td { padding: 6px 0; font-size: 0.9rem; font-weight: 400; text-align: left; }
    table.flujo td { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    table.flujo tr.grupo th {
      padding-top: 14px;
      font-size: 0.78rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--mat-sys-on-surface-variant);
    }
    table.flujo tr.subtotal th, table.flujo tr.subtotal td {
      font-weight: 600;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    table.flujo tr.total th, table.flujo tr.total td { font-weight: 600; }
    /* Lo que entra se lee en verde y lo que sale en rojo, sin leer el signo. */
    table.flujo tr.entra td { color: color-mix(in srgb, #2e9e5b 80%, var(--mat-sys-on-surface)); }
    table.flujo tr.sale td { color: var(--mat-sys-error); }
    table.flujo tr.grupo th { border-top: 0; }
    table.flujo tr.final th, table.flujo tr.final td {
      border-top: 2px solid var(--mat-sys-outline);
      font-size: 1rem;
    }
    .nota-flujo { margin: 12px 0 0; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }

    .cabeza-tabla { padding-bottom: 4px; }
    .a-favor { color: var(--mat-sys-primary); }
    .rotulo-saldo {
      display: block;
      font-size: 0.75rem;
      color: var(--mat-sys-primary);
    }

    .sentido {
      display: block;
      font-size: 0.75rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .sentido.entra { color: var(--mat-sys-primary); }

    /* Sin esto el pie de la tabla de deudas se ve como una fila más. */
    td.mat-mdc-footer-cell, tr.mat-mdc-footer-row td { font-weight: 600; }

    @media (max-width: 700px) {
      /* En tarjeta, la fila de totales conserva su rótulo y sale destacada. */
      .deudas-card tr.mat-mdc-footer-row { display: block; padding: 8px 12px; }
      .deudas-card td.mat-mdc-footer-cell { display: flex; justify-content: space-between; border: 0; padding: 2px 0; }
      .deudas-card td.mat-mdc-footer-cell:empty { display: none; }
    }
  `],
})
export class CajaTurboPage implements OnInit {
  private readonly servicio = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly columnasDeudas = ['quien', 'prestado', 'gastos', 'pagado', 'saldo', 'acciones'];
  readonly columnasMovimientos = [
    'fecha', 'tipo', 'quien', 'vehiculo', 'valor', 'metodo', 'concepto', 'acciones',
  ];

  readonly vehiculos = signal<Vehiculo[]>([]);
  readonly caja = signal<CajaTurbo | null>(null);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se pintan cifras: unas viejas sobre
   * un fallo de red se leerían como las del rango recién pedido.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly problemaDeFechas = signal<ProblemaDelRango | null>(null);

  readonly movimientos = signal<MovimientoTurbo[]>([]);
  readonly totalMovimientos = signal(0);
  readonly cargandoMovimientos = signal(false);
  readonly errorMovimientos = signal<string | null>(null);
  readonly pagina = signal(1);
  readonly tamanoPagina = signal(20);

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly tipo = new FormControl<string | null>(null);
  readonly contraparte = new FormControl<string | null>(null);
  readonly vehiculoId = new FormControl<string | null>(null);
  readonly desde = new FormControl<Date | null>(primerDiaDelMes());
  readonly hasta = new FormControl<Date | null>(hoyDate());

  /** Contadores de peticiones: la respuesta de una consulta vieja no pisa la de la última. */
  private turnoCaja = 0;
  private turnoMovimientos = 0;

  /** Saldo con la quesera y con los choferes (suman el total que dice el servidor). */
  readonly deudas = computed(() => resumenDeDeudas(this.caja()?.estado.deudas ?? []));

  /** Totales por columna de la tabla de deudas, sumados exacto en centavos. */
  readonly totales = computed(() => {
    const filas = this.caja()?.estado.deudas ?? [];
    return {
      prestado: sumarMontos(filas.map((d) => d.prestado)),
      gastos: sumarMontos(filas.map((d) => d.gastos_pagados)),
      pagado: sumarMontos(filas.map((d) => d.pagado)),
    };
  });

  readonly cajaChart = computed(() => {
    const c = this.caja();
    return datosCajaYDeuda(c?.serie ?? [], c?.granularidad ?? 'dia');
  });
  readonly flujoChart = computed(() => {
    const c = this.caja();
    return datosEntradasSalidas(c?.serie ?? [], c?.granularidad ?? 'dia');
  });
  readonly opcionesLinea = opcionesDePesos();
  readonly opcionesBarras = opcionesDePesos();

  constructor() {
    const filtrosDeCaja: AbstractControl[] = [this.vehiculoId, this.desde, this.hasta];
    for (const control of filtrosDeCaja) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    }
    const filtrosDeLista: AbstractControl[] = [this.tipo, this.contraparte];
    for (const control of filtrosDeLista) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargarMovimientos());
    }
    this.buscar.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.recargarMovimientos());

    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => this.vehiculos.set(pagina.items),
      () => this.vehiculos.set([]),
    );
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.caja',
      {
        vehiculoId: this.vehiculoId,
        desde: this.desde,
        hasta: this.hasta,
        buscar: this.buscar,
        tipo: this.tipo,
        contraparte: this.contraparte,
      },
      this.destroyRef,
    );
    this.recargar();
  }

  /** Cambió el vehículo o las fechas: cifras, gráficas y lista de movimientos de nuevo. */
  recargar(): void {
    this.pagina.set(1);
    void this.cargar();
    void this.cargarMovimientos();
  }

  recargarMovimientos(): void {
    this.pagina.set(1);
    void this.cargarMovimientos();
  }

  /** Cifras y gráficas del período. Sin consultar mientras las fechas no sirvan. */
  async cargar(): Promise<void> {
    const mia = ++this.turnoCaja;
    this.errorCarga.set(null);
    const problema = problemaDelRango(this.desde, this.hasta);
    this.problemaDeFechas.set(problema);
    const desde = dateToIso(this.desde.value);
    const hasta = dateToIso(this.hasta.value);
    // El servidor exige el rango completo; con fechas que no sirven no hay nada que consultar, y
    // las cifras de antes no son de este rango.
    if (problema || !desde || !hasta) {
      this.caja.set(null);
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    try {
      const datos = await firstValueFrom(this.servicio.caja(desde, hasta, this.vehiculoId.value));
      if (mia === this.turnoCaja) this.caja.set(datos);
    } catch (err) {
      if (mia === this.turnoCaja) {
        this.caja.set(null);
        this.errorCarga.set(
          detalleDeError(
            err,
            'No se pudo cargar la caja de la turbo. Revise la conexión e intente de nuevo.',
          ),
        );
      }
    } finally {
      if (mia === this.turnoCaja) this.cargando.set(false);
    }
  }

  async cargarMovimientos(): Promise<void> {
    const mia = ++this.turnoMovimientos;
    this.errorMovimientos.set(null);
    if (problemaDelRango(this.desde, this.hasta)) {
      this.movimientos.set([]);
      this.totalMovimientos.set(0);
      this.cargandoMovimientos.set(false);
      return;
    }
    this.cargandoMovimientos.set(true);
    try {
      const respuesta = await firstValueFrom(
        this.servicio.movimientos({
          page: this.pagina(),
          page_size: this.tamanoPagina(),
          search: this.buscar.value || null,
          vehiculo_id: this.vehiculoId.value,
          tipo: this.tipo.value,
          contraparte: this.contraparte.value,
          desde: dateToIso(this.desde.value),
          hasta: dateToIso(this.hasta.value),
        }),
      );
      if (mia !== this.turnoMovimientos) return;
      this.movimientos.set(respuesta.items);
      this.totalMovimientos.set(respuesta.total);
    } catch (err) {
      if (mia !== this.turnoMovimientos) return;
      // Se limpia lo anterior: filas viejas se leerían como si fueran de estos filtros.
      this.movimientos.set([]);
      this.totalMovimientos.set(0);
      this.errorMovimientos.set(
        detalleDeError(
          err,
          'No se pudieron cargar los movimientos. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      if (mia === this.turnoMovimientos) this.cargandoMovimientos.set(false);
    }
  }

  cambiarPagina(evento: PageEvent): void {
    this.pagina.set(evento.pageIndex + 1);
    this.tamanoPagina.set(evento.pageSize);
    void this.cargarMovimientos();
  }

  // ------------------------------------------------------------------ acciones
  registrarPrestamo(): void {
    this.abrirMovimiento({ tipo: 'prestamo', vehiculoId: this.vehiculoId.value });
  }

  /** «Pagar deuda» del encabezado (sin fila) o «Pagar» de una fila de la tabla de deudas. */
  pagarDeuda(fila?: DeudaTurbo): void {
    this.abrirMovimiento({
      tipo: 'pago',
      vehiculoId: this.vehiculoId.value,
      contraparte: fila ? (fila.contraparte as ContraparteTurbo) : undefined,
      contraparteNombre: fila?.nombre ?? null,
      // El diálogo lo recorta a lo que de verdad se debe hoy.
      valor: fila ? aNumero(fila.saldo) : null,
    });
  }

  otroMovimiento(tipo: 'aporte' | 'retiro'): void {
    this.abrirMovimiento({ tipo, vehiculoId: this.vehiculoId.value });
  }

  private abrirMovimiento(data: {
    tipo: TipoMovimientoTurbo;
    vehiculoId: string | null;
    contraparte?: ContraparteTurbo;
    contraparteNombre?: string | null;
    valor?: number | null;
  }): void {
    this.dialog
      .open(MovimientoFormDialog, { width: '600px', maxWidth: '95vw', data })
      .afterClosed()
      .subscribe((movimiento?: MovimientoTurbo) => {
        if (!movimiento) return;
        this.despuesDeRegistrar(movimiento);
      });
  }

  /**
   * Las cifras y la lista son del período que se está viendo. Un movimiento con fecha FUERA de él
   * no cambiaría nada en pantalla, y quien lo registró creería que no se guardó. Por eso se amplía
   * el período hasta incluirlo y se dice. (Cambiar una fecha ya recarga todo por su cuenta.)
   */
  private despuesDeRegistrar(movimiento: MovimientoTurbo): void {
    const fecha = isoToDate(movimiento.fecha);
    const hasta = dateToIso(this.hasta.value);
    const desde = dateToIso(this.desde.value);
    let ampliado = false;
    if (fecha && hasta && movimiento.fecha > hasta) {
      this.hasta.setValue(fecha);
      ampliado = true;
    } else if (fecha && desde && movimiento.fecha < desde) {
      this.desde.setValue(fecha);
      ampliado = true;
    }
    if (ampliado) {
      this.snackbar.open(
        `Movimiento registrado con fecha ${comoFecha(movimiento.fecha)}: se amplió el período para que lo vea.`,
        'OK',
        { duration: 6000 },
      );
      return;
    }
    this.snackbar.open('Movimiento registrado', 'OK', { duration: 3000 });
    this.recargar();
  }

  eliminar(fila: MovimientoTurbo): void {
    const quien = nombreDeLaContraparte(fila.contraparte, fila.contraparte_nombre);
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar movimiento',
          mensaje:
            `Se borrará el ${this.etiquetaTipo(fila.tipo).toLowerCase()} de ` +
            `${pesosExactos(fila.valor)} del ${comoFecha(fila.fecha)} (${quien}). ` +
            'Esto cambia la caja y lo que debe la turbo.',
          accion: 'Eliminar',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado?: boolean) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarMovimiento(fila.id));
          this.snackbar.open('Movimiento eliminado', 'OK', { duration: 3000 });
          this.recargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el movimiento');
        }
      });
  }

  // ------------------------------------------------------------------- helpers
  negativo(valor: Monto): boolean {
    return centavos(aNumero(valor)) < 0;
  }

  /** 'yyyy-MM-dd' → 'dd/MM/yyyy' sin pasar por Date (no se corre un día por la zona). */
  fechaCorta(iso: string): string {
    return comoFecha(iso);
  }

  tramo(granularidad: GranularidadCaja): string {
    return TRAMO[granularidad];
  }

  nombreDeuda(fila: DeudaTurbo): string {
    return nombreDeLaContraparte(fila.contraparte, fila.nombre);
  }

  rotulo(fila: DeudaTurbo) {
    return rotuloDelSaldo(fila.saldo);
  }

  /** Solo se ofrece «Pagar» donde la turbo de verdad debe algo: el servidor rechaza lo demás. */
  puedePagarse(fila: DeudaTurbo): boolean {
    return centavos(aNumero(fila.saldo)) > 0;
  }

  llave(fila: DeudaTurbo): string {
    return llaveDeDeuda(fila.contraparte, fila.nombre);
  }

  etiquetaTipo(tipo: string): string {
    return ETIQUETAS_MOVIMIENTO[tipo as TipoMovimientoTurbo] ?? tipo;
  }

  entra(tipo: string): boolean {
    return entraALaCaja(tipo);
  }

  nombreMovimiento(fila: MovimientoTurbo): string {
    return nombreDeLaContraparte(fila.contraparte, fila.contraparte_nombre);
  }
}
