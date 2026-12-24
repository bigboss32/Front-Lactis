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
  PuntoCajaTurbo,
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
  FilaDelFlujo,
  ViaticosSinGastar,
  aNumero,
  ajustesDe,
  centavos,
  datosCajaYDeuda,
  datosEntradasSalidas,
  deudasALaTurbo,
  desgloseDeEntradas,
  desgloseDePagadores,
  desgloseDeSalidas,
  entraALaCaja,
  esAjusteDeCaja,
  esDeudaDeViaticos,
  leDebenDe,
  llaveDeDeuda,
  mensajeAlEliminarAjuste,
  nombreDeLaContraparte,
  nombreDeLaDeuda,
  opcionesDePesos,
  posicionCuadra,
  prestadoSinDevolver,
  rotuloDelSaldo,
  rutaDeViaticos,
  seLeDebia,
  subtituloPosicion,
  sumarMontos,
  textoQuienTieneViaticos,
  viaticosDevueltosDe,
  viaticosEnPoderDe,
  viaticosEntregadosDe,
  viaticosSinGastarCuadra,
  viaticosSinGastarPorViaje,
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

/** Cuántos años atrás busca «Todo el historial» (el servidor no acepta rangos de más de 20). */
const ANIOS_DE_HISTORIAL = 19;

/** ¿En ese tramo se movió la caja, hubo un egreso (aunque no saliera de la caja) o se debía algo? */
function tramoConRegistros(p: PuntoCajaTurbo): boolean {
  return (
    [p.entradas, p.salidas, p.saldo, p.deuda].some((monto) => Number(monto) !== 0) ||
    Object.keys(p.egresos_por_rubro).length > 0
  );
}

const TRAMO: Record<GranularidadCaja, string> = {
  // Se leen detrás de "cada": «cada día», «cada semana (desde el lunes)», «cada mes».
  dia: 'día',
  semana: 'semana (desde el lunes)',
  mes: 'mes',
};

/**
 * Las columnas de la lista de movimientos, en orden. «vehiculo» y «concepto» salen de la tabla cuando
 * no aportan nada (ver `columnasMovimientos`); las demás siempre están.
 */
const COLUMNAS_MOVIMIENTOS = [
  'fecha', 'tipo', 'quien', 'vehiculo', 'valor', 'metodo', 'concepto', 'acciones',
];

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
 *
 * Lo que no dice nada no se pinta, para que la pantalla se lea de un vistazo: los renglones en $0
 * de un desglose (esconder un cero no cambia la suma; los totales y los saldos siempre se ven), las
 * columnas que en todas las filas dirían «—» y el vehículo cuando hay uno solo. Las explicaciones
 * largas van plegadas («¿Cómo se calcula?»): siguen en la página para quien las busque.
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
      <app-page-header titulo="Caja y deudas">
        <!-- Un solo botón relleno: «Registrar préstamo», que en el celular pasa a ser el botón
             flotante. Lo que se usa poco (aportes, retiros y «Cuadrar con el banco») vive en el menú
             «Más», el mismo en el PC y en el celular: un botón con borde y con la palabra «Más» (no
             solo el icono «⋮»), para que se vea que ahí hay más acciones. -->
        <button mat-flat-button class="accion-principal" *hasPermission="'transporte:crear'" (click)="registrarPrestamo()">
          <mat-icon>add</mat-icon> Registrar préstamo
        </button>
        <button mat-stroked-button *hasPermission="'transporte:crear'" (click)="pagarDeuda()">
          <mat-icon>payments</mat-icon> Pagar deuda
        </button>
        <button
          mat-stroked-button
          type="button"
          class="boton-mas"
          *hasPermission="'transporte:crear'"
          [matMenuTriggerFor]="masAcciones"
          matTooltip="Préstamos de la turbo, aportes, retiros y cuadrar con el banco"
        >
          <mat-icon>more_vert</mat-icon> Más
        </button>
        <mat-menu #masAcciones="matMenu" xPosition="before" aria-label="Más acciones">
          <button mat-menu-item type="button" class="item-prestamo-dado" (click)="otroMovimiento('prestamo_dado')">
            <mat-icon>volunteer_activism</mat-icon> La turbo le prestó plata a alguien
          </button>
          <button mat-menu-item type="button" class="item-devolucion" (click)="otroMovimiento('devolucion')">
            <mat-icon>keyboard_return</mat-icon> Le devolvieron un préstamo
          </button>
          <button mat-menu-item type="button" class="item-aporte" (click)="otroMovimiento('aporte')">
            <mat-icon>savings</mat-icon> Aporte: puse plata que no se devuelve
          </button>
          <button mat-menu-item type="button" class="item-retiro" (click)="otroMovimiento('retiro')">
            <mat-icon>output</mat-icon> Retiro: saqué plata de la caja
          </button>
          <button mat-menu-item type="button" class="item-cuadrar" (click)="cuadrarConElBanco()">
            <mat-icon>account_balance</mat-icon> Cuadrar con el banco
          </button>
        </mat-menu>
      </app-page-header>

      <div class="page-toolbar">
        <!-- Con un solo camión el filtro no tiene a qué cambiar: se esconde (ver mostrarVehiculo). -->
        @if (mostrarVehiculo()) {
          <mat-form-field subscriptSizing="dynamic" class="campo-vehiculo">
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
        <app-rango-de-fechas [desde]="desde" [hasta]="hasta" />
        <app-rango-fechas-rapido
          [desde]="desde"
          [hasta]="hasta"
          [conHistorial]="true"
          [buscandoHistorial]="buscandoHistorial()"
          (historial)="verTodoElHistorial()"
        />
      </div>

      @if (cargando() || buscandoHistorial()) {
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
        <!-- Las cuatro cifras (cinco si hay viáticos sin gastar), de a dos por fila en el celular, en el
             orden de la cuenta de la última: caja + por cobrar (+ viáticos sin gastar) − lo que debe. La línea de encima dice a qué fecha son (la fecha final
             del período) y avisa si no es hoy. Con la fecha final después de hoy (se puede escribir a
             mano) no dice «estaba»: las cifras cuentan lo anotado con fecha hasta ese día, que aún no
             llega. Sin desglose debajo de «Debe la turbo»: el detalle por persona es la tabla «Lo que
             debe la turbo», justo debajo. -->
        <!-- La tarjeta principal: la fecha de corte arriba y las cifras en una franja, con el signo de
             la cuenta entre una y otra (+ − =) en el PC. -->
        <section class="hero-caja" aria-label="Cómo está la turbo">
        <p class="corte-kpi">
          @if (c.hasta.slice(0, 10) === hoyIso) {
            Cómo está la turbo hoy, {{ fechaCorta(c.hasta) }}
          } @else if (c.hasta.slice(0, 10) < hoyIso) {
            Cómo estaba la turbo al {{ fechaCorta(c.hasta) }} — no es hoy: para ver hoy, ponga la fecha final en hoy.
          } @else {
            Cómo quedaría la turbo al {{ fechaCorta(c.hasta) }}, según lo anotado — no es hoy: para ver hoy, ponga la fecha final en hoy.
          }
        </p>
        <div class="kpi-grid" [class.con-viaticos]="viaticosSinGastar() !== 0" [class.con-le-deben]="leDeben() !== 0">
          <mat-card class="total-card">
            <p class="titulo">Caja de la turbo</p>
            <p class="valor" [class.negativa]="negativo(c.estado.caja)">{{ c.estado.caja | money: true }}</p>
          </mat-card>

          <a class="kpi-enlace" data-op="+" routerLink="/transporte/cartera" matTooltip="Abrir la cartera de fletes">
            <mat-card class="total-card">
              <p class="titulo">Por cobrar</p>
              <p class="valor" [class.pendiente]="!esCero(c.estado.por_cobrar)">{{ c.estado.por_cobrar | money: true }}</p>
              <p class="sub">Ver la cartera →</p>
            </mat-card>
          </a>

          <!-- Solo si los conductores tienen viáticos sin gastar: salieron de la caja pero siguen
               siendo de la turbo, y «Si cobra y paga todo» los suma. Va en el orden de la cuenta
               (antes de lo que debe). Con un solo viaje toda la tarjeta lleva a sus viáticos; con
               varios, cada viaje es un enlace y su cifra, y la lista suma exacto la tarjeta. -->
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
              <!-- La lista de varios viajes va a lo ancho en el celular: el nombre y su cifra en un
                   renglón, sin estirar la tarjeta de al lado. -->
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

          <!-- Solo si alguien le debe a la turbo (lo que ella prestó): es plata suya que está afuera, y
               «Si cobra y paga todo» la suma. -->
          @if (leDeben() !== 0) {
            <mat-card class="total-card tarjeta-le-deben" data-op="+">
              <p class="titulo">Le deben a la turbo</p>
              <p class="valor pendiente">{{ leDeben() | money: true }}</p>
              <p class="sub">Lo que prestó y no le han devuelto</p>
            </mat-card>
          }

          <mat-card class="total-card" data-op="−">
            <p class="titulo">Debe la turbo</p>
            <p class="valor">{{ c.estado.total_deuda | money: true }}</p>
          </mat-card>

          <!-- En el celular va a lo ancho cuando quedaría sola en su renglón (cinco cifras, con la de
               los viáticos de a dos). -->
          <mat-card class="total-card cifra-final" data-op="=" [class.kpi-ancho]="finalAncha()">
            <p class="titulo">Si cobra y paga todo, quedaría</p>
            <p
              class="valor"
              [class.negativa]="negativo(c.estado.posicion_neta)"
              [class.positiva]="!negativo(c.estado.posicion_neta) && !esCero(c.estado.posicion_neta)"
            >
              {{ c.estado.posicion_neta | money: true }}
            </p>
            <p class="sub">{{ subtituloPosicion() }}</p>
            @if (!posicionCuadra()) {
              <p class="no-cuadra-kpi" role="alert">No cuadra: las cifras de arriba no dan esta cuenta. Avise para revisarlo.</p>
            }
          </mat-card>
        </div>
        </section>

        <!-- Las clases f-*, deuda-* y pie-* acomodan cada fila como ficha en el celular (ver los
             estilos de abajo y _transporte-movil.scss): el nombre arriba; el saldo, grande, con el
             botón «Pagar» al lado; y debajo lo prestado, los gastos y lo ya pagado, una cifra por
             renglón (en columnas de tercio las cifras grandes no caben). En la ficha, un renglón en $0
             (clase «cero») no se pinta: el saldo sigue siendo la cuenta de los que quedan. En
             escritorio no hacen nada: la tabla conserva todas sus casillas. -->
        <mat-card class="table-card deudas-card fichas">
          <h3 class="cabeza-tabla">Lo que debe la turbo al {{ fechaCorta(c.hasta) }}</h3>
          <!-- «No le debe nada a nadie» solo si de verdad el total es cero: con un total distinto de
               cero se muestra la tabla, aunque no traiga filas. -->
          @if (filasDeudas().length > 0 || !esCero(c.estado.total_deuda)) {
            <table mat-table [dataSource]="filasDeudas()">
              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>A quién</th>
                <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'A quién'">{{ nombreDeuda(fila) }}</td>
                <td mat-footer-cell *matFooterCellDef class="pie-titulo">Total</td>
              </ng-container>

              <ng-container matColumnDef="prestado">
                <th mat-header-cell *matHeaderCellDef class="num">Prestó</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.prestado)" [attr.data-label]="'Prestó'">{{ fila.prestado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Prestó'">{{ totales().prestado | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="gastos">
                <th mat-header-cell *matHeaderCellDef class="num">Gastos que puso o fió</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.gastos_pagados)" [attr.data-label]="'Gastos que puso o fió'">{{ fila.gastos_pagados | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Gastos que puso o fió'">{{ totales().gastos | money: true }}</td>
              </ng-container>

              <!-- Solo si a algún chofer se le debe el pago de sus viajes (no sale de la caja al salir el
                   viaje: se le paga, p. ej., el mes completo). -->
              <ng-container matColumnDef="pagoViajes">
                <th mat-header-cell *matHeaderCellDef class="num">Pago de sus viajes</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.pago_viajes ?? 0)" [attr.data-label]="'Pago de sus viajes'">{{ (fila.pago_viajes ?? 0) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Pago de sus viajes'">{{ totales().pagoViajes | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="pagado">
                <th mat-header-cell *matHeaderCellDef class="num">Ya se le pagó</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.pagado)" [attr.data-label]="'Ya se le pagó'">{{ fila.pagado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Ya se le pagó'">{{ totales().pagado | money: true }}</td>
              </ng-container>

              <!-- Solo si la turbo le prestó a alguien a quien también le debe: se le descuenta (lo que
                   prestó menos lo que ya devolvió, en negativo). -->
              <ng-container matColumnDef="descontado">
                <th mat-header-cell *matHeaderCellDef class="num">Le prestó la turbo</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(prestadoSinDevolver(fila))" [attr.data-label]="'Le prestó la turbo'">{{ menos(prestadoSinDevolver(fila)) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Le prestó la turbo'">{{ menos(totales().descontado) | money: true }}</td>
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
                  <!-- La de viáticos NO se paga aquí (el servidor rechaza un pago suelto): se le paga
                       con una entrega en «Viáticos del viaje». El enlace lleva allá; quien puede
                       registrar lee «Pagarle», quien solo consulta, «Ver viáticos». -->
                  @if (rutaViaticos(fila); as ruta) {
                    <a mat-stroked-button class="ir-viaticos" [routerLink]="ruta">
                      {{ puedeRegistrar() && puedePagarse(fila) ? 'Pagarle' : 'Ver viáticos' }}
                      <mat-icon iconPositionEnd aria-hidden="true">arrow_forward</mat-icon>
                    </a>
                  } @else if (puedePagarse(fila)) {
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

              <tr mat-header-row *matHeaderRowDef="columnasDeudas()"></tr>
              <tr mat-row *matRowDef="let fila; columns: columnasDeudas()"></tr>
              <tr mat-footer-row *matFooterRowDef="columnasDeudas()"></tr>
            </table>
            @if (hayDeudaDeViaticos()) {
              <!-- A la vista (no en el plegado): en el celular no hay tooltip que lo diga. -->
              <p class="nota-viaticos">
                Lo que un conductor puso de su bolsillo en los viáticos de un viaje va en su propia fila, y se
                le paga desde «Viáticos del viaje», no con «Pagar deuda».
              </p>
            }
            <details class="explicacion">
              <summary>¿Cómo se calcula el saldo?</summary>
              <p>{{ formulaSaldo() }}</p>
              @if (columnasDeudas().includes('pagoViajes')) {
                <p>
                  El pago de los viajes de un conductor sale de la caja el día del viaje, salvo desde la fecha que
                  diga su vehículo («Vehículos» → editar): desde ahí se le queda debiendo y la caja baja el día que se
                  le paga.
                </p>
              }
              @if (hayDeudaDeViaticos()) {
                <p>
                  En la fila de los viáticos de un viaje, «Gastos que puso o fió» es lo que el conductor gastó de
                  más (de su bolsillo), y «Ya se le pagó» es lo que se le entregó después para cubrirlo.
                </p>
              }
            </details>
          } @else {
            <div class="empty-state">
              <mat-icon>handshake</mat-icon>
              <p>La turbo no le debe nada a nadie</p>
            </div>
          }
        </mat-card>

        <!-- Lo que le deben a la turbo: a quien ella le prestó (y no ha devuelto ni se le ha descontado
             de lo que se le debía). Cada fila: debe = lo que se le prestó − lo que devolvió − lo que se le
             descontó; el pie suma exacto «Le deben a la turbo». -->
        @if (filasLeDeben().length > 0 || leDeben() !== 0) {
          <mat-card class="table-card deudas-card le-deben-card fichas">
            <h3 class="cabeza-tabla">Lo que le deben a la turbo al {{ fechaCorta(c.hasta) }}</h3>
            <table mat-table [dataSource]="filasLeDeben()">
              <ng-container matColumnDef="quien">
                <th mat-header-cell *matHeaderCellDef>Quién</th>
                <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'Quién'">{{ nombreDeuda(fila) }}</td>
                <td mat-footer-cell *matFooterCellDef class="pie-titulo">Total</td>
              </ng-container>

              <ng-container matColumnDef="lePresto">
                <th mat-header-cell *matHeaderCellDef class="num">La turbo le prestó</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.le_presto ?? 0)" [attr.data-label]="'La turbo le prestó'">{{ (fila.le_presto ?? 0) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'La turbo le prestó'">{{ totalesLeDeben().lePresto | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="devolvio">
                <th mat-header-cell *matHeaderCellDef class="num">Ya devolvió</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(fila.devolvio ?? 0)" [attr.data-label]="'Ya devolvió'">{{ (fila.devolvio ?? 0) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Ya devolvió'">{{ totalesLeDeben().devolvio | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="seLeDebia">
                <th mat-header-cell *matHeaderCellDef class="num">Lo que la turbo le debía</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-linea" [class.cero]="esCero(seLeDebia(fila))" [attr.data-label]="'Lo que la turbo le debía'">{{ seLeDebia(fila) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num" [attr.data-label]="'Lo que la turbo le debía'">{{ totalesLeDeben().seLeDebia | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="debe">
                <th mat-header-cell *matHeaderCellDef class="num">Debe</th>
                <td mat-cell *matCellDef="let fila" class="num deuda-saldo" [attr.data-label]="'Debe'">{{ -aNumero(fila.saldo) | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num pie-saldo" [attr.data-label]="'Debe'">{{ leDeben() | money: true }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let fila" class="col-acciones f-pie-acciones deuda-pagar">
                  <button
                    mat-stroked-button
                    type="button"
                    *hasPermission="'transporte:crear'"
                    (click)="registrarDevolucion(fila)"
                  >
                    Devolvió
                  </button>
                </td>
                <td mat-footer-cell *matFooterCellDef class="col-acciones"></td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columnasLeDeben()"></tr>
              <tr mat-row *matRowDef="let fila; columns: columnasLeDeben()"></tr>
              <tr mat-footer-row *matFooterRowDef="columnasLeDeben()"></tr>
            </table>
            @if (!leDebenCuadra()) {
              <p class="no-cuadra-kpi nota-viaticos" role="alert">No cuadra: las filas no suman el total. Avise para revisarlo.</p>
            }
            <details class="explicacion">
              <summary>¿Cómo se calcula?</summary>
              <p>
                Debe = lo que la turbo le prestó − lo que ya devolvió en plata − lo que la turbo le debía (a un
                conductor, su pago o lo que puso de su bolsillo, menos lo que ya se le pagó): eso se le descuenta. Si
                se le pagó de más, va en negativo y suma a lo que debe.
              </p>
            </details>
          </mat-card>
        }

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
                <!-- Solo los renglones que movieron plata (filasEntradas / filasSalidas): uno en $0 no
                     dice nada y esconderlo no cambia la suma. Si ningún renglón movió plata, el grupo
                     queda en su total. «cuadra» se calcula con TODOS los renglones (caja-calculos.ts),
                     así que el aviso «No cuadra» sigue siendo el mismo. -->
                @if (filasEntradas().length > 0) {
                  <tr class="grupo"><th colspan="2">Entradas</th></tr>
                  @for (fila of filasEntradas(); track fila.etiqueta) {
                    <tr><th scope="row">{{ fila.etiqueta }}</th><td>{{ fila.valor | money: true }}</td></tr>
                  }
                }
                <tr class="subtotal"><th scope="row">Total entradas</th><td>+ {{ c.entradas.total | money: true }}</td></tr>
                @if (!entradas().cuadra) {
                  <tr class="no-cuadra"><td colspan="2" role="alert">No cuadra: los renglones de las entradas no suman el total. Avise para revisarlo.</td></tr>
                }
                @if (filasSalidas().length > 0) {
                  <tr class="grupo"><th colspan="2">Salidas</th></tr>
                  @for (fila of filasSalidas(); track fila.etiqueta) {
                    <tr><th scope="row">{{ fila.etiqueta }}</th><td>{{ fila.valor | money: true }}</td></tr>
                  }
                }
                <tr class="subtotal"><th scope="row">Total salidas</th><td>− {{ c.salidas.total | money: true }}</td></tr>
                @if (!salidas().cuadra) {
                  <tr class="no-cuadra"><td colspan="2" role="alert">No cuadra: los renglones de las salidas no suman el total. Avise para revisarlo.</td></tr>
                }
                <tr class="total final">
                  <th scope="row">Caja al final</th>
                  <td [class.negativa]="negativo(c.caja_final)">{{ c.caja_final | money: true }}</td>
                </tr>
              </tbody>
            </table>
            <details class="explicacion">
              <summary>¿Cómo se calcula?</summary>
              @if (negativo(c.estado.caja)) {
                <p>En rojo: la turbo ha pagado más de lo que le ha entrado.</p>
              }
              <p>
                Caja al final = caja al empezar + entradas − salidas.
                Lo que puso el conductor o la quesera de su bolsillo, y lo que quedó fiado, no sale de la caja:
                queda como deuda hasta que se paga.
                @if (hayAjustes()) {
                  Los cuadres con el banco solo mueven la caja: no cuentan en la utilidad de
                  los viajes ni en lo que debe la turbo.
                }
              </p>
              @if (hayViaticosEnElFlujo()) {
                <p>
                  Los viáticos salen de la caja el día que se le entregan al conductor; lo que él gaste con
                  ellos ya no vuelve a salir, y lo que devuelva entra otra vez. Las entregas y las devoluciones
                  se ven en cada viaje («Viáticos del viaje»), no en la lista de movimientos de abajo.
                </p>
              }
              <!-- Registrar y «Cuadrar con el banco» solo se le aconsejan a quien tiene esos botones. -->
              <p>
                La caja es lo que debería haber según lo registrado.
                @if (puedeRegistrar()) {
                  Si en el banco hay otra cifra, falta registrar algo (un gasto, un préstamo, un retiro) o,
                  si no se sabe qué fue, se puede «Cuadrar con el banco» (en el botón «Más» de arriba).
                } @else {
                  Si en el banco hay otra cifra, falta registrar algo: avísele a quien registra los
                  movimientos de la turbo.
                }
              </p>
            </details>
          </mat-card>

          <mat-card class="flujo-card pagadores-card">
            <h3>¿Quién puso la plata de los gastos?</h3>
            <!-- Una sola línea si no hubo gastos (en vez de cuatro renglones en $0 y de la aclaración de
                 qué cuenta como gasto, que ahí sobra); si los hubo, solo quien puso algo, y el total. -->
            @if (sinGastos()) {
              <p class="sin-datos">Sin gastos en el período</p>
            } @else {
              <p class="chart-sub">Gastos, pago a conductores, mantenimientos y documentos del período</p>
              <table class="flujo">
                <tbody>
                  @for (fila of pagadores(); track fila.etiqueta) {
                    <tr><th scope="row">{{ fila.etiqueta }}</th><td>{{ fila.valor | money: true }}</td></tr>
                  }
                  <tr class="total final"><th scope="row">Total de gastos</th><td>{{ c.egresos_por_pagador.total | money: true }}</td></tr>
                  @if (!desglosePagadores().cuadra) {
                    <tr class="no-cuadra"><td colspan="2" role="alert">No cuadra: los renglones no suman el total de gastos. Avise para revisarlo.</td></tr>
                  }
                </tbody>
              </table>
              @if (pagadoConViaticos()) {
                <!-- «Pagado con viáticos» no es plata que pusiera el conductor: salió de la caja al
                     entregársela. Se dice a la vista, porque al lado de «La caja de la turbo» se leería
                     como si la caja no la hubiera puesto. -->
                <p class="nota-viaticos">
                  Lo pagado con viáticos salió de la caja el día que se le entregó la plata al conductor. Si
                  un conductor gastó más de lo que se le entregó, lo de más lo puso él y está en lo que debe
                  la turbo.
                </p>
              }
            }
          </mat-card>
        </div>

        @if (c.serie.length > 0) {
          <div class="chart-grid">
            <mat-card class="chart-card">
              <h3>Caja de la turbo y lo que debe</h3>
              <p class="chart-sub">Al cierre de cada {{ tramo(c.granularidad) }}</p>
              <div role="img" [attr.aria-label]="'Línea de la caja de la turbo y línea de lo que debe, al cierre de cada ' + tramo(c.granularidad)">
                <app-chart type="line" [data]="cajaChart()" [options]="opcionesLinea" />
              </div>
            </mat-card>

            <mat-card class="chart-card">
              <h3>Entradas y salidas de la caja</h3>
              <p class="chart-sub">Por cada {{ tramo(c.granularidad) }}</p>
              <div role="img" [attr.aria-label]="'Barras de lo que entró y lo que salió de la caja por cada ' + tramo(c.granularidad)">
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

      <h2 class="titulo-seccion">Préstamos, pagos, aportes, retiros y cuadres con el banco</h2>
      <!-- En el celular solo se ve el buscador y el botón «Filtros» (con cuántos hay puestos); «Qué
           fue» y «Con quién» se despliegan al tocarlo. En escritorio todo va a la vista como siempre
           (.filtros-extra no genera caja propia; las reglas están en _transporte-movil.scss). Las
           fechas y el vehículo de arriba mandan sobre toda la pantalla y por eso se quedan siempre
           a la vista. -->
      <div class="page-toolbar filtros-plegables" [class.filtros-abiertos]="filtrosAbiertos()">
        <mat-form-field subscriptSizing="dynamic" class="campo-buscar">
          <mat-label>Buscar</mat-label>
          <input matInput [formControl]="buscar" placeholder="Concepto, conductor o proveedor…" />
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
              <mat-option value="ajuste">Cuadres con el banco</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Con quién</mat-label>
            <mat-select [formControl]="contraparte">
              <mat-option [value]="null">Todos</mat-option>
              <mat-option value="quesera">La quesera</mat-option>
              <mat-option value="admin">El administrador</mat-option>
              <mat-option value="conductor">Conductores</mat-option>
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
           valor arriba; con quién y la fecha debajo; método (y el vehículo, si hay más de uno) con el
           botón de eliminar; y el concepto al final, si alguno lo tiene. En escritorio no hacen nada.
           Las columnas «Vehículo» y «Concepto» salen enteras cuando no aportan (columnasMovimientos):
           en el celular tampoco se pintan. -->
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
                  <span class="sentido">{{ entra(fila.tipo) ? 'Entra a la caja' : 'Sale de la caja' }}</span>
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
                <td mat-cell *matCellDef="let fila" class="mov-metodo" [attr.data-label]="'Método'">{{ textoMetodo(fila) }}</td>
              </ng-container>

              <ng-container matColumnDef="concepto">
                <th mat-header-cell *matHeaderCellDef>Concepto</th>
                <td mat-cell *matCellDef="let fila" class="mov-concepto" [class.f-vacia]="!tieneConcepto(fila)" [attr.data-label]="'Concepto'">{{ tieneConcepto(fila) ? fila.concepto : '—' }}</td>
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

              <tr mat-header-row *matHeaderRowDef="columnasMovimientos(); sticky: true"></tr>
              <tr mat-row *matRowDef="let fila; columns: columnasMovimientos()"></tr>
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

    /* «Cómo estaba la turbo al …»: a qué fecha son las cuatro cifras. */
    .corte-kpi { margin: 0 0 8px; font-size: 0.85rem; color: var(--mat-sys-on-surface-variant); }

    /* El botón «Más» del encabezado. Entre 701 y 900 px los botones del encabezado se apilan y se
       estiran a todo el ancho (styles.scss): el «Más», que es corto, se vería como una barra casi
       vacía. Se queda de su tamaño y a la derecha, como en cualquier menú.
       Las cuatro cifras van de a dos (como en el celular): la regla global de ese ancho las pone de a
       una, y la tableta abría con cuatro tarjetas a lo ancho que llenaban la primera pantalla. */
    @media (min-width: 701px) and (max-width: 900px) {
      .boton-mas.boton-mas { align-self: flex-end; width: auto; }
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }

    /* Con la tarjeta de los viáticos son cinco cifras: en el PC van en un solo renglón, como la cuenta
       que son, y la cifra se achica con el ancho de su tarjeta (no se sale de una tarjeta angosta). */
    @media (min-width: 1100px) {
      .kpi-grid.con-viaticos { grid-template-columns: repeat(5, minmax(0, 1fr)); }
      .kpi-grid.con-viaticos .total-card,
      .kpi-grid.con-le-deben .total-card { container-type: inline-size; }
      .kpi-grid.con-viaticos .total-card .valor,
      .kpi-grid.con-le-deben .total-card .valor { font-size: min(1.5rem, 13.5cqi); }
    }

    /* Las tarjetas de la página, con el mismo borde fino y la misma esquina que las de las cifras. */
    .chart-card, .flujo-card, .deudas-card {
      padding: 18px;
      border-radius: 12px;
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
    .cabeza-tabla { margin-bottom: 8px; }

    .titulo-seccion { margin: 24px 0 12px; font-size: 1.1rem; font-weight: 500; }

    /* La tabla de entradas y salidas: una cuenta que se lee de arriba abajo. Sin colores: el «+» y
       el «−» ya dicen qué entra y qué sale, y el rojo queda para una cifra mala (caja en negativo). */
    table.flujo { width: 100%; border-collapse: collapse; }
    table.flujo th, table.flujo td { padding: 6px 0; font-size: 0.9rem; font-weight: 400; text-align: left; }
    table.flujo td { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* «Entradas» y «Salidas»: un título pequeño en letra normal, como los encabezados de las tablas. */
    table.flujo tr.grupo th {
      padding-top: 14px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    table.flujo tr.subtotal th, table.flujo tr.subtotal td {
      font-weight: 600;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    table.flujo tr.total th, table.flujo tr.total td { font-weight: 600; }
    table.flujo tr.final th, table.flujo tr.final td {
      border-top: 2px solid var(--mat-sys-outline);
      font-size: 1rem;
    }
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
    /* «Sin gastos en el período»: una línea en vez de una tabla de ceros. */
    .sin-datos {
      margin: 8px 0 0;
      font-size: 0.9rem;
      color: var(--mat-sys-on-surface-variant);
    }

    /* «Viáticos sin gastar»: con varios viajes, uno por renglón (el enlace y su cifra). */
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
    /* Un «No cuadra» dentro de una tarjeta de cifra (no debería salir nunca). */
    .no-cuadra-kpi {
      margin: 6px 0 0;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 0.75rem;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    /* Las aclaraciones de los viáticos, a la vista y en letra pequeña (no en un tooltip). */
    .nota-viaticos {
      margin: 10px 0 0;
      font-size: 0.8rem;
      line-height: 1.4;
      color: var(--mat-sys-on-surface-variant);
    }
    .ir-viaticos { white-space: nowrap; }

    .a-favor { color: var(--mat-sys-primary); }
    .rotulo-saldo {
      display: block;
      font-size: 0.75rem;
      color: var(--mat-sys-primary);
    }

    /* «Entra a la caja» / «Sale de la caja»: texto pequeño y atenuado bajo qué fue, sin color. */
    .sentido {
      display: block;
      font-size: 0.75rem;
      color: var(--mat-sys-on-surface-variant);
    }

    /* Sin esto el pie de la tabla de deudas se ve como una fila más. */
    td.mat-mdc-footer-cell, tr.mat-mdc-footer-row td { font-weight: 600; }

    @media (max-width: 700px) {
      /* El «Más», al lado de «Pagar deuda» y de su tamaño: la regla del encabezado del celular
         (_transporte-movil.scss) lo estiraría como a los botones de texto largo. */
      .pagina-transporte app-page-header .boton-mas.boton-mas {
        flex: none;
        --mat-icon-button-state-layer-size: 44px;
      }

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
      table.flujo tr.grupo th { padding-top: 14px; font-size: 0.76rem; }
      table.flujo tr.final th, table.flujo tr.final td { font-size: 0.98rem; }

      /* El filtro «Quitar filtros» ocupa su renglón y se lee como acción secundaria. */
      .btn-limpiar { justify-self: start; min-height: 44px; }

      /* ------------------------------------------------ deudas, una ficha por persona
         El prefijo :host sube la especificidad por encima de las reglas de fichas del parcial. */
      :host .deudas-card { padding: 0; margin-bottom: 16px; }
      :host .deudas-card .nota-viaticos { margin: 10px 2px 0; }
      :host .cabeza-tabla { margin: 0 2px 10px; }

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
      /* Un renglón en $0 de la ficha no dice nada: el saldo, que siempre se ve, sigue siendo lo
         prestado + los gastos − lo pagado de los renglones que quedan. */
      :host .deudas-card td.mat-mdc-cell.deuda-linea.cero { display: none; }
      /* La etiqueta de un renglón se lee como frase («Gastos que puso»), no como versalita. */
      :host .deudas-card td.mat-mdc-cell.deuda-linea::before {
        font-size: 0.85rem;
        font-weight: 400;
        letter-spacing: 0;
        text-transform: none;
        white-space: normal;
      }
      :host .deudas-card .rotulo-saldo { margin-top: 2px; font-size: 0.78rem; font-weight: 500; line-height: 1.25; }

      /* El pie de totales: la misma cuenta, en una franja con el saldo total primero. Los totales
         se ven siempre, aunque estén en $0. */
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
         luego el método (y el vehículo, si se muestra) con el botón de eliminar; y al final el
         concepto, si la columna se muestra. */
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
      /* El botón de eliminar va en la última casilla de la fila del método (por eso lleva order 0,
         antes del concepto, que baja a su propio renglón de ancho completo). */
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
  `, `
    /* ================================================================ rework (dic 2026)
       El mismo lenguaje del detalle del viaje: tarjetas de 16 px de radio con borde fino, el título
       dentro de la tarjeta y el color solo donde dice algo (lo por cobrar en ámbar, lo que quedaría en
       verde o en rojo). En su propia entrada de estilos por el tope de 12 kB de cada una. */

    /* — la tarjeta principal: la fecha arriba y las cifras en una franja — */
    .hero-caja {
      margin: 0 0 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .hero-caja .corte-kpi {
      margin: 0;
      padding: 14px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-size: 0.88rem;
    }
    /* Las rayas entre cifras son el fondo de la cuadrícula asomando por un hueco de 1 px: salen bien
       con cuatro o cinco cifras, en un renglón o de a dos. */
    :host .hero-caja .kpi-grid {
      gap: 1px;
      margin: 0;
      background: var(--mat-sys-outline-variant);
    }
    :host .hero-caja .kpi-grid > * { position: relative; }
    :host .hero-caja .kpi-enlace { border-radius: 0; background: var(--mat-sys-surface); }
    :host .hero-caja .total-card {
      height: 100%;
      padding: 16px 20px 18px;
      border: 0;
      border-radius: 0;
      background: var(--mat-sys-surface);
      transition: background-color 0.15s ease;
    }
    :host .hero-caja .kpi-enlace:hover .total-card,
    :host .hero-caja .kpi-enlace:focus-visible .total-card { background: var(--mat-sys-surface-container-low); }
    :host .hero-caja .kpi-enlace:focus-visible { outline-offset: -2px; }
    :host .hero-caja .total-card.cifra-final { background: var(--mat-sys-surface-container-low); }
    .valor.positiva { color: #2e7d32; }
    .valor.pendiente { color: #b26a00; }
    :host-context(html.dark) .valor.positiva { color: #81c784; }
    :host-context(html.dark) .valor.pendiente { color: #ffb74d; }

    @media (min-width: 1100px) {
      :host .hero-caja .kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      :host .hero-caja .kpi-grid.con-viaticos { grid-template-columns: repeat(5, minmax(0, 1fr)); }
      /* Con la lista de varios viajes, su columna es más ancha: el nombre y la cifra en un renglón. */
      :host .hero-caja .kpi-grid.con-viaticos:has(> .kpi-ancho) {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr);
      }
      /* Con «Le deben a la turbo», una cifra más en el mismo renglón. */
      :host .hero-caja .kpi-grid.con-le-deben { grid-template-columns: repeat(5, minmax(0, 1fr)); }
      :host .hero-caja .kpi-grid.con-viaticos.con-le-deben { grid-template-columns: repeat(6, minmax(0, 1fr)); }
      :host .hero-caja .kpi-grid.con-viaticos.con-le-deben:has(> .kpi-ancho) {
        grid-template-columns:
          minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
      }
      /* El signo de la cuenta (+ − =) en una bolita sobre la raya, a la altura de la cifra. Es adorno:
         el lector de pantalla no lo lee (la cuenta la dice la línea de «Si cobra y paga todo»). */
      :host .hero-caja .kpi-grid > [data-op]::before {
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
    @media (min-width: 701px) and (max-width: 1099px) {
      :host .hero-caja .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      :host .hero-caja .kpi-grid > .kpi-ancho { grid-column: 1 / -1; }
    }

    /* — las tarjetas de abajo, con el título adentro — */
    @media (min-width: 701px) {
      :host .deudas-card { padding: 0; border-radius: 16px; overflow: hidden; }
      :host .deudas-card .cabeza-tabla {
        margin: 0;
        padding: 14px 20px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
        font-size: 1rem;
      }
      :host .deudas-card th.mat-mdc-header-cell { background: var(--mat-sys-surface-container-low); }
      :host .deudas-card .mat-column-quien { padding-left: 20px; }
      :host .deudas-card .mat-column-acciones { padding-right: 20px; }
      :host .deudas-card tr.mat-mdc-footer-row td { background: var(--mat-sys-surface-container-low); }
      :host .deudas-card .nota-viaticos { margin: 12px 20px 0; }
      :host .deudas-card details.explicacion { margin: 8px 20px 12px; }

      :host .flujo-card, :host .chart-card { padding: 16px 20px 18px; border-radius: 16px; }
      :host .flujo-card h3, :host .chart-card h3 { font-size: 1rem; }
      /* La línea del período cierra el encabezado de la tarjeta con una raya, como en las demás. */
      :host .flujo-card > .chart-sub {
        margin: 4px -20px 6px;
        padding: 0 20px 12px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }
      :host .mov-card { border-radius: 16px; }
    }

    /* — celular: las cifras de a dos, cada una en su casilla clara dentro de la tarjeta — */
    @media (max-width: 700px) {
      .hero-caja { margin-bottom: 16px; }
      .hero-caja .corte-kpi { padding: 12px 14px 0; border-bottom: 0; font-size: 0.82rem; }
      :host .hero-caja .kpi-grid { gap: 8px; padding: 10px 14px 14px; background: transparent; }
      :host .hero-caja .kpi-enlace { border-radius: 12px; background: transparent; }
      :host .hero-caja .total-card { padding: 10px 12px; border-radius: 12px; background: var(--mat-sys-surface-container-low); }
      :host .hero-caja .total-card.cifra-final { background: var(--mat-sys-surface-container); }
      :host .flujo-card, :host .chart-card { border-radius: 16px; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host .hero-caja .total-card { transition: none; }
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

  /**
   * Las columnas de «Lo que debe la turbo». «Pago de sus viajes» y «Le prestó la turbo» solo si
   * alguna fila las usa: con todo en cero no dicen nada y quitan ancho.
   */
  readonly columnasDeudas = computed(() => {
    const filas = this.filasDeudas();
    const columnas = ['quien', 'prestado', 'gastos'];
    if (filas.some((d) => !this.esCero(d.pago_viajes ?? 0))) columnas.push('pagoViajes');
    columnas.push('pagado');
    if (filas.some((d) => !this.esCero(prestadoSinDevolver(d)))) columnas.push('descontado');
    columnas.push('saldo', 'acciones');
    return columnas;
  });

  /** Las de «Lo que le deben a la turbo»: «Descontado…» solo si a alguno se le descontó algo. */
  readonly columnasLeDeben = computed(() => {
    const columnas = ['quien', 'lePresto', 'devolvio'];
    if (this.filasLeDeben().some((d) => !this.esCero(seLeDebia(d)))) columnas.push('seLeDebia');
    columnas.push('debe', 'acciones');
    return columnas;
  });

  /** «¿Cómo se calcula el saldo?», con solo los pedazos que tienen columna en la tabla. */
  readonly formulaSaldo = computed(() => {
    const columnas = this.columnasDeudas();
    return (
      'Saldo = lo que prestó + los gastos que puso de su bolsillo o le fió a la turbo' +
      (columnas.includes('pagoViajes') ? ' + el pago de sus viajes que se le debe' : '') +
      ' − lo que ya se le pagó' +
      (columnas.includes('descontado') ? ' − lo que la turbo le prestó y no ha devuelto' : '') +
      '.'
    );
  });

  readonly aNumero = aNumero;
  readonly seLeDebia = seLeDebia;
  readonly prestadoSinDevolver = prestadoSinDevolver;

  /** Hoy como 'yyyy-MM-dd': si la fecha final del período es anterior, la línea de las cifras lo avisa. */
  readonly hoyIso = dateToIso(hoyDate());

  readonly vehiculos = signal<Vehiculo[]>([]);
  /** ¿Ya llegó la lista de vehículos? Antes de eso no se sabe si hay uno o varios. */
  private readonly vehiculosListos = signal(false);
  /**
   * El vehículo del filtro (null = todos) como señal, para las cuentas de qué mostrar. Se pone al día
   * con cada cambio del filtro y después de restaurar los filtros guardados (que no avisan).
   */
  private readonly vehiculoElegido = signal<string | null>(null);

  readonly caja = signal<CajaTurbo | null>(null);
  readonly cargando = signal(false);
  /** Mientras se averigua desde cuándo hay algo anotado (ver verTodoElHistorial). */
  readonly buscandoHistorial = signal(false);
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

  /**
   * ¿Se ven el filtro y la columna «Vehículo»? El dueño tiene un solo camión: con un único vehículo
   * activo y todas las filas a la vista de ese vehículo, el filtro no tiene a qué cambiar y la columna
   * repetiría la misma placa en cada fila. Vuelven solos con un segundo vehículo, con una fila de otro
   * (uno ya inactivo, por ejemplo) o si la lista de vehículos no se pudo traer. Y nunca se esconde un
   * filtro puesto: si quedó elegido un vehículo (aunque sea el único), se ve, porque un filtro
   * escondido estaría recortando lo que se muestra sin que nadie lo sepa. Mientras llega la lista no
   * se pinta (con un solo camión aparecería y desaparecería en un instante).
   */
  readonly mostrarVehiculo = computed(() => {
    if (this.vehiculoElegido() !== null) return true;
    if (!this.vehiculosListos()) return false;
    const lista = this.vehiculos();
    if (lista.length !== 1) return true;
    const unico = lista[0].id;
    return this.movimientos().some((m) => m.vehiculo_id !== unico);
  });

  /** ¿Alguna fila a la vista tiene concepto? Si ninguna, la columna solo diría «—» en cada fila. */
  readonly hayConcepto = computed(() => this.movimientos().some((m) => this.tieneConcepto(m)));

  /** Las columnas de la lista: todas, menos «Vehículo» y «Concepto» cuando no aportan. */
  readonly columnasMovimientos = computed(() =>
    COLUMNAS_MOVIMIENTOS.filter(
      (columna) =>
        (columna !== 'vehiculo' || this.mostrarVehiculo()) &&
        (columna !== 'concepto' || this.hayConcepto()),
    ),
  );

  /**
   * Las deudas que se pintan: todas menos las que están en cero en TODO (lo prestado, los gastos,
   * lo pagado y el saldo). Esas no suman nada a ninguna columna, así que el pie no cambia. Una deuda
   * saldada (saldo en cero pero con plata que fue y volvió) sí se ve: sus cifras están en el pie.
   */
  readonly filasDeudas = computed(() =>
    (this.caja()?.estado.deudas ?? []).filter(
      (d) =>
        // Las que le deben a la turbo van en su propia tabla
        centavos(aNumero(d.saldo)) >= 0 &&
        [d.prestado, d.gastos_pagados, d.pago_viajes ?? 0, d.pagado, d.le_presto ?? 0, d.devolvio ?? 0, d.saldo].some(
          (valor) => !this.esCero(valor),
        ),
    ),
  );

  /** Totales por columna de la tabla de deudas, sumados exacto en centavos (lo mismo con o sin las filas en cero). */
  readonly totales = computed(() => {
    const filas = this.filasDeudas();
    return {
      prestado: sumarMontos(filas.map((d) => d.prestado)),
      gastos: sumarMontos(filas.map((d) => d.gastos_pagados)),
      pagoViajes: sumarMontos(filas.map((d) => d.pago_viajes ?? 0)),
      pagado: sumarMontos(filas.map((d) => d.pagado)),
      descontado: sumarMontos(filas.map((d) => prestadoSinDevolver(d))),
    };
  });

  /** Quienes le deben a la turbo (saldo negativo), y lo que le deben en total. */
  readonly filasLeDeben = computed(() => deudasALaTurbo(this.caja()?.estado));
  readonly leDeben = computed(() => leDebenDe(this.caja()?.estado));
  readonly totalesLeDeben = computed(() => {
    const filas = this.filasLeDeben();
    return {
      lePresto: sumarMontos(filas.map((d) => d.le_presto ?? 0)),
      devolvio: sumarMontos(filas.map((d) => d.devolvio ?? 0)),
      seLeDebia: sumarMontos(filas.map((d) => seLeDebia(d))),
    };
  });
  /** ¿Las filas suman exacto «Le deben a la turbo» del servidor? */
  readonly leDebenCuadra = computed(
    () => centavos(-sumarMontos(this.filasLeDeben().map((d) => d.saldo))) === centavos(this.leDeben()),
  );
  /**
   * En el celular las cifras van de a dos: «Si cobra y paga todo» va a lo ancho cuando quedaría sola
   * en su renglón (un número par de tarjetas de un solo ancho antes de ella).
   */
  readonly finalAncha = computed(() => {
    const antes = 3 + (this.porViajeEnUnEnlace() !== null ? 1 : 0) + (this.leDeben() !== 0 ? 1 : 0);
    return antes % 2 === 0;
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
  /**
   * Los renglones que se pintan: solo los que movieron plata. Esconder un $0 no cambia la suma, y
   * «cuadra» (arriba) se sigue calculando con todos.
   */
  readonly filasEntradas = computed(() => this.entradas().filas.filter((fila) => !this.esCero(fila.valor)));
  readonly filasSalidas = computed(() => this.salidas().filas.filter((fila) => !this.esCero(fila.valor)));
  /** ¿Hubo ajustes para cuadrar con el banco en el período? (La nota del flujo lo explica.) */
  readonly hayAjustes = computed(() => {
    const c = this.caja();
    return c !== null && (ajustesDe(c.entradas) !== 0 || ajustesDe(c.salidas) !== 0);
  });

  /**
   * Quién puso la plata de los gastos (caja-calculos.ts): total = caja + conductores + quesera + fiado
   * + pagado con viáticos. Un servidor de antes de lo fiado o de los viáticos no los manda: valen 0 y la
   * cuenta sigue cuadrando.
   */
  readonly desglosePagadores = computed(() => {
    const egresos = this.caja()?.egresos_por_pagador;
    return egresos ? desgloseDePagadores(egresos) : { filas: [], total: 0, cuadra: true };
  });
  /** Solo los que pusieron algo: esconder un $0 no cambia la suma (el cuadre se hace con todos). */
  readonly pagadores = computed<FilaDelFlujo[]>(() =>
    this.desglosePagadores().filas.filter((fila) => !this.esCero(fila.valor)),
  );
  /** ¿Hubo gastos pagados con viáticos en el período? Entonces se aclara de dónde salió esa plata. */
  readonly pagadoConViaticos = computed(() => !this.esCero(this.caja()?.egresos_por_pagador.viaticos ?? 0));

  /** ¿«Cómo se movió la caja» tiene renglones de viáticos? Su nota plegada lo explica. */
  readonly hayViaticosEnElFlujo = computed(() => {
    const c = this.caja();
    return (
      c !== null &&
      (centavos(viaticosEntregadosDe(c.salidas)) !== 0 || centavos(viaticosDevueltosDe(c.entradas)) !== 0)
    );
  });

  // ------------------------------------------------- viáticos sin gastar y la cuenta de la cuarta cifra
  /** Los viáticos que los conductores tienen sin gastar al corte (0 con un servidor de antes). */
  readonly viaticosSinGastar = computed(() => viaticosEnPoderDe(this.caja()?.estado));
  /** Quién los tiene y de qué viaje. */
  readonly viaticosPorViaje = computed(() => viaticosSinGastarPorViaje(this.caja()?.estado));
  readonly viaticosCuadran = computed(() => viaticosSinGastarCuadra(this.caja()?.estado));
  /**
   * Con un solo viaje (y que dé la cifra) toda la tarjeta es el enlace a sus viáticos; con varios, o si
   * no cuadra, se listan uno por uno.
   */
  readonly porViajeEnUnEnlace = computed<ViaticosSinGastar | null>(() => {
    const filas = this.viaticosPorViaje();
    return filas.length === 1 && this.viaticosCuadran() ? filas[0] : null;
  });
  /** «Caja + por cobrar (+ viáticos sin gastar) − lo que debe»: la cuenta que hace el servidor. */
  readonly subtituloPosicion = computed(() => subtituloPosicion(this.caja()?.estado));
  readonly posicionCuadra = computed(() => {
    const c = this.caja();
    return c === null || posicionCuadra(c.estado);
  });
  /** ¿Alguna fila de «Lo que debe la turbo» es la de los viáticos de un viaje? */
  readonly hayDeudaDeViaticos = computed(() => this.filasDeudas().some((d) => esDeudaDeViaticos(d)));
  /**
   * ¿No hubo gastos en el período? Entonces la tarjeta es una sola línea. Se mira también el total
   * del servidor: si no fuera cero, se pinta la tabla con su total aunque no quede ningún renglón.
   */
  readonly sinGastos = computed(() => {
    const egresos = this.caja()?.egresos_por_pagador;
    return !!egresos && this.pagadores().length === 0 && this.esCero(egresos.total);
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
    this.vehiculoId.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((id) => this.vehiculoElegido.set(id));
    const filtrosDeLista: AbstractControl[] = [this.tipo, this.contraparte];
    for (const control of filtrosDeLista) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargarMovimientos());
    }
    this.buscar.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.recargarMovimientos());

    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => {
        this.vehiculos.set(pagina.items);
        this.vehiculosListos.set(true);
      },
      () => {
        this.vehiculos.set([]);
        this.vehiculosListos.set(true);
      },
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
    // Restaurar los filtros guardados no avisa (emitEvent: false): el vehículo se copia a mano.
    this.vehiculoElegido.set(this.vehiculoId.value);
    this.recargar();
  }

  /** Cambió el vehículo o las fechas: cifras, gráficas y lista de movimientos de nuevo. */
  recargar(): void {
    this.pagina.set(1);
    void this.cargar();
    void this.cargarMovimientos();
  }

  /**
   * «Todo el historial»: del mes del primer registro hasta hoy. La fecha inicial se le pregunta al
   * servidor (la serie por meses de los últimos años) en vez de poner una muy vieja, que dejaría las
   * gráficas con años de meses vacíos. Se busca en todos los vehículos: así, si después se cambia el
   * vehículo, las fechas siguen abarcando todo.
   */
  async verTodoElHistorial(): Promise<void> {
    if (this.buscandoHistorial()) return;
    const turno = this.turnoCaja;
    const hoy = hoyDate();
    const desdeMuyAtras = new Date(hoy.getFullYear() - ANIOS_DE_HISTORIAL, 0, 1);
    this.buscandoHistorial.set(true);
    try {
      const datos = await firstValueFrom(
        this.servicio.caja(dateToIso(desdeMuyAtras)!, dateToIso(hoy)!, null),
      );
      // Mientras tanto se cambiaron las fechas o el vehículo: manda lo último que se eligió.
      if (turno !== this.turnoCaja) return;
      const primero = datos.serie.find(tramoConRegistros);
      if (!primero) {
        this.snackbar.open('Todavía no hay nada anotado hasta hoy.', 'OK', { duration: 4000 });
        return;
      }
      // «Hasta» primero, para no pasar por un rango al revés.
      this.hasta.setValue(hoy);
      this.desde.setValue(isoToDate(primero.periodo));
    } catch (err) {
      if (turno !== this.turnoCaja) return;
      this.snackbar.open(
        detalleDeError(err, 'No se pudo traer todo el historial. Revise la conexión e intente de nuevo.'),
        'OK',
        { duration: 6000 },
      );
    } finally {
      this.buscandoHistorial.set(false);
    }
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
    // La de los viáticos de un viaje no se paga con un pago suelto: el servidor lo rechaza (su fila
    // lleva a «Viáticos del viaje»).
    if (fila && esDeudaDeViaticos(fila)) return;
    this.abrirMovimiento({
      tipo: 'pago',
      vehiculoId: this.vehiculoId.value,
      contraparte: fila ? (fila.contraparte as ContraparteTurbo) : undefined,
      contraparteNombre: fila?.nombre ?? null,
      // El diálogo lo recorta a lo que de verdad se debe hoy (también a un proveedor de lo fiado).
      valor: fila ? aNumero(fila.saldo) : null,
    });
  }

  /** Lo que se registra desde el menú «Más»: préstamos de la turbo, devoluciones, aportes y retiros. */
  otroMovimiento(tipo: 'aporte' | 'retiro' | 'prestamo_dado' | 'devolucion'): void {
    this.abrirMovimiento({ tipo, vehiculoId: this.vehiculoId.value });
  }

  /** «Devolvió» de una fila de «Lo que le deben a la turbo»: arranca con quién y con todo lo que debe. */
  registrarDevolucion(fila: DeudaTurbo): void {
    this.abrirMovimiento({
      tipo: 'devolucion',
      vehiculoId: this.vehiculoId.value,
      contraparte: fila.contraparte as ContraparteTurbo,
      contraparteNombre: fila.nombre ?? null,
      valor: -aNumero(fila.saldo),
    });
  }

  /**
   * «Cuadrar con el banco» (menú «Más»): anota la diferencia entre lo que dice Lactis y lo que hay de
   * verdad en el banco como un ajuste que solo mueve la caja. Arranca con el vehículo del filtro (si hay).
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
          'Cuadre anotado',
          `Cuadre anotado: la caja${placa} quedó en ${pesosExactos(cuadre.caja_despues)} ` +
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
   * `rotulo` encabeza el aviso («Movimiento registrado», «Cuadre anotado») y `aviso` es el texto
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
   * pregunta que se hace el servidor: el tipo y la contraparte, iguales («Cuadres con el banco» trae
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
      ? { titulo: 'Eliminar cuadre con el banco', mensaje: mensajeAlEliminarAjuste(fila), accion: 'Eliminar' }
      : {
          titulo: 'Eliminar movimiento',
          mensaje:
            `Se borrará el ${this.etiquetaTipo(fila.tipo).toLowerCase()} de ` +
            `${pesosExactos(fila.valor)} del ${comoFecha(fila.fecha)}. Con quién: ${quien}. ` +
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

  /**
   * ¿Es cero al centavo? Es la misma vara con la que caja-calculos.ts decide si el renglón de los
   * ajustes aparece y si un desglose cuadra: lo que se esconde por cero nunca mueve una suma.
   */
  /** El valor con el signo cambiado, sin «-$ 0» cuando es cero. */
  menos(valor: number): number {
    return valor === 0 ? 0 : -valor;
  }

  esCero(valor: Monto): boolean {
    return centavos(aNumero(valor)) === 0;
  }

  /** 'yyyy-MM-dd' → 'dd/MM/yyyy' sin pasar por Date (no se corre un día por la zona). */
  fechaCorta(iso: string): string {
    return comoFecha(iso);
  }

  tramo(granularidad: GranularidadCaja): string {
    return TRAMO[granularidad];
  }

  /** «La quesera», «Yojan», «Bomba Texaco (fiado)» o «Yojan · viáticos del viaje Nº 8». */
  nombreDeuda(fila: DeudaTurbo): string {
    return nombreDeLaDeuda(fila);
  }

  /** La ruta a «Viáticos del viaje» si la fila es la de los viáticos de un viaje; null en las demás. */
  rutaViaticos(fila: DeudaTurbo): string | null {
    return esDeudaDeViaticos(fila) && fila.viaje_id ? rutaDeViaticos(fila.viaje_id) : null;
  }

  /** Quién tiene los viáticos sin gastar de un viaje, dicho como lo anotado (no como un hecho). */
  quienTiene(fila: ViaticosSinGastar): string {
    return textoQuienTieneViaticos(fila);
  }

  rotulo(fila: DeudaTurbo) {
    return rotuloDelSaldo(fila.saldo);
  }

  /** Solo se ofrece «Pagar» donde la turbo de verdad debe algo: el servidor rechaza lo demás. */
  puedePagarse(fila: DeudaTurbo): boolean {
    return centavos(aNumero(fila.saldo)) > 0;
  }

  llave(fila: DeudaTurbo): string {
    return llaveDeDeuda(fila.contraparte, fila.nombre, fila.viaje_id);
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

  /**
   * El método en palabras («Efectivo», «Transferencia», «Otro»). Un cuadre con el banco no es un pago
   * hecho de ninguna forma: solo mueve la caja, así que dice «—».
   */
  textoMetodo(fila: MovimientoTurbo): string {
    if (esAjusteDeCaja(fila.tipo)) return '—';
    const etiquetas: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', otro: 'Otro' };
    return etiquetas[fila.metodo] ?? fila.metodo;
  }

  /** ¿El movimiento tiene un concepto escrito? (Solo espacios cuenta como vacío: se vería en blanco.) */
  tieneConcepto(fila: MovimientoTurbo): boolean {
    return !!fila.concepto?.trim();
  }
}
