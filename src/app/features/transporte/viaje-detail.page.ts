import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import {
  AdelantoConductor,
  Monto,
  MovimientoTurbo,
  VehiculoGasto,
  ViajeDetalle,
  ViajeServicio,
  ViaticoMovimiento,
  ViaticosDelViaje,
} from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoChip } from '../../shared/estado-chip';
import { CantidadPipe, MoneyPipe, pesosExactos } from '../../shared/pipes';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { AbonoFleteFormDialog } from './abono-flete-form.dialog';
import { AdelantoConductorData, AdelantoConductorDialog } from './adelanto-conductor.dialog';
import { motivoViajeConAdelantos, pagoDelConductor, textoPagoEnPartes } from './adelantos-conductor';
import { AbonosFleteListDialog } from './abonos-flete-list.dialog';
import { aNumero, choferQuePusoMas, deudaCon, etiquetaPagador, explicacionPagador, hayPagoAjeno } from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { MarcaTelegram, textoGastosPorTelegram } from './marca-telegram';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { ProductosFlete } from './productos-flete';
import { ETIQUETAS_CATEGORIA_GASTO, TransporteGastosService } from './transporte-gastos.service';
import { VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import {
  GrupoSentido,
  Sentido,
  cts,
  cuadresDelViaje,
  cuentaEnCobrado,
  entradaViaticos,
  gastosDeViaticos,
  gastosNormales,
  grupoDeSentido,
  pesosCts,
  porCobrarDe,
  rutaDe,
  sentidoDe,
  sumaGastosCts,
  viaticosDelViaje,
} from './viaje-cuentas';
import { ViajeFinalizarDialog } from './viaje-finalizar.dialog';
import { ViajeFormDialog } from './viaje-form.dialog';
import { ViajeServicioFormDialog } from './viaje-servicio-form.dialog';
import { ETIQUETAS_ESTADO_VIAJE, ViajesService } from './viajes.service';
import { ViaticosMovimientoData, ViaticosMovimientoDialog } from './viaticos-movimiento.dialog';
import { ViaticosService } from './viaticos.service';

/** Qué sección se ve en el celular (en el PC se ven todas). */
type Vista = Sentido | 'gastos' | 'plata';
const VISTAS: readonly string[] = ['ida', 'regreso', 'gastos', 'plata'];

/** Qué se le ofrece a un flete: la MISMA pregunta que se hace el servidor antes de aceptarlo. */
interface AccionesFlete {
  abonar: boolean;
  verAbonos: boolean;
  editar: boolean;
  eliminar: boolean;
  anular: boolean;
  /** Tiene abonos: el servidor no deja eliminarlo ni anularlo. */
  conAbonos: boolean;
  /** Hay algo que poner en el menú ⋮. */
  menu: boolean;
}

/** Un renglón de las cuentas de «Plata del viaje». */
interface RenglonPlata {
  rotulo: string;
  /** Vacío en el renglón con que arranca la cuenta; «+» o «−» en los demás. */
  signo: '' | '+' | '−';
  valor: Monto;
  /** Lo que puso el chofer: debajo va «Reintegrar al conductor». */
  chofer?: boolean;
  /** Lo pagado con viáticos: debajo va de dónde salió esa plata. */
  viaticos?: boolean;
}

/** ¿Trae dato? (null o undefined = no). */
function hayValor(valor: unknown): boolean {
  return valor !== null && valor !== undefined;
}

/** ¿Trae texto? Uno de puros espacios se ve igual de vacío. */
function hayTexto(valor: string | null | undefined): boolean {
  return !!valor?.trim();
}

/**
 * Detalle del viaje: la pantalla de trabajo del módulo. Aquí se cargan los fletes (ida y regreso)
 * y los gastos, se cobra la cartera y se cierra el viaje. Es el reporte de rentabilidad por
 * viaje: los totales los calcula el backend; la pantalla solo los reparte por sentido y comprueba
 * al centavo que el reparto da la cifra del servidor (ver viaje-cuentas.ts). Si no cuadra, lo dice.
 *
 * En el PC se ve todo a la vez; en el celular (≤ 700 px) un selector elige qué sección se ve. Las
 * cuatro secciones están siempre en el DOM: la que no está elegida lleva `.fuera-de-vista`, que
 * solo oculta en el celular.
 *
 * A la vista va lo que responde «¿cómo va este viaje?»: cada cifra grande sola (su cuenta está
 * abajo, en los fletes y en el pie de gastos), sin renglones en $ 0 ni columnas que no dicen nada
 * en ningún gasto. Lo que vale para cualquier viaje va plegado en «¿Qué es esto?». Un solo botón
 * relleno por pantalla: «Finalizar viaje» en el PC y el botón flotante en el celular; los
 * «Agregar…» van con borde y lo poco usado (anular) en el menú «Más».
 */
@Component({
  selector: 'app-viaje-detail',
  imports: [
    DatePipe, NgTemplateOutlet, RouterLink,
    MatCardModule, MatTableModule, MatButtonModule, MatIconModule, MatMenuModule,
    MatProgressBarModule, MatTooltipModule,
    EstadoChip, MoneyPipe, CantidadPipe, HasPermissionDirective, ProductosFlete, MarcaTelegram,
  ],
  templateUrl: './viaje-detail.page.html',
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, `
    /* — datos del viaje: una franja sin caja; son datos del viaje, no una cifra más — */
    .datos-viaje { margin: 0 0 16px; }
    /* Cada dato con su ancho natural: en columnas iguales «16/11/2026 → 02/12/2026» no cabía y la
       fecha se partía en dos renglones mientras «Estado» sobraba. */
    .info-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 40px;

      div { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
      .etq, .dato-sub { font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }
    }
    /* En el celular los datos van en dos columnas parejas. */
    @media (max-width: 700px) {
      .datos-viaje { margin-bottom: 14px; }
      .info-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
      .info-grid .dato-ancho { grid-column: 1 / -1; }
    }
    /* — entrada a «Viáticos del viaje»: una fila con borde, a la vista en todas las secciones (también
       en el celular, encima de las cifras). Botón con borde: el relleno es de «Finalizar viaje». — */
    .viaticos-entrada {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 16px;
      margin: 0 0 16px;
      padding: 12px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface);
    }
    .ve-texto { flex: 1 1 320px; min-width: 0; }
    .ve-texto p { margin: 0; line-height: 1.4; }
    .ve-titulo { font-weight: 600; font-size: 0.92rem; }
    .ve-linea { font-size: 0.88rem; color: var(--mat-sys-on-surface-variant); }
    .viaticos-entrada a, .viaticos-entrada button { flex: none; }
    @media (max-width: 700px) {
      .viaticos-entrada { padding: 12px 14px; margin-bottom: 14px; }
      .viaticos-entrada a, .viaticos-entrada button { flex: 1 1 100%; min-height: 44px; }
    }
    /* — «Pago al conductor»: la misma fila con borde, con los adelantos en renglones cortos. — */
    .pago-entrada > span { flex: none; }
    .adelantos-lista { list-style: none; margin: 6px 0 0; padding: 0; }
    .adelantos-lista li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      font-size: 0.88rem;
      border-top: 1px solid var(--mat-sys-outline-variant);
      padding: 2px 0;
    }
    .adelantos-lista li:first-child { border-top: none; }
    .ad-fecha { color: var(--mat-sys-on-surface-variant); font-variant-numeric: tabular-nums; }
    .ad-valor { font-weight: 600; font-variant-numeric: tabular-nums; }
    .ad-nota { color: var(--mat-sys-on-surface-variant); flex: 1 1 auto; min-width: 0; }
    .viaticos-entrada .adelantos-lista button.ad-borrar { flex: none; min-height: 0; margin-left: auto; }
    @media (max-width: 700px) {
      .pago-entrada > span { flex: 1 1 100%; }
      .pago-entrada > span button { width: 100%; }
      .viaticos-entrada .adelantos-lista button.ad-borrar { width: 44px; height: 44px; }
    }
    /* Cuántos de los pagados con viáticos llegaron por Telegram (los anota el bot), en el mismo renglón. */
    .marca-telegram-pie {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      margin-left: 4px;
      font-size: 0.8rem;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
      vertical-align: middle;
    }
    .marca-telegram-pie mat-icon { width: 14px; height: 14px; font-size: 14px; }
    /* El enlace del renglón «Pagado con viáticos» del pie de gastos. */
    .enlace-viaticos { margin-left: 8px; color: var(--mat-sys-primary); font-weight: 500; white-space: nowrap; }
    @media (max-width: 700px), (pointer: coarse) {
      /* Con el dedo: un blanco de 44 px, no solo la palabra. */
      .enlace-viaticos { display: inline-flex; align-items: center; min-height: 44px; padding: 0 8px; margin-left: 0; }
    }
    .observaciones {
      margin: 10px 0 0;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
      white-space: pre-line;
    }
    /* Las secciones se separan con espacio y un título, no con más cajas. */
    .seccion-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 24px 0 8px;

      h2 { margin: 0; font-size: 1.1rem; font-weight: 500; }
    }
    .tabla-seccion { margin-bottom: 8px; }
    .cliente-directorio {
      display: inline-flex;
      align-items: center;
      gap: 4px;

      mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--mat-sys-on-surface-variant); }
    }
    .mat-mdc-footer-cell { font-weight: 600; }

    // El atributo [hidden] lo esconde el navegador con display:none, pero
    // cualquier regla de Material sobre la fila gana por especificidad. Se
    // reafirma aquí para que ocultar el pie sin filas funcione siempre.
    tr[hidden] { display: none; }

    /* — utilidades por pantalla (con :host para ganarle al display de los botones de Material) — */
    @media (min-width: 701px) { :host .solo-celular { display: none; } }
    @media (max-width: 700px) {
      :host .solo-escritorio, :host .fuera-de-vista { display: none; }
      /* La regla del celular de ESTILOS_CIFRAS (.total-card .sub = 0,4,0 con los atributos) recorta
         los subtítulos a 2 renglones. Un aviso «No cuadra» se lee entero (con la cifra y el
         «Recargue la página»): (0,6,0) le gana a su (0,4,0). */
      :host .total-card .sub.aviso-cuadre { display: block; -webkit-line-clamp: unset; overflow: visible; }
    }
    .solo-lectores {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* — avisos — */
    .aviso-estado {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin: 0 0 16px;
      padding: 10px 14px;
      border-radius: 12px;
      border-left: 4px solid var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
      font-size: 0.88rem;
      line-height: 1.4;
    }
    .aviso-estado.anulado { border-left-color: var(--mat-sys-error); }
    .aviso-estado p { margin: 0; }
    .aviso-estado mat-icon { flex: none; color: var(--mat-sys-on-surface-variant); }
    .aviso-cuadre { margin: 8px 0 0; color: var(--mat-sys-error); font-size: 0.82rem; font-weight: 500; }
    .total-card .sub.aviso-cuadre { color: var(--mat-sys-error); }

    /* — cifras: 4 columnas sin hueco; DENTRO de su media query para no pisar las 2 columnas del celular — */
    @media (min-width: 1100px) { :host .kpi-grid.cifras-viaje { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
    @media (min-width: 701px) and (max-width: 1099px) { :host .kpi-grid.cifras-viaje { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

    /* — selector de vista (celular). Botones nativos: no hay piezas internas de Material que pelear — */
    .selector-vista {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 4px;
      padding: 4px;
      margin: 0 0 14px;
      border-radius: 14px;
      background: var(--mat-sys-surface-container);
    }
    /* Medido con Roboto: a 360 px cada botón mide 79 px y «Regreso 15» (elegido, en negrita) pide
       78,6 px con este relleno y esta pastilla (border-box: 18 px con una cifra, 20,9 con dos). Con
       4 px de relleno y la pastilla de 28 px (min-width sin border-box + 5 px a cada lado) se cortaba
       en «Regre…» hasta los 390 px, aun con una sola cifra. */
    .opcion-vista {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
      min-width: 0;
      min-height: 44px;
      padding: 4px 2px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      font: inherit;
      font-size: 0.85rem;
      font-weight: 500;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
    }
    .opcion-vista[aria-pressed='true'] {
      background: var(--mat-sys-surface);
      color: var(--mat-sys-primary);
      font-weight: 600;
      box-shadow: var(--mat-sys-level1);
    }
    .opcion-vista:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 1px; }
    .op-nombre { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .op-cuenta {
      flex: none;
      box-sizing: border-box;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
      border-radius: 9px;
      font-size: 0.7rem;
      font-weight: 700;
      line-height: 18px;
      text-align: center;
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
    .op-punto {
      position: absolute;
      top: 6px;
      right: 6px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--mat-sys-error);
    }

    /* — fletes — */
    .seccion-sentido { margin-bottom: 16px; }
    /* Ida y regreso se distinguen por su nombre y su ruta, no por un color. Con el fondo de la
       tabla en toda la tarjeta, el encabezado del tramo no se lee como otra caja encima de ella
       (en el celular las fichas dejan la tarjeta transparente). */
    .tarjeta-sentido { background: var(--mat-sys-surface); }
    .cabeza-sentido {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      min-height: 40px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);

      h3 { flex: 1 1 240px; min-width: 0; margin: 0; font-size: 1rem; font-weight: 600; }
      .ruta { margin-left: 4px; font-weight: 400; color: var(--mat-sys-on-surface-variant); }
    }
    .carga-desc, .carga-cuenta, .carga-obs { display: block; }
    .carga-cuenta { font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); font-variant-numeric: tabular-nums; }
    .carga-obs { font-size: 0.78rem; font-style: italic; color: var(--mat-sys-on-surface-variant); }
    .cifra-fila { display: inline-flex; flex-direction: column; align-items: flex-end; }
    .nota-fila { font-size: 0.72rem; font-weight: 400; color: var(--mat-sys-on-surface-variant); }
    .table-card tr.mat-mdc-row.fila-anulada td.mat-mdc-cell { color: var(--mat-sys-on-surface-variant); }
    .pie-nota { font-size: 0.8rem; color: var(--mat-sys-on-surface-variant); }
    td.mat-mdc-footer-cell.pie-nota { font-weight: 400; }
    /* Un tramo o la lista de gastos sin nada: una línea (y, en el PC, el botón para agregar). */
    .vacio-seccion {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      padding: 18px 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .vacio-seccion p { flex: 1 1 260px; margin: 0; }
    /* Un tramo sin fletes es un título y una línea: sin la raya que separa el título de la tabla. */
    @media (min-width: 701px) {
      :host .tarjeta-sentido.sin-fletes .cabeza-sentido { border-bottom: 0; }
      :host .tarjeta-sentido.sin-fletes .vacio-seccion { padding-top: 0; }
    }
    .motivo-menu {
      max-width: 280px;
      margin: 4px 16px 10px;
      font-size: 0.78rem;
      line-height: 1.35;
      color: var(--mat-sys-on-surface-variant);
    }

    /* Columnas de la derecha con ancho fijo: la columna Valor de la ida queda encima de la del regreso.
       Solo fuera del celular: en las fichas un «width» rompería la rejilla.
       Medido: «Abonar» + ⋮ ocupan ~182 px con el relleno de la celda; con menos, la tabla que tiene
       «Abonar» ensancha esa columna y la que no lo tiene no, y las cifras se corren. Y con el cliente
       al 20 % no le quedaba sitio a «Qué lleva» con 976 px de tarjeta (PC de 1.280 px con el menú
       fijo): la tabla se apretaba y encogía las columnas de cifras.
       Cada ancho deja sitio a su contenido más ancho, o la tabla que lo trae ensancha esa columna y
       la otra no. Medido con Roboto: Estado = 112 − 32 de relleno = 80 px para el chip «Pendiente»
       (76,4 px); cifras = 132 − 24 = 108 px para «$ 12.345.678,90» (104 px en la fila y 107,3 en el
       pie, que va en negrita). */
    /* Revisado con el viaje real en un PC de 1.280 px: con 132/112/196 px a la derecha, «Qué lleva»
       quedaba en ~125 px y cada producto se partía en 4 a 6 renglones mientras Estado y Acciones
       sobraban. Ahora: cifras 120 px (104 de texto: «$ 12.345.678,90»), Estado 104 px (chip de
       76 px), y Acciones 140 px con «Abonar» sin icono en el PC (el celular lo conserva). Así «Qué
       lleva» sube a ~225 px a 1.280 y ~365 px a 1.440, y las columnas siguen alineadas entre la ida
       y el regreso porque todo lo de la derecha es fijo. */
    @media (min-width: 701px) {
      :host .fletes th.c-cliente, :host .fletes td.c-cliente { width: 15%; }
      :host .fletes th.c-num, :host .fletes td.c-num { width: 120px; padding-left: 4px; padding-right: 12px; }
      :host .fletes th.c-estado, :host .fletes td.c-estado { width: 104px; padding-right: 8px; }
      :host .fletes th.col-acciones, :host .fletes td.col-acciones { width: 140px; padding-left: 4px; padding-right: 8px; text-align: right; white-space: nowrap; }
      /* Las filas con varios productos no quedan pegadas a las líneas de la tabla. */
      :host .fletes td.mat-mdc-cell { padding-top: 10px; padding-bottom: 10px; }
      :host .fletes td.col-acciones button { vertical-align: middle; }
      :host .fletes .btn-abonar { min-width: 0; padding: 0 12px; }
      :host .fletes .btn-abonar mat-icon { display: none; }
      /* El pie de gastos («+ $ 200.000», «= $ 556.000») no se parte en dos renglones. */
      :host .gastos td.mat-mdc-footer-cell.num { white-space: nowrap; }
    }

    /* — gastos — */
    /* Mismo fondo que la tabla: la línea «Sin gastos registrados» no queda en otra caja. El pie es
       un poco más bajo que una fila de gasto: son tres renglones de cuenta, no tres gastos más. */
    .gastos { background: var(--mat-sys-surface); --mat-table-footer-container-height: 44px; }
    /* «Quién puso la plata» no es un estado: texto pequeño atenuado, sin fondo de color (los chips de color quedan
       para los estados), igual que en las listas de gastos del vehículo. */
    .pago, .pago-caja { font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
    /* En el pie, lo que se suma va en letra normal y el total en negrita, con su raya encima:
       así se lee como una cuenta (parte + parte = total) y no como tres totales. */
    :host .gastos tr.pie-linea td.mat-mdc-footer-cell { font-weight: 400; }
    :host .gastos tr.pie-linea.pie-total td.mat-mdc-footer-cell { font-weight: 600; }
    @media (min-width: 701px) {
      :host .gastos tr.pie-total td.mat-mdc-footer-cell { border-top: 1px solid var(--mat-sys-outline-variant); }
    }

    /* — plata del viaje — */
    /* El enlace de la explicación con el color del tema (sin esto salía el azul del navegador,
       que en el tema oscuro casi no se lee). */
    .seccion-plata details.explicacion a { color: var(--mat-sys-primary); }
    .plata-card {
      margin: 8px 0 16px;
      padding: 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      box-shadow: none;
    }
    .plata-cuentas { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 48px; align-items: start; }
    .cuenta h3 { margin: 0 0 6px; font-size: 0.92rem; font-weight: 600; }
    /* Toda una cuenta en $ 0: una línea en vez de renglones en cero. */
    .cuenta-vacia { margin: 6px 0 0; font-size: 0.9rem; color: var(--mat-sys-on-surface-variant); }
    table.plata { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    table.plata th { padding: 6px 8px 6px 0; font-weight: 400; text-align: left; }
    table.plata td.signo { width: 1.5ch; padding: 6px; text-align: center; color: var(--mat-sys-on-surface-variant); }
    table.plata td.cifra { padding: 6px 0; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    table.plata tr:not(.total):not(.fila-accion) > * { border-bottom: 1px dotted var(--mat-sys-outline-variant); }
    table.plata tr.total > * { font-weight: 600; border-top: 1px solid var(--mat-sys-outline); }
    table.plata tr.fila-accion td { padding: 4px 0 8px; }
    .deuda-chofer { display: block; margin-top: 4px; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }
    .nota-viaticos { margin: 0 0 6px; }
    .accion-viaticos { margin-top: 2px; }
    .plata-notas {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 14px 0 0;
      padding: 0 0 0 18px;
      font-size: 0.82rem;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 900px) { .plata-cuentas { grid-template-columns: minmax(0, 1fr); } }

    /* — celular: :host + clases repetidas para ganarle a las fichas del parcial (0,4,1)–(0,5,1) — */
    @media (max-width: 700px) {
      :host .cabeza-sentido { min-height: 0; padding: 0 2px 10px; border-bottom: 0; }
      :host .fletes tr.mat-mdc-row.fila-anulada { border-style: dashed; opacity: 0.8; }
      :host .fletes td.mat-mdc-cell.col-acciones { gap: 8px; }
      :host .fletes td.mat-mdc-footer-cell.pie-titulo { flex-basis: 100%; font-size: 1rem; }
      :host .fletes td.mat-mdc-footer-cell.pie-nota { flex-basis: 100%; font-size: 0.8rem; font-weight: 400; }
      :host .fletes td.mat-mdc-footer-cell.pie-vacia { display: none; }
      :host .vacio-seccion { padding: 8px 2px 16px; }
      :host .gastos tr.mat-mdc-footer-row.pie-linea { margin-bottom: 4px; border-radius: 12px; }
      /* «Pagado con viáticos (3 gastos) Ver»: el rótulo corre como texto (el enlace va detrás, no en
         otra columna) y la cifra no se parte en dos renglones. */
      :host .gastos tr.mat-mdc-footer-row.pie-linea.pie-viaticos td.mat-mdc-footer-cell.pie-viat-etq { display: block; flex: 1 1 auto; }
      :host .gastos tr.mat-mdc-footer-row.pie-linea.pie-viaticos td.mat-mdc-footer-cell.num { flex: none; white-space: nowrap; }
      .plata-card { padding: 14px; }
      .plata-cuentas { gap: 18px; }
    }
  `, `
    /* ================================================================ rework (dic 2026)
       En su propia entrada de estilos (va después y gana en los empates con las reglas de arriba).
       Todo lo del viaje con el mismo lenguaje: tarjetas de 16 px de radio con borde fino, el título
       DENTRO de cada tarjeta y las cifras con números tabulares. El color solo dice algo: utilidad en
       verde (en rojo si es pérdida) y lo que falta por cobrar en ámbar, los mismos tonos de los chips. */
    .volver-viajes { margin: -6px 0 6px -8px; color: var(--mat-sys-on-surface-variant); }
    .titulo-carga { margin: 0 0 16px; font-size: 1.45rem; font-weight: 500; }

    /* — tarjeta del viaje — */
    :host .datos-viaje.hero-viaje {
      margin: 0 0 16px;
      padding: 18px 20px 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .hero-cabeza {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px 16px;
      margin-bottom: 16px;
    }
    /* La barrita del color del módulo, como en el encabezado de las demás pantallas. */
    .hero-titulos { min-width: 0; padding-left: 12px; border-left: 4px solid var(--seccion-viva, transparent); }
    .hero-eyebrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 0.85rem; color: var(--mat-sys-on-surface-variant); }
    .hero-numero { font-weight: 500; }
    .hero-ruta { margin: 4px 0 0; font-size: 1.6rem; font-weight: 500; line-height: 1.2; overflow-wrap: anywhere; }
    .hero-acciones { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    @media (min-width: 701px) {
      /* Los datos en un renglón, separados por una raya fina. */
      :host .hero-viaje .info-grid { gap: 10px 0; }
      :host .hero-viaje .info-grid > div { padding: 0 20px; border-left: 1px solid var(--mat-sys-outline-variant); }
      :host .hero-viaje .info-grid > div:first-child { padding-left: 0; border-left: 0; }
    }

    /* — las cuatro cifras: una franja al pie de la tarjeta, sin cajas — */
    :host .hero-viaje .kpi-grid.cifras-viaje {
      gap: 0;
      margin: 18px -20px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    :host .hero-viaje .total-card {
      height: auto;
      padding: 14px 20px 16px;
      border: 0;
      border-radius: 0;
      background: transparent;
    }
    :host .hero-viaje .total-card .valor { font-size: 1.45rem; }
    @media (min-width: 1100px) {
      :host .hero-viaje .total-card + .total-card { border-left: 1px solid var(--mat-sys-outline-variant); }
    }
    @media (min-width: 701px) and (max-width: 1099px) {
      :host .hero-viaje .total-card:nth-child(even) { border-left: 1px solid var(--mat-sys-outline-variant); }
      :host .hero-viaje .total-card:nth-child(n + 3) { border-top: 1px solid var(--mat-sys-outline-variant); }
    }
    .valor.positiva { color: #2e7d32; }
    .valor.pendiente { color: #b26a00; }
    :host-context(html.dark) .valor.positiva { color: #81c784; }
    :host-context(html.dark) .valor.pendiente { color: #ffb74d; }

    /* — viáticos: la barra de lo gastado — */
    :host .viaticos-entrada { border-radius: 16px; padding: 14px 20px; }
    .ve-barra {
      max-width: 460px;
      height: 6px;
      margin-top: 10px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .ve-barra span { display: block; height: 100%; border-radius: inherit; background: var(--mat-sys-primary); }

    /* — fletes: una tarjeta con las pestañas Ida · Regreso (solo PC) — */
    @media (min-width: 701px) {
      :host .oculto-pc { display: none; }
      .fletes-viaje {
        margin: 0 0 16px;
        border: 1px solid var(--mat-sys-outline-variant);
        border-radius: 16px;
        background: var(--mat-sys-surface);
        overflow: hidden;
      }
      :host .fletes-viaje .seccion-sentido { margin: 0; }
      :host .fletes-viaje .tarjeta-sentido.table-card { border: 0; border-radius: 0; box-shadow: none; }
      /* Debajo de las pestañas, el tramo elegido es un renglón con su ruta y «Agregar»: el nombre ya
         lo dice la pestaña. */
      :host .fletes-viaje .cabeza-sentido { min-height: 0; padding: 10px 16px; background: var(--mat-sys-surface-container-low); }
      :host .fletes-viaje .cabeza-sentido h3 { font-size: 0.9rem; font-weight: 500; color: var(--mat-sys-on-surface-variant); }
      :host .fletes-viaje .cabeza-sentido .ruta { margin-left: 0; color: var(--mat-sys-on-surface); }
    }
    .pestanas-fletes {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 20px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .pestanas-fletes h2 { margin: 0; font-size: 1.1rem; font-weight: 500; }
    .pestanas { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: var(--mat-sys-surface-container); }
    .pestana {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 4px 14px;
      border: 0;
      border-radius: 9px;
      background: transparent;
      font: inherit;
      font-size: 0.9rem;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
    }
    .pestana[aria-pressed='true'] { background: var(--mat-sys-surface); color: var(--mat-sys-on-surface); font-weight: 500; box-shadow: var(--mat-sys-level1); }
    .pestana:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 1px; }
    .p-cuenta {
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      box-sizing: border-box;
      border-radius: 9px;
      font-size: 0.72rem;
      font-weight: 600;
      line-height: 18px;
      text-align: center;
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
    .p-total { font-variant-numeric: tabular-nums; }

    /* — gastos: el título dentro de la tarjeta, como el de los fletes — */
    :host .gastos .cabeza-tarjeta { margin: 0; padding: 12px 16px; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    @media (min-width: 701px) {
      :host .seccion-gastos .gastos.table-card { margin-bottom: 8px; border-radius: 16px; }
    }

    /* — plata del viaje: cada cuenta en su tarjeta, lado a lado — */
    :host .plata-card { padding: 0; border: 0; background: transparent; }
    :host .plata-cuentas { gap: 16px; }
    :host .plata-cuentas .cuenta {
      padding: 16px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: var(--mat-sys-surface);
    }
    :host .plata-cuentas .cuenta h3 { margin-bottom: 10px; font-size: 1rem; font-weight: 500; }
    :host .plata-notas { margin-top: 12px; }

    /* — celular — */
    @media (max-width: 700px) {
      :host .datos-viaje.hero-viaje { padding: 14px 14px 0; }
      .hero-cabeza { margin-bottom: 12px; }
      .hero-ruta { font-size: 1.3rem; }
      .hero-acciones { width: 100%; }
      /* Las cifras de a dos, cada una en su casilla clara dentro de la tarjeta. */
      :host .hero-viaje .kpi-grid.cifras-viaje { gap: 8px; margin: 14px 0 14px; padding-top: 14px; }
      :host .hero-viaje .total-card { padding: 10px 12px; border-radius: 12px; background: var(--mat-sys-surface-container-low); }
      :host .hero-viaje .total-card .valor { font-size: 1.15rem; }
      :host .viaticos-entrada { padding: 12px 14px; }
      :host .gastos .cabeza-tarjeta { padding: 0 2px 10px; border-bottom: 0; }
      :host .plata-cuentas .cuenta { padding: 14px; }
    }
  `],
})
export class ViajeDetailPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly gastosService = inject(TransporteGastosService);
  private readonly cajaTurbo = inject(CajaTurboService);
  private readonly viaticosService = inject(ViaticosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);

  /** Id del viaje, enlazado desde la ruta /transporte/viajes/:id. */
  readonly id = input.required<string>();
  /**
   * `?vista=gastos` (la vuelta desde «Viáticos del viaje»): en el celular abre esa sección. Lo que
   * no sea una vista conocida se ignora.
   */
  readonly vistaInicial = input<string | undefined>(undefined, { alias: 'vista' });

  readonly uploadsBase = UPLOADS_BASE;
  readonly etiquetasCategoria = ETIQUETAS_CATEGORIA_GASTO;
  readonly viaje = signal<ViajeDetalle | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);

  // ------------------------------------------------------------- fletes por sentido
  readonly columnasFletes = ['cliente', 'carga', 'valor', 'cobrado', 'porCobrar', 'estado', 'acciones'];
  /** Qué sección se ve en el celular. `cargar()` no la toca: no se reinicia al recargar. */
  readonly vista = signal<Vista>('ida');
  /** Para la plantilla: la misma regla con que se suma es la que pinta cada fila. */
  readonly cuentaEnCobrado = cuentaEnCobrado;
  readonly porCobrarDe = porCobrarDe;
  /** Y la misma con que se decide si una columna sale es la que dice si su casilla está vacía. */
  readonly hayValor = hayValor;
  readonly hayTexto = hayTexto;

  readonly ida = computed(() => grupoDeSentido(this.viaje()?.servicios ?? [], 'ida'));
  readonly regreso = computed(() => grupoDeSentido(this.viaje()?.servicios ?? [], 'regreso'));
  readonly grupos = computed(() => [this.ida(), this.regreso()]);
  /** La pestaña que se tocó en el PC (null = la que toca por defecto). */
  private readonly sentidoElegido = signal<Sentido | null>(null);
  /** Qué sentido se ve en el PC: el elegido o, sin elegir, la ida (el regreso si la ida no tiene
   *  fletes y el regreso sí). En el celular manda `vista`. */
  readonly sentidoPc = computed<Sentido>(() => {
    const elegido = this.sentidoElegido();
    if (elegido) return elegido;
    return this.ida().filas.length === 0 && this.regreso().filas.length > 0 ? 'regreso' : 'ida';
  });
  /** ¿El reparto de la pantalla da exacto la cifra del servidor? Si no, se dice y no se muestra. */
  readonly cuadres = computed(() => {
    const v = this.viaje();
    return v ? cuadresDelViaje(v, this.ida(), this.regreso()) : null;
  });
  /**
   * La tabla de gastos lleva solo los gastos normales: los pagados con viáticos no se corrigen
   * aquí (el servidor los rechaza en las rutas de siempre) y van en un renglón del pie, «Pagado
   * con viáticos (N gastos)», con el enlace a «Viáticos del viaje». Entre las dos, todas las filas.
   */
  readonly gastosTabla = computed(() => gastosNormales(this.viaje()?.gastos ?? []));
  readonly gastosViaticos = computed(() => gastosDeViaticos(this.viaje()?.gastos ?? []));
  readonly gastosFilasCts = computed(() => sumaGastosCts(this.gastosTabla()));
  readonly viaticosFilasCts = computed(() => sumaGastosCts(this.gastosViaticos()));
  /** «2 por Telegram» / «todos por Telegram» junto a «Pagado con viáticos», o '' si ninguno. */
  readonly viaticosPorTelegram = computed(() => textoGastosPorTelegram(this.gastosViaticos()));
  /** Las cifras de viáticos del viaje (null con un servidor de antes de los viáticos). */
  readonly viaticos = computed(() => {
    const v = this.viaje();
    return v ? viaticosDelViaje(v) : null;
  });
  /** Qué tanto de lo entregado ya se gastó (0–100), para la barra; null si no se ha entregado nada. */
  readonly barraViaticos = computed(() => {
    const vt = this.viaticos();
    if (!vt || vt.entregadoCts <= 0) return null;
    return Math.min(100, Math.round((vt.gastadoCts * 100) / vt.entregadoCts));
  });
  /** La fila-tarjeta de entrada a «Viáticos del viaje» (arriba, en todas las vistas). */
  readonly entrada = computed(() => {
    const v = this.viaje();
    return v ? entradaViaticos(v, { crear: this.puede('crear'), editar: this.puede('editar') }) : null;
  });
  /** El nombre con que se habla del conductor en los textos de viáticos. */
  readonly conductor = computed(() => this.viaje()?.conductor_nombre?.trim() || 'el conductor');

  // ------------------------------------------------------- pago al conductor
  /** El pago del conductor en sus dos partes: lo adelantado y el resto (centavos). */
  readonly pagoConductor = computed(() => {
    const v = this.viaje();
    return v ? pagoDelConductor(v) : null;
  });
  readonly adelantos = computed<AdelantoConductor[]>(() => this.viaje()?.adelantos_conductor ?? []);
  /**
   * La fila-tarjeta «Pago al conductor»: con pago o con adelantos, en un viaje no anulado. En curso
   * sin pago también sale (para poder anotarlo y adelantar); un servidor de antes de los adelantos
   * no manda `adelantos_conductor` y entonces no sale.
   */
  readonly mostrarPagoConductor = computed(() => {
    const v = this.viaje();
    const p = this.pagoConductor();
    if (!v || !p || v.estado === 'anulado' || v.adelantos_conductor === undefined) return false;
    return p.pagoCts > 0 || this.adelantos().length > 0 || v.estado === 'en_curso';
  });
  readonly lineaPagoConductor = computed(() => {
    const v = this.viaje();
    const p = this.pagoConductor();
    if (!v || !p) return '';
    if (p.pagoCts <= 0) return 'Todavía no se ha anotado cuánto se le paga en este viaje.';
    return (
      textoPagoEnPartes(p, v.fecha_salida, dateToIso(hoyDate())!) ??
      `Sale de la caja el día de salida (${comoFecha(v.fecha_salida)}). Si se le dio una parte antes, regístrela como adelanto.`
    );
  });
  /** = la guardia de ViajeService.anular: algún flete con abonado > 0. */
  readonly cobradoDelViajeCts = computed(() =>
    (this.viaje()?.servicios ?? []).reduce((a, s) => a + cts(s.abonado), 0),
  );
  readonly hayTerceros = computed(() => (this.viaje()?.servicios ?? []).some((s) => cuentaEnCobrado(s)));
  readonly kmRecorridos = computed(() => {
    const v = this.viaje();
    if (!v || v.odometro_salida === null || v.odometro_regreso === null) return null;
    const d = cts(v.odometro_regreso) - cts(v.odometro_salida);
    return d > 0 ? d / 100 : null;
  });
  /** Sin ninguna lectura del odómetro, la franja de datos no lo muestra: solo diría «— → —». */
  readonly hayOdometro = computed(() => {
    const v = this.viaje();
    return !!v && (hayValor(v.odometro_salida) || hayValor(v.odometro_regreso));
  });

  // ------------------------------------------------------------------- tarjetas
  /** Ingresos − gastos del viaje, en centavos: contra esto se comprueba la utilidad del servidor. */
  readonly utilidadCalculadaCts = computed(() => {
    const v = this.viaje();
    return v ? cts(v.total_ingresos) - cts(v.total_gastos_viaje) : 0;
  });
  /** Por cobrar en $ 0 exactos: la tarjeta dice por qué (todo pagado, o no hay fletes de terceros). */
  readonly nadaPorCobrar = computed(() => cts(this.viaje()?.saldo_cartera) === 0);

  // -------------------------------------------------------------------- gastos
  /**
   * Las columnas opcionales (Concepto, Quién puso la plata, Odómetro, Adjunto) solo salen si algún gasto del
   * viaje tiene algo que decir en ellas: una columna entera de «—» es ruido. «Quién puso la plata» sale cuando
   * algún gasto no lo pagó la caja de la turbo. Fecha, categoría, valor y acciones van siempre.
   * «Valor» va al final, junto a las cifras del pie; la etiqueta del pie ocupa todo lo de antes.
   */
  readonly columnasGastos = computed(() => {
    const gastos = this.gastosTabla();
    const columnas = ['fecha', 'categoria'];
    if (gastos.some((g) => hayTexto(g.concepto))) columnas.push('concepto');
    if (hayPagoAjeno(gastos)) columnas.push('pago');
    if (gastos.some((g) => hayValor(g.odometro))) columnas.push('odometro');
    if (gastos.some((g) => hayTexto(g.adjunto_url))) columnas.push('adjunto');
    return [...columnas, 'valor', 'acciones'];
  });
  readonly colspanPieGastos = computed(() => this.columnasGastos().indexOf('valor'));

  /**
   * Qué renglones del pie de gastos se ven. Uno en $ 0 que no es el total no dice nada, y quitarlo
   * no cambia la suma: «Gastos registrados» sale si hay gastos en la tabla (cada uno vale más de
   * cero), «Pagado con viáticos» si hay alguno y «Pago del conductor» si no es $ 0. El total sale
   * siempre, salvo que todo sea cero: entonces basta con «Sin gastos registrados en este viaje».
   */
  readonly pieGastos = computed(() => {
    const v = this.viaje();
    const registrados = this.gastosTabla().length > 0;
    const viaticos = this.gastosViaticos().length > 0;
    const conductor = cts(v?.pago_conductor) !== 0;
    return {
      registrados,
      viaticos,
      conductor,
      total: registrados || viaticos || conductor || cts(v?.total_gastos_viaje) !== 0,
    };
  });

  // ------------------------------------------------------------ plata del viaje
  /**
   * «¿Quién puso la plata de los gastos?» sin los renglones en $ 0: no dicen nada y quitarlos no
   * cambia la suma (el cuadre se hace con TODAS las partes, en cuadresDelViaje). El primer renglón
   * que se ve va sin signo; los demás, con «+».
   */
  readonly quienPuso = computed<RenglonPlata[]>(() => {
    const v = this.viaje();
    if (!v) return [];
    const partes: Omit<RenglonPlata, 'signo'>[] = [
      { rotulo: 'Pago al conductor', valor: v.pago_conductor },
      { rotulo: 'Gastos pagados con la caja', valor: v.gastos_pagados_caja ?? 0 },
      { rotulo: 'Puestos por el conductor, de su bolsillo', valor: v.puesto_por_conductor ?? 0, chofer: true },
      { rotulo: 'Puestos por la quesera', valor: v.puesto_por_quesera ?? 0 },
      // Un servidor de antes de lo fiado no manda puesto_por_proveedor: vale 0 (el cuadre también lo toma así).
      { rotulo: 'Quedó fiado', valor: v.puesto_por_proveedor ?? 0 },
      // Uno de antes de los viáticos no manda viaticos_gastados: vale 0 (igual en el cuadre).
      { rotulo: 'Pagado con viáticos', valor: v.viaticos_gastados ?? 0, viaticos: true },
    ];
    return partes
      .filter((p) => cts(p.valor) !== 0)
      .map((p, i): RenglonPlata => ({ ...p, signo: i === 0 ? '' : '+' }));
  });

  /**
   * Lo que va debajo de «Pagado con viáticos»: de dónde salió esa plata. Lo gastado con viáticos
   * es lo que salió de la caja al entregárselos (entregado − devuelto) más lo que el conductor
   * puso de su bolsillo (G = D − R + E, porque saldo = D − G − R = −E). Solo con lo gastado > 0.
   */
  readonly notaViaticosQuienPuso = computed<string | null>(() => {
    const r = this.viaticos();
    if (!r || r.gastadoCts <= 0) return null;
    const quien = this.conductor();
    const deLaCaja = r.entregadoCts - r.devueltoCts;
    if (r.puestoDeMasCts <= 0) return `Esa plata salió de la caja cuando se le entregó a ${quien}.`;
    if (deLaCaja <= 0) return `Según lo anotado, la puso ${quien} de su bolsillo: la turbo se la debe.`;
    return (
      `${pesosCts(deLaCaja)} salieron de la caja cuando se le entregaron y ${pesosCts(r.puestoDeMasCts)} ` +
      `los puso ${quien} de su bolsillo, según lo anotado: la turbo se los debe.`
    );
  });

  /** ¿Se le debe al conductor lo que puso en viáticos? Se le paga en «Viáticos del viaje». */
  readonly viaticosPorPagarle = computed(
    () => this.viaje()?.estado !== 'anulado' && (this.viaticos()?.puestoDeMasCts ?? 0) > 0,
  );

  /**
   * «¿Cuánta plata le dejó el viaje a la caja?» sin los renglones en $ 0. Cada uno conserva su
   * signo: si no hubo cobros quedan dos restas, y la cuenta da lo mismo. Los viáticos salen de la
   * caja el día que se le entregan al conductor y lo que devuelve vuelve a entrar.
   */
  readonly cuentaCaja = computed<RenglonPlata[]>(() => {
    const v = this.viaje();
    if (!v) return [];
    const renglones: RenglonPlata[] = [
      { rotulo: 'Cobrado (lo que ya entró)', signo: '', valor: v.total_cobrado ?? 0 },
      { rotulo: 'Pago al conductor', signo: '−', valor: v.pago_conductor },
      { rotulo: 'Gastos pagados con la caja', signo: '−', valor: v.gastos_pagados_caja ?? 0 },
      { rotulo: 'Viáticos entregados', signo: '−', valor: v.viaticos_entregados ?? 0 },
      { rotulo: 'Viáticos devueltos', signo: '+', valor: v.viaticos_devueltos ?? 0 },
    ];
    return renglones.filter((r) => cts(r.valor) !== 0);
  });

  /**
   * Las notas de viáticos de «Plata del viaje», solo las que son ciertas en este viaje. Lo que el
   * conductor tiene es «según lo anotado». En un viaje anulado sus viáticos sí siguen en la caja.
   */
  readonly notasViaticos = computed<string[]>(() => {
    const v = this.viaje();
    const r = this.viaticos();
    if (!v || !r) return [];
    const quien = this.conductor();
    const notas: string[] = [];
    if (v.estado === 'anulado') {
      if (r.entregadoCts > 0) {
        notas.push('Los viáticos que se le entregaron y devolvió sí pasaron por la caja en sus fechas.');
      }
    } else if (r.porDevolverCts > 0) {
      const p = pesosCts(r.porDevolverCts);
      notas.push(
        v.estado === 'en_curso'
          ? `Según lo anotado, ${quien} tiene ${p} de viáticos sin gastar: lo que no gaste lo devuelve y vuelve a la caja.`
          : `Según lo anotado, ${quien} tiene ${p} de viáticos sin gastar: cuando los devuelva, vuelven a la caja.`,
      );
    }
    return notas;
  });

  /**
   * Por qué no se puede anular el viaje (null = se puede): las MISMAS guardias de
   * ViajeService.anular, en su orden. El motivo va fuera del ítem del menú, que sale deshabilitado.
   */
  readonly motivoNoAnular = computed<string | null>(() => {
    const cobrado = this.cobradoDelViajeCts();
    if (cobrado > 0) {
      return `Tiene ${pesosCts(cobrado)} cobrados en abonos: para anularlo, primero hay que borrar esos abonos (en «Ver abonos» de cada flete).`;
    }
    const v = this.viaje();
    const porAdelantos = v ? motivoViajeConAdelantos(v, 'anular') : null;
    if (porAdelantos) return porAdelantos;
    const r = this.viaticos();
    if (r && r.gastadoCts > 0) {
      // Como mensaje_anular_con_gastos_de_viaticos: si al borrar esos gastos al conductor le quedaría
      // plata en la mano (entregado − devuelto > 0), también hay que registrar la devolución; si no, no
      // se le pide una devolución que no existe.
      const devolucion = r.entregadoCts - r.devueltoCts > 0 ? ' y registre la devolución de la plata' : '';
      return (
        `Tiene ${pesosCts(r.gastadoCts)} en gastos de viáticos. Si el viaje se hizo, aunque sea en parte, ` +
        `finalícelo en vez de anularlo. Si no se hizo, elimine esos gastos en «Viáticos del viaje»${devolucion}.`
      );
    }
    if (r && r.porDevolverCts > 0) {
      return (
        `Según lo anotado, ${this.conductor()} todavía tiene ${pesosCts(r.porDevolverCts)} de viáticos ` +
        'de este viaje: registre primero la devolución en «Viáticos del viaje».'
      );
    }
    return null;
  });

  /** Ni un gasto ni pago del conductor: una línea en vez de cinco renglones en $ 0. */
  readonly sinGastos = computed(() => {
    const v = this.viaje();
    return !!v && v.gastos.length === 0 && this.quienPuso().length === 0 && cts(v.total_gastos_viaje) === 0;
  });

  /** Por el viaje no entró ni salió plata de la caja: una línea en vez de renglones en $ 0. */
  readonly sinMovimientoDeCaja = computed(() => {
    const v = this.viaje();
    return !!v && this.cuentaCaja().length === 0 && cts(v.caja_del_viaje) === 0;
  });

  // ------------------------------------------------------------ selector (celular)
  readonly opcionesVista = computed(() => {
    const v = this.viaje();
    if (!v) return [];
    const ops: { vista: Vista; nombre: string; cuenta: number | null; aviso: boolean }[] = [
      { vista: 'ida', nombre: 'Ida', cuenta: this.ida().vigentes, aviso: false },
      { vista: 'regreso', nombre: 'Regreso', cuenta: this.regreso().vigentes, aviso: false },
      // Cuenta las filas de la tabla: los pagados con viáticos van aparte, en un renglón del pie.
      { vista: 'gastos', nombre: 'Gastos', cuenta: this.gastosTabla().length, aviso: false },
    ];
    if (v.gastos_pagados_caja !== undefined) {
      ops.push({
        vista: 'plata',
        nombre: 'Plata',
        cuenta: null,
        aviso: (this.deudaConElChofer() ?? 0) > 0 || this.viaticosPorPagarle(),
      });
    }
    return ops;
  });
  readonly textoAccionPrincipal = computed(
    () => ({ ida: 'Flete de ida', regreso: 'Flete de regreso', gastos: 'Gasto', plata: '' })[this.vista()],
  );

  // ------------------------------------------------------- reintegro al chofer
  /** Lo que el chofer puso de su bolsillo en este viaje (la turbo se lo debe). */
  readonly puestoPorChofer = computed(() => aNumero(this.viaje()?.puesto_por_conductor));

  /**
   * A quién habría que reintegrarle: el chofer que más puso en este viaje o, si ningún gasto
   * trae su nombre, el conductor del viaje.
   */
  readonly choferAReintegrar = computed(() => {
    const viaje = this.viaje();
    if (!viaje) return null;
    return choferQuePusoMas(viaje.gastos)?.nombre ?? viaje.conductor_nombre ?? null;
  });

  /**
   * Lo que la turbo le debe HOY a ese chofer, sumando todos sus viajes y restando lo que ya se
   * le devolvió (el viaje solo sabe lo que puso, no si ya se le reintegró). `null` = no se pudo
   * consultar. El botón «Reintegrar» se ofrece con esta cifra: un botón que abre un diálogo sin
   * nada que pagar sería un botón que el servidor siempre rechaza.
   */
  readonly deudaConElChofer = signal<number | null>(null);
  private readonly deudaConsultada = signal(false);
  private consultaDeuda = 0;

  /**
   * ¿Tiene sentido ofrecer «Reintegrar al chofer»? Si la consulta falló, se deja al diálogo decidir.
   * Nunca en un viaje anulado: sus gastos ya no cuentan en las deudas de la turbo.
   */
  readonly puedeReintegrar = computed(() => {
    if (this.viaje()?.estado === 'anulado') return false;
    if (this.puestoPorChofer() <= 0 || !this.deudaConsultada()) return false;
    const deuda = this.deudaConElChofer();
    return deuda === null || deuda > 0;
  });

  readonly enCurso = computed(() => this.viaje()?.estado === 'en_curso');
  readonly estadoEtiqueta = computed(() => {
    const estado = this.viaje()?.estado ?? '';
    return ETIQUETAS_ESTADO_VIAJE[estado] ?? estado;
  });

  ngOnInit(): void {
    const inicial = this.vistaInicial();
    if (inicial && VISTAS.includes(inicial)) this.vista.set(inicial as Vista);
    if (inicial === 'ida' || inicial === 'regreso') this.sentidoElegido.set(inicial);
    this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      this.viaje.set(await firstValueFrom(this.servicio.detalle(this.id())));
      void this.consultarDeudaConElChofer();
    } catch (err) {
      this.viaje.set(null);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudo cargar el viaje. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * Trae lo que la turbo debe hoy al chofer del viaje (solo si puso plata de su bolsillo). En un
   * viaje anulado no se consulta: sus gastos ya no cuentan en las deudas, y la cifra del chofer
   * (de otros viajes) no es algo que este viaje deba ofrecer pagar.
   */
  private async consultarDeudaConElChofer(): Promise<void> {
    const mia = ++this.consultaDeuda;
    this.deudaConsultada.set(false);
    this.deudaConElChofer.set(null);
    const viaje = this.viaje();
    const nombre = this.choferAReintegrar();
    if (!viaje || viaje.estado === 'anulado' || this.puestoPorChofer() <= 0) return;
    let deuda: number | null = null;
    try {
      const estado = await firstValueFrom(this.cajaTurbo.estado(null, viaje.vehiculo_id));
      deuda = deudaCon(estado, 'conductor', nombre);
    } catch {
      deuda = null; // sin respuesta: el diálogo vuelve a consultar y decide
    }
    if (mia !== this.consultaDeuda) return;
    this.deudaConElChofer.set(deuda);
    this.deudaConsultada.set(true);
  }

  // ------------------------------------------------------- ayudas de la plantilla
  negativo(valor: Monto): boolean {
    return Number(valor) < 0;
  }

  /** Centavos → pesos, para pasarlos por `money: true` (un entero / 100 da el decimal exacto). */
  pesos(c: number): number {
    return c / 100;
  }

  positivo(m: Monto | null | undefined): boolean {
    return cts(m) > 0;
  }

  /** $ 0 exactos (al centavo): lo único que se puede dejar de mostrar sin cambiar una suma. */
  cero(m: Monto | null | undefined): boolean {
    return cts(m) === 0;
  }

  puede(accion: string): boolean {
    return this.auth.hasPermission('transporte', accion);
  }

  nombreCliente(f: ViajeServicio): string {
    return f.es_interno ? 'Queso de la quesera' : (f.cliente_nombre ?? f.descripcion);
  }

  nombreSentido(s: Sentido): string {
    return s === 'ida' ? 'ida' : 'regreso';
  }

  tituloSentido(s: Sentido): string {
    return s === 'ida' ? 'Ida' : 'Regreso';
  }

  ruta(v: ViajeDetalle, s: Sentido): string {
    return rutaDe(v, s);
  }

  textoSinAnulados(g: GrupoSentido): string {
    if (g.anulados === 0) return '';
    return g.anulados === 1 ? ' (sin el anulado)' : ` (sin los ${g.anulados} anulados)`;
  }

  textoVacio(s: Sentido): string {
    if (!this.enCurso()) {
      return s === 'ida' ? 'No se registraron fletes de ida.' : 'No se registraron fletes de regreso.';
    }
    return s === 'ida' ? 'Todavía no hay fletes de ida.' : 'Todavía no hay fletes de regreso.';
  }

  accionesFlete(f: ViajeServicio): AccionesFlete {
    const modificable = this.enCurso() && f.estado !== 'anulada';
    const verAbonos = !f.es_interno && f.abonos.length > 0;
    const editar = modificable && this.puede('editar');
    const eliminar = modificable && this.puede('eliminar');
    const anular = modificable && this.puede('administrar');
    return {
      abonar: this.puedeAbonar(f) && this.puede('crear'),
      verAbonos,
      editar,
      eliminar,
      anular,
      conAbonos: cts(f.abonado) > 0,
      menu: verAbonos || editar || eliminar || anular,
    };
  }

  tieneAcciones(f: ViajeServicio): boolean {
    const a = this.accionesFlete(f);
    return a.abonar || a.menu;
  }

  verVista(v: Vista): void {
    this.vista.set(v);
  }

  /** Las pestañas Ida · Regreso del PC. */
  verSentidoPc(s: Sentido): void {
    this.sentidoElegido.set(s);
  }

  /** El botón flotante del celular: agrega en lo que se está viendo. */
  agregarDesdeVista(): void {
    const v = this.vista();
    if (v === 'ida' || v === 'regreso') this.agregarServicio(v);
    else if (v === 'gastos') this.agregarGasto();
  }

  /**
   * Quién puso la plata cuando NO fue la caja de la turbo («Chofer: Yojan», «Fiado: Bomba…»).
   * Null si la pagó la caja: la casilla dice «Caja de la turbo» en el PC y en el celular se oculta.
   */
  textoPago(gasto: Pick<VehiculoGasto, 'pagado_por' | 'pagado_por_nombre'>): string | null {
    return etiquetaPagador(gasto.pagado_por, gasto.pagado_por_nombre);
  }

  /** Lo que dice «Quién puso la plata» al pasar el mouse (lo fiado no lo «puso» nadie: quedó como deuda). */
  explicacionPago(gasto: Pick<VehiculoGasto, 'pagado_por' | 'pagado_por_nombre'>): string | null {
    return explicacionPagador(gasto.pagado_por, gasto.pagado_por_nombre);
  }

  etiquetaCategoria(categoria: string): string {
    return this.etiquetasCategoria[categoria] ?? categoria;
  }

  // ---------------------------------------------------------- acciones viaje
  editar(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeFormDialog, { data: { item: viaje }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Viaje actualizado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  finalizar(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeFinalizarDialog, { data: { viaje }, width: '520px' })
      .afterClosed()
      .subscribe((actualizado?: ViajeDetalle) => {
        if (actualizado) {
          this.viaje.set(actualizado);
          this.snackbar.open('Viaje finalizado', 'OK', { duration: 3000 });
        }
      });
  }

  reabrir(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Reabrir viaje',
          mensaje: `¿Reabrir el viaje Nº ${viaje.numero} para corregir fletes o gastos?`,
          accion: 'Reabrir',
          peligro: false,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          this.viaje.set(await firstValueFrom(this.servicio.reabrir(viaje.id)));
          this.snackbar.open('Viaje reabierto', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible reabrir el viaje');
        }
      });
  }

  anular(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    // Las mismas guardias del servidor: con abonos, gastos de viáticos o viáticos sin devolver no
    // se anula (el ítem del menú sale deshabilitado, con el motivo).
    if (this.motivoNoAnular()) return;
    // Lo entregado y devuelto de viáticos sigue en la caja después de anular: se dice antes.
    const viaticos =
      (this.viaticos()?.entregadoCts ?? 0) > 0
        ? ' Los viáticos que se le entregaron y devolvió siguen en la caja: fueron plata de verdad.'
        : '';
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Anular viaje',
          mensaje: `¿Anular el viaje Nº ${viaje.numero}? Se anulan también sus fletes y el viaje deja de contar en los reportes.${viaticos}`,
          accion: 'Anular',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          this.viaje.set(await firstValueFrom(this.servicio.anular(viaje.id)));
          // Anular saca de las deudas lo que puso el chofer: la cifra y el «Reintegrar» de antes
          // quedarían falsos. Se vuelve a consultar (en un viaje anulado eso los quita).
          void this.consultarDeudaConElChofer();
          this.snackbar.open('Viaje anulado', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anular el viaje');
        }
      });
  }

  // ------------------------------------------------------------------ fletes
  /**
   * En qué sentido quedó lo que devolvió el diálogo: el del flete guardado si el servidor lo
   * devolvió con su sentido; si no, el que se pidió (nunca se avisa un sentido inventado).
   */
  private sentidoGuardado(r: ViajeServicio | true, porDefecto: Sentido): Sentido {
    return typeof r === 'object' && r !== null && typeof r.sentido === 'string' ? sentidoDe(r) : porDefecto;
  }

  agregarServicio(sentido: Sentido): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(ViajeServicioFormDialog, { data: { viaje, sentidoInicial: sentido }, width: '720px' })
      .afterClosed()
      .subscribe((r?: ViajeServicio | true) => {
        if (!r) return;
        const quedo = this.sentidoGuardado(r, sentido);
        this.vista.set(quedo);
        this.sentidoElegido.set(quedo);
        this.snackbar.open(`Flete guardado en ${quedo === 'ida' ? 'la ida' : 'el regreso'}`, 'OK', {
          duration: 3000,
        });
        this.cargar();
      });
  }

  editarServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    const antes = sentidoDe(servicioFlete);
    this.dialog
      .open(ViajeServicioFormDialog, {
        data: { viaje, servicio: servicioFlete },
        width: '720px',
      })
      .afterClosed()
      .subscribe((r?: ViajeServicio | true) => {
        if (!r) return;
        const ahora = this.sentidoGuardado(r, antes);
        const v = this.vista();
        if (v === 'ida' || v === 'regreso') this.vista.set(ahora);
        this.sentidoElegido.set(ahora);
        const mensaje =
          ahora === antes
            ? 'Flete actualizado'
            : `Flete actualizado: pasó ${ahora === 'ida' ? 'a la ida' : 'al regreso'}`;
        this.snackbar.open(mensaje, 'OK', { duration: 3000 });
        this.cargar();
      });
  }

  eliminarServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    // La misma guardia del servidor: un flete con abonos no se elimina.
    if (cts(servicioFlete.abonado) > 0) return;
    const sentido = this.nombreSentido(sentidoDe(servicioFlete));
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar flete',
          mensaje: `¿Eliminar el flete de ${this.nombreCliente(servicioFlete)} (${sentido}, ${pesosExactos(servicioFlete.valor_total)})? Se borra del viaje.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarServicio(viaje.id, servicioFlete.id));
          this.snackbar.open('Flete eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el flete');
        }
      });
  }

  anularServicio(servicioFlete: ViajeServicio): void {
    const viaje = this.viaje();
    if (!viaje) return;
    // La misma guardia del servidor: un flete con abonos no se anula.
    if (cts(servicioFlete.abonado) > 0) return;
    const sentido = this.nombreSentido(sentidoDe(servicioFlete));
    // El queso de la quesera nunca estuvo en la cartera: decir que «deja de contar» ahí sería falso.
    const dondeDejaDeContar = servicioFlete.es_interno ? 'en el total de los fletes' : 'en el total de los fletes y en la cartera';
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Anular flete',
          mensaje: `¿Anular el flete de ${this.nombreCliente(servicioFlete)} (${sentido}, ${pesosExactos(servicioFlete.valor_total)})? Queda tachado en la lista y deja de contar ${dondeDejaDeContar}.`,
          accion: 'Anular',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.anularServicio(viaje.id, servicioFlete.id));
          this.snackbar.open('Flete anulado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anular el flete');
        }
      });
  }

  abonar(servicioFlete: ViajeServicio): void {
    this.dialog
      .open(AbonoFleteFormDialog, {
        data: {
          servicioId: servicioFlete.id,
          titulo: `Abonar: ${this.nombreCliente(servicioFlete)} — ${servicioFlete.descripcion}`,
          saldo: servicioFlete.saldo,
        },
        width: '520px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Abono registrado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  verAbonos(servicioFlete: ViajeServicio): void {
    this.dialog
      .open(AbonosFleteListDialog, {
        data: {
          titulo: `Abonos: ${this.nombreCliente(servicioFlete)} — ${servicioFlete.descripcion}`,
          servicioId: servicioFlete.id,
          abonos: servicioFlete.abonos,
        },
        width: '640px',
      })
      .afterClosed()
      .subscribe((cambiado) => {
        if (cambiado) this.cargar();
      });
  }

  /** = la guardia de registrar_abono: tercero, no anulado ni pagado, y con saldo. También con el viaje finalizado. */
  puedeAbonar(servicioFlete: ViajeServicio): boolean {
    return (
      !servicioFlete.es_interno &&
      (servicioFlete.estado === 'pendiente' || servicioFlete.estado === 'parcial') &&
      cts(servicioFlete.saldo) > 0
    );
  }

  // ------------------------------------------------------ reintegro al chofer
  /**
   * Abre el pago de una deuda ya llenado: el chofer que puso la plata (con su nombre) y el
   * vehículo del viaje. El diálogo consulta lo que de verdad se le debe hoy y no deja pagar más.
   */
  reintegrarAlChofer(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    const quien = choferQuePusoMas(viaje.gastos);
    this.dialog
      .open(MovimientoFormDialog, {
        width: '600px',
        maxWidth: '95vw',
        data: {
          tipo: 'pago',
          vehiculoId: viaje.vehiculo_id,
          contraparte: 'conductor',
          contraparteNombre: this.choferAReintegrar(),
          // El diálogo recorta este valor a lo que de verdad se le debe
          valor: quien?.total ?? this.puestoPorChofer(),
        },
      })
      .afterClosed()
      .subscribe((movimiento?: MovimientoTurbo) => {
        if (!movimiento) return;
        this.snackbar.open('Reintegro registrado', 'OK', { duration: 3000 });
        this.cargar();
      });
  }

  // ---------------------------------------------------------------- viáticos
  /** Mientras trae la cuenta de viáticos para abrir la entrega (evita abrir dos diálogos). */
  readonly abriendoEntrega = signal(false);

  /**
   * «Entregar viáticos» desde la fila-tarjeta: trae la cuenta de viáticos del viaje (el diálogo la
   * necesita para sus textos y su fecha) y abre la entrega aquí mismo, sin pasar por la pantalla
   * de viáticos. Si la consulta falla, lo dice.
   */
  async entregarViaticos(): Promise<void> {
    const viaje = this.viaje();
    if (!viaje || this.abriendoEntrega()) return;
    this.abriendoEntrega.set(true);
    let resumen: ViaticosDelViaje;
    try {
      resumen = await firstValueFrom(this.viaticosService.obtener(viaje.id));
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible consultar los viáticos del viaje');
      return;
    } finally {
      this.abriendoEntrega.set(false);
    }
    const data: ViaticosMovimientoData = { modo: 'entrega', resumen };
    this.dialog
      .open(ViaticosMovimientoDialog, { data, width: '560px' })
      .afterClosed()
      .subscribe((guardado?: ViaticoMovimiento) => {
        if (!guardado) return;
        this.snackbar.open('Entrega registrada', 'OK', { duration: 3000 });
        this.cargar();
      });
  }

  // ------------------------------------------------------- pago al conductor
  /** «Registrar adelanto»: una parte del pago del conductor que se le dio antes. */
  adelantar(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    const data: AdelantoConductorData = { viaje };
    this.dialog
      .open(AdelantoConductorDialog, { data, width: '560px' })
      .afterClosed()
      .subscribe((guardado?: AdelantoConductor) => {
        if (!guardado) return;
        this.snackbar.open('Adelanto registrado', 'OK', { duration: 3000 });
        this.cargar();
      });
  }

  eliminarAdelanto(adelanto: AdelantoConductor): void {
    const viaje = this.viaje();
    if (!viaje) return;
    const mensaje =
      `¿Eliminar el adelanto de ${pesosExactos(adelanto.valor)} del ${comoFecha(adelanto.fecha)} a ${this.conductor()}? ` +
      `Esa plata vuelve a contarse como pagada el día de salida (${comoFecha(viaje.fecha_salida)}).`;
    this.dialog
      .open(ConfirmDialog, { data: { titulo: 'Eliminar adelanto', mensaje, accion: 'Eliminar', peligro: true } })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarAdelanto(viaje.id, adelanto.id));
          this.snackbar.open('Adelanto eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el adelanto');
        }
      });
  }

  // ------------------------------------------------------------------ gastos
  agregarGasto(): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(VehiculoGastoFormDialog, { data: { viaje }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Gasto guardado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  editarGasto(gasto: VehiculoGasto): void {
    const viaje = this.viaje();
    if (!viaje) return;
    this.dialog
      .open(VehiculoGastoFormDialog, { data: { viaje, item: gasto }, width: '640px' })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Gasto actualizado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  eliminarGasto(gasto: VehiculoGasto): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar gasto',
          mensaje: `¿Eliminar el gasto de ${this.etiquetasCategoria[gasto.categoria] ?? gasto.categoria}? El registro quedará inactivo.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.gastosService.remove(gasto.id));
          this.snackbar.open('Gasto eliminado', 'OK', { duration: 3000 });
          this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el gasto');
        }
      });
  }
}
