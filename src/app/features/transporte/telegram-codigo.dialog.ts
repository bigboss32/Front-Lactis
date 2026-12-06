import { Clipboard } from '@angular/cdk/clipboard';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { SugerenciaConductorTransporte, TelegramCodigoCreado } from '../../core/models';
import { compartirWhatsApp } from '../../shared/compartir';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { claveDeNombre } from './caja-calculos';
import { claveConductor, coincideFlexible } from './nombres-conductor';
import { TelegramService } from './telegram.service';

/**
 * - conductor: el enlace para que un conductor vincule su Telegram y le mande los gastos al bot.
 * - mio: el enlace propio del usuario que mira, para recibir los avisos (vence a los 30 minutos y
 *   después hay que confirmar en Lactis que ese Telegram es suyo).
 * - invitado: el enlace para que alguien SIN usuario de Lactis (el contador, un socio) reciba en su
 *   Telegram los avisos de los gastos anotados, sin botones.
 */
export type ModoCodigoTelegram = 'conductor' | 'mio' | 'invitado';

export interface TelegramCodigoData {
  modo: ModoCodigoTelegram;
  /** Para «Otro enlace» desde «Enlaces sin usar»: el nombre ya escrito. */
  nombre?: string | null;
}

// ------------------------------------------------------------------------ textos puros

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Colombia va siempre cinco horas atrás de UTC (no tiene horario de verano). */
const MS_COLOMBIA = -5 * 60 * 60_000;

/**
 * El instante corrido a hora de Colombia, para leerlo con los getters de UTC (así el reloj del
 * computador que mira no mete su propia zona). Lo que llega sin zona se toma como UTC, como lo
 * manda el servidor.
 */
function enColombia(instante: string): Date | null {
  const conZona = /(Z|[+-]\d{2}:?\d{2})$/.test(instante) ? instante : `${instante}Z`;
  const fecha = new Date(conZona);
  return isNaN(fecha.getTime()) ? null : new Date(fecha.getTime() + MS_COLOMBIA);
}

/** '2026-12-04T21:15:00Z' → '4:15 p. m.' (hora de Colombia), igual que escribe el bot. */
export function horaDeColombia(instante: string): string {
  const d = enColombia(instante);
  if (!d) return '';
  const h = d.getUTCHours();
  const minutos = `${d.getUTCMinutes()}`.padStart(2, '0');
  return `${h % 12 || 12}:${minutos} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/** '2026-12-06T21:15:00Z' → '6 dic a las 4:15 p. m.' (hora de Colombia). */
export function venceEnPalabras(instante: string): string {
  const d = enColombia(instante);
  if (!d) return '';
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} a las ${horaDeColombia(instante)}`;
}

/**
 * El mensaje que el dueño le manda al conductor por WhatsApp. Va paso a paso porque muchos
 * conductores todavía no tienen Telegram, y dice hasta cuándo sirve para que no lo guarden.
 */
export function textoWhatsApp(nombre: string, enlace: string, venceEn: string): string {
  return (
    `Hola ${nombre}. Para mandarme los gastos del viaje por Telegram: ` +
    '1) Si no tiene Telegram, instálelo desde la Play Store y cree su cuenta. ' +
    `2) Después abra este enlace: ${enlace} ` +
    '3) Toque INICIAR. ' +
    // La hora ya termina en punto («p. m.»): no se le pone otro.
    `El enlace es solo para usted y sirve hasta el ${venceEnPalabras(venceEn)}`
  );
}

/** El mensaje que el dueño le manda por WhatsApp a quien invita a recibir los avisos. */
export function textoWhatsAppInvitado(nombre: string, enlace: string, venceEn: string): string {
  return (
    `Hola ${nombre}. Para recibir por Telegram los gastos de viaje que anotan los conductores: ` +
    '1) Si no tiene Telegram, instálelo desde la Play Store y cree su cuenta. ' +
    `2) Después abra este enlace: ${enlace} ` +
    '3) Toque INICIAR. ' +
    `El enlace es solo para usted y sirve hasta el ${venceEnPalabras(venceEn)}`
  );
}

/**
 * El SVG del QR como dirección de imagen. Va por <img> y no por innerHTML: una imagen no ejecuta
 * nada de lo que traiga adentro, así que no hace falta saltarse el saneador de Angular.
 */
export function qrComoImagen(svg: string | null | undefined): string | null {
  if (!svg) return null;
  const bytes = new TextEncoder().encode(svg);
  let binario = '';
  for (const b of bytes) binario += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(binario)}`;
}

/**
 * Crea el enlace para vincular un Telegram y lo muestra UNA sola vez (en la base solo queda el
 * hash, así que no se puede volver a copiar).
 *
 * Conductor, paso 1: «¿Quién es?», con las sugerencias de los viajes y de los ya vinculados; acepta
 * un nombre nuevo. Avisa si ese nombre ya tiene Telegram (el anterior se cae cuando abra el nuevo)
 * o si todavía no hay viajes con él (el bot anota en el viaje en curso que lleve ese nombre).
 * Paso 2: el QR en pantallas anchas, el enlace en letra pequeña y «Enviar por WhatsApp» como botón
 * principal. NO se ofrece «Abrir en Telegram»: abrirlo en el celular del dueño vincularía SU
 * Telegram como si fuera el del conductor.
 *
 * Propio: se crea al abrir. En el celular el botón principal es «Abrir en Telegram»; en el PC, el QR.
 *
 * Una vez creado, el diálogo solo se cierra con «Listo» (ni con Esc ni tocando afuera): el enlace no
 * se vuelve a mostrar y perderlo por un toque de más obliga a crear otro. Cierra con `true` si creó
 * un enlace, para que la página recargue.
 */
@Component({
  selector: 'app-telegram-codigo',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatAutocompleteModule,
    MatButtonModule, MatIconModule, MatProgressSpinnerModule, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ titulo() }}</h2>
    <mat-dialog-content>
      @if (creado(); as c) {
        <!-- --------------------------------------------------------- paso 2: el enlace -->
        <p class="texto-fijo">{{ instrucciones() }}</p>
        @if (qr(); as src) {
          <figure class="qr solo-escritorio">
            <img [src]="src" width="200" height="200" alt="Código QR del enlace para vincular Telegram" />
            <figcaption>{{ pieQr() }}</figcaption>
          </figure>
        }
        <p class="enlace"><span class="etiqueta">Enlace:</span> <span class="url">{{ c.enlace }}</span></p>
        <p class="vence">Sirve hasta el {{ vence() }}</p>

        @if (c.ya_vinculado && c.conductor_nombre) {
          <p class="aviso" role="note">{{ avisoYaVinculadoDe(c.conductor_nombre) }}</p>
        }
        @if (esConductor && !c.tiene_viajes) {
          <p class="aviso" role="note">{{ AVISO_SIN_VIAJES }}</p>
        }

        <div class="acciones-enlace">
          @if (paraOtro) {
            <button mat-flat-button type="button" (click)="enviarPorWhatsApp()">
              <mat-icon>chat</mat-icon> Enviar por WhatsApp
            </button>
            @if (puedeCompartir) {
              <button mat-stroked-button type="button" (click)="compartir()">
                <mat-icon>share</mat-icon> Compartir
              </button>
            }
          } @else {
            <!-- En el celular es el botón principal; en el PC el principal es el QR. -->
            <a mat-flat-button class="solo-celular" [href]="c.enlace" target="_blank" rel="noopener">
              <mat-icon>send</mat-icon> Abrir en Telegram
            </a>
            <a mat-stroked-button class="solo-escritorio" [href]="c.enlace" target="_blank" rel="noopener">
              <mat-icon>send</mat-icon> Abrir en Telegram
            </a>
          }
          <button mat-stroked-button type="button" (click)="copiar()">
            <mat-icon>content_copy</mat-icon> Copiar enlace
          </button>
        </div>

        <p class="advertencia" role="note">{{ advertencia }}</p>
      } @else if (errorMio(); as error) {
        <!-- ------------------------------------------- el enlace propio no se pudo crear -->
        <p class="aviso" role="alert">{{ error }}</p>
      } @else if (esMio) {
        <p class="creando" aria-live="polite"><mat-spinner diameter="22" /> Creando su enlace…</p>
      } @else if (esInvitado) {
        <!-- ---------------------------------------------- paso 1: ¿a quién se invita? -->
        <p class="texto-fijo">
          Le llegan a su Telegram los gastos que anotan los conductores, sin botones: no necesita
          usuario de Lactis y no puede anotar, deshacer ni ver nada más.
        </p>
        <form id="form-telegram-codigo" (submit)="$event.preventDefault(); crear()">
          <mat-form-field class="campo-nombre">
            <mat-label>¿Cómo se llama?</mat-label>
            <input matInput [formControl]="nombre" maxlength="150" autocomplete="off" required cdkFocusInitial />
            <mat-hint>Así lo verá en la lista, por ejemplo «Ana (contadora)».</mat-hint>
            @if (nombre.invalid && nombre.touched) {
              <mat-error>Escriba el nombre de la persona</mat-error>
            }
          </mat-form-field>
        </form>
      } @else {
        <!-- ------------------------------------------------------ paso 1: ¿quién es? -->
        <p class="texto-fijo">
          Escriba el nombre como va en el «Conductor» de sus viajes: el bot le anota los gastos en el
          viaje en curso que lleve ese nombre.
        </p>
        <!-- (submit) y no (ngSubmit): sin [formGroup] ni FormsModule no hay directiva que emita
             ngSubmit, y el envío nativo recargaba la página sin crear el enlace. -->
        <form id="form-telegram-codigo" (submit)="$event.preventDefault(); crear()">
          <mat-form-field class="campo-nombre">
            <mat-label>¿Quién es?</mat-label>
            <input
              matInput
              [formControl]="nombre"
              [matAutocomplete]="auto"
              maxlength="150"
              autocomplete="off"
              required
              cdkFocusInitial
            />
            <mat-autocomplete #auto="matAutocomplete">
              @for (s of filtradas(); track s.nombre) {
                <mat-option [value]="s.nombre">
                  {{ s.nombre }}
                  @if (s.vinculado) {
                    <span class="nota-opcion"> · ya tiene Telegram</span>
                  }
                </mat-option>
              }
            </mat-autocomplete>
            <mat-hint>Puede escoger uno de la lista o escribir un nombre nuevo.</mat-hint>
            @if (nombre.invalid && nombre.touched) {
              <mat-error>Escriba el nombre del conductor</mat-error>
            }
          </mat-form-field>
        </form>
        @if (yaVinculadoAntes(); as n) {
          <p class="aviso" role="note">{{ avisoYaVinculadoDe(n) }}</p>
        }
        @if (sinViajesAntes()) {
          <p class="aviso" role="note">{{ AVISO_SIN_VIAJES }}</p>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (creado()) {
        <button mat-button type="button" (click)="listo()">Listo</button>
      } @else if (errorMio()) {
        <button mat-button mat-dialog-close type="button">Cerrar</button>
        <button mat-flat-button type="button" (click)="crearMio()">Reintentar</button>
      } @else if (paraOtro) {
        <button mat-button mat-dialog-close type="button" [disabled]="creando()">Cancelar</button>
        <button mat-flat-button type="submit" form="form-telegram-codigo" [disabled]="creando()">
          @if (creando()) {
            <app-spinner-boton /> Creando enlace…
          } @else {
            Crear enlace
          }
        </button>
      } @else {
        <button mat-button mat-dialog-close type="button">Cancelar</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    @media (min-width: 701px) { :host .solo-celular { display: none; } }
    @media (max-width: 700px) { :host .solo-escritorio { display: none; } }
    .texto-fijo { margin: 0 0 12px; font-size: 0.92rem; line-height: 1.45; }
    .campo-nombre { width: 100%; }
    .nota-opcion { color: var(--mat-sys-on-surface-variant); font-size: 0.85rem; }
    .aviso {
      margin: 8px 0;
      padding: 8px 12px;
      border-radius: 10px;
      border-left: 4px solid var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
      font-size: 0.85rem;
      line-height: 1.4;
    }
    .creando { display: flex; align-items: center; gap: 10px; margin: 8px 0; }
    .qr { margin: 0 0 12px; text-align: center; }
    /* Fondo blanco propio: el QR tiene que leerse igual con el tema oscuro. */
    .qr img { display: block; margin: 0 auto 6px; padding: 8px; border-radius: 8px; background: #fff; }
    .qr figcaption { font-size: 0.85rem; color: var(--mat-sys-on-surface-variant); }
    .enlace { margin: 0 0 4px; font-size: 0.82rem; line-height: 1.4; overflow-wrap: anywhere; }
    .enlace .etiqueta { color: var(--mat-sys-on-surface-variant); }
    .enlace .url { font-family: ui-monospace, Consolas, monospace; user-select: all; }
    .vence { margin: 0 0 8px; font-size: 0.85rem; color: var(--mat-sys-on-surface-variant); }
    .acciones-enlace { display: flex; flex-wrap: wrap; gap: 8px 12px; margin: 12px 0; }
    .advertencia { margin: 4px 0 0; font-size: 0.82rem; line-height: 1.4; color: var(--mat-sys-on-surface-variant); }
    @media (max-width: 700px) {
      .acciones-enlace > * { flex: 1 1 auto; min-height: 44px; }
    }
  `,
})
export class TelegramCodigoDialog {
  private readonly servicio = inject(TelegramService);
  private readonly dialogRef = inject(MatDialogRef<TelegramCodigoDialog>);
  private readonly snackbar = inject(MatSnackBar);
  private readonly clipboard = inject(Clipboard);

  readonly data = inject<TelegramCodigoData>(MAT_DIALOG_DATA);
  readonly esConductor = this.data.modo === 'conductor';
  readonly esInvitado = this.data.modo === 'invitado';
  readonly esMio = this.data.modo === 'mio';
  /** El enlace es para OTRA persona: se le manda (WhatsApp) y el QR va dirigido a ella. */
  readonly paraOtro = this.esConductor || this.esInvitado;

  readonly AVISO_SIN_VIAJES = 'Ojo: todavía no hay viajes con este conductor. Escriba su nombre igual en el viaje.';
  readonly advertencia = this.esConductor
    ? 'Este enlace no se vuelve a mostrar. Si se pierde, toque Vincular conductor otra vez con el mismo nombre y el anterior deja de servir.'
    : this.esInvitado
      ? 'Este enlace no se vuelve a mostrar. Si se pierde, toque Invitar a alguien otra vez con el mismo nombre y el anterior deja de servir.'
      : 'Este enlace no se vuelve a mostrar. Si se pierde, toque Vincular mi Telegram otra vez y el anterior deja de servir.';
  /** `navigator.share` solo existe en el celular (y en algunos navegadores de PC). */
  readonly puedeCompartir = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  readonly nombre = new FormControl(this.data.nombre ?? '', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(150), Validators.pattern(/\S/)],
  });
  private readonly nombreEscrito = toSignal(this.nombre.valueChanges, { initialValue: this.nombre.value });

  readonly sugerencias = signal<SugerenciaConductorTransporte[]>([]);
  /** Sin sugerencias cargadas no se avisa nada: «no hay viajes» sería una suposición. */
  private readonly sugerenciasCargadas = signal(false);
  readonly creando = signal(false);
  readonly creado = signal<TelegramCodigoCreado | null>(null);
  readonly errorMio = signal<string | null>(null);

  readonly titulo = computed(() => {
    const c = this.creado();
    if (this.esInvitado) return c?.invitado_nombre ? `Enlace para ${c.invitado_nombre}` : 'Invitar a recibir los avisos';
    if (!this.esConductor) return 'Vincular mi Telegram';
    return c?.conductor_nombre ? `Enlace para ${c.conductor_nombre}` : 'Vincular conductor';
  });
  readonly instrucciones = computed(() => {
    const c = this.creado();
    if (!c) return '';
    if (this.esInvitado) {
      return `Mándele este enlace a ${c.invitado_nombre ?? 'esa persona'}. Lo abre en su celular, toca INICIAR y desde ahí le llegan los avisos.`;
    }
    return this.esConductor
      ? `Mándele este enlace a ${c.conductor_nombre ?? 'el conductor'}. Él lo abre en su celular y toca INICIAR.`
      : 'Abra este enlace en el celular donde tiene Telegram y toque INICIAR. Después vuelva aquí y confirme que ese Telegram es suyo.';
  });
  readonly qr = computed(() => qrComoImagen(this.creado()?.qr_svg));
  /**
   * El pie del QR. En modo conductor va dirigido a él: si le dijera «Escanéelo» al dueño que tiene
   * la pantalla delante, este vincularía SU Telegram como si fuera el del conductor y el enlace
   * quedaría gastado.
   */
  readonly pieQr = computed(() => {
    const c = this.creado();
    if (this.esInvitado) {
      return `Que ${c?.invitado_nombre ?? 'esa persona'} lo escanee con la cámara de su celular, donde tiene Telegram.`;
    }
    return this.esConductor
      ? `Que ${c?.conductor_nombre ?? 'el conductor'} lo escanee con la cámara de su celular, donde tiene Telegram.`
      : 'Escanéelo con la cámara del celular donde tiene Telegram.';
  });
  readonly vence = computed(() => {
    const c = this.creado();
    return c ? venceEnPalabras(c.vence_en) : '';
  });

  /** Las sugerencias que contienen lo escrito (máximo 20, como el resto de autocompletados). */
  readonly filtradas = computed(() => {
    const texto = claveDeNombre(this.nombreEscrito());
    const todas = this.sugerencias();
    return (texto ? todas.filter((s) => claveDeNombre(s.nombre).includes(texto)) : todas).slice(0, 20);
  });
  /**
   * El vinculado que es el MISMO conductor para el bot (`claveConductor`: mayúsculas, espacios y
   * tildes no cuentan), como `ya_vinculado` del servidor al crear el enlace. Las sugerencias vienen
   * separadas por `claveDeNombre` («José» y «Jose» pueden ser dos), por eso se busca el vinculado.
   */
  readonly yaVinculadoAntes = computed(() => {
    const clave = claveConductor(this.nombreEscrito());
    if (!clave) return null;
    return this.sugerencias().find((s) => s.vinculado && claveConductor(s.nombre) === clave)?.nombre ?? null;
  });
  /**
   * «Todavía no hay viajes con este conductor», con la misma regla del servidor al crear el enlace:
   * hay viajes si algún nombre de viaje tiene la misma clave o coincide de forma flexible («Pedro»
   * ~ «Pedro Pérez», «Don Pedro» ~ «Pedro»). Así el aviso de antes no contradice al de después.
   */
  readonly sinViajesAntes = computed(() => {
    const escrito = this.nombreEscrito();
    const clave = claveConductor(escrito);
    if (!this.sugerenciasCargadas() || !clave) return false;
    return !this.sugerencias().some(
      (s) => s.tiene_viajes && (claveConductor(s.nombre) === clave || coincideFlexible(s.nombre, escrito)),
    );
  });

  constructor() {
    if (this.esConductor) {
      void this.cargarSugerencias();
    } else if (this.esMio) {
      void this.crearMio();
    }
  }

  avisoYaVinculadoDe(nombre: string): string {
    return `${nombre} ya tiene Telegram vinculado. Si genera otro enlace, el anterior deja de servir cuando él lo abra.`;
  }

  private async cargarSugerencias(): Promise<void> {
    try {
      const r = await firstValueFrom(this.servicio.sugerenciasConductores());
      this.sugerencias.set(r.conductores);
      this.sugerenciasCargadas.set(true);
    } catch {
      // Sin sugerencias igual se puede escribir el nombre a mano: no vale la pena un error.
    }
  }

  /** «Crear enlace» del paso 1 (conductor o invitado). */
  crear(): Promise<void> {
    return this.esInvitado ? this.crearInvitado() : this.crearConductor();
  }

  async crearInvitado(): Promise<void> {
    this.nombre.markAsTouched();
    if (this.nombre.invalid || this.creando()) return;
    this.creando.set(true);
    try {
      this.mostrar(await firstValueFrom(this.servicio.crearCodigoInvitado(this.nombre.value.trim())));
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible crear el enlace');
    } finally {
      this.creando.set(false);
    }
  }

  async crearConductor(): Promise<void> {
    this.nombre.markAsTouched();
    if (this.nombre.invalid || this.creando()) return;
    this.creando.set(true);
    try {
      this.mostrar(await firstValueFrom(this.servicio.crearCodigoConductor(this.nombre.value.trim())));
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible crear el enlace');
    } finally {
      this.creando.set(false);
    }
  }

  async crearMio(): Promise<void> {
    this.errorMio.set(null);
    this.creando.set(true);
    try {
      this.mostrar(await firstValueFrom(this.servicio.crearCodigoMio()));
    } catch (err) {
      this.errorMio.set(detalleDeError(err, 'No fue posible crear su enlace. Revise la conexión e intente de nuevo.'));
    } finally {
      this.creando.set(false);
    }
  }

  private mostrar(c: TelegramCodigoCreado): void {
    this.creado.set(c);
    // El enlace no se vuelve a mostrar: que solo se cierre con «Listo».
    this.dialogRef.disableClose = true;
  }

  listo(): void {
    this.dialogRef.close(true);
  }

  private mensaje(): string {
    const c = this.creado();
    if (!c) return '';
    return this.esInvitado
      ? textoWhatsAppInvitado(c.invitado_nombre ?? '', c.enlace, c.vence_en)
      : textoWhatsApp(c.conductor_nombre ?? '', c.enlace, c.vence_en);
  }

  /** Abre el WhatsApp del dueño con el texto listo; él escoge el contacto. Lactis no manda nada. */
  enviarPorWhatsApp(): void {
    if (this.creado()) compartirWhatsApp(this.mensaje());
  }

  async compartir(): Promise<void> {
    if (!this.creado()) return;
    try {
      await navigator.share({ title: 'Vincular Telegram', text: this.mensaje() });
    } catch (error) {
      // Cerrar el menú de compartir no es un error.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.snackbar.open('No se pudo compartir. Use «Copiar enlace».', 'OK', { duration: 5000 });
      }
    }
  }

  copiar(): void {
    const c = this.creado();
    if (!c) return;
    const ok = this.clipboard.copy(c.enlace);
    this.snackbar.open(
      ok ? 'Enlace copiado' : 'No se pudo copiar: mantenga oprimido el enlace y cópielo a mano.',
      'OK',
      { duration: ok ? 3000 : 6000 },
    );
  }
}
