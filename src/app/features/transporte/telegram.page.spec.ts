import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  TelegramCodigo,
  TelegramEstado,
  TelegramGastoIa,
  TelegramGastoIaPeriodo,
  TelegramInvitado,
  TelegramVinculo,
} from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { TelegramCodigoDialog } from './telegram-codigo.dialog';
import { textoCosto } from './telegram-gasto-ia.card';
import { TelegramPage, nombreCortoEmpresa, quienEs, telegramDe, textoViajeEnCurso } from './telegram.page';
import { estadoTelegram, miVinculo, webhookEstado } from './telegram.service.spec';
import { TelegramService } from './telegram.service';

/**
 * «Transporte > Telegram»: lo que se ve y lo que se ofrece. Se cuida que ningún botón se ofrezca si
 * el servidor lo rechazaría (permisos, bot sin configurar, empresa sin habilitar), que haya UN solo
 * botón relleno en el PC y que cada frase diga lo que de verdad pasa.
 */

const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
const TODOS = ['consultar', 'crear', 'editar', 'eliminar'];

const vinculo = (cambios: Partial<TelegramVinculo> = {}): TelegramVinculo => ({
  id: 'v-1',
  tipo: 'conductor',
  estado: 'activo',
  conductor_nombre: 'Pedro Pérez',
  usuario_id: null,
  telegram_usuario: 'pedro87',
  telegram_nombre: 'Pedro',
  vinculado_en: '2026-12-01T15:00:00Z',
  ultimo_mensaje_en: '2026-12-03T21:15:00Z',
  viaje_en_curso: { id: 'viaje-12', numero: 12, destino: 'Bogotá', fecha_salida: '2026-12-02' },
  viajes_en_curso: 1,
  ...cambios,
});

const invitado = (cambios: Partial<TelegramInvitado> = {}): TelegramInvitado => ({
  id: 'i-1',
  invitado_nombre: 'Ana (contadora)',
  telegram_usuario: 'ana_c',
  telegram_nombre: 'Ana',
  vinculado_en: '2026-12-02T15:00:00Z',
  avisos_modo: 'cada_gasto',
  ...cambios,
});

const codigo = (cambios: Partial<TelegramCodigo> = {}): TelegramCodigo => ({
  id: 'c-1',
  tipo: 'conductor',
  conductor_nombre: 'Yojan Ruiz',
  vence_en: '2026-12-06T21:15:00Z',
  ...cambios,
});

describe('telegram.page: textos', () => {
  it('telegramDe y quienEs juntan la @ y el nombre de Telegram', () => {
    expect(telegramDe('pedro87', 'Pedro')).toBe('@pedro87 · Pedro');
    expect(telegramDe(null, 'Pedro')).toBe('Pedro');
    expect(telegramDe('pedro87', null)).toBe('@pedro87');
    expect(telegramDe(null, null)).toBe('—');
    expect(quienEs({ telegram_usuario: 'alirio', telegram_nombre: 'Alirio Gómez' })).toBe('@alirio (Alirio Gómez)');
    expect(quienEs({ telegram_usuario: null, telegram_nombre: 'Alirio' })).toBe('Alirio');
  });

  it('el viaje en curso: «#12 a Bogotá», con cuántos más hay en curso, o null', () => {
    const v = { id: 'x', numero: 12, destino: 'Bogotá', fecha_salida: '2026-12-02' };
    expect(textoViajeEnCurso(v, 1)).toBe('#12 a Bogotá');
    expect(textoViajeEnCurso(v, 3)).toBe('#12 a Bogotá (y 2 más en curso)');
    expect(textoViajeEnCurso(null, 0)).toBeNull();
  });

  it('el nombre corto de la empresa quita la forma legal', () => {
    expect(nombreCortoEmpresa('Lácteos El Prado S.A.S.')).toBe('Lácteos El Prado');
    expect(nombreCortoEmpresa('Quesos Alirio Ltda')).toBe('Quesos Alirio');
    expect(nombreCortoEmpresa(null)).toBe('la empresa');
  });
});

// «Gasto en IA»: un periodo sin uso y el GastoIa completo, con lo que se le cambie.
const periodoIa = (cambios: Partial<TelegramGastoIaPeriodo> = {}): TelegramGastoIaPeriodo => ({
  desde: '2026-12-05',
  hasta: '2026-12-05',
  gemini: {
    lecturas: 0, lecturas_con_tokens: 0, lecturas_sin_tokens: 0, lecturas_sin_precio: 0,
    tokens_entrada: 0, tokens_cache: 0, tokens_salida: 0, lecturas_usd: 0,
    segundos_voz: 0, voz_usd: 0, usd: 0, cop: 0, completo: true,
  },
  elevenlabs: { caracteres: 0, creditos: 0, usd: 0, cop: 0 },
  total_usd: 0,
  total_cop: 0,
  completo: true,
  ...cambios,
});

const gastoIa = (cambios: Partial<TelegramGastoIa> = {}): TelegramGastoIa => ({
  hoy: periodoIa(),
  mes: periodoIa({ desde: '2026-12-01' }),
  dias: [periodoIa()],
  ia_servicio: 'Google (Gemini)',
  voz_servicio: 'Google (Gemini)',
  modelos_gemini: [],
  modelo_voz: null,
  motivo_sin_precio_voz: null,
  motivo_sin_precio_lecturas: null,
  habla_modelo: 'eleven_multilingual_v2',
  habla_creditos_por_caracter: 1,
  habla_tope_dia: 6000,
  habla_plan_usd_mes: 22,
  habla_creditos_mes: 121000,
  tasa_cop_por_usd: 4000,
  ...cambios,
});

let gastoIaPorDefecto: TelegramGastoIa = gastoIa();

describe('telegram-gasto-ia: textos', () => {
  it('lo que no se puede calcular lo dice y nunca sale como cero; un piso dice «al menos»', () => {
    expect(textoCosto(null, null)).toBe('No se puede calcular');
    expect(textoCosto(0.0071, 28.4)).toBe('US$0,0071 · $28');
    expect(textoCosto(1.5, 6000, false)).toBe('Al menos US$1,5 · $6.000');
    expect(textoCosto(0.00001, 0.04)).toBe('menos de US$0,0001 · menos de $1');
    expect(textoCosto(0, 0)).toBe('US$0 · $0');
    expect(textoCosto(0.5, null)).toBe('US$0,5 (sin tasa de cambio)');
  });
});

describe('TelegramPage', () => {
  let fixture: ComponentFixture<TelegramPage>;
  let abrir: jasmine.Spy;
  let resultadoDialogo: unknown;
  let servicio: Record<string, jasmine.Spy>;

  const armar = async (
    estado: TelegramEstado | (() => Observable<TelegramEstado>),
    permisos: string[] = TODOS,
  ): Promise<void> => {
    resultadoDialogo = undefined;
    abrir = jasmine.createSpy('open').and.callFake(() => ({ afterClosed: () => of(resultadoDialogo) }));
    servicio = {
      estado: jasmine.createSpy('estado').and.callFake(typeof estado === 'function' ? estado : () => of(estado)),
      confirmarMiVinculo: jasmine.createSpy('confirmarMiVinculo').and.returnValue(of(miVinculo())),
      desvincularMio: jasmine.createSpy('desvincularMio').and.returnValue(of(undefined)),
      cambiarMisAvisos: jasmine
        .createSpy('cambiarMisAvisos')
        .and.callFake((modo: string) => of(miVinculo({ avisos_modo: modo as 'resumen' }))),
      desvincular: jasmine.createSpy('desvincular').and.returnValue(of(undefined)),
      anularCodigo: jasmine.createSpy('anularCodigo').and.returnValue(of(undefined)),
      webhook: jasmine.createSpy('webhook').and.returnValue(of(webhookEstado())),
      conectarBot: jasmine.createSpy('conectarBot').and.returnValue(of(webhookEstado())),
      desconectarBot: jasmine.createSpy('desconectarBot').and.returnValue(of(webhookEstado({ url_registrada: null }))),
      gastoIa: jasmine.createSpy('gastoIa').and.callFake(() => of(gastoIaPorDefecto)),
      crearCodigoInvitado: jasmine.createSpy('crearCodigoInvitado'),
      cambiarAvisosInvitado: jasmine
        .createSpy('cambiarAvisosInvitado')
        .and.callFake((id: string, modo: string) => of(invitado({ id, avisos_modo: modo as 'resumen' }))),
    };
    await TestBed.configureTestingModule({
      imports: [TelegramPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: TelegramService, useValue: servicio },
        { provide: MatDialog, useValue: { open: abrir } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (_modulo: string, accion = 'consultar') => permisos.includes(accion),
            perfil: () => null,
            esSuperadmin: () => false,
            empresaActiva: () => 'e-1',
            empresasDisponibles: () => [{ id: 'e-1', nombre: 'Lácteos El Prado S.A.S.' }],
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TelegramPage);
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
  const botones = (): HTMLButtonElement[] => Array.from(raiz().querySelectorAll('button'));
  const boton = (parte: string): HTMLButtonElement | undefined => botones().find((b) => plano(b.textContent).includes(parte));
  const rellenosPc = (): Element[] =>
    Array.from(raiz().querySelectorAll('[mat-flat-button]')).filter((b) => !b.classList.contains('solo-celular'));
  const flotante = (): HTMLButtonElement | null => raiz().querySelector('button.accion-principal');
  const filas = (): HTMLElement[] => Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row'));

  // ------------------------------------------------------------------ carga
  it('si no se pudo cargar lo dice y ofrece reintentar', async () => {
    await armar(() => throwError(() => new Error('sin red')));
    expect(raiz().querySelector('[role="alert"]')).not.toBeNull();
    expect(boton('Reintentar')).toBeDefined();
    expect(boton('Vincular conductor')).toBeUndefined();
  });

  it('un solo botón relleno en el PC («Vincular conductor») y el flotante en el celular', async () => {
    await armar(estadoTelegram({ vinculos: [vinculo()] }));
    const rellenos = rellenosPc();
    expect(rellenos.length).toBe(1);
    expect(plano(rellenos[0].textContent)).toContain('Vincular conductor');
    expect(plano(flotante()?.textContent)).toContain('Vincular conductor');
  });

  it('«Vincular conductor» abre el diálogo de 560 px en modo conductor y recarga si creó un enlace', async () => {
    await armar(estadoTelegram());
    resultadoDialogo = true;
    (rellenosPc()[0] as HTMLButtonElement).click();
    const [componente, config] = abrir.calls.mostRecent().args;
    expect(componente).toBe(TelegramCodigoDialog);
    expect(config.width).toBe('560px');
    expect(config.data).toEqual({ modo: 'conductor', nombre: null });
    expect(servicio['estado']).toHaveBeenCalledTimes(2);
  });

  // ---------------------------------------------------------- configuración
  it('sin bot configurado lo dice y no deja crear enlaces', async () => {
    await armar(estadoTelegram({ bot_configurado: false, habilitado: false }));
    expect(texto()).toContain('El bot de Telegram todavía no está listo. Lo tiene que activar el administrador de Lactis.');
    // Sin jerga para el dueño: ni «Render» ni «llaves».
    expect(texto()).not.toContain('Render');
    expect(texto().toLowerCase()).not.toContain('llave');
    expect((rellenosPc()[0] as HTMLButtonElement).disabled).toBeTrue();
    expect(boton('Vincular mi Telegram')?.disabled).toBeTrue();
    fixture.componentInstance.vincularConductor();
    expect(abrir).not.toHaveBeenCalled();
  });

  it('con la empresa sin habilitar lo dice; sin IA avisa que vincula pero no lee', async () => {
    await armar(estadoTelegram({ habilitado: false }));
    expect(texto()).toContain('El bot no está activado para esta empresa.');
    expect(boton('Vincular mi Telegram')?.disabled).toBeTrue();
    TestBed.resetTestingModule();
    await armar(estadoTelegram({ ia_configurada: false }));
    expect(texto()).toContain('El bot ya vincula conductores, pero todavía no lee los gastos.');
    expect(texto().toLowerCase()).not.toContain('llave');
    expect(boton('Vincular mi Telegram')?.disabled).toBeFalse();
    TestBed.resetTestingModule();
    await armar(estadoTelegram({ voz_configurada: false }));
    expect(texto()).toContain('El bot todavía no entiende las notas de voz. Los gastos escritos y las fotos sí los lee.');
    expect(texto().toLowerCase()).not.toContain('llave');
  });

  it('el detalle técnico de lo que falta solo sale en la tarjeta del administrador general', async () => {
    await armar(estadoTelegram({ bot_configurado: false, habilitado: false, ia_configurada: false, es_superadmin: true }));
    const tarjeta = plano(raiz().querySelector('[aria-labelledby="titulo-bot"]')?.textContent);
    expect(tarjeta).toContain('Faltan las llaves del bot en Render.');
    expect(tarjeta).toContain('Falta la llave de la IA en Render.');
  });

  // --------------------------------------------------------- administrador
  it('la tarjeta del bot solo sale para el administrador general', async () => {
    await armar(estadoTelegram());
    expect(texto()).not.toContain('Bot de Telegram (todo Lactis)');
    expect(servicio['webhook']).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    await armar(estadoTelegram({ es_superadmin: true }));
    expect(texto()).toContain('Bot de Telegram (todo Lactis)');
    expect(texto()).toContain('Conectado');
    expect(texto()).toContain('https://api.lactis.maroa.co/api/v1/telegram/webhook');
    expect(texto()).toContain('Lecturas de la IA hoy, sumando todas las empresas: 12');
  });

  it('«Desconectar» pide confirmación antes de apagar el bot', async () => {
    await armar(estadoTelegram({ es_superadmin: true }));
    resultadoDialogo = true;
    boton('Desconectar')!.click();
    await estabilizar();
    expect(abrir.calls.mostRecent().args[0]).toBe(ConfirmDialog);
    expect(servicio['desconectarBot']).toHaveBeenCalled();
    expect(texto()).toContain('Sin conectar');
  });

  // ------------------------------------------------------------- sus avisos
  it('sin vínculo propio ofrece «Vincular mi Telegram» (modo propio)', async () => {
    await armar(estadoTelegram(), ['consultar']);
    expect(texto()).toContain('Reciba en Telegram cada gasto que anoten los conductores.');
    boton('Vincular mi Telegram')!.click();
    expect(abrir.calls.mostRecent().args[1].data).toEqual({ modo: 'mio' });
  });

  it('pendiente: «¿Es usted @x (Nombre)?» con Confirmar y No soy yo', async () => {
    const enMedia = new Date(Date.now() + 30 * 60_000).toISOString();
    await armar(estadoTelegram({ mi_vinculo: miVinculo({ estado: 'pendiente', confirmar_antes_de: enMedia }) }), ['consultar']);
    expect(texto()).toContain('¿Es usted @alirio (Alirio Gómez)?');
    expect(texto()).toContain('y desde entonces los avisos le llegan ahí. check Confirmar');
    expect(texto()).not.toContain('Le llegan los avisos a');
    boton('Confirmar')!.click();
    await estabilizar();
    expect(servicio['confirmarMiVinculo']).toHaveBeenCalled();
    boton('No soy yo')!.click();
    await estabilizar();
    expect(servicio['desvincularMio']).toHaveBeenCalled();
  });

  it('pendiente y vencido: no ofrece confirmar sino volver a vincular', async () => {
    const hace = new Date(Date.now() - 60_000).toISOString();
    await armar(estadoTelegram({ mi_vinculo: miVinculo({ estado: 'pendiente', confirmar_antes_de: hace }) }));
    expect(texto()).toContain('Pasaron los 30 minutos para confirmar');
    expect(boton('Confirmar')).toBeUndefined();
    expect(boton('Vincular mi Telegram')).toBeDefined();
  });

  it('activo: a quién le llegan, la preferencia de avisos (PATCH) y «Dejar de recibir» con confirmación', async () => {
    await armar(estadoTelegram({ mi_vinculo: miVinculo() }), ['consultar']);
    expect(texto()).toContain('Le llegan los avisos a @alirio (Alirio Gómez).');
    const radios = Array.from(raiz().querySelectorAll<HTMLInputElement>('mat-radio-group input[type="radio"]'));
    expect(radios.length).toBe(3);
    expect(radios[0].checked).toBeTrue();
    radios[1].click();
    await estabilizar();
    expect(servicio['cambiarMisAvisos']).toHaveBeenCalledWith('resumen');

    resultadoDialogo = true;
    boton('Dejar de recibir')!.click();
    await estabilizar();
    expect(abrir.calls.mostRecent().args[0]).toBe(ConfirmDialog);
    expect(servicio['desvincularMio']).toHaveBeenCalled();
  });

  it('si la preferencia no se guarda, el radio vuelve a lo que quedó guardado', async () => {
    await armar(estadoTelegram({ mi_vinculo: miVinculo() }));
    servicio['cambiarMisAvisos'].and.returnValue(throwError(() => new Error('sin red')));
    const radios = () => Array.from(raiz().querySelectorAll<HTMLInputElement>('mat-radio-group input[type="radio"]'));
    radios()[2].click();
    await estabilizar();
    expect(fixture.componentInstance.avisos.value).toBe('cada_gasto');
    expect(radios()[0].checked).toBeTrue();
  });

  describe('activo y pendiente a la vez (F16)', () => {
    const ACTIVO = miVinculo({ id: 'mv-activo', telegram_usuario: 'eldueno', telegram_nombre: 'Alirio', avisos_modo: 'resumen' });
    const pendiente = (confirmarAntesDe: string) =>
      miVinculo({ id: 'mv-pend', estado: 'pendiente', telegram_usuario: 'extrano', telegram_nombre: null, confirmar_antes_de: confirmarAntesDe });

    it('muestra a quién le llegan hoy (con su preferencia y «Dejar de recibir») y la pregunta por el nuevo', async () => {
      const enMedia = new Date(Date.now() + 30 * 60_000).toISOString();
      await armar(estadoTelegram({ mi_vinculo: pendiente(enMedia), mi_vinculo_activo: ACTIVO }), ['consultar']);
      expect(texto()).toContain('Le llegan los avisos a @eldueno (Alirio).');
      expect(texto()).toContain('¿Es usted @extrano?');
      expect(texto()).toContain('y desde entonces los avisos le llegan ahí, y ya no a @eldueno (Alirio).');
      const radios = Array.from(raiz().querySelectorAll<HTMLInputElement>('mat-radio-group input[type="radio"]'));
      expect(radios.length).toBe(3);
      expect(radios[1].checked).toBeTrue(); // la preferencia del activo, no la del pendiente
      expect(boton('Dejar de recibir')).toBeDefined();
      expect(boton('Confirmar')).toBeDefined();
      expect(boton('No soy yo')).toBeDefined();
    });

    it('cada acción apunta a su Telegram: Confirmar y «No soy yo» al pendiente, «Dejar de recibir» al activo', async () => {
      const enMedia = new Date(Date.now() + 30 * 60_000).toISOString();
      await armar(estadoTelegram({ mi_vinculo: pendiente(enMedia), mi_vinculo_activo: ACTIVO }), ['consultar']);
      boton('Confirmar')!.click();
      await estabilizar();
      expect(servicio['confirmarMiVinculo']).toHaveBeenCalledWith('mv-pend');
      boton('No soy yo')!.click();
      await estabilizar();
      expect(servicio['desvincularMio']).toHaveBeenCalledWith('mv-pend');
      servicio['desvincularMio'].calls.reset();
      resultadoDialogo = true;
      boton('Dejar de recibir')!.click();
      await estabilizar();
      expect(abrir.calls.mostRecent().args[1].data.mensaje).toContain('@eldueno (Alirio)');
      expect(servicio['desvincularMio']).toHaveBeenCalledWith('mv-activo');
    });

    it('cambiar la preferencia muestra lo que guardó el servidor para el activo', async () => {
      const enMedia = new Date(Date.now() + 30 * 60_000).toISOString();
      await armar(estadoTelegram({ mi_vinculo: pendiente(enMedia), mi_vinculo_activo: ACTIVO }), ['consultar']);
      servicio['cambiarMisAvisos'].and.returnValue(of({ ...ACTIVO, avisos_modo: 'ninguno' }));
      const radios = () => Array.from(raiz().querySelectorAll<HTMLInputElement>('mat-radio-group input[type="radio"]'));
      radios()[2].click();
      await estabilizar();
      expect(servicio['cambiarMisAvisos']).toHaveBeenCalledWith('ninguno');
      expect(fixture.componentInstance.miActivo()?.avisos_modo).toBe('ninguno');
      expect(texto()).toContain('Le llegan los avisos a @eldueno (Alirio).');
      expect(texto()).toContain('¿Es usted @extrano?');
    });

    it('al vencer el pendiente queda el activo, sin «Vuelva a vincularlo»', async () => {
      const hace = new Date(Date.now() - 60_000).toISOString();
      await armar(estadoTelegram({ mi_vinculo: pendiente(hace), mi_vinculo_activo: ACTIVO }), ['consultar']);
      expect(texto()).toContain('Le llegan los avisos a @eldueno (Alirio).');
      expect(texto()).not.toContain('Pasaron los 30 minutos');
      expect(texto()).not.toContain('¿Es usted');
      expect(boton('Confirmar')).toBeUndefined();
      expect(boton('Dejar de recibir')).toBeDefined();
    });

    it('si «Confirmar» responde con otro Telegram, el aviso dice el que de verdad quedó', async () => {
      const enMedia = new Date(Date.now() + 30 * 60_000).toISOString();
      await armar(estadoTelegram({ mi_vinculo: pendiente(enMedia), mi_vinculo_activo: ACTIVO }), ['consultar']);
      servicio['confirmarMiVinculo'].and.returnValue(of({ ...pendiente(enMedia), estado: 'activo', telegram_usuario: 'nuevo' }));
      const snack = TestBed.inject(MatSnackBar).open as jasmine.Spy;
      boton('Confirmar')!.click();
      await estabilizar();
      expect(snack.calls.mostRecent().args[0]).toBe('Listo: los avisos le llegan a @nuevo');
    });
  });

  // ------------------------------------------------------------ conductores
  it('la tabla: conductor, Telegram, viaje en curso con enlace, vinculado el y último mensaje', async () => {
    await armar(estadoTelegram({ vinculos: [vinculo()] }));
    const fila = plano(filas()[0].textContent);
    expect(fila).toContain('Pedro Pérez');
    expect(fila).toContain('@pedro87 · Pedro');
    expect(fila).toContain('#12 a Bogotá');
    expect(fila).toContain('01/12/2026');
    expect(fila).toContain('03/12/2026 16:15');
    expect(filas()[0].querySelector('a.viaje')?.getAttribute('href')).toBe('/transporte/viajes/viaje-12');
  });

  it('sin viaje en curso avisa que revise el nombre del conductor en el viaje', async () => {
    await armar(estadoTelegram({ vinculos: [vinculo({ viaje_en_curso: null, viajes_en_curso: 0, ultimo_mensaje_en: null })] }));
    const fila = plano(filas()[0].textContent);
    expect(fila).toContain('Ninguno (revise el nombre del conductor en el viaje)');
    expect(fila).toContain('Ninguno todavía');
  });

  it('desvincular pide confirmación y transporte:eliminar', async () => {
    await armar(estadoTelegram({ vinculos: [vinculo()] }));
    resultadoDialogo = true;
    const desvincular = raiz().querySelector<HTMLButtonElement>('button[aria-label="Desvincular a Pedro Pérez"]')!;
    desvincular.click();
    await estabilizar();
    const [componente, config] = abrir.calls.mostRecent().args;
    expect(componente).toBe(ConfirmDialog);
    expect(config.data.mensaje).toContain('Lo que ya se anotó no se borra.');
    expect(servicio['desvincular']).toHaveBeenCalledWith('v-1');

    TestBed.resetTestingModule();
    await armar(estadoTelegram({ vinculos: [vinculo()] }), ['consultar', 'crear', 'editar']);
    expect(raiz().querySelector('button[aria-label="Desvincular a Pedro Pérez"]')).toBeNull();
  });

  it('sin transporte:editar no se ofrece «Vincular conductor» (ni el flotante)', async () => {
    await armar(estadoTelegram(), ['consultar']);
    expect(rellenosPc().length).toBe(0);
    expect(flotante()).toBeNull();
  });

  it('la lista vacía solo pide tocar «Vincular conductor» si ese botón existe y sirve', async () => {
    await armar(estadoTelegram());
    expect(texto()).toContain('Todavía no hay conductores vinculados. Toque «Vincular conductor» y mándele el enlace por WhatsApp.');

    TestBed.resetTestingModule();
    await armar(estadoTelegram(), ['consultar']);
    expect(texto()).toContain('Todavía no hay conductores vinculados.');
    expect(texto()).not.toContain('Toque «Vincular conductor»');

    TestBed.resetTestingModule();
    await armar(estadoTelegram({ habilitado: false }));
    expect(texto()).toContain('Todavía no hay conductores vinculados.');
    expect(texto()).not.toContain('Toque «Vincular conductor»');
  });

  it('la nota de «Enlaces sin usar» solo dice «cree otro» a quien puede crearlo', async () => {
    await armar(estadoTelegram({ codigos_pendientes: [codigo()] }));
    expect(texto()).toContain('Si se perdió, cree otro con el mismo nombre: el anterior deja de servir.');

    TestBed.resetTestingModule();
    await armar(estadoTelegram({ codigos_pendientes: [codigo()] }), ['consultar', 'eliminar']);
    expect(texto()).toContain('Un enlace solo se puede copiar cuando se crea.');
    expect(texto()).not.toContain('cree otro');
    // Anular tampoco le dice que cree otro si no puede.
    resultadoDialogo = false;
    raiz().querySelector<HTMLButtonElement>('button[aria-label="Anular el enlace de Yojan Ruiz"]')!.click();
    expect(abrir.calls.mostRecent().args[1].data.mensaje).toBe('El enlace que creó para Yojan Ruiz deja de servir.');
  });

  // --------------------------------------------------------- datos al día
  it('«Actualizar» vuelve a consultar (un enlace pudo usarse mientras la página estaba abierta)', async () => {
    await armar(estadoTelegram({ codigos_pendientes: [codigo()] }), ['consultar']);
    expect(servicio['estado']).toHaveBeenCalledTimes(1);
    servicio['estado'].and.returnValue(of(estadoTelegram({ vinculos: [vinculo()] })));
    raiz().querySelector<HTMLButtonElement>('button.actualizar')!.click();
    await estabilizar();
    expect(servicio['estado']).toHaveBeenCalledTimes(2);
    expect(texto()).not.toContain('Enlaces sin usar');
    expect(texto()).toContain('Pedro Pérez');
  });

  it('al volver a la pestaña recarga sola', async () => {
    await armar(estadoTelegram());
    expect(servicio['estado']).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await estabilizar();
    expect(servicio['estado']).toHaveBeenCalledTimes(2);
    fixture.destroy();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(servicio['estado']).toHaveBeenCalledTimes(2);
  });

  it('cuando pasa el plazo con la página abierta, deja de ofrecer «Confirmar»', async () => {
    const enUnRato = new Date(Date.now() + 300).toISOString();
    await armar(estadoTelegram({ mi_vinculo: miVinculo({ estado: 'pendiente', confirmar_antes_de: enUnRato }) }), ['consultar']);
    expect(boton('Confirmar')).toBeDefined();
    await new Promise((r) => setTimeout(r, 450));
    await estabilizar();
    expect(boton('Confirmar')).toBeUndefined();
    expect(texto()).toContain('Pasaron los 30 minutos para confirmar');
  });

  // ------------------------------------------------------- enlaces sin usar
  it('enlaces sin usar: para quién, hasta cuándo, crear otro y anular (sin copiar)', async () => {
    await armar(estadoTelegram({ codigos_pendientes: [codigo()] }));
    expect(texto()).toContain('Enlaces sin usar');
    expect(texto()).toContain('Yojan Ruiz');
    expect(texto()).toContain('Sirve hasta el 6 dic a las 4:15 p. m.');
    expect(boton('Copiar')).toBeUndefined();

    raiz().querySelector<HTMLButtonElement>('button[aria-label="Crear otro enlace para Yojan Ruiz"]')!.click();
    expect(abrir.calls.mostRecent().args[1].data).toEqual({ modo: 'conductor', nombre: 'Yojan Ruiz' });

    resultadoDialogo = true;
    raiz().querySelector<HTMLButtonElement>('button[aria-label="Anular el enlace de Yojan Ruiz"]')!.click();
    await estabilizar();
    expect(servicio['anularCodigo']).toHaveBeenCalledWith('c-1');
  });

  it('sin enlaces pendientes no sale la sección', async () => {
    await armar(estadoTelegram());
    expect(texto()).not.toContain('Enlaces sin usar');
  });

  // ------------------------------------------------------------ explicación
  it('«¿Cómo funciona?» dice la regla de viáticos con el nombre de la empresa y a quién se envían los datos', async () => {
    await armar(estadoTelegram());
    const explicacion = plano(raiz().querySelector('details.explicacion')?.textContent);
    expect(explicacion).toContain(
      'Todo lo que el conductor pague en el viaje se anota en los viáticos de ese viaje. Si gastó más de lo que le ' +
        'entregaron, la diferencia queda como plata que Lácteos El Prado le debe.',
    );
    // Sin servicios informados (back viejo o sin llaves): no nombra a nadie
    expect(explicacion).toContain('al servicio de inteligencia artificial que esté configurado en el servidor');
    expect(explicacion).not.toContain('Anthropic');
    expect(explicacion).not.toContain('OpenAI');
  });

  it('el párrafo de privacidad nombra solo los servicios que el servidor usa', async () => {
    const privacidad = (): string => plano(raiz().querySelector('p.privacidad-ia')?.textContent);

    await armar(estadoTelegram({ ia_servicio: 'Google (Gemini)', voz_servicio: 'Google (Gemini)' }));
    expect(privacidad()).toContain('a Google (Gemini), un servicio de inteligencia artificial que lee el gasto y pasa las notas de voz a texto.');
    expect(privacidad()).toContain('no le envía el nombre del conductor');
    expect(privacidad()).not.toContain('Anthropic');
    expect(privacidad()).not.toContain('OpenAI');

    fixture.componentInstance.estado.set(estadoTelegram({ ia_servicio: 'Anthropic (Claude)', voz_servicio: 'OpenAI' }));
    fixture.detectChanges();
    expect(privacidad()).toContain('Anthropic (Claude), que lee el gasto, y OpenAI, que pasa las notas de voz a texto');
    expect(privacidad()).toContain('no les envía el nombre del conductor');

    fixture.componentInstance.estado.set(estadoTelegram({ ia_servicio: 'Google (Gemini)', voz_servicio: null }));
    fixture.detectChanges();
    expect(privacidad()).toContain('a Google (Gemini), un servicio de inteligencia artificial que lee el gasto.');
    expect(privacidad()).not.toContain('notas de voz a texto');
  });

  it('el párrafo de privacidad nombra a quien convierte la respuesta en voz solo si el servidor lo usa', async () => {
    const privacidad = (): string => plano(raiz().querySelector('p.privacidad-ia')?.textContent);

    await armar(estadoTelegram({ ia_servicio: 'Google (Gemini)', voz_servicio: 'Google (Gemini)' }));
    expect(privacidad()).not.toContain('ElevenLabs');
    expect(privacidad()).not.toContain('convierte en voz');

    fixture.componentInstance.estado.set(
      estadoTelegram({ ia_servicio: 'Google (Gemini)', voz_servicio: 'Google (Gemini)', habla_servicio: 'ElevenLabs' }),
    );
    fixture.detectChanges();
    expect(privacidad()).toContain('que lee el gasto y pasa las notas de voz a texto.');
    expect(privacidad()).toContain(
      'Cuando un conductor manda una nota de voz, la respuesta del bot también se envía a ElevenLabs, que la convierte en voz',
    );
    expect(privacidad()).toContain('puede llevar lo anotado, el saldo y el viaje, pero no el nombre del conductor ni el de su empresa.');
  });

  // ------------------------------------------------------- invitados a los avisos
  describe('«Otras personas que reciben los avisos»', () => {
    const seccion = (): HTMLElement | null => raiz().querySelector('.invitados');
    const textoSeccion = (): string => plano(seccion()?.textContent);
    const conInvitados = (cambios: Partial<TelegramEstado> = {}): TelegramEstado =>
      estadoTelegram({ mi_vinculo: miVinculo(), max_invitados: 10, ...cambios });

    it('sin max_invitados (servidor viejo) no se muestra', async () => {
      await armar(estadoTelegram({ mi_vinculo: miVinculo() }));
      expect(seccion()).toBeNull();
      expect(boton('Invitar a alguien')).toBeUndefined();
    });

    it('vacía: dice que nadie más los recibe y ofrece «Invitar a alguien» con el diálogo en modo invitado', async () => {
      await armar(conInvitados());
      expect(textoSeccion()).toContain('Otras personas que reciben los avisos');
      expect(textoSeccion()).toContain('Les llegan sin botones');
      expect(textoSeccion()).toContain('Nadie más recibe los avisos todavía.');
      boton('Invitar a alguien')!.click();
      await estabilizar();
      const [componente, config] = abrir.calls.mostRecent().args;
      expect(componente).toBe(TelegramCodigoDialog);
      expect(config.data).toEqual({ modo: 'invitado' });
    });

    it('lista a los invitados con su Telegram y los enlaces sin usar', async () => {
      await armar(
        conInvitados({
          invitados: [invitado()],
          invitaciones_pendientes: [codigo({ id: 'c-9', tipo: 'invitado', conductor_nombre: null, invitado_nombre: 'Luis (socio)' })],
        }),
      );
      expect(textoSeccion()).toContain('Ana (contadora)');
      expect(textoSeccion()).toContain('@ana_c · Ana');
      expect(textoSeccion()).toContain('Luis (socio)');
      expect(textoSeccion()).toContain('Todavía no abre el enlace');
      expect(textoSeccion()).not.toContain('Nadie más recibe los avisos todavía.');
      expect(seccion()!.querySelector('mat-select')).not.toBeNull();
    });

    it('cambiar sus avisos llama al servidor con el id del invitado y deja lo que guardó', async () => {
      await armar(conInvitados({ invitados: [invitado()] }));
      fixture.debugElement.query(By.directive(MatSelect)).triggerEventHandler('selectionChange', { value: 'resumen' });
      await estabilizar();
      expect(servicio['cambiarAvisosInvitado']).toHaveBeenCalledWith('i-1', 'resumen');
      expect(fixture.componentInstance.invitados()[0].avisos_modo).toBe('resumen');
    });

    it('si no se pudo guardar la preferencia, el selector vuelve a lo que había y recarga', async () => {
      await armar(conInvitados({ invitados: [invitado()] }));
      servicio['cambiarAvisosInvitado'].and.returnValue(throwError(() => new Error('x')));
      const cargas = servicio['estado'].calls.count();
      const el = fixture.debugElement.query(By.directive(MatSelect));
      const selector = el.componentInstance as MatSelect;
      // Lo que hace el usuario: el selector ya muestra «Ninguno» antes de guardar
      selector.value = 'ninguno';
      el.triggerEventHandler('selectionChange', { value: 'ninguno', source: selector });
      await estabilizar();
      expect(servicio['estado'].calls.count()).toBe(cargas + 1);
      // La recarga trae el mismo valor: sin deshacerlo, seguiría diciendo «Ninguno»
      expect(selector.value).toBe('cada_gasto');
      expect(plano(seccion()!.querySelector('mat-select')?.textContent)).not.toContain('Ninguno');
    });

    it('sin transporte:editar ve la preferencia como texto y no puede invitar', async () => {
      await armar(conInvitados({ invitados: [invitado({ avisos_modo: 'resumen' })] }), ['consultar']);
      expect(seccion()!.querySelector('mat-select')).toBeNull();
      expect(boton('Invitar a alguien')).toBeUndefined();
      expect(seccion()!.querySelector('button[aria-label="Quitarle los avisos a Ana (contadora)"]')).toBeNull();
    });

    it('quitar pide confirmación y desvincula al invitado', async () => {
      await armar(conInvitados({ invitados: [invitado()] }));
      resultadoDialogo = true;
      seccion()!.querySelector<HTMLButtonElement>('button[aria-label="Quitarle los avisos a Ana (contadora)"]')!.click();
      await estabilizar();
      const [componente, config] = abrir.calls.mostRecent().args;
      expect(componente).toBe(ConfirmDialog);
      expect(config.data.mensaje).toContain('ya no le llegan los avisos');
      expect(servicio['desvincular']).toHaveBeenCalledWith('i-1');
    });

    it('anular la invitación sin usar habla de «Invitar a alguien», no de conductores', async () => {
      await armar(
        conInvitados({
          invitaciones_pendientes: [codigo({ id: 'c-9', tipo: 'invitado', conductor_nombre: null, invitado_nombre: 'Luis (socio)' })],
        }),
      );
      resultadoDialogo = true;
      seccion()!.querySelector<HTMLButtonElement>('button[aria-label="Anular el enlace de Luis (socio)"]')!.click();
      await estabilizar();
      const config = abrir.calls.mostRecent().args[1];
      expect(config.data.mensaje).toContain('El enlace que creó para Luis (socio) deja de servir.');
      expect(config.data.mensaje).toContain('«Invitar a alguien»');
      expect(servicio['anularCodigo']).toHaveBeenCalledWith('c-9');
    });

    it('con el cupo lleno (contando enlaces sin usar) no ofrece invitar y dice por qué', async () => {
      await armar(
        conInvitados({
          max_invitados: 2,
          invitados: [invitado()],
          invitaciones_pendientes: [codigo({ id: 'c-9', tipo: 'invitado', conductor_nombre: null, invitado_nombre: 'Luis' })],
        }),
      );
      expect(boton('Invitar a alguien')).toBeUndefined();
      expect(textoSeccion()).toContain('Ya hay 2 personas invitadas');
    });

    it('con el bot sin configurar no ofrece invitar (el enlace no serviría)', async () => {
      await armar(conInvitados({ bot_configurado: false }));
      expect(boton('Invitar a alguien')).toBeUndefined();
    });
  });

  it('nada de «turbo» en la página', async () => {
    await armar(
      estadoTelegram({
        es_superadmin: true,
        mi_vinculo: miVinculo(),
        vinculos: [vinculo(), vinculo({ id: 'v-2', viaje_en_curso: null, viajes_en_curso: 0 })],
        codigos_pendientes: [codigo()],
      }),
    );
    expect(texto().toLowerCase()).not.toContain('turbo');
  });

  // ------------------------------------------------------------ gasto en IA
  describe('«Gasto en IA»', () => {
    afterEach(() => (gastoIaPorDefecto = gastoIa()));
    const tarjeta = (): HTMLElement | null => raiz().querySelector('app-telegram-gasto-ia');
    const textoTarjeta = (): string => plano(tarjeta()?.textContent);
    const fila = (servicio: string): string =>
      plano(
        Array.from(tarjeta()?.querySelectorAll('tbody tr') ?? []).find((tr) =>
          plano(tr.querySelector('th')?.textContent).startsWith(servicio),
        )?.textContent,
      );

    it('dice que es un estimado y da hoy y el mes por servicio', async () => {
      gastoIaPorDefecto = gastoIa({
        hoy: periodoIa({
          gemini: {
            ...periodoIa().gemini,
            lecturas: 1, lecturas_con_tokens: 1, tokens_entrada: 8000, tokens_cache: 2000, tokens_salida: 1000,
            lecturas_usd: 0.0071, segundos_voz: 60, voz_usd: 0.00192, usd: 0.00902, cop: 36.08,
          },
          elevenlabs: { caracteres: 500, creditos: 500, usd: 0.0909, cop: 363.6 },
          total_usd: 0.09992, total_cop: 399.68,
        }),
        mes: periodoIa({
          desde: '2026-12-01',
          gemini: { ...periodoIa().gemini, lecturas: 40, lecturas_con_tokens: 40, lecturas_usd: 0.25, usd: 0.25, cop: 1000 },
          elevenlabs: { caracteres: 12000, creditos: 12000, usd: 2.18, cop: 8720 },
          total_usd: 2.43, total_cop: 9720,
        }),
        modelo_voz: 'gemini-3-flash-preview',
      });
      await armar(estadoTelegram());

      expect(servicio['gastoIa']).toHaveBeenCalledTimes(1);
      expect(textoTarjeta()).toContain('Gasto en IA');
      expect(textoTarjeta()).toContain(
        'Es un estimado con los precios que Lactis tiene configurados. Lo que se cobra de verdad está en la factura de Google y en la de ElevenLabs.',
      );
      expect(fila('Lecturas de gastos · Google (Gemini)')).toContain('US$0,0071 · $28');
      expect(fila('Lecturas de gastos')).toContain('8.000 tokens de entrada, 2.000 de caché y 1.000 de salida');
      expect(fila('Lecturas de gastos')).toContain('US$0,25 · $1.000');
      expect(fila('Notas de voz a texto · Google (Gemini)')).toContain('1 min de audio');
      expect(fila('Respuestas en voz · ElevenLabs')).toContain('500 caracteres de 6.000 que permite el tope diario');
      expect(fila('Respuestas en voz')).toContain('12.000 créditos de 121.000 del plan del mes');
      expect(fila('Total')).toContain('US$0,0999 · $400');
      expect(fila('Total')).toContain('US$2,43 · $9.720');
      expect(textoTarjeta()).toContain('Ese cupo es de toda la cuenta de Lactis, no solo de esta empresa.');
      // No agrega un segundo botón relleno
      expect(rellenosPc().length).toBe(1);
    });

    it('la voz con días sin precio dice «Al menos»', async () => {
      gastoIaPorDefecto = gastoIa({
        mes: periodoIa({
          desde: '2026-12-01',
          gemini: { ...periodoIa().gemini, segundos_voz: 90, voz_usd: 0.00192, voz_completa: false, usd: 0.00192, cop: 7.68, completo: false },
          total_usd: 0.00192, total_cop: 7.68, completo: false,
        }),
      });
      await armar(estadoTelegram());
      expect(fila('Notas de voz a texto')).toContain('Al menos US$0,0019');
    });

    it('lo que no se puede calcular lo dice con su motivo y no lo muestra en cero', async () => {
      const sinPrecio = periodoIa({
        gemini: {
          ...periodoIa().gemini,
          lecturas: 2, lecturas_con_tokens: 2, lecturas_sin_precio: 2, lecturas_usd: null,
          segundos_voz: 20, voz_usd: null, usd: null, cop: null, completo: false,
        },
        total_usd: null, total_cop: null, completo: false,
      });
      gastoIaPorDefecto = gastoIa({
        hoy: sinPrecio,
        mes: { ...sinPrecio, desde: '2026-12-01' },
        dias: [sinPrecio],
        motivo_sin_precio_lecturas: 'No hay precio configurado para gemini-9-ultra.',
        motivo_sin_precio_voz: 'Las notas de voz las pasa a texto OpenAI, y Lactis no tiene su precio.',
        voz_servicio: 'OpenAI',
      });
      await armar(estadoTelegram());

      expect(fila('Lecturas de gastos')).toContain('No se puede calcular');
      expect(fila('Lecturas de gastos')).not.toContain('US$0');
      expect(fila('Notas de voz a texto · OpenAI')).toContain('No se puede calcular');
      expect(fila('Total')).toContain('No se puede calcular');
      expect(fila('Total')).not.toContain('US$0');
      expect(textoTarjeta()).toContain('No hay precio configurado para gemini-9-ultra.');
      expect(textoTarjeta()).toContain('Las notas de voz las pasa a texto OpenAI, y Lactis no tiene su precio.');
    });

    it('si el gasto no carga lo dice y el resto de la página sigue', async () => {
      await armar(estadoTelegram({ vinculos: [vinculo()] }));
      servicio['gastoIa'].and.returnValue(throwError(() => new Error('sin red')));
      fixture.debugElement.query((d) => d.name === 'app-telegram-gasto-ia').componentInstance.cargar();
      await estabilizar();
      expect(textoTarjeta()).toContain('No se pudo cargar el gasto en IA.');
      expect(textoTarjeta()).not.toContain('US$');
      expect(texto()).toContain('Pedro Pérez');
      expect(rellenosPc().length).toBe(1);
    });
  });
});
