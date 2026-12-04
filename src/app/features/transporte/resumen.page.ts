import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { ChartData, ChartOptions, Scale } from 'chart.js';
import { firstValueFrom } from 'rxjs';

import {
  AnalisisTransporte,
  CajaTurbo,
  ClienteAnalisis,
  Monto,
  ResumenTransporte,
  Vehiculo,
} from '../../core/models';
import { AppChart, CHART_COLORS } from '../../shared/chart';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { PageHeader } from '../../shared/page-header';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { detalleDeError } from '../../shared/errores-ui';
import {
  MAX_VIAJES_EN_GRAFICA,
  aNumero,
  centavos,
  datosCajaYDeuda,
  datosClientes,
  datosEgresosPorRubro,
  datosEntradasSalidas,
  datosUtilidadPorRuta,
  datosUtilidadPorViaje,
  indicadoresDeTransporte,
  nombreDelCliente,
  opcionesDePesos,
  sumarMontos,
  textoPorcentaje,
  totalEgresosDe,
  utilidadPorRuta,
  viajesSinOdometro,
} from './caja-calculos';
import { ESTILOS_BARRA_FILTROS, ESTILOS_CIFRAS } from './estilos-transporte';
import { CajaTurboService } from './caja.service';
import { ETIQUETAS_CATEGORIA_GASTO } from './transporte-gastos.service';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

/** Primer día del mes actual: el rango por defecto del resumen es "este mes". */
function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}

/** Tablero de rentabilidad del transporte: tarjetas del período, caja de la turbo y gráficas. */
@Component({
  selector: 'app-transporte-resumen',
  imports: [
    ReactiveFormsModule, RouterLink, DatePipe,
    MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule,
    MatDatepickerModule, MatTableModule,
    PageHeader, AppChart, MoneyPipe, CantidadPipe, RangoFechasRapido,
  ],
  template: `
    <div class="page pagina-transporte">
      <app-page-header
        titulo="Resumen de transporte"
        subtitulo="Rentabilidad de los viajes de la turbo en el período"
      />

      <!-- En el celular: Vehículo a ancho completo, Desde/Hasta de a dos y los rangos rápidos en una
           fila que se desliza (ver _transporte-movil.scss). Cada fecha abre su calendario al tocar el
           campo (el icono del calendario se oculta allí, por eso el (click) del input es obligatorio). -->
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
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Desde</mat-label>
          <input matInput [matDatepicker]="pDesde" (click)="pDesde.open()" [formControl]="desde" />
          <mat-datepicker-toggle matSuffix [for]="pDesde" />
          <mat-datepicker #pDesde />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Hasta</mat-label>
          <input matInput [matDatepicker]="pHasta" (click)="pHasta.open()" [formControl]="hasta" />
          <mat-datepicker-toggle matSuffix [for]="pHasta" />
          <mat-datepicker #pHasta />
        </mat-form-field>
        <app-rango-fechas-rapido [desde]="desde" [hasta]="hasta" />
      </div>

      @if (cargando() || cargandoCaja() || cargandoAnalisis()) {
        <mat-progress-bar mode="indeterminate" class="barra-carga" />
      }

      @if (errorCarga(); as error) {
        <div class="error-state" role="alert">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          <p>{{ error }}</p>
          <button mat-stroked-button type="button" (click)="cargar()">
            <mat-icon>refresh</mat-icon> Reintentar
          </button>
        </div>
      }

      @if (resumen(); as r) {
        <!-- Cifras del período. En el celular se reordenan sin tocar el escritorio: primero la utilidad
             neta (a ancho completo), luego ingresos y queso propio, los gastos con su desglose, y al
             final por cobrar y viajes (kpi-primero / kpi-al-final, ver los estilos de abajo). -->
        <div class="kpi-grid">
          <mat-card class="total-card tono-dato kpi-al-final">
            <mat-icon class="icono" aria-hidden="true">local_shipping</mat-icon>
            <p class="titulo">Viajes realizados</p>
            <p class="valor">{{ r.viajes_realizados }}</p>
            <p class="sub">
              {{ r.kilos_transportados | cantidad: 'kg' : 2 }} transportados ·
              {{ kilometros(r.kilometros) }} recorridos
            </p>
          </mat-card>

          <mat-card class="total-card tono-ingreso">
            <mat-icon class="icono" aria-hidden="true">trending_up</mat-icon>
            <p class="titulo">Ingresos de terceros</p>
            <p class="valor">{{ r.ingresos_terceros | money }}</p>
            <p class="sub">Fletes cobrados a clientes</p>
          </mat-card>

          <mat-card class="total-card tono-neto">
            <mat-icon class="icono" aria-hidden="true">inventory_2</mat-icon>
            <p class="titulo">Queso propio (interno)</p>
            <p class="valor">{{ r.ingresos_internos | money }}</p>
            <p class="sub">Valorado a tarifa por kilo; no genera cartera</p>
          </mat-card>

          <mat-card class="total-card tono-gasto kpi-ancho">
            <mat-icon class="icono" aria-hidden="true">receipt_long</mat-icon>
            <p class="titulo">Gastos del período</p>
            <p class="valor">{{ totalEgresos(r) | money }}</p>
            <p class="sub">
              Vehículo {{ r.total_gastos | money }} ·
              Conductores {{ r.total_pago_conductores | money }} ·
              Mantenimientos {{ r.total_mantenimientos | money }} ·
              Documentos {{ r.total_documentos | money }}
            </p>
          </mat-card>

          <mat-card class="total-card tono-caja kpi-primero kpi-ancho">
            <mat-icon class="icono" aria-hidden="true">savings</mat-icon>
            <p class="titulo">Utilidad neta</p>
            <p class="valor" [class.negativa]="negativo(r.utilidad_neta)">
              {{ r.utilidad_neta | money }}
            </p>
            <p class="sub">
              Operativa {{ r.utilidad_operativa | money }}, menos mantenimientos y documentos
            </p>
          </mat-card>

          <a class="kpi-enlace kpi-al-final" routerLink="/transporte/cartera" matTooltip="Abrir la cartera de fletes">
            <mat-card class="total-card tono-cobrar">
              <mat-icon class="icono" aria-hidden="true">request_quote</mat-icon>
              <p class="titulo">Por cobrar hoy</p>
              <p class="valor">{{ r.por_cobrar | money: true }}</p>
              <p class="sub">Cartera total de fletes, no solo del rango</p>
            </mat-card>
          </a>
        </div>

        <!-- ------------------------------------------------ la caja de la turbo -->
        <h2 class="titulo-seccion">La caja de la turbo</h2>
        <!-- Las tres cifras de la posición neta, a la vista: caja + por cobrar − lo que debe, TODAS al
             final del rango. El «Por cobrar hoy» de arriba es la cartera de hoy: si el rango termina
             antes y después se cobró o se facturó algo, no es la que suma la posición neta. -->
        @if (caja(); as c) {
          <div class="kpi-grid">
            <mat-card class="total-card tono-caja kpi-ancho">
              <mat-icon class="icono" aria-hidden="true">account_balance_wallet</mat-icon>
              <p class="titulo">Caja de la turbo</p>
              <p class="valor" [class.negativa]="negativo(c.estado.caja)">{{ c.estado.caja | money: true }}</p>
              <p class="sub">Efectivo que debería haber al final del rango</p>
            </mat-card>
            <mat-card class="total-card tono-cobrar">
              <mat-icon class="icono" aria-hidden="true">request_quote</mat-icon>
              <p class="titulo">Por cobrar al {{ c.hasta | date: 'dd/MM/yyyy' }}</p>
              <p class="valor">{{ c.estado.por_cobrar | money: true }}</p>
              <p class="sub">Cartera de fletes a esa fecha: la que suma la posición neta</p>
            </mat-card>
            <mat-card class="total-card tono-deuda">
              <mat-icon class="icono" aria-hidden="true">money_off</mat-icon>
              <p class="titulo">Debe la turbo</p>
              <p class="valor">{{ c.estado.total_deuda | money: true }}</p>
              <p class="sub">Lo que aún debe de lo que le prestaron, le pusieron o le fiaron</p>
            </mat-card>
            <mat-card class="total-card tono-neto kpi-ancho">
              <mat-icon class="icono" aria-hidden="true">account_balance</mat-icon>
              <p class="titulo">Posición neta</p>
              <p class="valor" [class.negativa]="negativo(c.estado.posicion_neta)">
                {{ c.estado.posicion_neta | money: true }}
              </p>
              <p class="sub">Caja + por cobrar al {{ c.hasta | date: 'dd/MM/yyyy' }} − lo que debe la turbo</p>
            </mat-card>
            <a class="kpi-enlace kpi-ancho" routerLink="/transporte/caja" matTooltip="Abrir caja y deudas">
              <mat-card class="total-card tono-dato">
                <mat-icon class="icono" aria-hidden="true">swap_horiz</mat-icon>
                <p class="titulo">Caja y deudas</p>
                <p class="valor enlace-valor">Ver el detalle <mat-icon>arrow_forward</mat-icon></p>
                <p class="sub">Préstamos, pagos y deudas con cada persona</p>
              </mat-card>
            </a>
          </div>
        } @else if (errorCaja(); as error) {
          <div class="aviso-seccion" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <span>{{ error }}</span>
            <button mat-stroked-button type="button" (click)="reintentarCaja()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        }

        <!-- ------------------------------------------------------- indicadores -->
        @if (indicadores(); as ind) {
          <h2 class="titulo-seccion">Indicadores del período</h2>
          <div class="kpi-grid">
            <mat-card class="total-card tono-neto kpi-primero">
              <mat-icon class="icono" aria-hidden="true">percent</mat-icon>
              <p class="titulo">Margen</p>
              <p class="valor" [class.negativa]="ind.margenPct !== null && ind.margenPct < 0">{{ porcentaje(ind.margenPct) }}</p>
              <p class="sub">Utilidad neta ÷ ingresos{{ ind.margenPct === null ? ' · sin ingresos en el período' : '' }}</p>
            </mat-card>
            <mat-card class="total-card tono-ingreso">
              <mat-icon class="icono" aria-hidden="true">trending_up</mat-icon>
              <p class="titulo">Ingreso por km</p>
              <p class="valor">{{ ind.ingresoPorKm | money: true }}</p>
              <p class="sub">Ingresos ÷ kilómetros recorridos{{ ind.ingresoPorKm === null ? ' · sin kilómetros registrados' : '' }}</p>
            </mat-card>
            <mat-card class="total-card tono-gasto">
              <mat-icon class="icono" aria-hidden="true">local_gas_station</mat-icon>
              <p class="titulo">Costo por km</p>
              <p class="valor">{{ ind.costoPorKm | money: true }}</p>
              <p class="sub">Gastos de todo tipo ÷ kilómetros{{ ind.costoPorKm === null ? ' · sin kilómetros registrados' : '' }}</p>
            </mat-card>
            <mat-card class="total-card tono-ingreso">
              <mat-icon class="icono" aria-hidden="true">scale</mat-icon>
              <p class="titulo">Ingreso por kilo</p>
              <p class="valor">{{ ind.ingresoPorKilo | money: true }}</p>
              <p class="sub">Ingresos ÷ kilos transportados{{ ind.porKiloNoAplica ? ' · no se calcula: hay fletes sin kilos (cajas, otras unidades o precio fijo sin kilos)' : (ind.ingresoPorKilo === null ? ' · sin kilos en el período' : '') }}</p>
            </mat-card>
            <mat-card class="total-card tono-gasto">
              <mat-icon class="icono" aria-hidden="true">scale</mat-icon>
              <p class="titulo">Costo por kilo</p>
              <p class="valor">{{ ind.costoPorKilo | money: true }}</p>
              <p class="sub">Gastos de todo tipo ÷ kilos transportados{{ ind.porKiloNoAplica ? ' · no se calcula: hay fletes sin kilos (cajas, otras unidades o precio fijo sin kilos)' : (ind.costoPorKilo === null ? ' · sin kilos en el período' : '') }}</p>
            </mat-card>
            <mat-card class="total-card tono-caja kpi-segundo">
              <mat-icon class="icono" aria-hidden="true">functions</mat-icon>
              <p class="titulo">Utilidad promedio por viaje</p>
              <p class="valor" [class.negativa]="ind.utilidadPorViaje !== null && ind.utilidadPorViaje < 0">{{ ind.utilidadPorViaje | money }}</p>
              <p class="sub">Utilidad neta ÷ viajes realizados{{ ind.utilidadPorViaje === null ? ' · sin viajes en el período' : '' }}</p>
            </mat-card>
          </div>
          @if (sinOdometro() > 0) {
            <p class="aviso-indicadores" role="status">
              <mat-icon aria-hidden="true">info</mat-icon>
              {{ sinOdometro() }} de {{ totalViajes() }} viajes no tienen los dos odómetros: los valores «por km»
              salen más altos de lo real, porque los ingresos y gastos son de todos los viajes.
            </p>
          }
        }

        <div class="chart-grid">
          <mat-card class="chart-card">
            <h3>Ingresos, gastos y utilidad por mes</h3>
            <p class="chart-sub">Meses del rango consultado</p>
            @if (r.serie_mensual.length > 0) {
              <app-chart type="bar" [data]="serieChart()" [options]="opcionesSerie" />
            } @else {
              <p class="sin-datos">Sin movimientos en el período</p>
            }
          </mat-card>

          <mat-card class="chart-card">
            <h3>Gastos del vehículo por categoría</h3>
            <p class="chart-sub">No incluye conductores, mantenimientos ni documentos</p>
            @if (categoriasConGasto().length > 0) {
              <app-chart type="doughnut" [data]="gastosChart()" [options]="opcionesDona" [style.--alto-grafica]="altoDona()" />
            } @else {
              <p class="sin-datos">Sin gastos del vehículo en el período</p>
            }
          </mat-card>
        </div>

        <!-- --------------------------------------------- gráficas de la caja -->
        @if (caja(); as c) {
          @if (c.serie.length > 0) {
            <h2 class="titulo-seccion">Cómo se mueve la plata</h2>
            <div class="chart-grid">
              <mat-card class="chart-card">
                <h3>Caja de la turbo y lo que debe</h3>
                <p class="chart-sub">Al cierre de cada {{ tramo(c) }}</p>
                <div role="img" aria-label="Línea de la caja de la turbo y línea de lo que debe, al cierre de cada tramo del rango">
                  <app-chart type="line" [data]="cajaChart()" [options]="opcionesLinea" />
                </div>
              </mat-card>

              <mat-card class="chart-card">
                <h3>Entradas y salidas de la caja</h3>
                <p class="chart-sub">Por cada {{ tramo(c) }}</p>
                <div role="img" aria-label="Barras de lo que entró y lo que salió de la caja en cada tramo del rango">
                  <app-chart type="bar" [data]="flujoChart()" [options]="opcionesBarras" />
                </div>
              </mat-card>

              @if (rubrosChart().datasets.length > 0) {
                <mat-card class="chart-card ancho">
                  <h3>Gastos por rubro</h3>
                  <p class="chart-sub">
                    Todo lo que gastó el vehículo en cada {{ tramo(c) }}, sin importar quién puso la plata
                  </p>
                  <div role="img" aria-label="Barras apiladas de los gastos por rubro en cada tramo del rango">
                    <app-chart type="bar" [data]="rubrosChart()" [options]="opcionesApiladas" />
                  </div>
                </mat-card>
              }
            </div>
          }
        }

        <!-- ------------------------------------------- por viaje, ruta y cliente -->
        @if (analisis(); as a) {
          <h2 class="titulo-seccion">Por viaje, por ruta y por cliente</h2>
          <div class="chart-grid">
            @if (a.viajes.length > 0) {
              <mat-card class="chart-card ancho">
                <h3>Utilidad de cada viaje</h3>
                <p class="chart-sub">
                  Azul: ganó · Rojo: perdió
                  @if (utilidadViajes().omitidos > 0) {
                    · Se muestran los últimos {{ maxViajes }} de {{ a.viajes.length }}; los
                    {{ utilidadViajes().omitidos }} anteriores están en la lista de viajes.
                  }
                </p>
                <div role="img" aria-label="Barras con la utilidad de cada viaje, en rojo los que perdieron">
                  <app-chart type="bar" [data]="utilidadViajes().datos" [options]="opcionesUtilidad" />
                </div>
              </mat-card>

              <mat-card class="chart-card">
                <h3>Utilidad por ruta</h3>
                <p class="chart-sub">Suma de la utilidad de los viajes de cada origen → destino</p>
                <div role="img" aria-label="Barras horizontales con la utilidad de cada ruta">
                  <app-chart type="bar" [data]="rutasChart()" [options]="opcionesRutas" [style.--alto-grafica]="altoRutas()" />
                </div>
              </mat-card>
            } @else {
              <mat-card class="chart-card ancho">
                <h3>Utilidad de cada viaje</h3>
                <p class="sin-datos">No salió ningún viaje en el período</p>
              </mat-card>
            }

            @if (clientesChart().labels?.length) {
              <mat-card class="chart-card">
                <h3>Lo que debe y lo que ya pagó cada cliente</h3>
                <p class="chart-sub">Fletes del período; la barra completa es lo facturado</p>
                <div role="img" aria-label="Barras horizontales con lo que cada cliente ya pagó y lo que aún debe">
                  <app-chart type="bar" [data]="clientesChart()" [options]="opcionesClientes" [style.--alto-grafica]="altoClientes()" />
                </div>
              </mat-card>
            }
          </div>

          @if (a.clientes.length > 0) {
            <!-- Los kilos van con sus DOS decimales (los que guarda la base): con uno solo cada renglón se
                 redondea por su lado y la columna deja de sumar el Total.
                 Tabla de clientes: en el celular cada cliente es una ficha (nombre y nº de fletes arriba,
                 kilos y facturado, y lo que ya pagó / lo que aún debe); el queso propio no muestra los
                 «—» de pagó/debe. El total queda como franja resumen. En escritorio las clases f-* no
                 hacen nada. -->
            <mat-card class="table-card fichas clientes-card">
              <h3>Clientes del período</h3>
              <p class="chart-sub">El queso propio no se cobra: su valor es solo una referencia para medir la rentabilidad</p>
              <table mat-table [dataSource]="a.clientes">
                <ng-container matColumnDef="cliente">
                  <th mat-header-cell *matHeaderCellDef>Cliente</th>
                  <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'Cliente'">
                    @if (fila.es_interno) {
                      <em>{{ nombreCliente(fila) }}</em>
                    } @else {
                      {{ fila.cliente_nombre }}
                    }
                  </td>
                  <td mat-footer-cell *matFooterCellDef>
                    Total
                    @if (hayQuesoPropio()) {
                      <span class="nota-total">incluye el queso propio, solo como referencia</span>
                    }
                  </td>
                </ng-container>
                <ng-container matColumnDef="servicios">
                  <th mat-header-cell *matHeaderCellDef class="num">Fletes</th>
                  <td mat-cell *matCellDef="let fila" class="num f-meta" [attr.data-label]="'Fletes'">{{ fila.servicios }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Fletes'">{{ totalesClientes().servicios }}</td>
                </ng-container>
                <ng-container matColumnDef="kilos">
                  <th mat-header-cell *matHeaderCellDef class="num">Kilos</th>
                  <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Kilos'">{{ fila.kilos | cantidad: 'kg' : 2 }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Kilos'">{{ totalesClientes().kilos | cantidad: 'kg' : 2 }}</td>
                </ng-container>
                <ng-container matColumnDef="facturado">
                  <th mat-header-cell *matHeaderCellDef class="num">Facturado</th>
                  <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Facturado'">{{ fila.facturado | money: true }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Facturado'">{{ totalesClientes().facturado | money: true }}</td>
                </ng-container>
                <ng-container matColumnDef="abonado">
                  <th mat-header-cell *matHeaderCellDef class="num">Ya pagó</th>
                  <td mat-cell *matCellDef="let fila" class="num" [class.f-vacia]="fila.es_interno" [attr.data-label]="'Ya pagó'">
                    {{ fila.es_interno ? '—' : (fila.abonado | money: true) }}
                  </td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Ya pagó'">{{ totalesClientes().abonado | money: true }}</td>
                </ng-container>
                <ng-container matColumnDef="saldo">
                  <th mat-header-cell *matHeaderCellDef class="num">Aún debe</th>
                  <td mat-cell *matCellDef="let fila" class="num f-fuerte" [class.f-vacia]="fila.es_interno" [attr.data-label]="'Aún debe'">
                    {{ fila.es_interno ? '—' : (fila.saldo | money: true) }}
                  </td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Aún debe'">{{ totalesClientes().saldo | money: true }}</td>
                </ng-container>

                <tr mat-header-row *matHeaderRowDef="columnasClientes"></tr>
                <tr mat-row *matRowDef="let fila; columns: columnasClientes"></tr>
                <tr mat-footer-row *matFooterRowDef="columnasClientes"></tr>
              </table>
            </mat-card>
          }
        } @else if (errorAnalisis(); as error) {
          <div class="aviso-seccion" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <span>{{ error }}</span>
            <button mat-stroked-button type="button" (click)="reintentarAnalisis()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        }
      } @else if (!cargando() && !errorCarga()) {
        <div class="empty-state">
          <mat-icon>insights</mat-icon>
          <p>Seleccione el rango de fechas para consultar el resumen</p>
        </div>
      }
    </div>
  `,
  styles: [ESTILOS_CIFRAS, ESTILOS_BARRA_FILTROS, `
    .barra-carga { margin-bottom: 16px; }

    .titulo-seccion { margin: 8px 0 12px; font-size: 1.1rem; font-weight: 500; }

    // El aviso de una sección que no se pudo consultar: el resto del tablero sigue en pie.
    .aviso-seccion {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 24px;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 0.88rem;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    .aviso-indicadores {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: -12px 0 24px;
      font-size: 0.8rem;
      color: var(--mat-sys-on-surface-variant);

      mat-icon { flex-shrink: 0; width: 18px; height: 18px; font-size: 18px; }
    }

    .chart-grid { margin-bottom: 24px; }

    .chart-card {
      padding: 16px;

      h3 { margin: 0; font-size: 0.95rem; font-weight: 500; }

      .chart-sub {
        margin: 2px 0 12px;
        font-size: 0.78rem;
        color: var(--mat-sys-on-surface-variant);
      }

      .sin-datos {
        margin: 0;
        padding: 48px 0;
        text-align: center;
        color: var(--mat-sys-on-surface-variant);
      }
    }
    // Las gráficas con muchas barras ocupan todo el ancho.
    .chart-card.ancho { grid-column: 1 / -1; }

    .clientes-card {
      padding: 16px;
      margin-bottom: 24px;

      h3 { margin: 0; font-size: 0.95rem; font-weight: 500; }
      .chart-sub { margin: 2px 0 12px; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }
    }
    td.mat-mdc-footer-cell { font-weight: 600; }
    .nota-total {
      display: block;
      font-size: 0.72rem;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }

    // ------------------------------------------------------------------- celular
    // Lo común (cuadrícula de cifras, filtros, fichas) está en _transporte-movil.scss; aquí solo lo
    // propio de este tablero. Escritorio y tablet no cambian: todo vive dentro de esta media query.
    @media (max-width: 700px) {
      .barra-carga { margin-bottom: 12px; }

      // La tarjeta de filtros trae relleno de escritorio (14 16 6): con la cuadrícula del celular el
      // borde de abajo quedaba más corto que los demás.
      .page-toolbar { padding: 12px; }

      // Orden de las cifras en el celular (en escritorio siguen en el orden del HTML): lo más
      // importante arriba. Se usa «order» en vez de mover el HTML para no alterar el escritorio.
      .kpi-primero { order: -2; }
      .kpi-segundo { order: -1; }
      .kpi-al-final { order: 1; }

      // Las cifras que ocupan el ancho completo se leen más grandes que las de media fila.
      .kpi-grid .kpi-ancho .valor:not(.enlace-valor) { font-size: 1.5rem; }
      // El texto de apoyo de cada cifra se lee completo (el desglose de los gastos, el «sin
      // kilómetros registrados»…): ya no se corta a tres renglones.
      .kpi-grid .total-card .titulo { font-size: 0.7rem; }
      .kpi-grid .total-card .sub {
        display: block;
        overflow: visible;
        -webkit-line-clamp: unset;
        font-size: 0.75rem;
      }
      // Sin «hover» pegado en pantalla táctil: el toque se nota con :active.
      @media (hover: none) {
        .kpi-enlace:hover .total-card,
        .kpi-enlace:focus-visible .total-card { transform: none; box-shadow: none; }
        .kpi-enlace:active .total-card { transform: scale(0.985); }
      }

      .titulo-seccion { margin: 20px 0 10px; font-size: 1.05rem; }

      .aviso-seccion {
        margin-bottom: 16px;
        padding: 12px;
        gap: 8px 10px;

        span { flex: 1 1 0; min-width: 0; }
        button { flex: 1 1 100%; min-height: 44px; }
      }
      .aviso-indicadores { margin: -6px 0 16px; }

      // Gráficas: una por fila y sin dejar que el lienzo ensanche la columna (con «1fr» el mínimo es
      // el ancho del canvas y la tarjeta se salía de la pantalla).
      .chart-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; margin-bottom: 8px; }
      .chart-card {
        min-width: 0;
        padding: 12px;

        .chart-sub { margin-bottom: 8px; font-size: 0.8rem; }
        .sin-datos { padding: 32px 0; }
      }

      // Clientes: las fichas son las tarjetas, así que la tarjeta contenedora no lleva relleno.
      .clientes-card.clientes-card {
        padding: 0;
        margin: 20px 0 16px;

        h3 { margin: 0 2px; font-size: 1.05rem; }
        .chart-sub { margin: 2px 2px 12px; font-size: 0.8rem; }

        // El nº de fletes, pegado al borde derecho de la ficha, frente al nombre.
        td.mat-mdc-cell.f-meta { align-items: flex-end; justify-self: end; text-align: right; }

        // Franja del total: «Total» y nº de fletes arriba; luego kilos / facturado y ya pagó / aún debe,
        // en el mismo reparto de las fichas.
        tr.mat-mdc-footer-row {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 8px 10px;

          td.mat-mdc-footer-cell:nth-child(1) { grid-column: span 4; &::before { display: none; } }
          td.mat-mdc-footer-cell:nth-child(2) { grid-column: span 2; align-items: flex-end; justify-self: end; }
          td.mat-mdc-footer-cell:nth-child(n + 3) { grid-column: span 3; }
        }
      }
    }
  `],
})
export class TransporteResumenPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly cajaService = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly resumen = signal<ResumenTransporte | null>(null);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se pintan tarjetas
   * ni gráficas: cifras de rentabilidad viejas sobre un fallo de red se leerían
   * como si fueran del rango recién pedido.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly vehiculos = signal<Vehiculo[]>([]);

  /** La caja de la turbo en el rango (GET /transporte/caja). Falla aparte del resumen. */
  readonly caja = signal<CajaTurbo | null>(null);
  readonly cargandoCaja = signal(false);
  readonly errorCaja = signal<string | null>(null);

  /** Cada viaje y cada cliente del rango (GET /transporte/analisis). Falla aparte del resumen. */
  readonly analisis = signal<AnalisisTransporte | null>(null);
  readonly cargandoAnalisis = signal(false);
  readonly errorAnalisis = signal<string | null>(null);

  readonly vehiculoId = new FormControl<string | null>(null);
  readonly desde = new FormControl<Date | null>(primerDiaDelMes());
  readonly hasta = new FormControl<Date | null>(hoyDate());

  readonly maxViajes = MAX_VIAJES_EN_GRAFICA;
  readonly columnasClientes = ['cliente', 'servicios', 'kilos', 'facturado', 'abonado', 'saldo'];

  /**
   * Contadores de peticiones, uno por consulta: si el usuario cambia el rango dos veces seguidas,
   * la respuesta de la primera ya no debe pisar la de la última.
   */
  private peticion = 0;
  private peticionCaja = 0;
  private peticionAnalisis = 0;

  constructor() {
    const filtros: AbstractControl[] = [this.vehiculoId, this.desde, this.hasta];
    for (const control of filtros) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.cargar());
    }
    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => this.vehiculos.set(pagina.items),
    );
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.resumen',
      { vehiculoId: this.vehiculoId, desde: this.desde, hasta: this.hasta },
      this.destroyRef,
    );
    this.cargar();
  }

  /** El resumen, la caja y el análisis del rango: tres consultas que fallan cada una por su lado. */
  async cargar(): Promise<void> {
    const desde = dateToIso(this.desde.value);
    const hasta = dateToIso(this.hasta.value);
    // El backend exige el rango completo: sin él no hay nada que consultar.
    if (!desde || !hasta) {
      // Se invalidan las consultas en vuelo: ninguna debe llegar después a pintar sobre un rango vacío.
      this.peticion++;
      this.peticionCaja++;
      this.peticionAnalisis++;
      this.resumen.set(null);
      this.caja.set(null);
      this.analisis.set(null);
      this.errorCarga.set(null);
      this.errorCaja.set(null);
      this.errorAnalisis.set(null);
      this.cargando.set(false);
      this.cargandoCaja.set(false);
      this.cargandoAnalisis.set(false);
      return;
    }
    await Promise.all([
      this.cargarResumen(desde, hasta),
      this.cargarCaja(desde, hasta),
      this.cargarAnalisis(desde, hasta),
    ]);
  }

  reintentarCaja(): void {
    const desde = dateToIso(this.desde.value);
    const hasta = dateToIso(this.hasta.value);
    if (desde && hasta) void this.cargarCaja(desde, hasta);
  }

  reintentarAnalisis(): void {
    const desde = dateToIso(this.desde.value);
    const hasta = dateToIso(this.hasta.value);
    if (desde && hasta) void this.cargarAnalisis(desde, hasta);
  }

  private async cargarResumen(desde: string, hasta: string): Promise<void> {
    const mia = ++this.peticion;
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const datos = await firstValueFrom(
        this.servicio.resumen(desde, hasta, this.vehiculoId.value),
      );
      if (mia === this.peticion) this.resumen.set(datos);
    } catch (err) {
      if (mia === this.peticion) {
        this.resumen.set(null);
        this.errorCarga.set(
          detalleDeError(
            err,
            'No se pudo cargar el resumen de transporte. Revise la conexión e intente de nuevo.',
          ),
        );
      }
    } finally {
      if (mia === this.peticion) this.cargando.set(false);
    }
  }

  private async cargarCaja(desde: string, hasta: string): Promise<void> {
    const mia = ++this.peticionCaja;
    this.cargandoCaja.set(true);
    this.errorCaja.set(null);
    try {
      const datos = await firstValueFrom(
        this.cajaService.caja(desde, hasta, this.vehiculoId.value),
      );
      if (mia === this.peticionCaja) this.caja.set(datos);
    } catch (err) {
      if (mia === this.peticionCaja) {
        // Cifras de otro rango no se dejan a la vista bajo un aviso de error.
        this.caja.set(null);
        this.errorCaja.set(
          detalleDeError(
            err,
            'No se pudo consultar la caja de la turbo. Esto no quiere decir que esté en cero.',
          ),
        );
      }
    } finally {
      if (mia === this.peticionCaja) this.cargandoCaja.set(false);
    }
  }

  private async cargarAnalisis(desde: string, hasta: string): Promise<void> {
    const mia = ++this.peticionAnalisis;
    this.cargandoAnalisis.set(true);
    this.errorAnalisis.set(null);
    try {
      const datos = await firstValueFrom(
        this.cajaService.analisis(desde, hasta, this.vehiculoId.value),
      );
      if (mia === this.peticionAnalisis) this.analisis.set(datos);
    } catch (err) {
      if (mia === this.peticionAnalisis) {
        this.analisis.set(null);
        this.errorAnalisis.set(
          detalleDeError(
            err,
            'No se pudo consultar el detalle por viaje, ruta y cliente. Esto no quiere decir que no haya viajes.',
          ),
        );
      }
    } finally {
      if (mia === this.peticionAnalisis) this.cargandoAnalisis.set(false);
    }
  }

  negativo(valor: Monto): boolean {
    return centavos(aNumero(valor)) < 0;
  }

  /** Todos los egresos del período: gastos + conductores + mantenimientos + documentos. */
  totalEgresos(r: ResumenTransporte): number {
    return totalEgresosDe(r);
  }

  kilometros(valor: Monto): string {
    return `${Number(valor).toLocaleString('es-CO')} km`;
  }

  porcentaje(valor: number | null): string {
    return textoPorcentaje(valor);
  }

  nombreCliente(cliente: ClienteAnalisis): string {
    return nombreDelCliente(cliente);
  }

  /** Qué es cada punto de las gráficas de caja, según lo que decidió el servidor. */
  tramo(c: CajaTurbo): string {
    return { dia: 'día', semana: 'semana', mes: 'mes' }[c.granularidad];
  }

  // ------------------------------------------------------ indicadores y tablas
  /** Indicadores derivados del resumen; null mientras no hay resumen. */
  readonly indicadores = computed(() => {
    const r = this.resumen();
    return r ? indicadoresDeTransporte(r) : null;
  });

  /** Viajes del rango sin los dos odómetros (hacen que lo «por km» salga más alto de lo real). */
  readonly sinOdometro = computed(() => viajesSinOdometro(this.analisis()?.viajes ?? []));
  readonly totalViajes = computed(() => this.analisis()?.viajes.length ?? 0);

  /** ¿Hay la fila del queso propio? Su valor de referencia cuenta en el total, pero no se cobra. */
  readonly hayQuesoPropio = computed(() => (this.analisis()?.clientes ?? []).some((c) => c.es_interno));

  /** Totales de la tabla de clientes, sumados exacto en centavos. El queso propio no se cobra. */
  readonly totalesClientes = computed(() => {
    const filas = this.analisis()?.clientes ?? [];
    const cobrables = filas.filter((c) => !c.es_interno);
    return {
      servicios: filas.reduce((suma, c) => suma + c.servicios, 0),
      kilos: sumarMontos(filas.map((c) => c.kilos)),
      facturado: sumarMontos(filas.map((c) => c.facturado)),
      abonado: sumarMontos(cobrables.map((c) => c.abonado)),
      saldo: sumarMontos(cobrables.map((c) => c.saldo)),
    };
  });

  // ------------------------------------------------------------------ gráficas
  /** 'YYYY-MM' → 'MM/YYYY' para las etiquetas del eje. */
  private etiquetaMes(mes: string): string {
    return `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
  }

  /** Barras mensuales: la serie usa los mismos buckets de la utilidad neta. */
  readonly serieChart = computed<ChartData<'bar'>>(() => {
    const serie = this.resumen()?.serie_mensual ?? [];
    return {
      labels: serie.map((punto) => this.etiquetaMes(punto.mes)),
      datasets: [
        {
          label: 'Ingresos',
          data: serie.map((punto) => Number(punto.ingresos)),
          backgroundColor: CHART_COLORS[1],
        },
        {
          label: 'Gastos',
          data: serie.map((punto) => Number(punto.gastos)),
          backgroundColor: CHART_COLORS[3],
        },
        {
          label: 'Utilidad',
          data: serie.map((punto) => Number(punto.utilidad)),
          backgroundColor: CHART_COLORS[0],
        },
      ],
    };
  });

  /** Categorías con gasto en el período (la dona no pinta tajadas en cero). */
  readonly categoriasConGasto = computed<[string, Monto][]>(() =>
    Object.entries(this.resumen()?.gastos_por_categoria ?? {}).filter(
      ([, valor]) => Number(valor) > 0,
    ),
  );

  readonly gastosChart = computed<ChartData<'doughnut'>>(() => {
    const filas = this.categoriasConGasto();
    return {
      labels: filas.map(([categoria]) => ETIQUETAS_CATEGORIA_GASTO[categoria] ?? categoria),
      datasets: [
        {
          data: filas.map(([, valor]) => Number(valor)),
          backgroundColor: CHART_COLORS,
        },
      ],
    };
  });

  // Caja de la turbo
  readonly cajaChart = computed(() => {
    const c = this.caja();
    return datosCajaYDeuda(c?.serie ?? [], c?.granularidad ?? 'dia');
  });
  readonly flujoChart = computed(() => {
    const c = this.caja();
    return datosEntradasSalidas(c?.serie ?? [], c?.granularidad ?? 'dia');
  });
  readonly rubrosChart = computed(() => {
    const c = this.caja();
    return datosEgresosPorRubro(c?.serie ?? [], c?.granularidad ?? 'dia');
  });

  // Por viaje, ruta y cliente
  readonly utilidadViajes = computed(() => datosUtilidadPorViaje(this.analisis()?.viajes ?? []));
  readonly rutasChart = computed(() =>
    datosUtilidadPorRuta(utilidadPorRuta(this.analisis()?.viajes ?? [])),
  );
  readonly clientesChart = computed(() => datosClientes(this.analisis()?.clientes ?? []));

  private readonly pesos = new Intl.NumberFormat('es-CO', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  readonly opcionesSerie: ChartOptions = {
    plugins: {
      legend: { position: 'bottom' },
      tooltip: {
        callbacks: {
          label: (c) => `${c.dataset.label}: $ ${Number(c.parsed.y).toLocaleString('es-CO')}`,
        },
      },
    },
    scales: {
      y: {
        ticks: { callback: (v) => '$ ' + this.pesos.format(Number(v)) },
      },
    },
  };

  readonly opcionesDona: ChartOptions = {
    plugins: {
      legend: { position: 'bottom' },
      tooltip: {
        callbacks: {
          label: (c) => `${c.label}: $ ${Number(c.parsed).toLocaleString('es-CO')}`,
        },
      },
    },
  };

  readonly opcionesLinea = opcionesDePesos();
  readonly opcionesBarras = opcionesDePesos();
  readonly opcionesApiladas = opcionesDePesos({ apilado: true });
  readonly opcionesClientes = renglonesEnCelular(opcionesDePesos({ apilado: true, horizontal: true }));
  // Una sola serie: la leyenda sobra (los colores se explican en el subtítulo de la gráfica).
  readonly opcionesUtilidad = sinLeyenda(opcionesDePesos());
  readonly opcionesRutas = renglonesEnCelular(sinLeyenda(opcionesDePesos({ horizontal: true })));

  // En el celular las barras horizontales (rutas y clientes) piden más alto: unos 44 px por barra
  // más el eje (y la leyenda), para que no se amontonen ni se salten nombres. Solo lo lee
  // `.pagina-transporte app-chart .lienzo` dentro de la media query del celular.
  readonly altoRutas = computed(() => altoDeBarras(this.rutasChart().labels?.length ?? 0, false));
  readonly altoClientes = computed(() => altoDeBarras(this.clientesChart().labels?.length ?? 0, true));
  // La dona deja sitio a la leyenda (de a dos o tres por renglón): con muchas categorías, más alto.
  readonly altoDona = computed(
    () => `${Math.min(420, Math.max(280, 220 + Math.ceil(this.categoriasConGasto().length / 2) * 26))}px`,
  );
}

/** Las mismas opciones sin leyenda. */
function sinLeyenda(base: ChartOptions): ChartOptions {
  return { ...base, plugins: { ...base.plugins, legend: { display: false } } };
}

/** Alto en px de una gráfica de barras horizontales con `n` barras (nunca menos de lo normal). */
function altoDeBarras(n: number, conLeyenda: boolean): string {
  const alto = n * 44 + (conLeyenda ? 110 : 80);
  return `${Math.min(900, Math.max(260, alto))}px`;
}

/** Parte un nombre largo en renglones de a lo sumo `max` letras (por palabras). */
function partirEnRenglones(texto: string, max: number): string | string[] {
  const renglones: string[] = [];
  for (const palabra of texto.split(' ')) {
    const i = renglones.length - 1;
    if (i >= 0 && `${renglones[i]} ${palabra}`.length <= max) renglones[i] += ` ${palabra}`;
    else renglones.push(palabra);
  }
  return renglones.length > 1 ? renglones : texto;
}

/**
 * En el celular los nombres del eje de las barras horizontales (clientes, rutas) se parten en dos
 * renglones: así ocupan menos ancho y dejan sitio a las barras. En pantallas grandes quedan como siempre.
 */
function renglonesEnCelular(base: ChartOptions): ChartOptions {
  const ejeY = base.scales?.['y'] as { ticks?: object } | undefined;
  return {
    ...base,
    scales: {
      ...base.scales,
      y: {
        ...ejeY,
        ticks: {
          ...ejeY?.ticks,
          callback(this: Scale, valor: string | number) {
            const nombre = this.getLabelForValue(Number(valor));
            return window.matchMedia('(max-width: 700px)').matches ? partirEnRenglones(nombre, 16) : nombre;
          },
        },
      },
    },
  } as ChartOptions;
}
