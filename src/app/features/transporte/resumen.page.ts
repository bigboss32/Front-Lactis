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
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { detalleDeError } from '../../shared/errores-ui';
import {
  MAX_VIAJES_EN_GRAFICA,
  ViaticosSinGastar,
  aNumero,
  centavos,
  datosClientes,
  datosUtilidadPorRuta,
  datosUtilidadPorViaje,
  indicadoresDeTransporte,
  nombreDelCliente,
  opcionesDePesos,
  posicionCuadra,
  subtituloPosicion,
  sumarMontos,
  textoPorcentaje,
  textoQuienTieneViaticos,
  utilidadPorRuta,
  viajesSinOdometro,
  viaticosEnPoderDe,
  viaticosSinGastarCuadra,
  viaticosSinGastarPorViaje,
} from './caja-calculos';
import { ESTILOS_BARRA_FILTROS, ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { CajaTurboService } from './caja.service';
import { ETIQUETAS_CATEGORIA_GASTO } from './transporte-gastos.service';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

/** Primer día del mes actual: el rango por defecto del resumen es "este mes". */
function primerDiaDelMes(): Date {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1);
}

/** Un rubro del desglose de «Gastos del período». */
export interface RubroDeGasto {
  etiqueta: string;
  valor: number;
}

/** Un renglón de la lista de indicadores: «nombre …… valor» y, si no hay cifra, por qué. */
export interface FilaIndicador {
  nombre: string;
  /** Ya formateado: «25,6 %», «$ 1.500», o «—» cuando no se puede calcular. */
  valor: string;
  negativo: boolean;
  /** Por qué el valor es «—» (corto y siempre cierto); null si hay cifra. */
  motivo: string | null;
}

/**
 * Tablero de rentabilidad del transporte: las cifras del período, cómo está la turbo al final del
 * rango, los indicadores y las gráficas por mes, por categoría, por viaje, por ruta y por cliente.
 *
 * Lo que ya tiene su pantalla (el detalle de la caja y las deudas con sus gráficas, la cartera) se
 * enlaza en vez de copiarse.
 */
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
      <app-page-header titulo="Resumen de transporte" />

      <!-- En el celular: Vehículo a ancho completo, Desde/Hasta de a dos y los rangos rápidos en una
           fila que se desliza (ver _transporte-movil.scss). Cada fecha abre su calendario al tocar el
           campo (el icono del calendario se oculta allí, por eso el (click) del input es obligatorio).
           Con un solo vehículo el filtro «Vehículo» no se pinta: no hay nada que elegir. -->
      <div class="page-toolbar" [class.sin-vehiculo]="!mostrarFiltroVehiculo()">
        @if (mostrarFiltroVehiculo()) {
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
        }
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
        <!-- ------------------------------------------------ rentabilidad del período -->
        <!-- En el escritorio, en el orden de la cuenta: fletes de clientes + queso de la quesera −
             gastos = utilidad. En el celular primero la utilidad del período (a ancho completo), luego
             los fletes de clientes y el queso de la quesera, los gastos con su desglose y al final los
             viajes (kpi-primero / kpi-al-final, ver los estilos de abajo). Las cifras van con sus centavos si los tienen (money: true): así las
             cuatro de plata cuadran entre sí y el desglose de los gastos suma exacto su total. -->
        <section class="tablero-card">
        <div class="tablero-cabeza">
          <h2 class="titulo-seccion">Fletes, gastos y utilidad del período</h2>
        </div>
        <div class="kpi-grid cifras">
          <mat-card class="total-card kpi-ancho kpi-al-final">
            <p class="titulo">Viajes del período</p>
            <p class="valor">{{ r.viajes_realizados }}</p>
            @if (cargaYRecorrido()) {
              <p class="sub">{{ cargaYRecorrido() }}</p>
            }
          </mat-card>

          <mat-card class="total-card">
            <p class="titulo">Fletes de clientes</p>
            <p class="valor">{{ r.ingresos_terceros | money: true }}</p>
          </mat-card>

          <mat-card class="total-card" data-op="+">
            <p class="titulo">Queso de la quesera</p>
            <p class="valor">{{ r.ingresos_internos | money: true }}</p>
            <p class="sub">No se cobra; cuenta en la utilidad</p>
          </mat-card>

          <!-- Solo los rubros con plata: un «Documentos $ 0» no dice nada. El total sale de esos
               mismos rubros, así que lo que se lee abajo suma exacto la cifra grande. Con nombres
               largos («Gastos del vehículo», «Pago a conductores») el rubro puede partirse, pero su
               cifra no, y el «·» va pegado a la cifra: nunca empieza un renglón ni se sale de la
               tarjeta. -->
          <mat-card class="total-card kpi-ancho" data-op="−">
            <p class="titulo">Gastos del período</p>
            <p class="valor">{{ gastos().total | money: true }}</p>
            @if (gastos().rubros.length > 0) {
              <p class="sub desglose-gastos">
                @for (rubro of gastos().rubros; track rubro.etiqueta; let ultimo = $last) {
                  <span class="rubro">{{ rubro.etiqueta }} <span class="cifra-rubro">{{ rubro.valor | money: true }}</span>{{ ultimo ? '' : ' ·' }}</span>{{ ultimo ? '' : ' ' }}
                }
              </p>
            }
          </mat-card>

          <mat-card class="total-card kpi-primero kpi-ancho cifra-final" data-op="=">
            <p class="titulo">Utilidad del período</p>
            <p
              class="valor"
              [class.negativa]="negativo(r.utilidad_neta)"
              [class.positiva]="!negativo(r.utilidad_neta) && !esCero(r.utilidad_neta)"
            >
              {{ r.utilidad_neta | money: true }}
            </p>
          </mat-card>
        </div>
        <details class="explicacion explicacion-cifras">
          <summary>¿Cómo se calcula?</summary>
          <p>
            Utilidad del período = fletes de clientes + queso de la quesera − gastos del período. Los
            gastos suman los del vehículo, el pago a los conductores, los mantenimientos y los
            documentos.
          </p>
          <p>
            El queso de la quesera se valora a la tarifa por kilo para medir lo que deja la turbo, pero
            nadie lo paga ni queda en la cartera.
          </p>
          <p>
            Sin contar mantenimientos ni documentos, la utilidad sería
            {{ r.utilidad_operativa | money: true }}.
          </p>
          <p>
            «Viajes del período» cuenta los viajes que salen en esas fechas, también los que siguen en
            curso; no cuenta los anulados.
          </p>
        </details>
        </section>

        <!-- ------------------------------------------------ la caja de la turbo -->
        <!-- Las cifras de «Si cobra y paga todo, quedaría», TODAS al final del rango: caja + por
             cobrar (+ viáticos sin gastar, si los hay) − lo que debe. El detalle (préstamos, pagos, la deuda con cada persona y las
             gráficas de cómo se movió la caja) vive en Caja y deudas: aquí se enlaza, no se copia. -->
        <section class="tablero-card tablero-caja">
        <div class="seccion-header">
          <h2 class="titulo-seccion">
            La caja de la turbo
            @if (caja(); as c) {
              al {{ c.hasta | date: 'dd/MM/yyyy' }}
            }
          </h2>
          <a mat-button class="enlace-seccion" routerLink="/transporte/caja">
            Ver caja y deudas <mat-icon iconPositionEnd>arrow_forward</mat-icon>
          </a>
        </div>

        @if (errorCaja(); as error) {
          <div class="aviso-seccion" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <span>{{ error }}</span>
            <button mat-stroked-button type="button" (click)="reintentarCaja()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        }

        <!-- «Por cobrar» sale de dos consultas que miden cosas distintas: la de la caja es la
             cartera AL CORTE (fletes de viajes que ya habían salido, menos lo abonado hasta esa
             fecha: es la que suma «Si cobra y paga todo, quedaría») y la del resumen es la cartera
             de HOY (toda, también los fletes de viajes que salen después). Si dan lo mismo va UNA
             sola tarjeta, que abre la cartera; si no, dos, cada título dice a qué fecha es y
             «Si cobra y paga todo, quedaría» dice cuál de las dos suma. La tarjeta que abre la
             cartera lo dice con texto («Ver la cartera →»): en el celular el tooltip no se ve. -->
        @if (caja() || porCobrarHoyAparte()) {
          <div class="kpi-grid cifras">
            @if (caja(); as c) {
              <mat-card class="total-card kpi-ancho">
                <p class="titulo">Caja de la turbo</p>
                <p class="valor" [class.negativa]="negativo(c.estado.caja)">{{ c.estado.caja | money: true }}</p>
                <p class="sub">Lo que debería haber, sumando banco y efectivo</p>
              </mat-card>

              <!-- Con la lista de viáticos de varios viajes (a lo ancho), en el celular cada cifra va
                   en su renglón: «Por cobrar» no queda sola en medio renglón. -->
              @if (porCobrarHoyAparte()) {
                <mat-card class="total-card" data-op="+" [class.kpi-ancho]="viaticosEnLista()">
                  <p class="titulo">Por cobrar al {{ c.hasta | date: 'dd/MM/yyyy' }}</p>
                  <p class="valor" [class.pendiente]="!esCero(c.estado.por_cobrar)">{{ c.estado.por_cobrar | money: true }}</p>
                </mat-card>
              } @else {
                <a class="kpi-enlace" data-op="+" [class.kpi-ancho]="viaticosEnLista()" routerLink="/transporte/cartera" matTooltip="Abrir la cartera de fletes">
                  <mat-card class="total-card">
                    <p class="titulo">Por cobrar</p>
                    <p class="valor" [class.pendiente]="!esCero(c.estado.por_cobrar)">{{ c.estado.por_cobrar | money: true }}</p>
                    <p class="sub">Ver la cartera →</p>
                  </mat-card>
                </a>
              }

              <!-- Solo si los conductores tienen viáticos sin gastar: salieron de la caja pero siguen
                   siendo de la turbo, y «Si cobra y paga todo» los suma (va en el orden de la cuenta).
                   Con un solo viaje toda la tarjeta lleva a sus viáticos; con varios, cada viaje es
                   un enlace con su cifra, y la lista suma exacto la tarjeta. -->
              @if (viaticosSinGastar() !== 0) {
                @if (porViajeEnUnEnlace(); as fila) {
                  <a class="kpi-enlace tarjeta-viaticos" data-op="+" [routerLink]="fila.ruta" matTooltip="Abrir los viáticos del viaje">
                    <mat-card class="total-card">
                      <p class="titulo">Viáticos sin gastar</p>
                      <p class="valor">{{ viaticosSinGastar() | money: true }}</p>
                      <p class="sub">{{ quienTiene(fila) }}</p>
                      <p class="sub">Ver viáticos del viaje →</p>
                    </mat-card>
                  </a>
                } @else {
                  <mat-card class="total-card tarjeta-viaticos kpi-ancho" data-op="+">
                    <p class="titulo">Viáticos sin gastar</p>
                    <p class="valor">{{ viaticosSinGastar() | money: true }}</p>
                    <p class="sub">Según lo anotado, los tienen:</p>
                    <ul class="viaticos-por-viaje">
                      @for (fila of viaticosPorViaje(); track fila.viajeId) {
                        <li>
                          <a [routerLink]="fila.ruta">{{ fila.etiqueta }}</a>
                          <span class="cifra-viaje">{{ fila.valor | money: true }}</span>
                        </li>
                      }
                    </ul>
                    @if (!viaticosCuadran()) {
                      <p class="no-cuadra-kpi" role="alert">No cuadra: los viajes no suman esta cifra. Avise para revisarlo.</p>
                    }
                  </mat-card>
                }
              }

              <!-- Con la tarjeta de los viáticos, en el celular «Debe la turbo» queda sola en su
                   renglón: ocupa el ancho en vez de dejar medio renglón vacío. -->
              <mat-card class="total-card" data-op="−" [class.kpi-ancho]="viaticosSinGastar() !== 0">
                <p class="titulo">Debe la turbo</p>
                <p class="valor">{{ c.estado.total_deuda | money: true }}</p>
              </mat-card>

              <mat-card class="total-card kpi-ancho cifra-final" data-op="=">
                <p class="titulo">Si cobra y paga todo, quedaría</p>
                <p
                  class="valor"
                  [class.negativa]="negativo(c.estado.posicion_neta)"
                  [class.positiva]="!negativo(c.estado.posicion_neta) && !esCero(c.estado.posicion_neta)"
                >
                  {{ c.estado.posicion_neta | money: true }}
                </p>
                <!-- La cuenta que hace el servidor, con los viáticos sin gastar si los hay; con dos
                     cifras de cartera dice cuál suma (la del corte). -->
                <p class="sub">{{ subtituloPosicion() }}</p>
                @if (!posicionCuadra()) {
                  <p class="no-cuadra-kpi" role="alert">No cuadra: las cifras de arriba no dan esta cuenta. Avise para revisarlo.</p>
                }
              </mat-card>
            }

            @if (porCobrarHoyAparte()) {
              <a class="kpi-enlace kpi-ancho" routerLink="/transporte/cartera" matTooltip="Abrir la cartera de fletes">
                <mat-card class="total-card">
                  <p class="titulo">Por cobrar hoy</p>
                  <p class="valor">{{ r.por_cobrar | money: true }}</p>
                  <p class="sub">{{ subPorCobrarHoy() }}</p>
                  <p class="sub">Ver la cartera →</p>
                </mat-card>
              </a>
            }
          </div>
        }
        </section>

        <!-- ------------------------------------------------------- indicadores -->
        <!-- Una sola tarjeta con la lista «indicador …… valor». En el escritorio, tres columnas de a
             dos (utilidad sobre los fletes y utilidad por viaje · lo «por km» · lo «por kilo»); en la
             tableta, dos por renglón; en el celular, uno. Cuando un valor es «—» se dice por qué, debajo. -->
        @if (indicadores()) {
          <mat-card class="indicadores-card">
            <div class="tablero-cabeza">
              <h2 class="titulo-seccion">Indicadores del período</h2>
            </div>
            <div class="cuerpo-indicadores">
            @if (indicadoresVacios()) {
              <p class="sin-indicadores">Sin viajes ni fletes en el período: no hay indicadores que calcular.</p>
            } @else {
              <dl class="lista-indicadores">
                @for (fila of filasIndicadores(); track fila.nombre) {
                  <div class="indicador">
                    <dt>{{ fila.nombre }}</dt>
                    <dd class="valor-indicador" [class.negativa]="fila.negativo">{{ fila.valor }}</dd>
                    @if (fila.motivo) {
                      <dd class="motivo">{{ fila.motivo }}</dd>
                    }
                  </div>
                }
              </dl>
              @if (avisoOdometro()) {
                <p class="aviso-indicadores" role="status">
                  <mat-icon aria-hidden="true">info</mat-icon>
                  <span>
                    {{ sinOdometro() }} de {{ totalViajes() }} viajes
                    {{ sinOdometro() === 1 ? 'no tiene' : 'no tienen' }} los dos odómetros: los valores
                    «por km» salen más altos de lo real.
                  </span>
                </p>
              }
              <details class="explicacion">
                <summary>¿Cómo se calcula?</summary>
                <ul>
                  <li>
                    Utilidad sobre los fletes: utilidad del período ÷ fletes. Por ejemplo, 20 % quiere
                    decir que de cada $ 100 de fletes quedaron $ 20.
                  </li>
                  <li>Utilidad promedio por viaje: utilidad del período ÷ viajes del período.</li>
                  <li>
                    Por km: fletes o gastos ÷ kilómetros recorridos. Los kilómetros solo cuentan los
                    viajes con los dos odómetros; si a alguno le faltan, lo «por km» sale más alto de lo
                    real, porque los fletes y los gastos sí son de todos los viajes.
                  </li>
                  <li>
                    Por kilo: fletes o gastos ÷ kilos transportados. No se calcula si hay fletes que no
                    se miden en kilos (cajas, bultos…): su plata cuenta, pero su peso no se sabe.
                  </li>
                  <li>
                    Los fletes incluyen el queso de la quesera, y los gastos son de todo tipo: vehículo,
                    pago a conductores, mantenimientos y documentos.
                  </li>
                </ul>
              </details>
            }
            </div>
          </mat-card>
        }

        <!-- --------------------------------------------------- gráficas del período -->
        <!-- Una gráfica sin nada que dibujar dice que no hay datos en vez de pintar ejes vacíos de
             $ 0 a $ 1. Sin fletes ni gastos tampoco hay gastos del vehículo: queda una sola
             tarjeta a lo ancho en vez de dos que dicen lo mismo. -->
        <div class="chart-grid">
          <mat-card class="chart-card" [class.ancho]="!mostrarDona()">
            <h3>Fletes, gastos y utilidad por mes</h3>
            @if (serieConDatos()) {
              <div role="img" aria-label="Barras de cada mes con los fletes, los gastos y la utilidad">
                <app-chart type="bar" [data]="serieChart()" [options]="opcionesSerie" />
              </div>
            } @else {
              <p class="sin-datos">Sin fletes ni gastos en el período</p>
            }
          </mat-card>

          @if (mostrarDona()) {
            <mat-card class="chart-card">
              <h3>Gastos del vehículo por categoría</h3>
              <p class="chart-sub">No incluye pago a conductores, mantenimientos ni documentos</p>
              @if (categoriasConGasto().length > 0) {
                <div role="img" aria-label="Dona con los gastos del vehículo repartidos por categoría">
                  <app-chart type="doughnut" [data]="gastosChart()" [options]="opcionesDona" [style.--alto-grafica]="altoDona()" />
                </div>
              } @else {
                <p class="sin-datos">Sin gastos del vehículo en el período</p>
              }
            </mat-card>
          }
        </div>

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

              <!-- Sin la gráfica de clientes (solo hubo queso de la quesera) la de rutas no deja medio
                   renglón vacío a su lado: toma el ancho. -->
              <mat-card class="chart-card" [class.ancho]="!hayGraficaClientes()">
                <h3>Utilidad por ruta</h3>
                <p class="chart-sub">Suma de los viajes de cada ruta</p>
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

            @if (hayGraficaClientes()) {
              <mat-card class="chart-card">
                <h3>Lo cobrado y lo por cobrar de cada cliente</h3>
                <p class="chart-sub">Fletes del período; la barra completa es el valor de los fletes</p>
                <div role="img" aria-label="Barras horizontales con lo cobrado y lo por cobrar de cada cliente">
                  <app-chart type="bar" [data]="clientesChart()" [options]="opcionesClientes" [style.--alto-grafica]="altoClientes()" />
                </div>
              </mat-card>
            }
          </div>

          @if (a.clientes.length > 0) {
            <!-- Los kilos van con sus DOS decimales (los que guarda la base): con uno solo cada renglón se
                 redondea por su lado y la columna deja de sumar el Total.
                 Tabla de clientes: en el celular cada cliente es una ficha (nombre y nº de fletes arriba,
                 kilos y valor de los fletes, y cobrado / por cobrar); el queso de la quesera no muestra
                 los «—» de cobrado / por cobrar. El total queda como franja resumen. En escritorio las
                 clases f-* no hacen nada. Que el queso de la quesera no se cobra ya lo dicen su fila
                 (sin cobrado ni por cobrar) y la nota del total: no hace falta repetirlo arriba de la
                 tabla. -->
            <mat-card class="table-card fichas clientes-card">
              <h3>Clientes del período</h3>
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
                      <span class="nota-total">incluye el queso de la quesera, que no se cobra</span>
                    }
                  </td>
                </ng-container>
                <ng-container matColumnDef="servicios">
                  <th mat-header-cell *matHeaderCellDef class="num">Nº de fletes</th>
                  <td mat-cell *matCellDef="let fila" class="num f-meta" [attr.data-label]="'Nº de fletes'">{{ fila.servicios }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Nº de fletes'">{{ totalesClientes().servicios }}</td>
                </ng-container>
                <ng-container matColumnDef="kilos">
                  <th mat-header-cell *matHeaderCellDef class="num">Kilos</th>
                  <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Kilos'">{{ fila.kilos | cantidad: 'kg' : 2 }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Kilos'">{{ totalesClientes().kilos | cantidad: 'kg' : 2 }}</td>
                </ng-container>
                <ng-container matColumnDef="facturado">
                  <th mat-header-cell *matHeaderCellDef class="num">Valor de los fletes</th>
                  <td mat-cell *matCellDef="let fila" class="num" [attr.data-label]="'Valor de los fletes'">{{ fila.facturado | money: true }}</td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Valor de los fletes'">{{ totalesClientes().facturado | money: true }}</td>
                </ng-container>
                <ng-container matColumnDef="abonado">
                  <th mat-header-cell *matHeaderCellDef class="num">Cobrado</th>
                  <td mat-cell *matCellDef="let fila" class="num" [class.f-vacia]="fila.es_interno" [attr.data-label]="'Cobrado'">
                    {{ fila.es_interno ? '—' : (fila.abonado | money: true) }}
                  </td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Cobrado'">{{ totalesClientes().abonado | money: true }}</td>
                </ng-container>
                <ng-container matColumnDef="saldo">
                  <th mat-header-cell *matHeaderCellDef class="num">Por cobrar</th>
                  <td mat-cell *matCellDef="let fila" class="num f-fuerte" [class.f-vacia]="fila.es_interno" [attr.data-label]="'Por cobrar'">
                    {{ fila.es_interno ? '—' : (fila.saldo | money: true) }}
                  </td>
                  <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Por cobrar'">{{ totalesClientes().saldo | money: true }}</td>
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
          <mat-icon aria-hidden="true">insights</mat-icon>
          <p>Seleccione el rango de fechas para consultar el resumen</p>
        </div>
      }
    </div>
  `,
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, `
    .barra-carga { margin-bottom: 16px; }

    .titulo-seccion { margin: 8px 0 12px; font-size: 1.1rem; font-weight: 500; }

    // Título de sección con su enlace a la derecha («Ver caja y deudas →»): un enlace en vez de una
    // tarjeta más que no es una cifra. Si el título no deja sitio (celular), el enlace baja al
    // renglón de abajo, pero sigue a la derecha.
    .seccion-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      margin: 8px 0 12px;

      .titulo-seccion { flex: 1 1 auto; margin: 0; }
      .enlace-seccion { margin-left: auto; }
    }

    // Cifras en pantallas anchas: cada grupo cabe en un renglón y se lee como la cuenta que es
    // (fletes + queso de la quesera − gastos = utilidad; caja + por cobrar − lo que debe = «si cobra y
    // paga todo, quedaría»). «grid-auto-flow: column» reparte el renglón entre las tarjetas que haya (cuatro o
    // cinco), sin dejar un hueco al final. En la tableta, de a tres o cuatro por renglón (la regla
    // global las pondría de a una, más largas que en el celular); en el celular mandan las reglas
    // de _transporte-movil.scss.
    // La cifra se achica con el ancho de SU tarjeta (13,5 % del ancho, sin pasar del tamaño
    // normal): una cifra de ocho dígitos con centavos no se sale de una tarjeta angosta.
    @media (min-width: 1180px) {
      .kpi-grid.cifras {
        grid-template-columns: none;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
      }
    }
    @media (min-width: 701px) and (max-width: 900px) {
      .kpi-grid.cifras { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
    }
    @media (min-width: 701px) {
      .kpi-grid.cifras .total-card { container-type: inline-size; }
      .kpi-grid.cifras .total-card .valor { font-size: min(1.5rem, 13.5cqi); }
    }
    .desglose-gastos .cifra-rubro { white-space: nowrap; }

    // «Viáticos sin gastar»: con varios viajes, uno por renglón (el enlace y su cifra).
    .viaticos-por-viaje {
      margin: 4px 0 0;
      padding: 0;
      list-style: none;
      font-size: 0.8rem;
    }
    .viaticos-por-viaje li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 0 8px;
      padding: 2px 0;
    }
    /* En una tarjeta angosta la cifra baja al renglón de abajo, a la derecha, en vez de partir el nombre. */
    .viaticos-por-viaje a { color: var(--mat-sys-primary); white-space: nowrap; }
    .viaticos-por-viaje .cifra-viaje { margin-left: auto; }
    .viaticos-por-viaje .cifra-viaje { font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* Con el dedo, cada viaje es un blanco de 44 px de alto (no un renglón de letra pequeña). */
    @media (max-width: 700px), (pointer: coarse) {
      .viaticos-por-viaje li { align-items: center; padding: 0; }
      .viaticos-por-viaje a { display: inline-flex; align-items: center; min-height: 44px; }
    }
    // Un «No cuadra» dentro de una tarjeta de cifra (no debería salir nunca).
    .no-cuadra-kpi {
      margin: 6px 0 0;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 0.75rem;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    // La explicación plegada de las cifras, pegada a ellas (la cuadrícula deja 24 px debajo).
    .explicacion-cifras { margin: -16px 0 20px; }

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

    // Tarjetas de contenido (indicadores, gráficas, clientes): borde fino, sin sombra y la misma
    // esquina (12 px) que las de las cifras y las de Caja y deudas.
    .indicadores-card,
    .chart-card {
      padding: 16px 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      box-shadow: none;
    }

    // ------------------------------------------------------------ indicadores
    .indicadores-card { margin-bottom: 24px; }

    // Tres columnas de a dos renglones, llenadas de arriba abajo: cada columna junta su par
    // (utilidad sobre los fletes y utilidad por viaje · fletes y gastos por km · fletes y gastos por kilo).
    .lista-indicadores {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-template-rows: repeat(2, auto);
      grid-auto-flow: column;
      gap: 4px 32px;
      margin: 0;
    }
    // «Indicador …… valor»: los puntos son un ::before de la propia fila (dentro de un <dl> no
    // cabe otro elemento que dt/dd).
    .indicador {
      display: grid;
      grid-template-columns: minmax(0, max-content) minmax(16px, 1fr) max-content;
      align-items: baseline;
      column-gap: 8px;
      padding: 6px 0;

      &::before {
        content: '';
        grid-column: 2;
        grid-row: 1;
        align-self: end;
        margin-bottom: 0.35em;
        border-bottom: 1px dotted var(--mat-sys-outline-variant);
      }

      dt {
        grid-column: 1;
        grid-row: 1;
        font-size: 0.88rem;
        color: var(--mat-sys-on-surface-variant);
      }
      dd { margin: 0; }
      .valor-indicador {
        grid-column: 3;
        grid-row: 1;
        font-size: 1rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .motivo {
        grid-column: 1 / -1;
        grid-row: 2;
        font-size: 0.76rem;
        line-height: 1.3;
        color: var(--mat-sys-on-surface-variant);
      }
    }
    .sin-indicadores {
      margin: 0;
      font-size: 0.9rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .aviso-indicadores {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 10px 0 0;
      font-size: 0.8rem;
      color: var(--mat-sys-on-surface-variant);

      mat-icon { flex-shrink: 0; width: 18px; height: 18px; font-size: 18px; }
    }

    // ---------------------------------------------------------------- gráficas
    .chart-grid { margin-bottom: 24px; }

    .chart-card {
      h3 { margin: 0 0 12px; font-size: 0.95rem; font-weight: 500; }
      // Con subtítulo, el hueco va debajo del subtítulo.
      h3:has(+ .chart-sub) { margin-bottom: 0; }

      .chart-sub {
        margin: 2px 0 12px;
        font-size: 0.78rem;
        color: var(--mat-sys-on-surface-variant);
      }

      .sin-datos {
        margin: 0;
        padding: 40px 0;
        text-align: center;
        color: var(--mat-sys-on-surface-variant);
      }
    }
    // Las gráficas con muchas barras (y la única que queda cuando no hay datos) ocupan todo el ancho.
    .chart-card.ancho { grid-column: 1 / -1; }

    // ---------------------------------------------------------------- clientes
    // La tabla va sobre el fondo de su tarjeta: con el suyo propio (otro tono) se leía como una
    // caja dentro de otra.
    .clientes-card {
      padding: 16px;
      margin-bottom: 24px;
      border-radius: 12px;

      h3 { margin: 0 0 12px; font-size: 0.95rem; font-weight: 500; }
      .mat-mdc-table { background: transparent; }
    }
    td.mat-mdc-footer-cell { font-weight: 600; }
    .nota-total {
      display: block;
      font-size: 0.72rem;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }

    // Tableta y escritorio angosto: los indicadores de a dos por renglón, cada renglón con su par.
    @media (max-width: 1179.98px) {
      .lista-indicadores {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-template-rows: none;
        grid-auto-flow: row;
      }
    }

    // ------------------------------------------------------------------- celular
    // Lo común (cuadrícula de cifras, filtros, fichas) está en _transporte-movil.scss; aquí solo lo
    // propio de este tablero. Escritorio y tablet no cambian: todo vive dentro de esta media query.
    @media (max-width: 700px) {
      .barra-carga { margin-bottom: 12px; }

      // La tarjeta de filtros trae relleno de escritorio (14 16 6): con la cuadrícula del celular el
      // borde de abajo quedaba más corto que los demás.
      .page-toolbar { padding: 12px; }
      // Sin el filtro «Vehículo», «Desde» es el primer campo y la regla común lo pondría a ancho
      // completo: aquí va de a dos con «Hasta».
      .page-toolbar.sin-vehiculo > .mat-mdc-form-field:first-child { grid-column: auto; }

      // Orden de las cifras en el celular (en escritorio siguen en el orden del HTML): lo más
      // importante arriba. Se usa «order» en vez de mover el HTML para no alterar el escritorio.
      .kpi-primero { order: -2; }
      .kpi-al-final { order: 1; }

      // Las cifras que ocupan el ancho completo se leen más grandes que las de media fila.
      .kpi-grid .kpi-ancho .valor { font-size: 1.5rem; }
      // El texto de apoyo de cada cifra se lee completo (el desglose de los gastos): ya no se
      // corta a dos renglones.
      .kpi-grid .total-card .titulo { font-size: 0.7rem; }
      .kpi-grid .total-card .sub {
        display: block;
        overflow: visible;
        -webkit-line-clamp: unset;
        font-size: 0.75rem;
      }
      .explicacion-cifras { margin: -8px 0 16px; }
      // Sin «hover» pegado en pantalla táctil: el toque se nota con :active.
      @media (hover: none) {
        .kpi-enlace:active .total-card { transform: scale(0.985); }
      }

      .titulo-seccion { margin: 20px 0 10px; font-size: 1.05rem; }
      .seccion-header {
        margin: 20px 0 10px;
        .titulo-seccion { margin: 0; }
        .enlace-seccion { min-height: 44px; }
      }

      .aviso-seccion {
        margin-bottom: 16px;
        padding: 12px;
        gap: 8px 10px;

        span { flex: 1 1 0; min-width: 0; }
        button { flex: 1 1 100%; min-height: 44px; }
      }

      .indicadores-card { padding: 4px 14px 12px; margin-bottom: 16px; }
      .lista-indicadores { grid-template-columns: minmax(0, 1fr); gap: 0; }
      .indicador { padding: 9px 0; }

      // Gráficas: una por fila y sin dejar que el lienzo ensanche la columna (con «1fr» el mínimo es
      // el ancho del canvas y la tarjeta se salía de la pantalla).
      .chart-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; margin-bottom: 8px; }
      .chart-card {
        min-width: 0;
        padding: 12px;

        .chart-sub { margin-bottom: 8px; font-size: 0.8rem; }
        .sin-datos { padding: 28px 0; }
      }

      // Clientes: las fichas son las tarjetas, así que la tarjeta contenedora no lleva relleno.
      .clientes-card.clientes-card {
        padding: 0;
        margin: 20px 0 16px;

        h3 { margin: 0 2px 12px; font-size: 1.05rem; }

        // El nº de fletes, pegado al borde derecho de la ficha, frente al nombre.
        td.mat-mdc-cell.f-meta { align-items: flex-end; justify-self: end; text-align: right; }

        // Franja del total: «Total» y nº de fletes arriba; luego kilos / valor de los fletes y cobrado / por cobrar,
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

    @media (prefers-reduced-motion: reduce) {
      .kpi-enlace:active .total-card { transform: none; }
    }
  `, `
    /* ================================================================ rework (dic 2026)
       El mismo lenguaje de Caja y deudas y del detalle del viaje: cada grupo en una tarjeta de 16 px
       de radio con el título adentro, las cifras en una franja con el signo de la cuenta entre una y
       otra (en el PC ancho) y el color solo donde dice algo. Va en su propia entrada por el tope de
       12 kB de cada una. */
    .tablero-card,
    :host .indicadores-card {
      margin: 0 0 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .tablero-card > .tablero-cabeza,
    .tablero-card > .seccion-header,
    :host .indicadores-card > .tablero-cabeza {
      box-sizing: border-box;
      min-height: 52px;
      margin: 0;
      padding: 10px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .tablero-cabeza { display: flex; align-items: center; }
    .tablero-card .titulo-seccion,
    :host .indicadores-card .titulo-seccion { margin: 0; font-size: 1.05rem; }
    .tablero-card .enlace-seccion { margin-right: -8px; }
    .tablero-card > .aviso-seccion { margin: 12px 20px; }

    /* Las rayas entre cifras son una sombra de 1 px a la izquierda y arriba de cada una: salen bien
       en un renglón o en varios, sin pintar las casillas vacías del último. La tarjeta recorta las de
       los bordes. */
    :host .tablero-card .kpi-grid.cifras { gap: 0; margin: 0; }
    :host .tablero-card .kpi-grid.cifras > * {
      position: relative;
      box-shadow: -1px 0 0 var(--mat-sys-outline-variant), 0 -1px 0 var(--mat-sys-outline-variant);
    }
    :host .tablero-card .kpi-enlace { border-radius: 0; }
    :host .tablero-card .total-card {
      height: 100%;
      padding: 16px 20px 18px;
      border: 0;
      border-radius: 0;
      background: transparent;
      transition: background-color 0.15s ease;
    }
    :host .tablero-card .kpi-enlace:hover .total-card,
    :host .tablero-card .kpi-enlace:focus-visible .total-card { background: var(--mat-sys-surface-container-low); }
    :host .tablero-card .kpi-enlace:focus-visible { outline-offset: -2px; }
    :host .tablero-card .total-card.cifra-final { background: var(--mat-sys-surface-container-low); }
    .valor.positiva { color: #2e7d32; }
    .valor.pendiente { color: #b26a00; }
    :host-context(html.dark) .valor.positiva { color: #81c784; }
    :host-context(html.dark) .valor.pendiente { color: #ffb74d; }

    /* La explicación plegada cierra la tarjeta, con una raya encima. */
    :host .tablero-card > .explicacion-cifras {
      margin: 0;
      padding: 6px 20px 8px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }

    @media (min-width: 1180px) {
      /* El signo de la cuenta (+ − =) en una bolita sobre la raya, a la altura de la cifra. Es
         adorno: el lector de pantalla no lo lee. */
      :host .tablero-card .kpi-grid.cifras > [data-op]::before {
        content: attr(data-op) / '';
        position: absolute;
        z-index: 1;
        top: 52px;
        left: 0;
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        box-sizing: border-box;
        border: 1px solid var(--mat-sys-outline-variant);
        border-radius: 50%;
        transform: translate(-50%, -50%);
        font-size: 0.95rem;
        font-weight: 600;
        line-height: 1;
        color: var(--mat-sys-on-surface-variant);
        background: var(--mat-sys-surface);
      }
    }

    /* Entre la tableta y el PC angosto las cifras no caben en un renglón: la del resultado va sola y
       a lo ancho, debajo de las demás, en vez de quedar en un renglón con un hueco al lado. */
    @media (min-width: 701px) and (max-width: 1179.98px) {
      :host .tablero-card .kpi-grid.cifras > .cifra-final { grid-column: 1 / -1; }
    }

    /* — indicadores, gráficas y clientes — */
    :host .indicadores-card { padding: 0; }
    .cuerpo-indicadores { padding: 8px 20px 10px; }
    :host .chart-card { padding: 16px 20px 18px; border-radius: 16px; }
    :host .chart-card h3 { font-size: 1rem; }
    @media (min-width: 701px) {
      :host .clientes-card { padding: 0; border-radius: 16px; overflow: hidden; }
      :host .clientes-card h3 {
        margin: 0;
        padding: 14px 20px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
        font-size: 1rem;
      }
      :host .clientes-card th.mat-mdc-header-cell { background: var(--mat-sys-surface-container-low); }
      :host .clientes-card .mat-column-cliente { padding-left: 20px; }
      :host .clientes-card .mat-column-saldo { padding-right: 20px; }
      :host .clientes-card tr.mat-mdc-footer-row td { background: var(--mat-sys-surface-container-low); }
    }

    /* — celular: las cifras en casillas claras dentro de la tarjeta, sin rayas ni signos — */
    @media (max-width: 700px) {
      .tablero-card,
      :host .indicadores-card { margin-bottom: 16px; }
      .tablero-card > .tablero-cabeza,
      .tablero-card > .seccion-header,
      :host .indicadores-card > .tablero-cabeza { min-height: 0; padding: 10px 14px; }
      .tablero-card > .seccion-header .enlace-seccion { margin-right: -10px; }
      :host .tablero-card .kpi-grid.cifras { gap: 8px; padding: 12px 14px 14px; }
      :host .tablero-card .kpi-grid.cifras > * { box-shadow: none; }
      :host .tablero-card .kpi-enlace { border-radius: 12px; }
      :host .tablero-card .total-card { padding: 10px 12px; border-radius: 12px; background: var(--mat-sys-surface-container-low); }
      :host .tablero-card .total-card.cifra-final { background: var(--mat-sys-surface-container); }
      :host .tablero-card > .explicacion-cifras { padding: 4px 14px 6px; }
      .tablero-card > .aviso-seccion { margin: 12px 14px; }
      .cuerpo-indicadores { padding: 2px 14px 10px; }
      :host .chart-card { padding: 12px; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host .tablero-card .total-card { transition: none; }
    }
  `],
})
export class TransporteResumenPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly cajaService = inject(CajaTurboService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  /** Los mismos formatos de los pipes, para los textos que se arman aquí (indicadores, viajes). */
  private readonly pesos = new MoneyPipe();
  private readonly cantidad = new CantidadPipe();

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

  /**
   * El vehículo del filtro, como señal: el FormControl no lo es, y el filtro guardado de la sesión
   * se restaura sin avisar (emitEvent: false). Se copia en cada consulta.
   */
  private readonly vehiculoElegido = signal<string | null>(null);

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
    this.vehiculoElegido.set(this.vehiculoId.value);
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

  esCero(valor: Monto): boolean {
    return centavos(aNumero(valor)) === 0;
  }

  nombreCliente(cliente: ClienteAnalisis): string {
    return nombreDelCliente(cliente);
  }

  // ------------------------------------------------------------------- filtros
  /**
   * El filtro «Vehículo» solo se pinta si hay algo que elegir. Con un solo vehículo (el dueño tiene
   * un camión) «Todos» y ese vehículo dan lo mismo, así que sobra. Vuelve a verse:
   *  - con dos o más vehículos;
   *  - si quedó un vehículo elegido (el filtro guardado de la sesión): un filtro puesto que no se
   *    ve haría leer como de «Todos» unas cifras que no lo son, y hay que poder quitarlo;
   *  - si en el rango hay viajes de otro vehículo (uno inactivo, que la lista no trae).
   * Mientras la lista de vehículos llega no se pinta, salvo que haya un vehículo elegido.
   */
  readonly mostrarFiltroVehiculo = computed(() => {
    const lista = this.vehiculos();
    if (lista.length > 1 || this.vehiculoElegido() !== null) return true;
    if (lista.length === 0) return false;
    const unico = lista[0];
    return (this.analisis()?.viajes ?? []).some(
      (viaje) => viaje.vehiculo_placa !== null && viaje.vehiculo_placa !== unico.placa,
    );
  });

  // -------------------------------------------------------------------- cifras
  /** «979 kg transportados · 1.140 km recorridos», sin las partes en cero (un «0 km» no dice nada). */
  readonly cargaYRecorrido = computed(() => {
    const r = this.resumen();
    if (!r) return '';
    const partes: string[] = [];
    if (centavos(aNumero(r.kilos_transportados)) !== 0) {
      partes.push(`${this.cantidad.transform(r.kilos_transportados, 'kg', 2)} transportados`);
    }
    if (aNumero(r.kilometros) !== 0) {
      partes.push(`${aNumero(r.kilometros).toLocaleString('es-CO')} km recorridos`);
    }
    return partes.join(' · ');
  });

  /**
   * «Gastos del período» y su desglose: gastos del vehículo + pago a conductores + mantenimientos + documentos. Solo
   * se nombran los rubros con plata, y el total se suma en centavos de esos mismos cuatro: ocultar
   * un rubro en $ 0 no cambia la suma, así que lo que se lee debajo suma EXACTO la cifra grande.
   */
  readonly gastos = computed<{ total: number; rubros: RubroDeGasto[] }>(() => {
    const r = this.resumen();
    if (!r) return { total: 0, rubros: [] };
    const todos: RubroDeGasto[] = [
      { etiqueta: 'Gastos del vehículo', valor: aNumero(r.total_gastos) },
      { etiqueta: 'Pago a conductores', valor: aNumero(r.total_pago_conductores) },
      { etiqueta: 'Mantenimientos', valor: aNumero(r.total_mantenimientos) },
      { etiqueta: 'Documentos', valor: aNumero(r.total_documentos) },
    ];
    return {
      total: sumarMontos(todos.map((rubro) => rubro.valor)),
      rubros: todos.filter((rubro) => centavos(rubro.valor) !== 0),
    };
  });

  /**
   * ¿La cartera de HOY (del resumen) es otra cifra que la del corte (de la caja, la que suma la
   * cifra «Si cobra y paga todo, quedaría»)? No basta con que «hasta» sea hoy: la de hoy cuenta también los fletes de viajes
   * con salida posterior. Con la misma cifra queda una sola tarjeta. Si la caja no se pudo consultar
   * no hay con qué comparar, y la de hoy se muestra sola para no perderla.
   */
  readonly porCobrarHoyAparte = computed(() => {
    const r = this.resumen();
    if (!r) return false;
    const c = this.caja();
    if (c) return centavos(aNumero(r.por_cobrar)) !== centavos(aNumero(c.estado.por_cobrar));
    return this.errorCaja() !== null;
  });

  /**
   * La línea bajo «Por cobrar hoy», cierta en todos los casos. Con el corte en hoy (o después) las
   * dos tarjetas hablan del mismo día, y si la de hoy es MAYOR la diferencia solo puede venir de
   * fletes de viajes que salen después del corte (un abono no puede tener fecha futura: hasta el
   * corte ya están todos). Eso es lo que hay que decir, porque es lo que se pregunta quien ve dos
   * cifras «de hoy». Con un corte anterior la diferencia también es lo cobrado o los fletes anotados después,
   * así que solo se dice qué es la cifra.
   */
  readonly subPorCobrarHoy = computed(() => {
    const r = this.resumen();
    const c = this.caja();
    if (
      r &&
      c &&
      c.hasta >= dateToIso(hoyDate()) &&
      centavos(aNumero(r.por_cobrar)) > centavos(aNumero(c.estado.por_cobrar))
    ) {
      return 'Incluye viajes que aún no salen';
    }
    return 'Toda la cartera de fletes';
  });

  // ------------------------------------------------- viáticos sin gastar y la cuenta de la cifra
  /** Los viáticos que los conductores tienen sin gastar al corte (0 con un servidor de antes). */
  readonly viaticosSinGastar = computed(() => viaticosEnPoderDe(this.caja()?.estado));
  /** Quién los tiene y de qué viaje. */
  readonly viaticosPorViaje = computed(() => viaticosSinGastarPorViaje(this.caja()?.estado));
  readonly viaticosCuadran = computed(() => viaticosSinGastarCuadra(this.caja()?.estado));
  /** Con un solo viaje (y que dé la cifra) toda la tarjeta es el enlace a sus viáticos. */
  readonly porViajeEnUnEnlace = computed<ViaticosSinGastar | null>(() => {
    const filas = this.viaticosPorViaje();
    return filas.length === 1 && this.viaticosCuadran() ? filas[0] : null;
  });
  /** ¿La tarjeta de los viáticos es la lista de varios viajes (a lo ancho en el celular)? */
  readonly viaticosEnLista = computed(() => this.viaticosSinGastar() !== 0 && this.porViajeEnUnEnlace() === null);
  /**
   * «Caja + por cobrar (al dd/MM/aaaa) (+ viáticos sin gastar) − lo que debe»: la cuenta que hace el
   * servidor. Con dos tarjetas de cartera dice que la que suma es la del corte.
   */
  readonly subtituloPosicion = computed(() => {
    const c = this.caja();
    return subtituloPosicion(c?.estado, c && this.porCobrarHoyAparte() ? comoFecha(c.hasta) : null);
  });
  readonly posicionCuadra = computed(() => {
    const c = this.caja();
    return c === null || posicionCuadra(c.estado);
  });

  /** Quién tiene los viáticos sin gastar de un viaje, dicho como lo anotado (no como un hecho). */
  quienTiene(fila: ViaticosSinGastar): string {
    return textoQuienTieneViaticos(fila);
  }

  // ------------------------------------------------------ indicadores y tablas
  /** Indicadores derivados del resumen; null mientras no hay resumen. */
  readonly indicadores = computed(() => {
    const r = this.resumen();
    return r ? indicadoresDeTransporte(r) : null;
  });

  /** Sin ninguna cifra que calcular (no hubo viajes ni fletes): una línea en vez de seis «—». */
  readonly indicadoresVacios = computed(() => {
    const i = this.indicadores();
    return (
      i !== null &&
      [i.margenPct, i.utilidadPorViaje, i.ingresoPorKm, i.costoPorKm, i.ingresoPorKilo, i.costoPorKilo].every(
        (valor) => valor === null,
      )
    );
  });

  /**
   * Los seis indicadores, en el orden en que se leen por columnas. Cada «—» lleva su motivo, y el
   * motivo es la condición exacta que deja el valor sin calcular (divisor en cero, o fletes que no
   * se miden en kilos).
   */
  readonly filasIndicadores = computed<FilaIndicador[]>(() => {
    const ind = this.indicadores();
    if (!ind) return [];
    const sinKm = 'sin kilómetros registrados';
    const sinKilos = ind.porKiloNoAplica ? 'hay fletes que no se miden en kilos' : 'sin kilos en el período';
    const fila = (
      nombre: string,
      valor: number | null,
      texto: string,
      motivo: string,
      puedeSerNegativo = false,
    ): FilaIndicador => ({
      nombre,
      valor: texto,
      negativo: puedeSerNegativo && valor !== null && valor < 0,
      motivo: valor === null ? motivo : null,
    });
    return [
      fila('Utilidad sobre los fletes', ind.margenPct, textoPorcentaje(ind.margenPct), 'sin fletes en el período', true),
      fila(
        'Utilidad promedio por viaje',
        ind.utilidadPorViaje,
        this.pesos.transform(ind.utilidadPorViaje),
        'sin viajes en el período',
        true,
      ),
      fila('Fletes por km', ind.ingresoPorKm, this.pesos.transform(ind.ingresoPorKm, true), sinKm),
      fila('Gastos por km', ind.costoPorKm, this.pesos.transform(ind.costoPorKm, true), sinKm),
      fila('Fletes por kilo', ind.ingresoPorKilo, this.pesos.transform(ind.ingresoPorKilo, true), sinKilos),
      fila('Gastos por kilo', ind.costoPorKilo, this.pesos.transform(ind.costoPorKilo, true), sinKilos),
    ];
  });

  /** Viajes del rango sin los dos odómetros (hacen que lo «por km» salga más alto de lo real). */
  readonly sinOdometro = computed(() => viajesSinOdometro(this.analisis()?.viajes ?? []));
  readonly totalViajes = computed(() => this.analisis()?.viajes.length ?? 0);

  /**
   * El aviso de los odómetros solo cuando hay valores «por km» que leer: si ningún viaje tiene los
   * dos odómetros, lo «por km» ya sale «—» con su motivo, y decir que «sale más alto» sería falso.
   */
  readonly avisoOdometro = computed(
    () => this.sinOdometro() > 0 && (this.indicadores()?.ingresoPorKm ?? null) !== null,
  );

  /** ¿Hay la fila del queso de la quesera? Su valor cuenta en el total de los fletes, pero no se cobra. */
  readonly hayQuesoPropio = computed(() => (this.analisis()?.clientes ?? []).some((c) => c.es_interno));

  /** Totales de la tabla de clientes, sumados exacto en centavos. El queso de la quesera no se cobra. */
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

  /**
   * ¿La serie mensual tiene algo que dibujar? El servidor manda todos los meses del rango, también
   * los vacíos: con todo en $ 0 la gráfica solo pintaba ejes de $ 0 a $ 1.
   */
  readonly serieConDatos = computed(() =>
    (this.resumen()?.serie_mensual ?? []).some(
      (punto) =>
        centavos(aNumero(punto.ingresos)) !== 0 ||
        centavos(aNumero(punto.gastos)) !== 0 ||
        centavos(aNumero(punto.utilidad)) !== 0,
    ),
  );

  /** Barras mensuales: la serie usa los mismos buckets de la utilidad del período. */
  readonly serieChart = computed<ChartData<'bar'>>(() => {
    const serie = this.resumen()?.serie_mensual ?? [];
    return {
      labels: serie.map((punto) => this.etiquetaMes(punto.mes)),
      datasets: [
        {
          label: 'Fletes',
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

  /**
   * La dona va al lado de la serie mensual. Si el período no tiene ni fletes ni gastos, tampoco
   * hay gastos del vehículo: se deja solo el «Sin fletes ni gastos» a lo ancho.
   */
  readonly mostrarDona = computed(() => this.serieConDatos() || this.categoriasConGasto().length > 0);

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

  // Por viaje, ruta y cliente
  readonly utilidadViajes = computed(() => datosUtilidadPorViaje(this.analisis()?.viajes ?? []));
  readonly rutasChart = computed(() =>
    datosUtilidadPorRuta(utilidadPorRuta(this.analisis()?.viajes ?? [])),
  );
  readonly clientesChart = computed(() => datosClientes(this.analisis()?.clientes ?? []));
  /** La gráfica de clientes solo tiene barras con clientes de verdad (el queso de la quesera no se cobra). */
  readonly hayGraficaClientes = computed(() => (this.clientesChart().labels?.length ?? 0) > 0);

  private readonly pesosCompactos = new Intl.NumberFormat('es-CO', {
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
        ticks: { callback: (v) => '$ ' + this.pesosCompactos.format(Number(v)) },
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
