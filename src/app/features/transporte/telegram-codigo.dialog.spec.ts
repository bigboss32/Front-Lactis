import { Clipboard } from '@angular/cdk/clipboard';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of, throwError } from 'rxjs';

import { SugerenciaConductorTransporte, TelegramCodigoCreado } from '../../core/models';
import {
  TelegramCodigoData,
  TelegramCodigoDialog,
  horaDeColombia,
  qrComoImagen,
  textoWhatsApp,
  textoWhatsAppInvitado,
  venceEnPalabras,
} from './telegram-codigo.dialog';
import { codigoCreado } from './telegram.service.spec';
import { TelegramService } from './telegram.service';

const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

describe('telegram-codigo: textos', () => {
  it('la hora va en hora de Colombia, como la escribe el bot', () => {
    expect(horaDeColombia('2026-12-04T21:15:00Z')).toBe('4:15 p. m.');
    expect(horaDeColombia('2026-12-04T05:05:00Z')).toBe('12:05 a. m.');
    // Sin zona escrita es UTC (así lo manda el servidor cuando la base no guarda la zona).
    expect(horaDeColombia('2026-12-04T17:00:00')).toBe('12:00 p. m.');
  });

  it('el vencimiento dice el día de Colombia, aunque en UTC ya sea el siguiente', () => {
    expect(venceEnPalabras('2026-12-07T02:30:00Z')).toBe('6 dic a las 9:30 p. m.');
    expect(venceEnPalabras('2026-01-15T14:00:00Z')).toBe('15 ene a las 9:00 a. m.');
  });

  it('el texto de WhatsApp es el acordado, con el enlace y hasta cuándo sirve', () => {
    expect(textoWhatsApp('Pedro', 'https://t.me/lactis_bot?start=abc', '2026-12-06T21:15:00Z')).toBe(
      'Hola Pedro. Para mandarme los gastos del viaje por Telegram: 1) Si no tiene Telegram, instálelo desde la ' +
        'Play Store y cree su cuenta. 2) Después abra este enlace: https://t.me/lactis_bot?start=abc 3) Toque ' +
        'INICIAR. El enlace es solo para usted y sirve hasta el 6 dic a las 4:15 p. m.',
    );
  });

  it('el QR va como imagen base64 y se puede leer de vuelta (también con tildes)', () => {
    expect(qrComoImagen(null)).toBeNull();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>Señal</title></svg>';
    const src = qrComoImagen(svg)!;
    expect(src.startsWith('data:image/svg+xml;base64,')).toBeTrue();
    const binario = atob(src.slice('data:image/svg+xml;base64,'.length));
    const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(svg);
  });
});

describe('TelegramCodigoDialog', () => {
  let fixture: ComponentFixture<TelegramCodigoDialog>;
  let ref: { close: jasmine.Spy; disableClose: boolean };
  let crearCodigoConductor: jasmine.Spy;
  let crearCodigoMio: jasmine.Spy;
  let crearCodigoInvitado: jasmine.Spy;
  let copiar: jasmine.Spy;
  let snack: jasmine.Spy;

  const SUGERENCIAS: SugerenciaConductorTransporte[] = [
    { nombre: 'Pedro Pérez', vinculado: true, tiene_viajes: true },
    { nombre: 'Yojan Ruiz', vinculado: false, tiene_viajes: true },
    { nombre: 'Carlos Mora', vinculado: false, tiene_viajes: false },
  ];

  const armar = async (
    data: TelegramCodigoData,
    opciones: {
      creado?: TelegramCodigoCreado;
      mio?: () => Observable<TelegramCodigoCreado>;
      sugerencias?: () => Observable<{ conductores: SugerenciaConductorTransporte[] }>;
    } = {},
  ): Promise<void> => {
    ref = { close: jasmine.createSpy('close'), disableClose: false };
    crearCodigoConductor = jasmine
      .createSpy('crearCodigoConductor')
      .and.callFake((nombre: string) => of(opciones.creado ?? codigoCreado({ conductor_nombre: nombre })));
    crearCodigoMio = jasmine
      .createSpy('crearCodigoMio')
      .and.callFake(opciones.mio ?? (() => of(codigoCreado({ tipo: 'usuario', conductor_nombre: null }))));
    crearCodigoInvitado = jasmine
      .createSpy('crearCodigoInvitado')
      .and.callFake((nombre: string) => of(codigoCreado({ tipo: 'invitado', conductor_nombre: null, invitado_nombre: nombre })));
    copiar = jasmine.createSpy('copy').and.returnValue(true);
    snack = jasmine.createSpy('snack');
    await TestBed.configureTestingModule({
      imports: [TelegramCodigoDialog, NoopAnimationsModule],
      providers: [
        {
          provide: TelegramService,
          useValue: {
            crearCodigoConductor,
            crearCodigoMio,
            crearCodigoInvitado,
            sugerenciasConductores: opciones.sugerencias ?? (() => of({ conductores: SUGERENCIAS })),
          },
        },
        { provide: MatDialogRef, useValue: ref },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatSnackBar, useValue: { open: snack } },
        { provide: Clipboard, useValue: { copy: copiar } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TelegramCodigoDialog);
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const texto = (): string => plano(raiz().textContent);
  const boton = (parte: string): HTMLElement | undefined =>
    Array.from(raiz().querySelectorAll<HTMLElement>('button, a')).find((b) => plano(b.textContent).includes(parte));
  const escribir = async (valor: string): Promise<void> => {
    const input = raiz().querySelector<HTMLInputElement>('input')!;
    input.value = valor;
    input.dispatchEvent(new Event('input'));
    await estabilizar();
  };

  // ------------------------------------------------------------------- conductor
  it('paso 1: pide el nombre y no deja crear un enlace sin nombre', async () => {
    await armar({ modo: 'conductor' });
    expect(texto()).toContain('Vincular conductor');
    expect(texto()).toContain('¿Quién es?');
    fixture.componentInstance.crearConductor();
    await estabilizar();
    expect(crearCodigoConductor).not.toHaveBeenCalled();
    expect(texto()).toContain('Escriba el nombre del conductor');
  });

  it('avisa si ese nombre ya tiene Telegram (sin importar mayúsculas ni espacios de más)', async () => {
    await armar({ modo: 'conductor' });
    await escribir('  pedro   PÉREZ ');
    expect(texto()).toContain(
      'Pedro Pérez ya tiene Telegram vinculado. Si genera otro enlace, el anterior deja de servir cuando él lo abra.',
    );
    expect(texto()).not.toContain('todavía no hay viajes');
  });

  it('avisa si todavía no hay viajes con ese conductor (nombre nuevo o sin viajes)', async () => {
    await armar({ modo: 'conductor' });
    await escribir('Carlos Mora');
    expect(texto()).toContain('Ojo: todavía no hay viajes con este conductor. Escriba su nombre igual en el viaje.');
    await escribir('Alguien Nuevo');
    expect(texto()).toContain('Ojo: todavía no hay viajes con este conductor.');
    await escribir('Yojan Ruiz');
    expect(texto()).not.toContain('todavía no hay viajes');
    expect(texto()).not.toContain('ya tiene Telegram vinculado');
  });

  it('no avisa «sin viajes» si el bot igual le encuentra el viaje (coincidencia flexible, como el servidor)', async () => {
    await armar({ modo: 'conductor' });
    // Hay viajes con «Pedro Pérez»: el servidor responde tiene_viajes=true para «Pedro» y «Don Pedro».
    await escribir('Pedro');
    expect(texto()).not.toContain('todavía no hay viajes');
    await escribir('Don Pedro');
    expect(texto()).not.toContain('todavía no hay viajes');
    // «Pedro Pérez Gómez» empieza por «Pedro Pérez», palabra por palabra: también.
    await escribir('Pedro Pérez Gómez');
    expect(texto()).not.toContain('todavía no hay viajes');
    // «Ped» no es una palabra completa: ahí sí avisa.
    await escribir('Ped');
    expect(texto()).toContain('Ojo: todavía no hay viajes con este conductor.');
    // Carlos Mora solo está vinculado, sin viajes: «Carlos» tampoco tiene viajes.
    await escribir('Carlos');
    expect(texto()).toContain('Ojo: todavía no hay viajes con este conductor.');
  });

  it('«Pedro Perez» sin tilde es el mismo que «Pedro Pérez» para el bot: no avisa «sin viajes» y sí «ya tiene Telegram»', async () => {
    await armar({ modo: 'conductor' });
    await escribir('Pedro Perez');
    expect(fixture.componentInstance.sinViajesAntes()).toBeFalse();
    expect(texto()).not.toContain('todavía no hay viajes');
    // El servidor responde ya_vinculado=true (compara la clave sin tildes): el aviso de antes dice lo mismo.
    expect(texto()).toContain('Pedro Pérez ya tiene Telegram vinculado.');
    await escribir('Don Pedro Perez');
    expect(texto()).not.toContain('todavía no hay viajes');
  });

  it('si las sugerencias no cargan no supone nada: no avisa «sin viajes»', async () => {
    await armar({ modo: 'conductor' }, { sugerencias: () => throwError(() => new Error('sin red')) });
    await escribir('Carlos Mora');
    expect(texto()).not.toContain('todavía no hay viajes');
  });

  it('«Crear enlace» (el envío del formulario) crea el enlace y no deja que el navegador recargue la página', async () => {
    await armar({ modo: 'conductor', nombre: 'Pedro Pérez' });
    const form = raiz().querySelector<HTMLFormElement>('form#form-telegram-codigo')!;
    const boton = raiz().querySelector<HTMLButtonElement>('button[type="submit"][form="form-telegram-codigo"]');
    expect(boton).withContext('el botón envía ese formulario').not.toBeNull();
    const envio = new Event('submit', { cancelable: true });
    form.dispatchEvent(envio);
    await estabilizar();
    expect(envio.defaultPrevented).withContext('sin esto el navegador recarga la página').toBeTrue();
    expect(crearCodigoConductor).toHaveBeenCalledWith('Pedro Pérez');
    expect(texto()).toContain(codigoCreado().enlace);
  });

  it('paso 2: el enlace, el QR como <img>, WhatsApp como botón principal y la advertencia; sin «Abrir en Telegram»', async () => {
    await armar({ modo: 'conductor', nombre: 'Pedro Pérez' });
    fixture.componentInstance.crearConductor();
    await estabilizar();
    expect(crearCodigoConductor).toHaveBeenCalledWith('Pedro Pérez');
    expect(texto()).toContain('Enlace para Pedro Pérez');
    expect(texto()).toContain('Mándele este enlace a Pedro Pérez. Él lo abre en su celular y toca INICIAR.');
    expect(texto()).toContain(codigoCreado().enlace);
    expect(texto()).toContain('Sirve hasta el 6 dic a las 4:15 p. m.');
    expect(texto()).toContain(
      'Este enlace no se vuelve a mostrar. Si se pierde, toque Vincular conductor otra vez con el mismo nombre y el anterior deja de servir.',
    );
    const img = raiz().querySelector<HTMLImageElement>('.qr img');
    expect(img?.getAttribute('src')?.startsWith('data:image/svg+xml;base64,')).toBeTrue();
    // El QR es para el conductor: si el pie le dijera «Escanéelo» al dueño, este vincularía SU
    // Telegram como si fuera el de Pedro (y el enlace quedaría gastado).
    expect(plano(raiz().querySelector('.qr figcaption')?.textContent)).toBe(
      'Que Pedro Pérez lo escanee con la cámara de su celular, donde tiene Telegram.',
    );
    expect(texto()).not.toContain('Escanéelo');
    // El SVG nunca entra como HTML.
    expect(raiz().querySelector('svg rect')).toBeNull();
    // El código no va suelto en grande: solo dentro del enlace.
    expect(texto().split(codigoCreado().codigo).length - 1).toBe(1);
    const rellenos = Array.from(raiz().querySelectorAll('[mat-flat-button]'));
    expect(rellenos.length).toBe(1);
    expect(plano(rellenos[0].textContent)).toContain('Enviar por WhatsApp');
    expect(boton('Abrir en Telegram')).toBeUndefined();
    // Ya no se cierra por accidente: solo con «Listo».
    expect(ref.disableClose).toBeTrue();
    boton('Listo')!.click();
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('paso 2: avisa lo que dijo el servidor (ya vinculado, sin viajes)', async () => {
    await armar(
      { modo: 'conductor', nombre: 'Carlos Mora' },
      { creado: codigoCreado({ conductor_nombre: 'Carlos Mora', ya_vinculado: true, tiene_viajes: false }) },
    );
    fixture.componentInstance.crearConductor();
    await estabilizar();
    expect(texto()).toContain('Carlos Mora ya tiene Telegram vinculado.');
    expect(texto()).toContain('Ojo: todavía no hay viajes con este conductor.');
  });

  it('«Enviar por WhatsApp» abre WhatsApp con el texto acordado, sin número (él escoge el contacto)', async () => {
    const abrir = spyOn(window, 'open');
    await armar({ modo: 'conductor', nombre: 'Pedro Pérez' });
    fixture.componentInstance.crearConductor();
    await estabilizar();
    boton('Enviar por WhatsApp')!.click();
    const c = codigoCreado();
    expect(abrir).toHaveBeenCalledWith(
      `https://wa.me/?text=${encodeURIComponent(textoWhatsApp('Pedro Pérez', c.enlace, c.vence_en))}`,
      '_blank',
      'noopener',
    );
  });

  it('«Copiar enlace» copia el enlace y lo confirma', async () => {
    await armar({ modo: 'conductor', nombre: 'Pedro Pérez' });
    fixture.componentInstance.crearConductor();
    await estabilizar();
    boton('Copiar enlace')!.click();
    expect(copiar).toHaveBeenCalledWith(codigoCreado().enlace);
    expect(snack).toHaveBeenCalledWith('Enlace copiado', 'OK', jasmine.any(Object));
  });

  it('si el servidor rechaza, muestra su mensaje y se queda en el paso 1', async () => {
    await armar({ modo: 'conductor', nombre: 'Pedro' });
    crearCodigoConductor.and.returnValue(
      throwError(() => ({ error: { error: { code: 'telegram_no_habilitado', detail: 'x' } } })),
    );
    fixture.componentInstance.crearConductor();
    await estabilizar();
    expect(snack).toHaveBeenCalled();
    expect(fixture.componentInstance.creado()).toBeNull();
    expect(ref.disableClose).toBeFalse();
  });

  // ------------------------------------------------------------------------ propio
  it('propio: crea el enlace al abrir; «Abrir en Telegram» y sin WhatsApp', async () => {
    await armar({ modo: 'mio' });
    expect(crearCodigoMio).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Vincular mi Telegram');
    expect(texto()).toContain('Después vuelva aquí y confirme que ese Telegram es suyo.');
    const abrir = Array.from(raiz().querySelectorAll<HTMLAnchorElement>('a')).filter((a) =>
      plano(a.textContent).includes('Abrir en Telegram'),
    );
    expect(abrir.length).toBe(2); // uno relleno para el celular y uno con borde para el PC
    expect(abrir.every((a) => a.getAttribute('href') === codigoCreado().enlace)).toBeTrue();
    expect(boton('Enviar por WhatsApp')).toBeUndefined();
    expect(texto()).toContain('Si se pierde, toque Vincular mi Telegram otra vez y el anterior deja de servir.');
    // El enlace propio sí lo escanea quien mira.
    expect(plano(raiz().querySelector('.qr figcaption')?.textContent)).toBe(
      'Escanéelo con la cámara del celular donde tiene Telegram.',
    );
  });

  it('propio: si no se pudo crear, lo dice y ofrece reintentar', async () => {
    let intentos = 0;
    await armar(
      { modo: 'mio' },
      {
        mio: () => {
          intentos++;
          return intentos === 1 ? throwError(() => new Error('sin red')) : of(codigoCreado({ tipo: 'usuario', conductor_nombre: null }));
        },
      },
    );
    expect(texto()).toContain('No fue posible crear su enlace');
    boton('Reintentar')!.click();
    await estabilizar();
    expect(fixture.componentInstance.creado()).not.toBeNull();
  });

  // -------------------------------------------------------------------- invitado
  it('invitado: no crea nada al abrir, pide el nombre y no deja crear sin él', async () => {
    await armar({ modo: 'invitado' });
    expect(crearCodigoInvitado).not.toHaveBeenCalled();
    expect(crearCodigoMio).not.toHaveBeenCalled();
    expect(texto()).toContain('Invitar a recibir los avisos');
    expect(texto()).toContain('¿Cómo se llama?');
    expect(texto()).toContain('no necesita usuario de Lactis');
    fixture.componentInstance.crear();
    await estabilizar();
    expect(crearCodigoInvitado).not.toHaveBeenCalled();
    expect(texto()).toContain('Escriba el nombre de la persona');
  });

  it('invitado: crea el enlace con el nombre, dirige el QR a esa persona y manda su propio WhatsApp', async () => {
    const abrir = spyOn(window, 'open');
    await armar({ modo: 'invitado' });
    await escribir('  Ana (contadora) ');
    raiz().querySelector<HTMLFormElement>('form#form-telegram-codigo')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await estabilizar();
    expect(crearCodigoInvitado).toHaveBeenCalledWith('Ana (contadora)');
    expect(crearCodigoConductor).not.toHaveBeenCalled();
    expect(texto()).toContain('Enlace para Ana (contadora)');
    expect(texto()).toContain('Mándele este enlace a Ana (contadora).');
    expect(texto()).toContain('toque Invitar a alguien otra vez con el mismo nombre');
    expect(plano(raiz().querySelector('.qr figcaption')?.textContent)).toBe(
      'Que Ana (contadora) lo escanee con la cámara de su celular, donde tiene Telegram.',
    );
    expect(texto()).not.toContain('sin viajes');
    boton('Enviar por WhatsApp')!.click();
    const c = codigoCreado();
    expect(abrir).toHaveBeenCalledWith(
      `https://wa.me/?text=${encodeURIComponent(textoWhatsAppInvitado('Ana (contadora)', c.enlace, c.vence_en))}`,
      '_blank',
      'noopener',
    );
    expect(textoWhatsAppInvitado('Ana', c.enlace, c.vence_en)).toContain('Para recibir por Telegram los gastos de viaje');
    expect(textoWhatsAppInvitado('Ana', c.enlace, c.vence_en)).not.toContain('mandarme');
  });

  it('nada de «turbo» en el diálogo', async () => {
    await armar({ modo: 'conductor', nombre: 'Pedro Pérez' });
    fixture.componentInstance.crearConductor();
    await estabilizar();
    expect(texto().toLowerCase()).not.toContain('turbo');
  });
});
