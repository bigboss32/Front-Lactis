import { DatePipe } from '@angular/common';
import { Component, ElementRef, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { VehiculoGasto, ViaticoMovimiento, ViaticosDelViaje } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { PageHeader } from '../../shared/page-header';
import { MoneyPipe } from '../../shared/pipes';
import { ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { MarcaTelegram } from './marca-telegram';
import { cts } from './viaje-cuentas';
import {
  AccionPrincipalViaticos,
  accionesViaticos,
  conductorDe,
  cuadresViaticos,
  esDevolucion,
  esTraspaso,
  etiquetaMovimiento,
  mensajeEliminarGasto,
  mensajeEliminarMovimiento,
  motivoParaNoEliminar,
  notaViaticosViejos,
  pesosDeCts,
  resultadoViaticos,
  sinNadaAnotado,
  subtituloViaticos,
} from './viaticos-calculos';
import { ViaticosGastoDialog } from './viaticos-gasto.dialog';
import { ModoMovimientoViatico, ViaticosMovimientoDialog } from './viaticos-movimiento.dialog';
import { ViaticosService } from './viaticos.service';

/**
 * «Viáticos del viaje» (/transporte/viajes/:id/viaticos): lo que la caja de la turbo le entregó al
 * conductor para el viaje, en qué lo gastó (uno a uno) y lo que devolvió. Arriba, las tres cifras
 * y un resultado en palabras: le quedan / debe devolver / puso de su bolsillo / cuadrado. Debajo,
 * las dos listas, cada una con su total, que tiene que dar exacto la cifra de su tarjeta
 * (viaticos-calculos.ts); si no, lo dice.
 *
 * Un solo botón relleno: «Entregar viáticos» si no hay nada anotado, si no «Anotar gasto». En el
 * celular ese botón es el flotante. Un viaje anulado es de solo lectura; uno finalizado admite
 * todo (el conductor rinde cuentas al volver). Ningún botón se ofrece si el servidor lo rechazaría:
 * mismo estado, mismos permisos, conductor y el `motivo_para_no_eliminar` de cada movimiento.
 */
@Component({
  selector: 'app-viaticos-viaje-page',
  imports: [
    DatePipe, RouterLink,
    MatCardModule, MatTableModule, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule,
    PageHeader, MoneyPipe, HasPermissionDirective, MarcaTelegram,
  ],
  templateUrl: './viaticos-viaje.page.html',
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, `
    /* — utilidades por pantalla (con :host para ganarle al display de los botones de Material) — */
    @media (min-width: 701px) { :host .solo-celular { display: none; } }
    @media (max-width: 700px) { :host .solo-escritorio { display: none; } }
    .solo-lectores {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    tr[hidden] { display: none; }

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
    .aviso-estado a { color: var(--mat-sys-primary); }
    .aviso-estado mat-icon { flex: none; color: var(--mat-sys-on-surface-variant); }
    .aviso-traer { flex-wrap: wrap; align-items: center; border-left-color: var(--mat-sys-primary); }
    .aviso-traer p { flex: 1 1 260px; }
    .c-tipo a { color: var(--mat-sys-primary); white-space: nowrap; }
    .aviso-cuadre { margin: 8px 0 0; color: var(--mat-sys-error); font-size: 0.82rem; font-weight: 500; }

    /* — estado vacío: una tarjeta con la frase y el botón para empezar — */
    .vacio-card {
      display: flex;
      flex-direction: row;
      text-align: left;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 20px;
      margin: 0 0 16px;
      padding: 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      box-shadow: none;
    }
    .vacio-card p { flex: 1 1 320px; margin: 0; font-size: 0.95rem; line-height: 1.45; }
    .vacio-card a.enlace { color: var(--mat-sys-primary); }

    /* — cifras: tres tarjetas y el resultado a todo el ancho — */
    @media (min-width: 701px) { :host .kpi-grid.cifras-viaticos { grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 16px; } }
    @media (min-width: 701px) { :host .kpi-grid.cifras-viaticos.cuatro { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); } }
    .resultado {
      margin: 0 0 16px;
      padding: 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      box-shadow: none;
    }
    .resultado h2 { margin: 0; font-size: 1.35rem; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; }
    .resultado p { margin: 6px 0 0; font-size: 0.92rem; line-height: 1.45; }
    .resultado .frase { color: var(--mat-sys-on-surface-variant); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
    .resultado .acciones-resultado { display: flex; flex-wrap: wrap; gap: 8px 12px; margin-top: 12px; }
    .nota-viejos { margin: -4px 0 16px; font-size: 0.85rem; line-height: 1.45; color: var(--mat-sys-on-surface-variant); }

    /* — listas — */
    .seccion-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 24px 0 8px;
      h2 { margin: 0; font-size: 1.1rem; font-weight: 500; }
    }
    .lista { background: var(--mat-sys-surface); --mat-table-footer-container-height: 44px; }
    .lista .mat-mdc-footer-cell { font-weight: 600; }
    :host .lista tr.pie-linea td.mat-mdc-footer-cell { font-weight: 400; }
    :host .lista tr.pie-linea.pie-total td.mat-mdc-footer-cell { font-weight: 600; }
    @media (min-width: 701px) {
      :host .lista tr.pie-total td.mat-mdc-footer-cell { border-top: 1px solid var(--mat-sys-outline-variant); }
      :host .lista td.mat-mdc-footer-cell.num { white-space: nowrap; }
      :host .lista th.c-fecha, :host .lista td.c-fecha { width: 110px; }
      :host .lista th.c-num, :host .lista td.c-num { width: 130px; }
      :host .lista th.c-foto, :host .lista td.c-foto { width: 150px; }
      :host .lista th.c-tipo, :host .lista td.c-tipo { width: 130px; }
      /* Una nota con el motivo de no poder borrar ocupa dos renglones: que no quede pegada a las rayas. */
      :host .lista td.mat-mdc-cell { padding-top: 8px; padding-bottom: 8px; }
    }
    .lista-vacia { margin: 0; padding: 18px 16px; color: var(--mat-sys-on-surface-variant); }
    .nota-fila { display: block; font-size: 0.78rem; color: var(--mat-sys-on-surface-variant); }
    .motivo-fila { display: block; margin-top: 4px; font-size: 0.78rem; line-height: 1.35; color: var(--mat-sys-on-surface-variant); }
    .nota-permisos { margin: 8px 0 0; font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
    .boton-foto { min-width: 0; }
    a.ver-foto { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-primary); }
    a.ver-foto mat-icon { font-size: 18px; width: 18px; height: 18px; }
    /* Con el dedo, «Ver foto» es un blanco de 44 px (como el botón «Subir foto»). */
    @media (max-width: 700px), (pointer: coarse) { a.ver-foto { min-height: 44px; } }

    .explicacion-viaticos { margin-top: 24px; }

    /* — celular: :host + clases repetidas para ganarle a las fichas del parcial — */
    @media (max-width: 700px) {
      .resultado { padding: 14px; }
      .resultado h2 { font-size: 1.15rem; }
      .resultado .acciones-resultado button { flex: 1 1 auto; min-height: 44px; }
      .vacio-card { padding: 14px; }
      :host .lista tr.mat-mdc-footer-row.pie-linea { margin-bottom: 4px; border-radius: 12px; }
      :host .lista-vacia { padding: 8px 2px 16px; }
    }
  `],
})
export class ViaticosViajePage implements OnInit {
  private readonly servicio = inject(ViaticosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);

  /** Id del viaje, enlazado desde la ruta /transporte/viajes/:id/viaticos. */
  readonly id = input.required<string>();

  readonly uploadsBase = UPLOADS_BASE;
  readonly resumen = signal<ViaticosDelViaje | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  /** Hoy (ISO), para decir «sale el…» de un viaje que todavía no sale. */
  readonly hoyIso = dateToIso(hoyDate());

  readonly columnasGastos = ['fecha', 'concepto', 'foto', 'valor', 'acciones'];
  readonly columnasMovimientos = ['fecha', 'tipo', 'nota', 'valor', 'acciones'];
  /** Para la plantilla. */
  readonly etiquetaMovimiento = etiquetaMovimiento;
  readonly esDevolucion = esDevolucion;
  readonly esTraspaso = esTraspaso;
  readonly motivoParaNoEliminar = motivoParaNoEliminar;

  readonly conductor = computed(() => {
    const r = this.resumen();
    return r ? conductorDe(r) : null;
  });
  readonly titulo = computed(() => {
    const r = this.resumen();
    return r ? `Viáticos del viaje Nº ${r.numero}` : 'Viáticos del viaje';
  });
  readonly subtitulo = computed(() => {
    const r = this.resumen();
    return r ? subtituloViaticos(r, this.hoyIso) : '';
  });
  readonly vacio = computed(() => {
    const r = this.resumen();
    return !!r && sinNadaAnotado(r);
  });
  readonly resultado = computed(() => {
    const r = this.resumen();
    return r ? resultadoViaticos(r) : null;
  });
  readonly cuadres = computed(() => {
    const r = this.resumen();
    return r ? cuadresViaticos(r) : null;
  });
  readonly acciones = computed(() => {
    const r = this.resumen();
    return r ? accionesViaticos(r, (accion) => this.puede(accion)) : null;
  });
  readonly notaViejos = computed(() => {
    const r = this.resumen();
    return r ? notaViaticosViejos(r) : null;
  });
  readonly entregas = computed(
    () => (this.resumen()?.movimientos ?? []).filter((m) => m.tipo === 'entrega' && !esTraspaso(m)).length,
  );
  /** Salidas de la lista (devoluciones y lo que pasó a otro viaje): las que suma «Devuelto». */
  readonly hayDevoluciones = computed(() => (this.resumen()?.movimientos ?? []).some(esDevolucion));
  /** Lo que de verdad volvió a la caja (sin lo que pasó a otro viaje), en centavos. */
  readonly devueltoALaCajaCts = computed(() => cts(this.resumen()?.devuelto) - cts(this.resumen()?.pasado));
  readonly hayTraspasos = computed(() => (this.resumen()?.movimientos ?? []).some(esTraspaso));
  readonly etiquetaDevuelto = computed(() => {
    if (cts(this.resumen()?.pasado) <= 0) return 'Devuelto';
    return this.devueltoALaCajaCts() > 0 ? 'Devuelto o pasado a otro viaje' : 'Pasado a otro viaje';
  });
  /** «Pagarle $ 50.000»: la cifra que el diálogo va a llenar. */
  readonly textoPagar = computed(() => `Pagarle ${pesosDeCts(cts(this.resumen()?.puesto_de_mas))}`);
  readonly textoEntregar = computed(() => (cts(this.resumen()?.entregado) > 0 ? 'Entregar más' : 'Entregar viáticos'));
  readonly textoPrincipal = computed(() => {
    const p = this.acciones()?.principal;
    return p === 'entregar' ? 'Entregar viáticos' : p === 'anotar' ? 'Anotar gasto' : '';
  });
  /**
   * Sin permiso para corregir ni borrar, quien anota necesita saber cómo arreglar un error (el
   * lápiz y la papelera simplemente no salen).
   */
  readonly notaSinPermisos = computed(() => {
    const a = this.acciones();
    return !!a && a.anotar && !a.corregirGasto && !a.eliminarGasto && (this.resumen()?.gastos.length ?? 0) > 0;
  });

  private readonly campoFoto = viewChild<ElementRef<HTMLInputElement>>('campoFoto');
  /** El gasto al que se le está subiendo la foto desde la lista. */
  private gastoDeLaFoto: VehiculoGasto | null = null;
  readonly subiendoFotoDe = signal<string | null>(null);
  private consulta = 0;

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    const mia = ++this.consulta;
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const r = await firstValueFrom(this.servicio.obtener(this.id()));
      if (mia !== this.consulta) return;
      this.resumen.set(r);
    } catch (err) {
      if (mia !== this.consulta) return;
      this.resumen.set(null);
      this.errorCarga.set(
        detalleDeError(err, 'No se pudieron cargar los viáticos del viaje. Revise la conexión e intente de nuevo.'),
      );
    } finally {
      if (mia === this.consulta) this.cargando.set(false);
    }
  }

  // ------------------------------------------------------- ayudas de la plantilla
  puede(accion: string): boolean {
    return this.auth.hasPermission('transporte', accion);
  }

  /** Centavos → pesos, para pasarlos por `money: true` (un entero / 100 da el decimal exacto). */
  pesos(c: number): number {
    return c / 100;
  }

  positivo(valor: unknown): boolean {
    return cts(valor as string) > 0;
  }

  esPrincipal(accion: AccionPrincipalViaticos): boolean {
    return this.acciones()?.principal === accion;
  }

  // ---------------------------------------------------------------- acciones
  /** El botón flotante del celular: lo mismo que el botón relleno del PC. */
  hacerPrincipal(): void {
    const p = this.acciones()?.principal;
    if (p === 'entregar') this.abrirMovimiento('entrega');
    else if (p === 'anotar') this.anotarGasto();
  }

  abrirMovimiento(modo: ModoMovimientoViatico): void {
    const r = this.resumen();
    if (!r) return;
    this.dialog
      .open(ViaticosMovimientoDialog, { data: { modo, resumen: r }, width: '560px' })
      .afterClosed()
      .subscribe((guardado?: ViaticoMovimiento) => {
        if (!guardado) return;
        const c = this.conductor() ?? 'el conductor';
        const texto =
          modo === 'pasar'
            ? `Pasó al viaje Nº ${r.siguiente?.numero}`
            : modo === 'traer'
              ? `Llegó del viaje Nº ${r.anterior?.numero}`
              : modo === 'devolucion' ? 'Devolución registrada' : modo === 'pago' ? `Pago a ${c} anotado` : 'Entrega registrada';
        this.snackbar.open(texto, 'OK', { duration: 3000 });
        void this.cargar();
      });
  }

  anotarGasto(): void {
    this.abrirGasto();
  }

  corregirGasto(gasto: VehiculoGasto): void {
    this.abrirGasto(gasto);
  }

  private abrirGasto(item?: VehiculoGasto): void {
    const r = this.resumen();
    if (!r) return;
    this.dialog
      .open(ViaticosGastoDialog, {
        data: { resumen: r, item, alGuardar: () => void this.cargar() },
        width: '600px',
      })
      .afterClosed()
      .subscribe((anotados?: number) => {
        if (!anotados) return;
        const texto = item ? 'Gasto corregido' : anotados > 1 ? `${anotados} gastos anotados` : 'Gasto anotado';
        this.snackbar.open(texto, 'OK', { duration: 3000 });
        void this.cargar();
      });
  }

  eliminarGasto(gasto: VehiculoGasto): void {
    const r = this.resumen();
    if (!r) return;
    this.dialog
      .open(ConfirmDialog, {
        data: { titulo: 'Eliminar gasto de viáticos', mensaje: mensajeEliminarGasto(r, gasto), accion: 'Eliminar', peligro: true },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarGasto(r.viaje_id, gasto.id));
          this.snackbar.open('Gasto eliminado', 'OK', { duration: 3000 });
          void this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el gasto');
        }
      });
  }

  eliminarMovimiento(m: ViaticoMovimiento): void {
    const r = this.resumen();
    // La misma pregunta del servidor: con motivo, el botón ya sale deshabilitado.
    if (!r || motivoParaNoEliminar(m)) return;
    const devolucion = esDevolucion(m);
    const traspaso = esTraspaso(m);
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: traspaso ? 'Deshacer el paso entre viajes' : devolucion ? 'Eliminar devolución' : 'Eliminar entrega de viáticos',
          mensaje: mensajeEliminarMovimiento(r, m),
          accion: traspaso ? 'Deshacer' : 'Eliminar',
          peligro: true,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.eliminarMovimiento(r.viaje_id, m.id));
          this.snackbar.open(traspaso ? 'La plata volvió al viaje de antes' : devolucion ? 'Devolución eliminada' : 'Entrega eliminada', 'OK', { duration: 3000 });
          void this.cargar();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el movimiento');
        }
      });
  }

  // ------------------------------------------------------------------ fotos
  /** Abre el selector de archivos para la foto de un gasto de la lista. */
  elegirFoto(gasto: VehiculoGasto): void {
    const campo = this.campoFoto()?.nativeElement;
    if (!campo) return;
    this.gastoDeLaFoto = gasto;
    campo.value = '';
    campo.click();
  }

  async subirFoto(evento: Event): Promise<void> {
    const r = this.resumen();
    const gasto = this.gastoDeLaFoto;
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    this.gastoDeLaFoto = null;
    if (!r || !gasto || !archivo) return;
    this.subiendoFotoDe.set(gasto.id);
    try {
      await firstValueFrom(this.servicio.subirFoto(r.viaje_id, gasto.id, archivo));
      this.snackbar.open('Foto subida', 'OK', { duration: 3000 });
      void this.cargar();
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible subir la foto');
    } finally {
      this.subiendoFotoDe.set(null);
    }
  }
}
