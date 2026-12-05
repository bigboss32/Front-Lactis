import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE } from '../../core/api.service';
import {
  TelegramCodigoCreado,
  TelegramEstado,
  TelegramMiVinculo,
  TelegramWebhookEstado,
} from '../../core/models';
import { TelegramService } from './telegram.service';

const BASE = `${API_BASE}/transporte/telegram`;

export const estadoTelegram = (cambios: Partial<TelegramEstado> = {}): TelegramEstado => ({
  bot_configurado: true,
  ia_configurada: true,
  voz_configurada: true,
  habilitado: true,
  bot_usuario: 'lactis_bot',
  mi_vinculo: null,
  mi_vinculo_activo: null,
  vinculos: [],
  codigos_pendientes: [],
  es_superadmin: false,
  ...cambios,
});

export const miVinculo = (cambios: Partial<TelegramMiVinculo> = {}): TelegramMiVinculo => ({
  id: 'mv-1',
  estado: 'activo',
  telegram_usuario: 'alirio',
  telegram_nombre: 'Alirio Gómez',
  vinculado_en: '2026-12-01T15:00:00Z',
  avisos_modo: 'cada_gasto',
  confirmar_antes_de: null,
  ...cambios,
});

export const codigoCreado = (cambios: Partial<TelegramCodigoCreado> = {}): TelegramCodigoCreado => ({
  id: 'c-1',
  tipo: 'conductor',
  codigo: 'AbCdEfGhIjKlMnOpQrStUv',
  enlace: 'https://t.me/lactis_bot?start=AbCdEfGhIjKlMnOpQrStUv',
  vence_en: '2026-12-06T21:15:00Z',
  conductor_nombre: 'Pedro Pérez',
  tiene_viajes: true,
  ya_vinculado: false,
  qr_svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>',
  ...cambios,
});

export const webhookEstado = (cambios: Partial<TelegramWebhookEstado> = {}): TelegramWebhookEstado => ({
  bot_configurado: true,
  ia_configurada: true,
  voz_configurada: true,
  bot_usuario: 'lactis_bot',
  url_registrada: 'https://api.lactis.maroa.co/api/v1/telegram/webhook',
  pendientes: 0,
  ultimo_error_telegram: null,
  errores_24h: 0,
  ultimos_errores: [],
  lecturas_hoy: 12,
  ...cambios,
});

describe('TelegramService', () => {
  let servicio: TelegramService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    servicio = TestBed.inject(TelegramService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('estado: GET /transporte/telegram y lo devuelve tal cual', () => {
    let recibido: TelegramEstado | undefined;
    servicio.estado().subscribe((r) => (recibido = r));
    const req = http.expectOne(BASE);
    expect(req.request.method).toBe('GET');
    req.flush(estadoTelegram());
    expect(recibido).toEqual(estadoTelegram());
  });

  it('crearCodigoConductor: POST .../codigos con {conductor_nombre}', () => {
    let recibido: TelegramCodigoCreado | undefined;
    servicio.crearCodigoConductor('Pedro Pérez').subscribe((r) => (recibido = r));
    const req = http.expectOne(`${BASE}/codigos`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ conductor_nombre: 'Pedro Pérez' });
    req.flush(codigoCreado(), { status: 201, statusText: 'Created' });
    expect(recibido?.enlace).toBe(codigoCreado().enlace);
  });

  it('crearCodigoMio: POST .../codigos/mio sin cuerpo', () => {
    servicio.crearCodigoMio().subscribe();
    const req = http.expectOne(`${BASE}/codigos/mio`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush(codigoCreado({ tipo: 'usuario', conductor_nombre: null }), { status: 201, statusText: 'Created' });
  });

  it('anularCodigo: DELETE .../codigos/{id}', () => {
    let terminado = false;
    servicio.anularCodigo('c-1').subscribe({ complete: () => (terminado = true) });
    const req = http.expectOne(`${BASE}/codigos/c-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(terminado).toBeTrue();
  });

  it('confirmarMiVinculo: POST .../vinculos/mio/confirmar', () => {
    let recibido: TelegramMiVinculo | undefined;
    servicio.confirmarMiVinculo().subscribe((r) => (recibido = r));
    const req = http.expectOne(`${BASE}/vinculos/mio/confirmar`);
    expect(req.request.method).toBe('POST');
    req.flush(miVinculo());
    expect(recibido?.estado).toBe('activo');
  });

  it('cambiarMisAvisos: PATCH .../vinculos/mio con {avisos_modo}', () => {
    servicio.cambiarMisAvisos('resumen').subscribe();
    const req = http.expectOne(`${BASE}/vinculos/mio`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ avisos_modo: 'resumen' });
    req.flush(miVinculo({ avisos_modo: 'resumen' }));
  });

  it('desvincularMio: es POST .../vinculos/mio/desvincular (no DELETE: basta con consultar)', () => {
    let terminado = false;
    servicio.desvincularMio().subscribe({ complete: () => (terminado = true) });
    const req = http.expectOne(`${BASE}/vinculos/mio/desvincular`);
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(terminado).toBeTrue();
  });

  it('con el id, confirmar y desvincular apuntan a ESE Telegram propio (el pendiente y el activo conviven)', () => {
    servicio.confirmarMiVinculo('mv-pend').subscribe();
    const confirmar = http.expectOne((r) => r.url === `${BASE}/vinculos/mio/confirmar`);
    expect(confirmar.request.method).toBe('POST');
    expect(confirmar.request.params.get('vinculo_id')).toBe('mv-pend');
    confirmar.flush(miVinculo({ id: 'mv-pend' }));

    servicio.desvincularMio('mv-activo').subscribe();
    const quitar = http.expectOne((r) => r.url === `${BASE}/vinculos/mio/desvincular`);
    expect(quitar.request.method).toBe('POST');
    expect(quitar.request.params.get('vinculo_id')).toBe('mv-activo');
    quitar.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('desvincular: DELETE .../vinculos/{id}', () => {
    servicio.desvincular('v-1').subscribe();
    const req = http.expectOne(`${BASE}/vinculos/v-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('sugerenciasConductores: GET /transporte/conductores/sugerencias', () => {
    let nombres: string[] = [];
    servicio.sugerenciasConductores().subscribe((r) => (nombres = r.conductores.map((c) => c.nombre)));
    const req = http.expectOne(`${API_BASE}/transporte/conductores/sugerencias`);
    expect(req.request.method).toBe('GET');
    req.flush({ conductores: [{ nombre: 'Pedro Pérez', vinculado: false, tiene_viajes: true }] });
    expect(nombres).toEqual(['Pedro Pérez']);
  });

  it('el bot de todo Lactis: GET, POST y DELETE /telegram/admin/webhook', () => {
    const url = `${API_BASE}/telegram/admin/webhook`;
    servicio.webhook().subscribe();
    const ver = http.expectOne(url);
    expect(ver.request.method).toBe('GET');
    ver.flush(webhookEstado());

    servicio.conectarBot().subscribe();
    const conectar = http.expectOne(url);
    expect(conectar.request.method).toBe('POST');
    conectar.flush(webhookEstado());

    let despues: TelegramWebhookEstado | undefined;
    servicio.desconectarBot().subscribe((r) => (despues = r));
    const desconectar = http.expectOne(url);
    expect(desconectar.request.method).toBe('DELETE');
    desconectar.flush(webhookEstado({ url_registrada: null }));
    expect(despues?.url_registrada).toBeNull();
  });
});
