import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, NgZone, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatRadioChange, MatRadioModule } from '@angular/material/radio';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import {
  TelegramAvisosModo,
  TelegramCodigo,
  TelegramEstado,
  TelegramInvitado,
  TelegramMiVinculo,
  TelegramViajeEnCurso,
  TelegramVinculo,
  TelegramWebhookEstado,
} from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { enHoraDeColombia, fechaEnHoraDeColombia } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { PageHeader } from '../../shared/page-header';
import { ESTILOS_TABLAS } from './estilos-transporte';
import { TelegramCodigoDialog, TelegramCodigoData, horaDeColombia, venceEnPalabras } from './telegram-codigo.dialog';
import { TelegramGastoIaCard } from './telegram-gasto-ia.card';
import { TelegramService } from './telegram.service';

// ------------------------------------------------------------------------ textos puros

/** «@pedro87 · Pedro Pérez», «@pedro87», «Pedro Pérez» o «—». */
export function telegramDe(usuario: string | null | undefined, nombre: string | null | undefined): string {
  const arroba = usuario ? `@${usuario.replace(/^@/, '')}` : '';
  return [arroba, nombre?.trim() ?? ''].filter(Boolean).join(' · ') || '—';
}

/** «@pedro87 (Pedro Pérez)», para preguntar «¿Es usted …?». */
export function quienEs(mi: Pick<TelegramMiVinculo, 'telegram_usuario' | 'telegram_nombre'>): string {
  const arroba = mi.telegram_usuario ? `@${mi.telegram_usuario.replace(/^@/, '')}` : '';
  const nombre = mi.telegram_nombre?.trim() ?? '';
  if (arroba && nombre) return `${arroba} (${nombre})`;
  return arroba || nombre || 'este Telegram';
}

/**
 * «#12 a Bogotá», y si tiene varios en curso «#12 a Bogotá (y 1 más en curso)»: con varios, el bot
 * le pregunta al conductor en cuál anota. Null = el bot no le encuentra viaje.
 */
export function textoViajeEnCurso(viaje: TelegramViajeEnCurso | null, enCurso: number): string | null {
  if (!viaje) return null;
  const mas = enCurso - 1;
  return `#${viaje.numero} a ${viaje.destino}` + (mas > 0 ? ` (y ${mas} más en curso)` : '');
}

/** «Lácteos El Prado S.A.S.» → «Lácteos El Prado»: el mismo nombre corto que usa el bot. */
export function nombreCortoEmpresa(nombre: string | null | undefined): string {
  const corto = (nombre ?? '')
    .trim()
    .replace(/[\s,]+(s\.?\s?a\.?\s?s\.?|ltda\.?|s\.?\s?a\.?|e\.?\s?u\.?|s\.?\s?en\s?c\.?)$/i, '')
    .trim();
  return corto || 'la empresa';
}

/** Milisegundos de un instante del servidor; sin zona escrita es UTC (el criterio de date-utils). */
function instante(valor: string | null | undefined): number | null {
  if (!valor) return null;
  const conZona = /(Z|[+-]\d{2}:?\d{2})$/.test(valor) ? valor : `${valor}Z`;
  const ms = new Date(conZona).getTime();
  return isNaN(ms) ? null : ms;
}

/** La preferencia de avisos, con lo que de verdad pasa en cada caso. */
export const OPCIONES_AVISOS: ReadonlyArray<{ valor: TelegramAvisosModo; etiqueta: string; detalle: string }> = [
  { valor: 'cada_gasto', etiqueta: 'Cada gasto', detalle: 'Un mensaje por cada gasto que se anote, sin sonido.' },
  { valor: 'resumen', etiqueta: 'Un resumen al día', detalle: 'Un solo mensaje a las 8 p. m. con lo que se anotó ese día.' },
  { valor: 'ninguno', etiqueta: 'Ninguno por gasto', detalle: 'No le llega nada por los gastos anotados.' },
];

/**
 * «Transporte > Telegram» (/transporte/telegram): los conductores le mandan los gastos del viaje al
 * bot (escritos, en foto o en nota de voz) y Lactis los anota en los viáticos del viaje en curso a su
 * nombre. Aquí se vinculan, se ve si el bot les encuentra el viaje y cada usuario decide si recibe
 * los avisos en su propio Telegram.
 *
 * De arriba abajo: los avisos de configuración (sin bot, todo lo que crea enlaces queda apagado),
 * la tarjeta del bot para el administrador general, «Sus avisos», «Conductores vinculados»,
 * «Enlaces sin usar» y «¿Cómo funciona?». Un solo botón relleno: «Vincular conductor» (en el
 * celular, el flotante). Ningún botón se ofrece si el servidor lo rechazaría: crear un enlace de
 * conductor pide transporte:editar; desvincular y anular, transporte:eliminar. Desvincular y anular
 * siguen disponibles aunque el bot esté apagado: cortar un acceso no debe depender de las llaves.
 */
@Component({
  selector: 'app-telegram-page',
  imports: [
    RouterLink, ReactiveFormsModule,
    MatCardModule, MatTableModule, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule,
    MatRadioModule, MatFormFieldModule, MatSelectModule,
    PageHeader, HasPermissionDirective,
    TelegramGastoIaCard,
  ],
  templateUrl: './telegram.page.html',
  styles: [ESTILOS_TABLAS, `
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

    /* — invitados a los avisos — */
    .invitados { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--mat-sys-outline-variant); }
    .invitados h3 { margin: 0 0 4px; font-size: 1rem; font-weight: 500; }
    .invitado {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .invitado .quien { flex: 1 1 220px; display: flex; flex-direction: column; min-width: 0; }
    .invitado .nombre { font-weight: 500; overflow-wrap: anywhere; }
    .invitado .detalle { font-size: 0.85rem; color: var(--mat-sys-on-surface-variant); }
    .invitado .modo-invitado { width: 190px; }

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
    .aviso-estado.grave { border-left-color: var(--mat-sys-error); }
    .aviso-estado p { margin: 0; }
    .aviso-estado mat-icon { flex: none; color: var(--mat-sys-on-surface-variant); }

    /* — tarjetas («Sus avisos» y la del bot) — */
    .tarjeta {
      margin: 0 0 16px;
      padding: 16px 18px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      box-shadow: none;
    }
    .tarjeta h2 { margin: 0 0 8px; font-size: 1.1rem; font-weight: 500; }
    .tarjeta p { margin: 0 0 6px; font-size: 0.92rem; line-height: 1.45; }
    .tarjeta .nota { font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
    .tarjeta .url { font-family: ui-monospace, Consolas, monospace; font-size: 0.82rem; overflow-wrap: anywhere; }
    .tarjeta ul { margin: 4px 0 8px; padding-left: 20px; font-size: 0.85rem; }
    .acciones-tarjeta { display: flex; flex-wrap: wrap; gap: 8px 12px; margin-top: 12px; }
    .opciones-avisos { display: flex; flex-direction: column; gap: 4px; margin: 8px 0 4px; }
    .opciones-avisos .detalle { display: block; font-size: 0.8rem; color: var(--mat-sys-on-surface-variant); }
    .pendiente-aparte { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--mat-sys-outline-variant); }

    /* — listas — */
    .seccion-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 24px 0 8px;
      h2 { margin: 0; font-size: 1.1rem; font-weight: 500; }
    }
    .lista { background: var(--mat-sys-surface); }
    .lista-vacia { margin: 0; padding: 18px 16px; color: var(--mat-sys-on-surface-variant); }
    .sin-viaje { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-error); }
    .sin-viaje mat-icon { font-size: 18px; width: 18px; height: 18px; }
    a.viaje { color: var(--mat-sys-primary); }
    .nota-lista { margin: 8px 0 0; font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
    @media (min-width: 701px) {
      :host .lista td.mat-mdc-cell { padding-top: 8px; padding-bottom: 8px; }
      :host .lista th.c-fecha, :host .lista td.c-fecha { width: 120px; }
      :host .lista th.c-hora, :host .lista td.c-hora { width: 150px; }
    }

    .explicacion-telegram { margin-top: 24px; }

    @media (max-width: 700px) {
      .tarjeta { padding: 14px; }
      .acciones-tarjeta button { flex: 1 1 auto; min-height: 44px; }
      :host .lista-vacia { padding: 8px 2px 16px; }
    }
  `],
})
export class TelegramPage implements OnInit {
  private readonly servicio = inject(TelegramService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly auth = inject(AuthService);
  private readonly documento = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zona = inject(NgZone);

  readonly estado = signal<TelegramEstado | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);

  readonly webhook = signal<TelegramWebhookEstado | null>(null);
  readonly errorWebhook = signal<string | null>(null);
  readonly ocupadoWebhook = signal(false);
  /** Una acción de «Sus avisos» en vuelo (confirmar, no soy yo, dejar de recibir). */
  readonly ocupadoMio = signal(false);
  /** El invitado cuya preferencia se está guardando (para no aceptar otro cambio a la vez). */
  readonly guardandoInvitado = signal<string | null>(null);
  readonly avisos = new FormControl<TelegramAvisosModo>('cada_gasto', { nonNullable: true });

  readonly columnasVinculos = ['conductor', 'telegram', 'viaje', 'vinculado', 'ultimo', 'acciones'];
  readonly columnasCodigos = ['conductor', 'vence', 'acciones'];
  /** Para la plantilla. */
  readonly opcionesAvisos = OPCIONES_AVISOS;
  readonly telegramDe = telegramDe;
  readonly quienEs = quienEs;
  readonly textoViajeEnCurso = textoViajeEnCurso;
  readonly venceEnPalabras = venceEnPalabras;
  readonly horaDeColombia = horaDeColombia;
  readonly enHoraDeColombia = enHoraDeColombia;
  readonly fechaEnHoraDeColombia = fechaEnHoraDeColombia;

  /** Sin bot o sin la empresa habilitada no se crean enlaces (el servidor diría 422). */
  readonly puedeCrearEnlaces = computed(() => {
    const e = this.estado();
    return !!e && e.bot_configurado && e.habilitado;
  });
  /**
   * El Telegram propio que HOY recibe los avisos. Puede convivir con un pendiente (alguien abrió el
   * enlace propio y falta confirmar): mientras tanto este sigue recibiendo, y la tarjeta lo muestra
   * con su preferencia y «Dejar de recibir». Si el servidor no lo manda (uno de antes), es
   * `mi_vinculo` cuando está activo.
   */
  readonly miActivo = computed<TelegramMiVinculo | null>(() => {
    const e = this.estado();
    if (!e) return null;
    return e.mi_vinculo_activo ?? (e.mi_vinculo?.estado === 'activo' ? e.mi_vinculo : null);
  });
  /** El Telegram propio por confirmar («¿Es usted …?»), o null. */
  readonly miPendiente = computed<TelegramMiVinculo | null>(() => {
    const mi = this.estado()?.mi_vinculo;
    return mi?.estado === 'pendiente' ? mi : null;
  });

  /** Los invitados a los avisos (sin usuario de Lactis) y sus enlaces sin usar. */
  readonly invitados = computed<TelegramInvitado[]>(() => this.estado()?.invitados ?? []);
  readonly invitaciones = computed<TelegramCodigo[]>(() => this.estado()?.invitaciones_pendientes ?? []);
  /** ¿Ya no caben más? (el servidor diría 422). */
  readonly cupoInvitadosLleno = computed(() => {
    const max = this.estado()?.max_invitados ?? 0;
    return max > 0 && this.invitados().length + this.invitaciones().length >= max;
  });

  /** El nombre corto de la empresa activa, para «… plata que {empresa} le debe». */
  readonly empresa = computed(() => {
    const activa = this.auth.empresaActiva();
    return nombreCortoEmpresa(this.auth.empresasDisponibles().find((e) => e.id === activa)?.nombre);
  });

  /**
   * A quién se le mandan los mensajes, con los servicios que el servidor dice que usa: así el
   * párrafo no nombra un servicio que no está configurado.
   */
  readonly textoPrivacidad = computed(() => {
    const e = this.estado();
    const habla = e?.habla_servicio ?? null;
    const base = this.privacidadIa();
    if (!habla) {
      return base;
    }
    return (
      `${base} Cuando un conductor manda una nota de voz, la respuesta del bot también se envía a ${habla}, que la ` +
      'convierte en voz; esa respuesta puede llevar lo anotado, el saldo y el viaje, pero no el nombre del conductor ni el de su empresa.'
    );
  });

  private readonly privacidadIa = computed(() => {
    const e = this.estado();
    const ia = e?.ia_servicio ?? null;
    const voz = e?.voz_servicio ?? null;
    const cierre = 'Lactis no le envía el nombre del conductor, el de su empresa, los saldos ni los viajes.';
    const inicio =
      'Para entender los mensajes, Lactis envía el texto, las fotos de los recibos y las notas de voz que mandan los conductores';
    if (ia && (!voz || voz === ia)) {
      const que = voz ? 'que lee el gasto y pasa las notas de voz a texto' : 'que lee el gasto';
      return `${inicio} a ${ia}, un servicio de inteligencia artificial ${que}. ${cierre}`;
    }
    if (ia && voz) {
      return (
        `${inicio} a servicios de inteligencia artificial: ${ia}, que lee el gasto, y ${voz}, que pasa las notas de voz ` +
        `a texto y solo recibe el audio. ${cierre.replace('le envía', 'les envía')}`
      );
    }
    return `${inicio} al servicio de inteligencia artificial que esté configurado en el servidor. ${cierre}`;
  });

  /**
   * Cambia cuando vence el plazo para confirmar el Telegram propio, para que la tarjeta deje de
   * ofrecer «Confirmar» (que el servidor ya rechazaría) aunque nadie toque nada.
   */
  private readonly ahora = signal(Date.now());
  private temporizadorVence: ReturnType<typeof setTimeout> | null = null;

  private consulta = 0;

  ngOnInit(): void {
    void this.cargar();
    // Lo de aquí cambia desde Telegram (un conductor usa su enlace, alguien abre el enlace propio):
    // al volver a la pestaña se recarga sola. Para lo demás está «Actualizar».
    const alVolver = (): void => {
      if (this.documento.visibilityState !== 'hidden') void this.cargar();
    };
    this.documento.addEventListener('visibilitychange', alVolver);
    this.destroyRef.onDestroy(() => {
      this.documento.removeEventListener('visibilitychange', alVolver);
      if (this.temporizadorVence) clearTimeout(this.temporizadorVence);
    });
  }

  /** ¿Se ofrece «Vincular conductor»? Pide transporte:editar y el bot listo para la empresa. */
  /** Invitar y cambiar los avisos de un invitado piden transporte:editar (y un servidor que lo sepa hacer). */
  puedeEditarInvitados(): boolean {
    return this.auth.hasPermission('transporte', 'editar') && !!this.estado()?.max_invitados;
  }

  puedeInvitar(): boolean {
    return this.puedeEditarInvitados() && this.puedeCrearEnlaces() && !this.cupoInvitadosLleno();
  }

  etiquetaAvisos(modo: TelegramAvisosModo): string {
    return OPCIONES_AVISOS.find((o) => o.valor === modo)?.etiqueta ?? modo;
  }

  puedeVincularConductor(): boolean {
    return this.auth.hasPermission('transporte', 'editar') && this.puedeCrearEnlaces();
  }

  private programarVencimiento(mi: TelegramMiVinculo | null): void {
    if (this.temporizadorVence) clearTimeout(this.temporizadorVence);
    this.temporizadorVence = null;
    this.ahora.set(Date.now());
    const limite = mi?.estado === 'pendiente' ? instante(mi.confirmar_antes_de) : null;
    if (limite === null) return;
    const falta = limite - Date.now();
    if (falta <= 0) return;
    // Fuera de la zona de Angular: un temporizador de media hora adentro dejaría la app «sin
    // estabilizarse» todo ese tiempo. Al vencer vuelve a entrar para repintar.
    this.zona.runOutsideAngular(() => {
      this.temporizadorVence = setTimeout(() => {
        this.temporizadorVence = null;
        this.zona.run(() => this.ahora.set(Date.now()));
      }, falta + 50);
    });
  }

  async cargar(): Promise<void> {
    const mia = ++this.consulta;
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const e = await firstValueFrom(this.servicio.estado());
      if (mia !== this.consulta) return;
      this.estado.set(e);
      this.programarVencimiento(this.miPendiente());
      const activo = this.miActivo();
      if (activo) this.avisos.setValue(activo.avisos_modo, { emitEvent: false });
      if (e.es_superadmin && !this.webhook()) void this.cargarWebhook();
    } catch (err) {
      if (mia !== this.consulta) return;
      this.estado.set(null);
      this.errorCarga.set(detalleDeError(err, 'No se pudo cargar lo de Telegram. Revise la conexión e intente de nuevo.'));
    } finally {
      if (mia === this.consulta) this.cargando.set(false);
    }
  }

  // ------------------------------------------------------- ayudas de la plantilla
  /** ¿Ya pasó el plazo para confirmar el Telegram propio? (el barrido del servidor lo quita después) */
  vencido(mi: TelegramMiVinculo): boolean {
    this.ahora(); // para que se vuelva a evaluar cuando vence el plazo
    const limite = instante(mi.confirmar_antes_de);
    return limite !== null && limite <= Date.now();
  }

  textoConexion(w: TelegramWebhookEstado): string {
    if (w.url_registrada) return 'Conectado';
    // Sin URL y con error: o Telegram no contestó o algo falló al consultarlo. No se sabe.
    return w.ultimo_error_telegram ? 'No se pudo saber si está conectado' : 'Sin conectar';
  }

  // --------------------------------------------------------------- vincular
  vincularConductor(nombre?: string | null): void {
    this.abrirCodigo({ modo: 'conductor', nombre: nombre ?? null });
  }

  vincularMio(): void {
    this.abrirCodigo({ modo: 'mio' });
  }

  invitarAlguien(): void {
    if (!this.puedeInvitar()) return;
    this.abrirCodigo({ modo: 'invitado' });
  }

  private abrirCodigo(data: TelegramCodigoData): void {
    if (!this.puedeCrearEnlaces()) return;
    this.dialog
      .open(TelegramCodigoDialog, { data, width: '560px' })
      .afterClosed()
      .subscribe((creado?: boolean) => {
        if (creado) void this.cargar();
      });
  }

  // ------------------------------------------------------------- sus avisos
  async confirmarMio(): Promise<void> {
    const mi = this.miPendiente();
    if (!mi || this.ocupadoMio()) return;
    this.ocupadoMio.set(true);
    try {
      // Con el id del pendiente: si ya no está, el servidor dice 404 en vez de «confirmar» el activo.
      const confirmado = await firstValueFrom(this.servicio.confirmarMiVinculo(mi.id));
      this.snackbar.open(`Listo: los avisos le llegan a ${quienEs(confirmado)}`, 'OK', { duration: 4000 });
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible confirmar su Telegram');
    } finally {
      this.ocupadoMio.set(false);
      void this.cargar();
    }
  }

  /** «No soy yo»: alguien más abrió su enlace. Ese Telegram queda sin vincular. */
  async noSoyYo(): Promise<void> {
    const mi = this.miPendiente();
    if (!mi || this.ocupadoMio()) return;
    this.ocupadoMio.set(true);
    try {
      // Solo el pendiente: el Telegram que ya recibía los avisos sigue igual.
      await firstValueFrom(this.servicio.desvincularMio(mi.id));
      this.snackbar.open('Listo: ese Telegram no quedó vinculado', 'OK', { duration: 4000 });
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible quitar ese Telegram');
    } finally {
      this.ocupadoMio.set(false);
      void this.cargar();
    }
  }

  dejarDeRecibir(): void {
    const mi = this.miActivo();
    if (!mi) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Dejar de recibir los avisos',
          mensaje: `Ya no le llegan a ${quienEs(mi)} los avisos de Telegram. Puede volver a vincularlo cuando quiera.`,
          accion: 'Dejar de recibir',
          peligro: false,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        this.ocupadoMio.set(true);
        try {
          // El id del activo: si hay un pendiente, ese no se toca (se confirma o se rechaza aparte).
          await firstValueFrom(this.servicio.desvincularMio(mi.id));
          this.snackbar.open('Ya no le llegan los avisos por Telegram', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible quitar su Telegram');
        } finally {
          this.ocupadoMio.set(false);
          void this.cargar();
        }
      });
  }

  async cambiarAvisos(evento: MatRadioChange): Promise<void> {
    const mi = this.miActivo();
    const nuevo = evento.value as TelegramAvisosModo;
    if (!mi || nuevo === mi.avisos_modo) return;
    this.avisos.disable({ emitEvent: false });
    try {
      // El servidor la guarda en el activo (y en el pendiente, si lo hay) y devuelve el activo.
      const actualizado = await firstValueFrom(this.servicio.cambiarMisAvisos(nuevo));
      const e = this.estado();
      if (e) {
        const pendiente = e.mi_vinculo?.estado === 'pendiente' ? e.mi_vinculo : null;
        this.estado.set({
          ...e,
          mi_vinculo: pendiente ? { ...pendiente, avisos_modo: actualizado.avisos_modo } : actualizado,
          mi_vinculo_activo: actualizado,
        });
      }
      this.avisos.setValue(actualizado.avisos_modo, { emitEvent: false });
      this.snackbar.open('Preferencia guardada', 'OK', { duration: 3000 });
    } catch (err) {
      // El radio ya muestra lo que tocó: se devuelve a lo que de verdad quedó guardado.
      this.avisos.setValue(mi.avisos_modo, { emitEvent: false });
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar la preferencia');
    } finally {
      this.avisos.enable({ emitEvent: false });
    }
  }

  // ------------------------------------------------------------- invitados
  async cambiarAvisosInvitado(i: TelegramInvitado, modo: TelegramAvisosModo, selector?: MatSelect): Promise<void> {
    if (modo === i.avisos_modo) return;
    // El selector ya muestra lo que tocó. Si no se guarda, vuelve a lo que había: recargar
    // no basta, porque trae el mismo valor y Angular no le vuelve a escribir.
    const deshacer = (): void => {
      if (selector) selector.value = i.avisos_modo;
    };
    if (this.guardandoInvitado()) {
      deshacer();
      return;
    }
    this.guardandoInvitado.set(i.id);
    try {
      const actualizado = await firstValueFrom(this.servicio.cambiarAvisosInvitado(i.id, modo));
      const e = this.estado();
      if (e) {
        this.estado.set({
          ...e,
          invitados: (e.invitados ?? []).map((x) => (x.id === actualizado.id ? actualizado : x)),
        });
      }
      this.snackbar.open(`Preferencia de ${i.invitado_nombre} guardada`, 'OK', { duration: 3000 });
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar la preferencia');
      deshacer();
      // Y se recarga por si otro la cambió mientras tanto.
      void this.cargar();
    } finally {
      this.guardandoInvitado.set(null);
    }
  }

  quitarInvitado(i: TelegramInvitado): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: `Quitarle los avisos a ${i.invitado_nombre}`,
          mensaje: `A ${i.invitado_nombre} ya no le llegan los avisos de los gastos. El bot le avisa en Telegram que ya no los recibe.`,
          accion: 'Quitar',
          peligro: true,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.desvincular(i.id));
          this.snackbar.open(`${i.invitado_nombre} ya no recibe los avisos`, 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible quitarle los avisos');
        } finally {
          void this.cargar();
        }
      });
  }

  // ------------------------------------------------------------ conductores
  desvincular(v: TelegramVinculo): void {
    const n = v.conductor_nombre ?? 'este conductor';
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: `Desvincular a ${n}`,
          mensaje: `${n} ya no podrá mandarle gastos al bot. Lo que ya se anotó no se borra.`,
          accion: 'Desvincular',
          peligro: true,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.desvincular(v.id));
          this.snackbar.open(`${n} quedó desvinculado`, 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible desvincularlo');
        } finally {
          void this.cargar();
        }
      });
  }

  anular(c: TelegramCodigo): void {
    const invitado = c.tipo === 'invitado';
    const n = (invitado ? c.invitado_nombre : c.conductor_nombre) ?? (invitado ? 'esa persona' : 'el conductor');
    const otro = invitado
      ? this.puedeEditarInvitados() && this.puedeCrearEnlaces()
        ? ' Si lo necesita, cree otro con «Invitar a alguien».'
        : ''
      : this.puedeVincularConductor()
        ? ' Si lo necesita, cree otro con «Vincular conductor».'
        : '';
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Anular enlace',
          mensaje: `El enlace que creó para ${n} deja de servir.` + otro,
          accion: 'Anular',
          peligro: true,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.anularCodigo(c.id));
          this.snackbar.open('Enlace anulado', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible anular el enlace');
        } finally {
          void this.cargar();
        }
      });
  }

  // ------------------------------------------------- bot (administrador general)
  async cargarWebhook(): Promise<void> {
    this.errorWebhook.set(null);
    try {
      this.webhook.set(await firstValueFrom(this.servicio.webhook()));
    } catch (err) {
      this.errorWebhook.set(detalleDeError(err, 'No se pudo consultar el estado del bot.'));
    }
  }

  async conectarBot(): Promise<void> {
    if (this.ocupadoWebhook()) return;
    this.ocupadoWebhook.set(true);
    try {
      const w = await firstValueFrom(this.servicio.conectarBot());
      this.webhook.set(w);
      this.errorWebhook.set(null);
      this.snackbar.open(w.url_registrada ? 'Bot conectado' : 'Telegram recibió la orden; revise el estado', 'OK', {
        duration: 4000,
      });
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible conectar el bot');
    } finally {
      this.ocupadoWebhook.set(false);
    }
  }

  desconectarBot(): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Desconectar el bot',
          mensaje:
            'Telegram deja de mandarle a Lactis los mensajes del bot, para todas las empresas. Mientras esté ' +
            'desconectado, ningún conductor puede anotar gastos por Telegram. No se borra nada.',
          accion: 'Desconectar',
          peligro: true,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        this.ocupadoWebhook.set(true);
        try {
          this.webhook.set(await firstValueFrom(this.servicio.desconectarBot()));
          this.errorWebhook.set(null);
          this.snackbar.open('Bot desconectado', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible desconectar el bot');
        } finally {
          this.ocupadoWebhook.set(false);
        }
      });
  }
}
