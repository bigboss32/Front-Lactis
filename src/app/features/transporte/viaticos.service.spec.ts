import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_BASE } from '../../core/api.service';
import { VehiculoGasto, ViaticoMovimiento, ViaticosDelViaje } from '../../core/models';
import { ViaticosService } from './viaticos.service';

const VIAJE = 'v-1';
const BASE = `${API_BASE}/transporte/viajes/${VIAJE}/viaticos`;

const RESUMEN: ViaticosDelViaje = {
  viaje_id: VIAJE,
  numero: 8,
  estado: 'en_curso',
  vehiculo_id: 'veh-1',
  vehiculo_placa: 'ABC123',
  vehiculo_nombre: 'Turbo',
  conductor_nombre: 'Yojan Pérez',
  origen: 'Finca',
  destino: 'Bogotá',
  fecha_salida: '2026-12-01',
  fecha_regreso: null,
  entregado: '300000.00',
  gastado: '120000.00',
  devuelto: '0.00',
  saldo: '180000.00',
  por_devolver: '180000.00',
  puesto_de_mas: '0.00',
  movimientos: [],
  gastos: [],
  viaticos_como_gasto_normal: '0.00',
};

const MOVIMIENTO: ViaticoMovimiento = {
  id: 'm-1',
  estado: 'activo',
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
  empresa_id: 'e-1',
  viaje_id: VIAJE,
  tipo: 'entrega',
  fecha: '2026-12-01',
  valor: '300000.00',
  concepto: 'en efectivo',
  motivo_para_no_eliminar: null,
};

const GASTO: VehiculoGasto = {
  id: 'g-1',
  estado: 'activo',
  created_at: '2026-12-01T12:00:00Z',
  updated_at: '2026-12-01T12:00:00Z',
  empresa_id: 'e-1',
  vehiculo_id: 'veh-1',
  viaje_id: VIAJE,
  fecha: '2026-12-01',
  categoria: 'viaticos',
  concepto: 'Almuerzo',
  valor: '20000.00',
  odometro: null,
  adjunto_url: null,
  pagado_por: 'viaticos',
  pagado_por_nombre: null,
};

describe('ViaticosService', () => {
  let servicio: ViaticosService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    servicio = TestBed.inject(ViaticosService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('obtener: GET .../viaticos y devuelve el resumen tal cual', () => {
    let recibido: ViaticosDelViaje | undefined;
    servicio.obtener(VIAJE).subscribe((r) => (recibido = r));
    const req = http.expectOne(BASE);
    expect(req.request.method).toBe('GET');
    req.flush(RESUMEN);
    expect(recibido).toEqual(RESUMEN);
  });

  it('entregar: POST .../entregas con el cuerpo', () => {
    let recibido: ViaticoMovimiento | undefined;
    const cuerpo = { fecha: '2026-12-01', valor: 300000, concepto: 'en efectivo' };
    servicio.entregar(VIAJE, cuerpo).subscribe((r) => (recibido = r));
    const req = http.expectOne(`${BASE}/entregas`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(cuerpo);
    req.flush(MOVIMIENTO);
    expect(recibido).toEqual(MOVIMIENTO);
  });

  it('devolver: POST .../devoluciones con el cuerpo', () => {
    const cuerpo = { fecha: '2026-12-03', valor: 180000, concepto: null };
    servicio.devolver(VIAJE, cuerpo).subscribe();
    const req = http.expectOne(`${BASE}/devoluciones`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(cuerpo);
    req.flush({ ...MOVIMIENTO, id: 'm-2', tipo: 'devolucion', valor: '180000.00' });
  });

  it('eliminarMovimiento: DELETE .../movimientos/{id}', () => {
    let terminado = false;
    servicio.eliminarMovimiento(VIAJE, 'm-1').subscribe({ complete: () => (terminado = true) });
    const req = http.expectOne(`${BASE}/movimientos/m-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(terminado).toBeTrue();
  });

  it('anotarGasto: POST .../gastos con fecha, en qué y valor', () => {
    let recibido: VehiculoGasto | undefined;
    const cuerpo = { fecha: '2026-12-01', concepto: 'Almuerzo', valor: 20000 };
    servicio.anotarGasto(VIAJE, cuerpo).subscribe((r) => (recibido = r));
    const req = http.expectOne(`${BASE}/gastos`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(cuerpo);
    req.flush(GASTO);
    expect(recibido).toEqual(GASTO);
  });

  it('corregirGasto: PUT .../gastos/{id} solo con lo que cambia', () => {
    const cuerpo = { valor: 25000 };
    servicio.corregirGasto(VIAJE, 'g-1', cuerpo).subscribe();
    const req = http.expectOne(`${BASE}/gastos/g-1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(cuerpo);
    req.flush({ ...GASTO, valor: '25000.00' });
  });

  it('eliminarGasto: DELETE .../gastos/{id}', () => {
    servicio.eliminarGasto(VIAJE, 'g-1').subscribe();
    const req = http.expectOne(`${BASE}/gastos/g-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('subirFoto: POST .../gastos/{id}/foto con el archivo en el campo «file»', () => {
    let recibido: VehiculoGasto | undefined;
    const archivo = new File(['x'], 'recibo.jpg', { type: 'image/jpeg' });
    servicio.subirFoto(VIAJE, 'g-1', archivo).subscribe((r) => (recibido = r));
    const req = http.expectOne(`${BASE}/gastos/g-1/foto`);
    expect(req.request.method).toBe('POST');
    const form = req.request.body as FormData;
    expect(form instanceof FormData).toBeTrue();
    expect((form.get('file') as File).name).toBe('recibo.jpg');
    const conFoto = { ...GASTO, adjunto_url: 'transporte/recibo.jpg' };
    req.flush(conFoto);
    expect(recibido).toEqual(conFoto);
  });
});
