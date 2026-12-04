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

import { AuthService } from '../../core/auth/auth.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import {
  CajaTurbo,
  ContraparteTurbo,
  CuadreCaja,
  DeudaTurbo,
  GranularidadCaja,
  Monto,
  MovimientoTurbo,
  TipoMovimientoLeido,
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
  ajustesDe,
  centavos,
  datosCajaYDeuda,
  datosEntradasSalidas,
  desgloseDeEntradas,
  desgloseDeSalidas,
  entraALaCaja,
  esAjusteDeCaja,
  llaveDeDeuda,
  mensajeAlEliminarAjuste,
  nombreDeLaContraparte,
  opcionesDePesos,
  resumenDeDeudas,
  rotuloDelSaldo,
  sumarMontos,
} from './caja-calculos';
import { ESTILOS_BARRA_FILTROS, ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { CajaTurboService } from './caja.service';
import { CuadreCajaData, CuadreCajaDialog } from './cuadre-caja.dialog';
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
 * entró y qué salió en el período, y los préstamos, pagos, aportes y retiros registrados. Cada
 * proveedor que le fió a la turbo (la bomba, el taller…) es una deuda propia, «Bomba Texaco
 * (fiado)», que se paga como las demás.
 *
 * La caja es lo que debería haber según lo registrado. Si en el banco hay otra cifra, falta
 * registrar algo o, si no se sabe qué fue, se cuadra con «Cuadrar con el banco»: un ajuste que
 * solo mueve la caja (no cambia la utilidad de los viajes ni las deudas) y que se ve aparte en
 * «Cómo se movió la caja» y en la lista de movimientos.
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
    <div class="page pagina-transporte">
      <app-page-header
        titulo="Caja y deudas"
        subtitulo="La plata de la turbo: lo que hay en caja, lo que debe y lo que le deben"
      >
        <!-- En el celular «Registrar préstamo» pasa a ser el botón flotante; «Otros movimientos» se
             queda en un botón de tres puntos (los dos iconos: cada uno se ve en su pantalla). -->
        <button mat-flat-button class="accion-principal" *hasPermission="'transporte:crear'" (click)="registrarPrestamo()">
          <mat-icon>add</mat-icon> Registrar préstamo
        </button>
        <button mat-stroked-button *hasPermission="'transporte:crear'" (click)="pagarDeuda()">
          <mat-icon>payments</mat-icon> Pagar deuda
        </button>
        <!-- En el celular no cabe en la fila de botones: allá está dentro de «Otros movimientos». -->
        <button
          mat-stroked-button
          class="boton-cuadrar"
          *hasPermission="'transporte:crear'"
          (click)="cuadrarConElBanco()"
        >
          <mat-icon>account_balance</mat-icon> Cuadrar con el banco
        </button>
        <button
          mat-stroked-button
          class="accion-icono"
          *hasPermission="'transporte:crear'"
          [matMenuTriggerFor]="otros"
          aria-label="Otros movimientos"
        >
          <mat-icon class="solo-celular">more_vert</mat-icon>
          Otros movimientos
          <mat-icon class="solo-escritorio" iconPositionEnd>arrow_drop_down</mat-icon>
        </button>
        <mat-menu #otros="matMenu">
          <button mat-menu-item type="button" (click)="otroMovimiento('aporte')">
            <mat-icon>savings</mat-icon> Puse plata que no se devuelve
          </button>
          <button mat-menu-item type="button" (click)="otroMovimiento('retiro')">
            <mat-icon>output</mat-icon> Saqué utilidades de la caja
          </button>
          <!-- En el celular es la única entrada (el botón del encabezado no cabe allá); en el PC
               está también aquí, junto a los otros movimientos. -->
          <button mat-menu-item type="button" class="item-cuadrar" (click)="cuadrarConElBanco()">
            <mat-icon>account_balance</mat-icon> Cuadrar con el banco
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
          <!-- Caja y deuda llevan el ancho completo en el celular: la caja es LA cifra, y el desglose de
               la deuda (quesera, administrador, choferes, fiado) no cabe en media pantalla sin cortarse.
               El desglose suma exacto la cifra grande: lo que se omite (administrador, fiado) es cero. -->
          <mat-card class="total-card tono-caja kpi-ancho">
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

          <mat-card class="total-card tono-deuda kpi-ancho">
            <mat-icon class="icono" aria-hidden="true">money_off</mat-icon>
            <p class="titulo">Debe la turbo</p>
            <p class="valor">{{ c.estado.total_deuda | money: true }}</p>
            <p class="sub">
              A la quesera {{ deudas().quesera | money: true }} ·
              @if (deudas().administrador !== 0) {
                al administrador {{ deudas().administrador | money: true }} ·
              }
              a choferes {{ deudas().choferes | money: true }}
              @if (deudas().proveedores !== 0) {
                · por lo fiado {{ deudas().proveedores | money: true }}
              }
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
                <!-- Los renglones salen de desgloseDeEntradas / desgloseDeSalidas (caja-calculos.ts): los
                     de siempre, y «Ajustes para cuadrar con el banco» solo si hubo alguno (un servidor
                     de antes del cuadre no los manda y valen 0). Escondido o no, suman exacto el total. -->
                <tr class="grupo"><th colspan="2">Entradas</th></tr>
                @for (fila of entradas().filas; track fila.etiqueta) {
                  <tr><th scope="row">{{ fila.etiqueta }}</th><td>{{ fila.valor | money: true }}</td></tr>
                }
                <tr class="subtotal entra"><th scope="row">Total entradas</th><td>+ {{ c.entradas.total | money: true }}</td></tr>
                @if (!entradas().cuadra) {
                  <tr class="no-cuadra"><td colspan="2" role="alert">No cuadra: los renglones de las entradas no suman el total. Avise para revisarlo.</td></tr>
                }
                <tr class="grupo"><th colspan="2">Salidas</th></tr>
                @for (fila of salidas().filas; track fila.etiqueta) {
                  <tr><th scope="row">{{ fila.etiqueta }}</th><td>{{ fila.valor | money: true }}</td></tr>
                }
                <tr class="subtotal sale"><th scope="row">Total salidas</th><td>− {{ c.salidas.total | money: true }}</td></tr>
                @if (!salidas().cuadra) {
                  <tr class="no-cuadra"><td colspan="2" role="alert">No cuadra: los renglones de las salidas no suman el total. Avise para revisarlo.</td></tr>
                }
                <tr class="total final">
                  <th scope="row">Caja al final</th>
                  <td [class.negativa]="negativo(c.caja_final)">{{ c.caja_final | money: true }}</td>
                </tr>
              </tbody>
            </table>
            <p class="nota-flujo">
              Caja al final = caja al empezar + entradas − salidas.
              Lo que puso el chofer o la quesera de su bolsillo, y lo que quedó fiado, no sale de la caja:
              queda como deuda hasta que se paga.
              @if (hayAjustes()) {
                Los ajustes para cuadrar con el banco solo mueven la caja: no cuentan en la utilidad de
                los viajes ni en lo que debe la turbo.
              }
            </p>
            <!-- Registrar y «Cuadrar con el banco» solo se le aconsejan a quien tiene esos botones. -->
            <p class="nota-flujo">
              La caja es lo que debería haber según lo registrado.
              @if (puedeRegistrar()) {
                Si en el banco hay otra cifra, falta registrar algo (un gasto, un préstamo, un retiro) o,
                si no se sabe qué fue, se puede «Cuadrar con el banco».
              } @else {
                Si en el banco hay otra cifra, falta registrar algo: avísele a quien registra los
                movimientos de la turbo.
              }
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
                <!-- Un servidor de antes de lo fiado no manda «proveedor»: vale 0 y la cuenta sigue cuadrando. -->
                <tr><th scope="row">Quedó debiendo (fiado)</th><td>{{ (c.egresos_por_pagador.proveedor ?? 0) | money: true }}</td></tr>
                <tr class="total final"><th scope="row">Total de gastos</th><td>{{ c.egresos_por_pagador.total | money: true }}</td></tr>
              </tbody>
            </table>
          </mat-card>
        </div>

        <!-- Las clases f-*, deuda-* y pie-* acomodan cada fila como ficha en el celular (ver los
             estilos de abajo y _transporte-movil.scss): el nombre arriba; el saldo, grande, con el
             botón «Pagar» al lado; y debajo lo prestado, los gastos y lo ya pagado, una cifra por
             renglón (en columnas de tercio las cifras grandes no caben). En escritorio no hacen nada. -->
        <mat-card class="table-card deudas-card fichas">
          <div class="cabeza-tabla">
            <h3>Lo que debe la turbo al {{ fechaCorta(c.hasta) }}</h3>
            <p class="chart-sub">
              Saldo = lo que prestó + los gastos que puso de su bolsillo o le fió a la turbo − lo que ya se le pagó
            </p>
          </div>
          @if (c.estado.deudas.length > 0) {
            <table mat-table [dataSource]="c.estado.deudas">
              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>A quién</th>
                <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'A quién'">{{ nombreDeuda(fila) }}</td>
                <td mat-footer-cell *matFooterCellDef class="pie-titulo">Total</td>
              </ng-container>

              <ng-container matColumnDef="prestado">
                <th mat-header-cell *matHeaderCellDef class="num">Prestó</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [attr.data-label]="'Prestó'">{{ fila.prestado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Prestó'">{{ totales().prestado | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="gastos">
                <th mat-header-cell *matHeaderCellDef class="num">Gastos que puso o fió</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [attr.data-label]="'Gastos que puso o fió'">{{ fila.gastos_pagados | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Gastos que puso o fió'">{{ totales().gastos | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="pagado">
                <th mat-header-cell *matHeaderCellDef class="num">Ya se le pagó</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [attr.data-label]="'Ya se le pagó'">{{ fila.pagado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Ya se le pagó'">{{ totales().pagado | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="saldo">
                <th mat-header-cell *matHeaderCellDef class="num">Saldo</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-saldo" [attr.data-label]="'Saldo'">
                  <span [class.a-favor]="rotulo(fila).aFavor">{{ fila.saldo | money: true }}</span>
                  @if (rotulo(fila).aFavor) {
                    <span class="rotulo-saldo">{{ rotulo(fila).texto }}</span>
                  }
                </td>
                <td mat-footer-cell *matFooterCellDef class="num pie-saldo" [attr.data-label]="'Saldo'">{{ c.estado.total_deuda | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let fila" class="col-acciones f-pie-acciones deuda-pagar">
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

      <h2 class="titulo-seccion">Préstamos, pagos, aportes, retiros y ajustes</h2>
      <!-- En el celular solo se ve el buscador y el botón «Filtros» (con cuántos hay puestos); «Qué
           fue» y «Con quién» se despliegan al tocarlo. En escritorio todo va a la vista como siempre
           (.filtros-extra no genera caja propia). Las fechas y el vehículo de arriba mandan sobre
           toda la pantalla y por eso se quedan siempre a la vista. -->
      <div class="page-toolbar filtros-plegables" [class.filtros-abiertos]="filtrosAbiertos()">
        <mat-form-field subscriptSizing="dynamic" class="campo-buscar">
          <mat-label>Buscar</mat-label>
          <input matInput [formControl]="buscar" placeholder="Concepto, chofer o proveedor…" />
          @if (buscar.value) {
            <button matSuffix mat-icon-button aria-label="Limpiar" (click)="buscar.setValue('')">
              <mat-icon>close</mat-icon>
            </button>
          } @else {
            <mat-icon matSuffix>search</mat-icon>
          }
        </mat-form-field>
        <button
          mat-stroked-button
          type="button"
          class="btn-filtros"
          [attr.aria-expanded]="filtrosAbiertos()"
          aria-controls="filtros-movimientos"
          (click)="filtrosAbiertos.set(!filtrosAbiertos())"
        >
          <mat-icon>{{ filtrosAbiertos() ? 'expand_less' : 'tune' }}</mat-icon>
          Filtros
          @if (contarFiltros() > 0) {
            <span class="contador-filtros" aria-label="{{ contarFiltros() }} filtros puestos">{{ contarFiltros() }}</span>
          }
        </button>
        <div class="filtros-extra" id="filtros-movimientos">
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Qué fue</mat-label>
            <mat-select [formControl]="tipo">
              <mat-option [value]="null">Todos</mat-option>
              <mat-option value="prestamo">Préstamos</mat-option>
              <mat-option value="pago">Pagos de deuda</mat-option>
              <mat-option value="aporte">Aportes</mat-option>
              <mat-option value="retiro">Retiros</mat-option>
              <!-- «ajuste» trae los dos: el que metió plata a la caja y el que la sacó. -->
              <mat-option value="ajuste">Ajustes con el banco</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Con quién</mat-label>
            <mat-select [formControl]="contraparte">
              <mat-option [value]="null">Todos</mat-option>
              <mat-option value="quesera">La quesera</mat-option>
              <mat-option value="admin">El administrador</mat-option>
              <mat-option value="conductor">Choferes</mat-option>
              <mat-option value="proveedor">Proveedores (fiado)</mat-option>
            </mat-select>
          </mat-form-field>
          @if (contarFiltros() > 0 || buscar.value) {
            <button mat-button type="button" class="btn-limpiar ancho" (click)="limpiarFiltrosDeLista()">
              <mat-icon>filter_alt_off</mat-icon> Quitar filtros
            </button>
          }
        </div>
      </div>

      <!-- Las clases f-* y mov-* acomodan cada movimiento como ficha en el celular: qué fue y el
           valor arriba; con quién y la fecha debajo; método y vehículo; y el concepto con el botón
           de eliminar al final. En escritorio no hacen nada. -->
      <mat-card class="table-card mov-card fichas alto-limitado">
        @if (cargandoMovimientos()) {
          <mat-progress-bar mode="indeterminate" />
        }

        @if (!errorMovimientos()) {
          <div class="zona-tabla">
            <table mat-table [dataSource]="movimientos()">
              <ng-container matColumnDef="fecha">
                <th mat-header-cell *matHeaderCellDef>Fecha</th>
                <td mat-cell *matCellDef="let fila" class="mov-fecha" [attr.data-label]="'Fecha'">{{ fila.fecha | date: 'dd/MM/yyyy' }}</td>
              </ng-container>

              <ng-container matColumnDef="tipo">
                <th mat-header-cell *matHeaderCellDef>Qué fue</th>
                <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'Qué fue'">
                  {{ etiquetaTipo(fila.tipo) }}
                  <span class="sentido" [class.entra]="entra(fila.tipo)">
                    {{ entra(fila.tipo) ? 'Entra a la caja' : 'Sale de la caja' }}
                  </span>
                </td>
              </ng-container>

              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>Con quién</th>
                <td mat-cell *matCellDef="let fila" class="mov-quien" [attr.data-label]="'Con quién'">{{ nombreMovimiento(fila) }}</td>
              </ng-container>

              <ng-container matColumnDef="vehiculo">
                <th mat-header-cell *matHeaderCellDef>Vehículo</th>
                <td mat-cell *matCellDef="let fila" class="mov-vehiculo" [class.f-vacia]="!fila.vehiculo_placa" [attr.data-label]="'Vehículo'">{{ fila.vehiculo_placa ?? '—' }}</td>
              </ng-container>

              <ng-container matColumnDef="valor">
                <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                <td mat-cell *matCellDef="let fila" class="num mov-valor" [attr.data-label]="'Valor'">{{ fila.valor | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="metodo">
                <th mat-header-cell *matHeaderCellDef>Método</th>
                <td mat-cell *matCellDef="let fila" class="mov-metodo" [attr.data-label]="'Método'">{{ fila.metodo }}</td>
              </ng-container>

              <ng-container matColumnDef="concepto">
                <th mat-header-cell *matHeaderCellDef>Concepto</th>
                <td mat-cell *matCellDef="let fila" class="mov-concepto" [class.f-vacia]="!fila.concepto" [attr.data-label]="'Concepto'">{{ fila.concepto ?? '—' }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let fila" class="col-acciones mov-eliminar">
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
            @if (contarFiltros() > 0 || buscar.value) {
              <button mat-stroked-button type="button" (click)="limpiarFiltrosDeLista()">
                <mat-icon>filter_alt_off</mat-icon> Quitar filtros
              </button>
            }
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
    .nota-flujo + .nota-flujo { margin-top: 6px; }
    /* Solo aparece si los renglones no suman el total (no debería pasar nunca). */
    table.flujo tr.no-cuadra td {
      padding: 6px 8px;
      border-radius: 6px;
      text-align: left;
      white-space: normal;
      font-size: 0.8rem;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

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

    /* Filtros plegables: en escritorio todo a la vista (el contenedor no genera caja) y sin el
       botón «Filtros»; en el celular lo gobierna _transporte-movil.scss. */
    .filtros-extra { display: contents; }
    .btn-filtros { display: none; }
    .btn-filtros .contador-filtros {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      margin-left: 6px;
      padding: 0 6px;
      border-radius: 10px;
      font-size: 0.72rem;
      font-weight: 700;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }

    /* Un icono por pantalla: el de tres puntos del botón «Otros movimientos» solo existe en el
       celular y la flechita solo en escritorio. */
    :host button .mat-icon.solo-celular { display: none; }

    @media (max-width: 700px) {
      :host button .mat-icon.solo-celular { display: block; }
      :host button .mat-icon.solo-escritorio { display: none; }
      /* «Cuadrar con el banco» no cabe en la fila de botones del celular (Pagar deuda + tres
         puntos): allá se abre desde el menú «Otros movimientos». */
      :host .boton-cuadrar.boton-cuadrar { display: none; }

      .titulo-seccion { margin: 20px 0 8px; font-size: 1.05rem; }
      .barra-carga { margin-bottom: 12px; }
      .fila-flujo { margin-bottom: 16px; }

      /* Tarjetas de la cuenta y de las gráficas: menos relleno para ganarle ancho a lo que se lee.
         min-width: 0 deja que la gráfica se encoja con la pantalla en vez de ensanchar la columna. */
      .chart-card, .flujo-card { min-width: 0; padding: 14px; }
      .chart-grid { gap: 12px; }
      .chart-sub { margin-bottom: 8px; }
      table.flujo th, table.flujo td { padding: 7px 0; font-size: 0.88rem; }
      table.flujo th { padding-right: 12px; line-height: 1.3; }
      table.flujo tr.grupo th { padding-top: 14px; font-size: 0.74rem; }
      table.flujo tr.final th, table.flujo tr.final td { font-size: 0.98rem; }

      /* El filtro «Quitar filtros» ocupa su renglón y se lee como acción secundaria. */
      .btn-limpiar { justify-self: start; min-height: 44px; }

      /* ------------------------------------------------ deudas, una ficha por persona
         El prefijo :host sube la especificidad por encima de las reglas de fichas del parcial. */
      :host .deudas-card { padding: 0; margin-bottom: 16px; }
      :host .cabeza-tabla { padding: 0 2px 10px; }
      :host .cabeza-tabla .chart-sub { margin-bottom: 0; }

      /* Saldo grande arriba, con «Pagar» al lado; lo demás, una cifra por renglón debajo. */
      :host .deudas-card td.mat-mdc-cell.f-titulo { grid-column: 1 / -1; }
      :host .deudas-card td.mat-mdc-cell.deuda-saldo {
        grid-column: span 4;
        order: -2;
        font-size: 1.3rem;
        font-weight: 700;
        line-height: 1.2;
      }
      :host .deudas-card td.mat-mdc-cell.col-acciones.f-pie-acciones.deuda-pagar {
        order: -2;
        justify-self: end;
      }
      :host .deudas-card td.mat-mdc-cell.deuda-linea {
        grid-column: 1 / -1;
        flex-direction: row;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 0.92rem;
      }
      /* La etiqueta de un renglón se lee como frase («Gastos que puso»), no como versalita. */
      :host .deudas-card td.mat-mdc-cell.deuda-linea::before {
        font-size: 0.85rem;
        font-weight: 400;
        letter-spacing: 0;
        text-transform: none;
        white-space: normal;
      }
      :host .deudas-card .rotulo-saldo { margin-top: 2px; font-size: 0.78rem; font-weight: 500; line-height: 1.25; }

      /* El pie de totales: la misma cuenta, en una franja con el saldo total primero. */
      :host .deudas-card tr.mat-mdc-footer-row {
        flex-direction: column;
        flex-wrap: nowrap;
        justify-content: flex-start;
        gap: 4px;
        margin-bottom: 0;
      }
      :host .deudas-card td.mat-mdc-footer-cell {
        flex-direction: row;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        font-size: 0.92rem;
        font-weight: 600;
      }
      :host .deudas-card td.mat-mdc-footer-cell::before {
        font-size: 0.85rem;
        font-weight: 400;
        letter-spacing: 0;
        text-transform: none;
      }
      :host .deudas-card td.mat-mdc-footer-cell.pie-titulo {
        order: -2;
        justify-content: flex-start;
        font-size: 1.05rem;
      }
      :host .deudas-card td.mat-mdc-footer-cell.pie-titulo::before { display: none; }
      :host .deudas-card td.mat-mdc-footer-cell.pie-saldo {
        order: -1;
        font-size: 1.3rem;
        font-weight: 700;
      }
      :host .deudas-card td.mat-mdc-footer-cell.pie-saldo::before { font-size: 0.85rem; font-weight: 400; }

      /* ------------------------------------------- movimientos, una ficha por movimiento
         Arriba qué fue (con si entra o sale de la caja) y el valor; luego con quién y la fecha;
         luego método y vehículo; y al final el concepto con el botón de eliminar al lado. */
      :host .mov-card td.mat-mdc-cell.f-titulo { grid-column: span 3; }
      :host .mov-card td.mat-mdc-cell.mov-valor {
        grid-column: span 3;
        order: -2;
        align-items: flex-end;
        justify-self: end;
        font-size: 1.1rem;
        font-weight: 700;
        text-align: right;
      }
      :host .mov-card td.mat-mdc-cell.mov-valor::before { display: none; }
      :host .mov-card td.mat-mdc-cell.mov-quien { grid-column: span 4; order: -1; }
      :host .mov-card td.mat-mdc-cell.mov-fecha { grid-column: span 2; }
      :host .mov-card td.mat-mdc-cell.mov-vehiculo { grid-column: span 2; }
      :host .mov-card td.mat-mdc-cell.mov-metodo { grid-column: span 3; }
      /* El botón de eliminar va en la última casilla de la fila de método y vehículo (por eso
         lleva order 0, antes del concepto, que baja a su propio renglón de ancho completo). */
      :host .mov-card td.mat-mdc-cell.col-acciones.mov-eliminar {
        grid-column: 6;
        order: 0;
        align-self: center;
        justify-self: end;
        margin: -6px -10px -6px 0;
        padding: 0;
        border-top: 0;
      }
      :host .mov-card td.mat-mdc-cell.mov-concepto { grid-column: 1 / -1; order: 1; }
      :host .mov-card .sentido { margin-top: 1px; font-size: 0.78rem; font-weight: 500; }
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
  private readonly auth = inject(AuthService);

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

  /**
   * ¿Tiene los botones de registrar y de «Cuadrar con el banco» (permiso transporte:crear)? La nota
   * del flujo solo le aconseja usarlos a quien los tiene: a quien solo consulta le diría algo falso.
   */
  readonly puedeRegistrar = computed(() => {
    this.auth.perfil(); // se vuelve a evaluar cuando cambia el perfil
    return this.auth.hasPermission('transporte', 'crear');
  });

  /** En el celular «Qué fue» y «Con quién» van plegados hasta que se toca «Filtros». */
  readonly filtrosAbiertos = signal(false);
  /** Mientras se quitan los filtros de la lista no se recarga por cada uno: se recarga una sola vez al final. */
  private limpiando = false;

  /** Contadores de peticiones: la respuesta de una consulta vieja no pisa la de la última. */
  private turnoCaja = 0;
  private turnoMovimientos = 0;

  /** Saldo con la quesera, el administrador, los choferes y lo fiado (suman el total que dice el servidor). */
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

  /** Los renglones de «Cómo se movió la caja», con los ajustes con el banco si los hubo. */
  readonly entradas = computed(() => {
    const c = this.caja();
    return c ? desgloseDeEntradas(c.entradas) : { filas: [], total: 0, cuadra: true };
  });
  readonly salidas = computed(() => {
    const c = this.caja();
    return c ? desgloseDeSalidas(c.salidas) : { filas: [], total: 0, cuadra: true };
  });
  /** ¿Hubo ajustes para cuadrar con el banco en el período? (La nota del flujo lo explica.) */
  readonly hayAjustes = computed(() => {
    const c = this.caja();
    return c !== null && (ajustesDe(c.entradas) !== 0 || ajustesDe(c.salidas) !== 0);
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
    if (this.limpiando) return;
    this.pagina.set(1);
    void this.cargarMovimientos();
  }

  /** Cuántos de los filtros plegables («Qué fue» y «Con quién») están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.tipo.value, this.contraparte.value].filter(
      (valor) => valor !== null && valor !== '',
    ).length;
  }

  /** Vuelve a la lista completa del período: sin búsqueda, tipo ni contraparte (el vehículo y las fechas no se tocan). */
  limpiarFiltrosDeLista(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.tipo.setValue(null);
      this.contraparte.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargarMovimientos();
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
      // El diálogo lo recorta a lo que de verdad se debe hoy (también a un proveedor de lo fiado).
      valor: fila ? aNumero(fila.saldo) : null,
    });
  }

  otroMovimiento(tipo: 'aporte' | 'retiro'): void {
    this.abrirMovimiento({ tipo, vehiculoId: this.vehiculoId.value });
  }

  /**
   * «Cuadrar con el banco»: anota la diferencia entre lo que dice Lactis y lo que hay de verdad en
   * el banco como un ajuste que solo mueve la caja. Arranca con el vehículo del filtro (si hay).
   */
  cuadrarConElBanco(): void {
    const data: CuadreCajaData = { vehiculoId: this.vehiculoId.value };
    this.dialog
      .open(CuadreCajaDialog, { width: '600px', maxWidth: '95vw', data })
      .afterClosed()
      .subscribe((cuadre?: CuadreCaja) => {
        if (!cuadre) return;
        const placa = cuadre.movimiento.vehiculo_placa ? ` de ${cuadre.movimiento.vehiculo_placa}` : '';
        this.despuesDeRegistrar(
          cuadre.movimiento,
          'Ajuste anotado',
          `Ajuste anotado: la caja${placa} quedó en ${pesosExactos(cuadre.caja_despues)} ` +
            `al ${comoFecha(cuadre.movimiento.fecha)}.`,
        );
      });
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
   * Solo se promete que se ve si de verdad pasa los filtros: si es de otro vehículo que el de la
   * pantalla, las fechas no se tocan (no saldría con ninguna); si lo esconden «Qué fue», «Con quién»
   * o la búsqueda, se dice.
   * `rotulo` encabeza el aviso («Movimiento registrado», «Ajuste anotado») y `aviso` es el texto
   * cuando no hubo que ampliar nada (si es más largo que el rótulo, dura más en pantalla).
   */
  private despuesDeRegistrar(
    movimiento: MovimientoTurbo,
    rotulo = 'Movimiento registrado',
    aviso = rotulo,
  ): void {
    const avisoConPunto = aviso.endsWith('.') ? aviso : `${aviso}.`;
    const vehiculo = this.vehiculoId.value;
    if (vehiculo && movimiento.vehiculo_id !== vehiculo) {
      const deQuien = movimiento.vehiculo_placa ? `es de ${movimiento.vehiculo_placa} y ` : '';
      this.snackbar.open(
        `${avisoConPunto} No sale aquí: ${deQuien}la pantalla está mostrando otro vehículo.`,
        'OK',
        { duration: 6000 },
      );
      this.recargar();
      return;
    }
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
    const escondido = this.losFiltrosLoEsconden(movimiento);
    if (ampliado) {
      this.snackbar.open(
        `${rotulo} con fecha ${comoFecha(movimiento.fecha)}: ` +
          (escondido
            ? 'se amplió el período, pero los filtros de la lista lo esconden.'
            : 'se amplió el período para que lo vea.'),
        'OK',
        { duration: 6000 },
      );
      return;
    }
    if (escondido) {
      this.snackbar.open(`${avisoConPunto} Los filtros de la lista lo esconden.`, 'OK', { duration: 6000 });
    } else {
      this.snackbar.open(aviso, 'OK', { duration: aviso === rotulo ? 3000 : 6000 });
    }
    this.recargar();
  }

  /**
   * ¿«Qué fue», «Con quién» o la búsqueda dejan este movimiento fuera de la lista? Es la misma
   * pregunta que se hace el servidor: el tipo y la contraparte, iguales («Ajustes con el banco» trae
   * los dos ajustes); la búsqueda, en el concepto o el nombre, sin importar mayúsculas.
   */
  private losFiltrosLoEsconden(movimiento: MovimientoTurbo): boolean {
    const tipo = this.tipo.value;
    if (tipo && (tipo === 'ajuste' ? !esAjusteDeCaja(movimiento.tipo) : movimiento.tipo !== tipo)) {
      return true;
    }
    const contraparte = this.contraparte.value;
    if (contraparte && movimiento.contraparte !== contraparte) return true;
    const busqueda = this.buscar.value;
    if (!busqueda) return false;
    const buscado = busqueda.trim().toLowerCase();
    return ![movimiento.concepto, movimiento.contraparte_nombre].some(
      (campo) => typeof campo === 'string' && campo.toLowerCase().includes(buscado),
    );
  }

  eliminar(fila: MovimientoTurbo): void {
    const quien = nombreDeLaContraparte(fila.contraparte, fila.contraparte_nombre);
    // Un ajuste con el banco no es de nadie ni toca deudas: su confirmación dice lo que de verdad cambia.
    // De los demás, solo un préstamo o un pago cambian lo que debe la turbo (como en el servidor);
    // un aporte o un retiro solo mueven la caja.
    const tocaDeuda = fila.tipo === 'prestamo' || fila.tipo === 'pago';
    const data = esAjusteDeCaja(fila.tipo)
      ? { titulo: 'Eliminar ajuste', mensaje: mensajeAlEliminarAjuste(fila), accion: 'Eliminar' }
      : {
          titulo: 'Eliminar movimiento',
          mensaje:
            `Se borrará el ${this.etiquetaTipo(fila.tipo).toLowerCase()} de ` +
            `${pesosExactos(fila.valor)} del ${comoFecha(fila.fecha)} (${quien}). ` +
            (tocaDeuda
              ? 'Esto cambia la caja y lo que debe la turbo.'
              : 'Esto cambia la caja; no cambia lo que debe la turbo.'),
          accion: 'Eliminar',
        };
    this.dialog
      .open(ConfirmDialog, { data })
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
    return ETIQUETAS_MOVIMIENTO[tipo as TipoMovimientoLeido] ?? tipo;
  }

  entra(tipo: string): boolean {
    return entraALaCaja(tipo);
  }

  nombreMovimiento(fila: MovimientoTurbo): string {
    return nombreDeLaContraparte(fila.contraparte, fila.contraparte_nombre);
  }
}
