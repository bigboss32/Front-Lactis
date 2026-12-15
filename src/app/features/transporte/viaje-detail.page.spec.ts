import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  AbonoFlete,
  EstadoCajaTurbo,
  VehiculoGasto,
  ViajeDetalle,
  ViajeServicio,
  ViaticoMovimiento,
  ViaticosDelViaje,
} from '../../core/models';
import { CajaTurboService } from './caja.service';
import { TransporteGastosService } from './transporte-gastos.service';
import { ViajeDetailPage } from './viaje-detail.page';
import { ViajeFinalizarDialog } from './viaje-finalizar.dialog';
import { ViajesService } from './viajes.service';
import { ViaticosMovimientoDialog } from './viaticos-movimiento.dialog';
import { ViaticosService } from './viaticos.service';

/**
 * «Plata del viaje» y el botón «Reintegrar al conductor». Lo de siempre del detalle (servicios,
 * abonos, finalizar) no se vuelve a probar aquí.
 *
 * La regla que se cuida: el viaje solo sabe lo que el chofer PUSO, no si ya se le devolvió, así
 * que el botón se ofrece con lo que la turbo le debe HOY al chofer (la misma pregunta que se hace
 * el servidor). Un botón que abre un diálogo sin nada que pagar sería un botón que siempre falla.
 */

function gasto(extra: Partial<VehiculoGasto>): VehiculoGasto {
  return {
    id: 'g-1',
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    vehiculo_id: 'veh-1',
    viaje_id: 'v-1',
    fecha: '2026-03-10',
    categoria: 'peajes',
    concepto: null,
    valor: '120000',
    odometro: null,
    adjunto_url: null,
    pagado_por: 'conductor',
    pagado_por_nombre: 'Yojan Pérez',
    ...extra,
  };
}

function detalle(extra: Partial<ViajeDetalle> = {}): ViajeDetalle {
  return {
    id: 'v-1',
    empresa_id: 'e-1',
    estado: 'finalizado',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    numero: 1,
    vehiculo_id: 'veh-1',
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: 'La turbo',
    fecha_salida: '2026-03-10',
    fecha_regreso: null,
    origen: 'Nápoles',
    destino: 'Cali',
    conductor_nombre: 'Yojan Pérez',
    pago_conductor: '100000',
    odometro_salida: null,
    odometro_regreso: null,
    observaciones: null,
    total_ingresos: '900000',
    ingresos_terceros: '900000',
    ingresos_internos: '0',
    total_gastos_viaje: '370000',
    utilidad: '530000',
    saldo_cartera: '0',
    total_cobrado: '800000',
    gastos_pagados_caja: '150000',
    puesto_por_conductor: '120000',
    puesto_por_quesera: '0',
    caja_del_viaje: '550000',
    servicios: [],
    gastos: [gasto({})],
    ...extra,
  } as ViajeDetalle;
}

/** Lo que la turbo debe hoy a Yojan (con otra grafía del nombre, como lo junta el servidor). */
function estadoCon(saldoYojan: string | null): EstadoCajaTurbo {
  return {
    hasta: null,
    vehiculo_id: 'veh-1',
    caja: '0',
    deudas:
      saldoYojan === null
        ? []
        : [
            {
              contraparte: 'conductor',
              nombre: 'yojan  pérez',
              prestado: '0',
              gastos_pagados: '120000',
              pagado: '0',
              saldo: saldoYojan,
            },
          ],
    total_deuda: saldoYojan ?? '0',
    por_cobrar: '0',
    posicion_neta: '0',
  };
}

describe('ViajeDetailPage: la plata del viaje y el reintegro al chofer', () => {
  let fixture: ComponentFixture<ViajeDetailPage>;
  let estado: jasmine.Spy;
  let abrirDialogo: jasmine.Spy;

  const armar = async (
    viaje: ViajeDetalle,
    respuestaEstado: () => Observable<EstadoCajaTurbo>,
  ): Promise<void> => {
    estado = jasmine.createSpy('estado').and.callFake(respuestaEstado);
    abrirDialogo = jasmine
      .createSpy('open')
      .and.callFake(() => ({ afterClosed: () => of(undefined) }));
    await TestBed.configureTestingModule({
      imports: [ViajeDetailPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        {
          provide: ViajesService,
          useValue: {
            detalle: () => of(viaje),
            // Anular no toca los gastos: el servidor devuelve el viaje anulado con lo mismo puesto por el chofer.
            anular: () => of({ ...viaje, estado: 'anulado' }),
          },
        },
        { provide: TransporteGastosService, useValue: {} },
        { provide: CajaTurboService, useValue: { estado } },
        { provide: ViaticosService, useValue: { obtener: () => of(null) } },
        { provide: MatDialog, useValue: { open: abrirDialogo } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeDetailPage);
    fixture.componentRef.setInput('id', 'v-1');
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const boton = (): HTMLButtonElement | null =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
      (b) => (b.textContent ?? '').includes('Reintegrar al conductor'),
    ) ?? null;

  const texto = (): string =>
    ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');

  it('suma en la tarjeta lo que puso cada quien y deja la cuenta a la vista', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    const t = texto();
    expect(t).toContain('Plata del viaje');
    expect(t).toContain('Gastos pagados con la caja');
    expect(t).toContain('Puestos por el conductor, de su bolsillo');
    expect(t).toContain('Caja del viaje');
  });

  it('ofrece «Reintegrar al conductor» si la turbo todavía le debe', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    expect(boton()).not.toBeNull();
    expect(estado).toHaveBeenCalledWith(null, 'veh-1'); // sin corte de fecha, del vehículo del viaje
  });

  it('NO lo ofrece cuando ya se le devolvió todo (el saldo es cero)', async () => {
    await armar(detalle(), () => of(estadoCon('0')));
    expect(boton()).toBeNull();
  });

  it('tampoco lo ofrece si la turbo no le debe nada a ese chofer', async () => {
    await armar(detalle(), () => of(estadoCon(null)));
    expect(boton()).toBeNull();
  });

  it('no consulta ni ofrece nada si el chofer no puso plata de su bolsillo', async () => {
    await armar(
      detalle({ puesto_por_conductor: '0', gastos: [gasto({ pagado_por: 'caja', pagado_por_nombre: null })] }),
      () => of(estadoCon('120000')),
    );
    expect(boton()).toBeNull();
    expect(estado).not.toHaveBeenCalled();
  });

  it('si la consulta falla lo ofrece igual: el diálogo vuelve a consultar y decide', async () => {
    await armar(detalle(), () => throwError(() => new Error('sin red')));
    expect(boton()).not.toBeNull();
  });

  it('en un viaje anulado no consulta ni ofrece el reintegro: sus gastos ya no cuentan en las deudas', async () => {
    await armar(detalle({ estado: 'anulado' }), () => of(estadoCon('120000')));
    expect(boton()).toBeNull();
    expect(texto()).not.toContain('Hoy la turbo le debe');
    expect(estado).not.toHaveBeenCalled();
  });

  it('al anular el viaje deja de ofrecer «Reintegrar» y de decir que se le debe (la cifra de antes ya es falsa)', async () => {
    await armar(detalle({ estado: 'en_curso' }), () => of(estadoCon('120000')));
    expect(boton()).not.toBeNull();
    expect(texto()).toContain('Hoy la turbo le debe a Yojan Pérez');

    abrirDialogo.and.callFake(() => ({ afterClosed: () => of(true) })); // confirma «Anular viaje»
    fixture.componentInstance.anular();
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();

    expect(fixture.componentInstance.viaje()?.estado).toBe('anulado');
    expect(boton()).toBeNull();
    expect(texto()).not.toContain('Hoy la turbo le debe');
    expect(fixture.componentInstance.deudaConElChofer()).toBeNull();
  });

  it('abre el pago ya llenado con el chofer, su vehículo y el valor que él puso', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    boton()!.click();
    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const datos = abrirDialogo.calls.mostRecent().args[1].data;
    expect(datos).toEqual({
      tipo: 'pago',
      vehiculoId: 'veh-1',
      contraparte: 'conductor',
      contraparteNombre: 'Yojan Pérez',
      valor: 120000,
    });
  });
});

/**
 * Ida y regreso por separado, cada uno con su subtotal; las tarjetas van con la cifra sola (su
 * cuenta está abajo) y la pantalla dice cuándo el reparto no da la cifra del servidor; los botones
 * hacen la MISMA pregunta que el servidor (un botón que el servidor siempre rechaza es un defecto).
 * Lo que no dice nada no sale: renglones en $ 0, columnas vacías, «→ —»; y nada de eso cambia una
 * suma (lo que se ve sigue sumando exacto la cifra grande).
 *
 * El viaje Nº 5 suma exacto: ida = Don Pedro 1.000.000 (pagada) + queso de la quesera 200.000 + Doña Rosa
 * 300.000 (100.000 abonados) y Juan 500.000 anulado; regreso = YEFFER 1.200.000 pendiente.
 */
const abono = (valor: string): AbonoFlete => ({
  id: 'ab-' + valor,
  fecha: '2026-03-10',
  valor,
  metodo: 'efectivo',
  referencia: null,
  observaciones: null,
});

function servicio(extra: Partial<ViajeServicio>): ViajeServicio {
  return {
    id: 's-x',
    empresa_id: 'e-1',
    estado: 'pendiente',
    created_at: '2026-03-10T00:00:00Z',
    updated_at: '2026-03-10T00:00:00Z',
    viaje_id: 'v-1',
    sentido: 'ida',
    tipo_cobro: 'precio_fijo',
    es_interno: false,
    cliente_id: 'c-1',
    cliente_nombre: 'Cliente',
    descripcion: 'Queso',
    kilos: null,
    tarifa_kilo: null,
    valor_total: '0',
    abonado: '0',
    saldo: '0',
    observaciones: null,
    abonos: [],
    lineas: [],
    ...extra,
  };
}

const DON_PEDRO = servicio({
  id: 's-1', cliente_nombre: 'Don Pedro', estado: 'pagada', valor_total: '1000000.00',
  abonado: '1000000.00', saldo: '0.00', abonos: [abono('1000000.00')],
});
const JUAN = servicio({ id: 's-2', cliente_nombre: 'Juan', estado: 'anulada', valor_total: '500000.00' });
const QUESO = servicio({
  id: 's-3', es_interno: true, cliente_id: null, cliente_nombre: null, estado: 'interno',
  tipo_cobro: 'por_kilo', descripcion: 'Queso propio', kilos: '200', tarifa_kilo: '1000', valor_total: '200000.00',
});
const DONA_ROSA = servicio({
  id: 's-4', cliente_nombre: 'Doña Rosa', estado: 'parcial', valor_total: '300000.00',
  abonado: '100000.00', saldo: '200000.00', abonos: [abono('100000.00')],
});
const YEFFER = servicio({
  id: 's-5', sentido: 'regreso', cliente_nombre: 'YEFFER ALIRIO', descripcion: 'Cajas de tomate + Bultos',
  valor_total: '1200000.00', saldo: '1200000.00',
  lineas: [
    { id: 'l-1', orden: 1, descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: '200', precio_unitario: '5000', valor: '1000000' },
    { id: 'l-2', orden: 2, descripcion: 'Bultos', unidad: 'fijo', cantidad: '1', precio_unitario: '200000', valor: '200000' },
  ],
});
const viajeCinco = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
  detalle({
    numero: 5, estado: 'en_curso', origen: 'Gucamayas', destino: 'Bogota', pago_conductor: '300000',
    servicios: [DON_PEDRO, JUAN, QUESO, DONA_ROSA, YEFFER],
    gastos: [
      gasto({ id: 'g-1', valor: '120000' }),
      gasto({ id: 'g-2', categoria: 'combustible', valor: '850000', pagado_por: 'caja', pagado_por_nombre: null }),
    ],
    total_ingresos: '2700000', ingresos_terceros: '2500000', ingresos_internos: '200000',
    total_gastos_viaje: '1270000', utilidad: '1430000', saldo_cartera: '1400000', total_cobrado: '1100000',
    gastos_pagados_caja: '850000', puesto_por_conductor: '120000', puesto_por_quesera: '0',
    caja_del_viaje: '-50000',
    ...extra,
  });

/**
 * Viáticos (pagado_por 'viaticos'): al viaje Nº 5 se le entregaron $ 300.000 y gastó $ 120.000 en
 * tres gastos. Suben los gastos del viaje (1.270.000 + 120.000) y la entrega sale de la caja
 * (−50.000 − 300.000). Sin devoluciones: le quedan $ 180.000.
 */
const viatico = (id: string, concepto: string, valor: string): VehiculoGasto =>
  gasto({ id, categoria: 'viaticos', concepto, valor, pagado_por: 'viaticos', pagado_por_nombre: null });
const VIATICOS_GASTOS = [
  viatico('gv-1', 'Almuerzo', '25000'),
  viatico('gv-2', 'Hotel', '80000'),
  viatico('gv-3', 'Parqueadero', '15000'),
];
const conViaticos = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
  viajeCinco({
    gastos: [...viajeCinco().gastos, ...VIATICOS_GASTOS],
    total_gastos_viaje: '1390000', utilidad: '1310000', caja_del_viaje: '-350000',
    viaticos_entregados: '300000.00', viaticos_gastados: '120000.00', viaticos_devueltos: '0.00',
    viaticos_saldo: '180000.00', viaticos_por_devolver: '180000.00', viaticos_puesto_de_mas: '0.00',
    ...extra,
  });
/** Un servidor que ya manda los viáticos, en un viaje sin ninguno. */
const sinViaticos = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
  viajeCinco({
    viaticos_entregados: '0.00', viaticos_gastados: '0.00', viaticos_devueltos: '0.00',
    viaticos_saldo: '0.00', viaticos_por_devolver: '0.00', viaticos_puesto_de_mas: '0.00',
    ...extra,
  });
const RESUMEN_VIATICOS = {
  viaje_id: 'v-1', numero: 5, estado: 'en_curso', vehiculo_id: 'veh-1', vehiculo_placa: 'ABC123',
  vehiculo_nombre: 'La turbo', conductor_nombre: 'Yojan Pérez', origen: 'Gucamayas', destino: 'Bogota',
  fecha_salida: '2026-03-10', fecha_regreso: null, entregado: '0.00', gastado: '0.00', devuelto: '0.00',
  saldo: '0.00', por_devolver: '0.00', puesto_de_mas: '0.00', movimientos: [], gastos: [],
  viaticos_como_gasto_normal: '0.00',
} as ViaticosDelViaje;

describe('ViajeDetailPage: ida y regreso, botones y cuentas', () => {
  let fixture: ComponentFixture<ViajeDetailPage>;
  let open: jasmine.Spy;
  let snack: jasmine.Spy;
  let detalleSpy: jasmine.Spy;
  let obtenerViaticos: jasmine.Spy;

  const armar = async (
    viaje: ViajeDetalle,
    opciones: {
      cierre?: ViajeServicio | ViaticoMovimiento | true;
      permiso?: (modulo: string, accion?: string) => boolean;
      /** `?vista=` de la ruta (la vuelta desde «Viáticos del viaje»). */
      vista?: string;
    } = {},
  ): Promise<void> => {
    open = jasmine.createSpy('open').and.callFake(() => ({ afterClosed: () => of(opciones.cierre) }));
    snack = jasmine.createSpy('snack');
    detalleSpy = jasmine.createSpy('detalle').and.callFake(() => of(viaje));
    obtenerViaticos = jasmine.createSpy('obtener').and.callFake(() => of(RESUMEN_VIATICOS));
    await TestBed.configureTestingModule({
      imports: [ViajeDetailPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: ViajesService, useValue: { detalle: detalleSpy } },
        { provide: TransporteGastosService, useValue: {} },
        { provide: CajaTurboService, useValue: { estado: () => of(estadoCon('120000')) } },
        { provide: ViaticosService, useValue: { obtener: obtenerViaticos } },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { open: snack } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: opciones.permiso ?? (() => true),
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeDetailPage);
    fixture.componentRef.setInput('id', 'v-1');
    if (opciones.vista !== undefined) fixture.componentRef.setInput('vista', opciones.vista);
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const normal = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const texto = (): string => normal(raiz().textContent);
  const botonCon = (t: string, dentro: ParentNode = raiz()): HTMLButtonElement | null =>
    Array.from(dentro.querySelectorAll<HTMLButtonElement>('button')).find((b) => normal(b.textContent).includes(t)) ?? null;
  const sentido = (s: 'ida' | 'regreso'): HTMLElement =>
    raiz().querySelector<HTMLElement>(`[data-sentido="${s}"]`)!;
  const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
  const itemMenu = (t: string): HTMLButtonElement | null =>
    Array.from(overlay().querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item')).find((b) =>
      normal(b.textContent).includes(t),
    ) ?? null;
  const abrirMenu = async (ariaLabel: string): Promise<void> => {
    const disparador = raiz().querySelector<HTMLButtonElement>(`button[aria-label="${ariaLabel}"]`);
    expect(disparador).withContext(ariaLabel).not.toBeNull();
    disparador!.click();
    await estabilizar();
  };

  /** La tarjeta de cifra con ese título («Fletes», «Gastos», «Utilidad», «Por cobrar»). */
  const tarjeta = (titulo: string): HTMLElement | null =>
    Array.from(raiz().querySelectorAll<HTMLElement>('.total-card')).find(
      (c) => normal(c.querySelector('.titulo')?.textContent) === titulo,
    ) ?? null;
  const cifraDe = (titulo: string): string => normal(tarjeta(titulo)?.querySelector('.valor')?.textContent);

  it('separa la ida y el regreso, cada uno con su subtotal', async () => {
    await armar(viajeCinco());
    const t = texto();
    expect(t).toContain('Total de la ida (sin el anulado)');
    expect(t).toContain('Total del regreso');
    // Celda por celda: el pie también trae «$ 200.000» en la nota del queso de la quesera, que vale lo
    // mismo que el «Por cobrar» de la ida; buscarlo en todo el pie no comprobaría esa celda.
    const pie = Array.from(sentido('ida').querySelectorAll('tfoot td.c-num')).map((td) => normal(td.textContent));
    expect(pie).toEqual(['$ 1.500.000', '$ 1.100.000', '$ 200.000']);
    const pieRegreso = Array.from(sentido('regreso').querySelectorAll('tfoot td.c-num')).map((td) => normal(td.textContent));
    expect(pieRegreso).toEqual(['$ 1.200.000', '$ 0', '$ 1.200.000']);
    expect(t).toContain('Incluye $ 200.000 de queso de la quesera, que no se cobra');
    // Nada se pierde: los 4 fletes de la ida y el del regreso están en su tarjeta.
    expect(sentido('ida').querySelectorAll('tbody tr').length).toBe(4);
    expect(sentido('regreso').querySelectorAll('tbody tr').length).toBe(1);
  });

  it('el anulado va al final de su sentido, tachado y con «No suma» (sin leyenda aparte que lo repita)', async () => {
    await armar(viajeCinco());
    const filas = sentido('ida').querySelectorAll('tbody tr');
    const ultima = filas[filas.length - 1] as HTMLElement;
    expect(normal(ultima.textContent)).toContain('Juan');
    expect(normal(ultima.textContent)).toContain('No suma');
    expect(normal(ultima.querySelector('s')?.textContent)).toBe('$ 500.000');
    expect(texto()).not.toContain('no entra en la suma');
  });

  it('las cuatro cifras van solas: su cuenta está abajo (fletes y pie de gastos), sin iconos ni color por tipo', async () => {
    await armar(viajeCinco());
    expect(cifraDe('Fletes')).toBe('$ 2.700.000');
    expect(cifraDe('Gastos')).toBe('$ 1.270.000');
    expect(cifraDe('Utilidad')).toBe('$ 1.430.000');
    expect(cifraDe('Por cobrar')).toBe('$ 1.400.000');
    // Todo cuadra y hay algo por cobrar: ninguna tarjeta lleva línea debajo.
    expect(raiz().querySelectorAll('.total-card .sub').length).toBe(0);
    expect(raiz().querySelectorAll('.total-card mat-icon').length).toBe(0);
    expect(Array.from(raiz().querySelectorAll('.total-card')).some((c) => /\btono-/.test(c.className))).toBeFalse();
    const t = texto();
    expect(t).not.toContain('Ida $ 1.500.000 + regreso');
    expect(t).not.toContain('Ida $ 200.000 + regreso');
    expect(t).not.toContain('+ conductor $ 300.000');
    expect(t).not.toContain('$ 2.700.000 − $ 1.270.000');
    expect(t).not.toContain('Terceros $');
  });

  it('si la lista no suma el total del viaje, la tarjeta lo dice con las dos cifras', async () => {
    // El servidor calcula ingresos_terceros = total_ingresos − ingresos_internos.
    await armar(viajeCinco({ total_ingresos: '2800000', ingresos_terceros: '2600000' }));
    expect(cifraDe('Fletes')).toBe('$ 2.800.000');
    const aviso = tarjeta('Fletes')!.querySelector('.aviso-cuadre[role="alert"]');
    expect(normal(aviso?.textContent)).toContain(
      'No cuadra: los fletes de la lista suman $ 2.700.000 y el total dice $ 2.800.000.',
    );
  });

  it('un solo botón relleno: «Finalizar viaje»; los «Agregar…» van con borde', async () => {
    await armar(viajeCinco());
    const rellenos = Array.from(raiz().querySelectorAll<HTMLElement>('[mat-flat-button]'));
    const enElPc = rellenos.filter((b) => !b.classList.contains('solo-celular'));
    expect(enElPc.length).toBe(1);
    expect(normal(enElPc[0].textContent)).toContain('Finalizar viaje');
    // En el celular el relleno es el botón flotante (agregar en lo que se está viendo).
    const enElCelular = rellenos.filter((b) => !b.classList.contains('solo-escritorio'));
    expect(enElCelular.length).toBe(1);
    expect(enElCelular[0].classList).toContain('accion-principal');
    for (const t of ['Agregar flete de ida', 'Agregar flete de regreso', 'Agregar gasto']) {
      const b = botonCon(t);
      expect(b).withContext(t).not.toBeNull();
      expect(b!.hasAttribute('mat-stroked-button')).withContext(t).toBeTrue();
    }
  });

  it('en el celular «Finalizar viaje» va con borde y abre el mismo cierre', async () => {
    await armar(viajeCinco());
    const finalizar = Array.from(raiz().querySelectorAll<HTMLButtonElement>('button.solo-celular')).find((b) =>
      normal(b.textContent).includes('Finalizar viaje'),
    );
    expect(finalizar).toBeDefined();
    expect(finalizar!.hasAttribute('mat-stroked-button')).toBeTrue();
    finalizar!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.calls.mostRecent().args[0]).toBe(ViajeFinalizarDialog);
  });

  /**
   * La franja de datos del viaje, dato por dato («Etiqueta valor»). Cada parte del dato (etiqueta, valor,
   * nota) es su propio elemento y Angular no deja espacios entre elementos: se unen con un espacio, como se
   * leen en pantalla (cada una va en su renglón).
   */
  const franja = (): string[] =>
    Array.from(raiz().querySelectorAll<HTMLElement>('.datos-viaje .info-grid > div')).map((d) =>
      normal(Array.from(d.children).map((parte) => parte.textContent).join(' ')),
    );

  it('la franja de datos no repite el pago del conductor (está en los gastos) ni dice «→ —»', async () => {
    await armar(viajeCinco());
    const datos = franja();
    expect(datos).toContain('Salida 10/03/2026');
    expect(datos).toContain('Conductor Yojan Pérez');
    expect(datos).toContain('Vehículo ABC123 — La turbo');
    expect(datos.join(' | ')).not.toContain('Pago');
    expect(datos.join(' | ')).not.toContain('→ —');
    // Sin ninguna lectura del odómetro, el dato no sale.
    expect(datos.some((d) => d.startsWith('Odómetro'))).toBeFalse();
  });

  it('con una sola lectura del odómetro, la franja dice cuál es', async () => {
    await armar(viajeCinco({ odometro_salida: '54780' }));
    expect(franja()).toContain('Odómetro al salir 54.780 km');
    expect(franja().join(' | ')).not.toContain('→');
  });

  it('con el viaje de vuelta, la franja trae salida → regreso y los km recorridos', async () => {
    await armar(
      viajeCinco({
        estado: 'finalizado', fecha_regreso: '2026-03-12', odometro_salida: '54400', odometro_regreso: '54760',
      }),
    );
    expect(franja()).toContain('Salida → regreso 10/03/2026 → 12/03/2026');
    expect(franja()).toContain('Odómetro 54.400 km → 54.760 km 360 km recorridos');
    // En el celular las dos fechas toman el renglón entero (en media ficha se partían).
    expect(raiz().querySelector('.info-grid > .dato-ancho')?.textContent).toContain('12/03/2026');
  });

  it('«Agregar flete de regreso» abre el formulario ya en regreso', async () => {
    await armar(viajeCinco());
    botonCon('Agregar flete de regreso')!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.calls.mostRecent().args[1].data.sentidoInicial).toBe('regreso');
  });

  it('en el PC, las pestañas Ida · Regreso muestran un sentido a la vez, con cuántos fletes y su total', async () => {
    await armar(viajeCinco());
    const pestanas = (): HTMLButtonElement[] => Array.from(raiz().querySelectorAll<HTMLButtonElement>('.pestana'));
    const seccion = (s: string): HTMLElement => raiz().querySelector<HTMLElement>(`[data-sentido="${s}"]`)!;
    expect(pestanas().map((p) => normal(p.querySelector('.p-nombre')?.textContent))).toEqual(['Ida', 'Regreso']);
    const c = fixture.componentInstance;
    expect(normal(pestanas()[0].querySelector('.p-cuenta')?.textContent)).toBe(String(c.ida().vigentes));
    // El total de la pestaña es el mismo del pie de su tabla.
    expect(normal(pestanas()[1].querySelector('.p-total')?.textContent)).toBe(
      normal(seccion('regreso').querySelector('tfoot td.c-num')?.textContent),
    );
    expect(pestanas()[0].getAttribute('aria-pressed')).toBe('true');
    expect(seccion('ida').classList).not.toContain('oculto-pc');
    expect(seccion('regreso').classList).toContain('oculto-pc');

    pestanas()[1].click();
    await estabilizar();
    expect(pestanas()[1].getAttribute('aria-pressed')).toBe('true');
    expect(seccion('ida').classList).toContain('oculto-pc');
    expect(seccion('regreso').classList).not.toContain('oculto-pc');
    // La pestaña del PC no mueve la vista del celular.
    expect(c.vista()).toBe('ida');
  });

  it('sin fletes de ida pero con regreso, el PC abre en el regreso', async () => {
    const regreso = viajeCinco().servicios.filter((s) => s.sentido === 'regreso');
    expect(regreso.length).toBeGreaterThan(0);
    await armar(viajeCinco({ servicios: regreso }));
    expect(fixture.componentInstance.sentidoPc()).toBe('regreso');
  });

  it('si el flete quedó en otro sentido, avisa dónde quedó y muestra ese sentido', async () => {
    await armar(viajeCinco(), { cierre: servicio({ sentido: 'ida' }) });
    fixture.componentInstance.verVista('regreso');
    await estabilizar();
    botonCon('Agregar flete de regreso')!.click();
    await estabilizar();
    expect(snack).toHaveBeenCalledWith('Flete guardado en la ida', 'OK', jasmine.any(Object));
    expect(fixture.componentInstance.vista()).toBe('ida');
  });

  it('sin fletes de regreso y en curso: lo dice y ofrece agregarlo ahí mismo', async () => {
    await armar(viajeCinco({ servicios: [DON_PEDRO] }));
    expect(normal(sentido('regreso').textContent)).toContain('Todavía no hay fletes de regreso');
    expect(botonCon('Agregar flete de regreso', sentido('regreso'))).not.toBeNull();
  });

  it('sin fletes de regreso y cerrado: lo dice y no ofrece agregar', async () => {
    await armar(viajeCinco({ servicios: [DON_PEDRO], estado: 'finalizado' }));
    expect(normal(sentido('regreso').textContent)).toContain('No se registraron fletes de regreso');
    expect(botonCon('Agregar flete')).toBeNull();
  });

  it('Abonar es un botón con texto y solo sale donde hay saldo', async () => {
    await armar(viajeCinco());
    const abonar = Array.from(raiz().querySelectorAll<HTMLButtonElement>('.btn-abonar'));
    expect(abonar.length).toBe(2);
    expect(abonar.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Abonar al flete de Doña Rosa',
      'Abonar al flete de YEFFER ALIRIO',
    ]);
  });

  it('un flete con abonos no deja eliminar ni anular: los ítems salen deshabilitados y con el motivo', async () => {
    await armar(viajeCinco());
    await abrirMenu('Más opciones del flete de Don Pedro');
    expect(itemMenu('Eliminar flete')?.disabled).toBeTrue();
    expect(itemMenu('Anular flete')?.disabled).toBeTrue();
    expect(normal(overlay().textContent)).toContain('primero borre esos abonos');
    expect(itemMenu('Ver abonos (1)')).not.toBeNull();
  });

  it('un flete sin abonos deja eliminar y anular, sin motivo', async () => {
    await armar(viajeCinco());
    await abrirMenu('Más opciones del flete de Queso de la quesera');
    expect(itemMenu('Eliminar flete')?.disabled).toBeFalse();
    expect(itemMenu('Anular flete')?.disabled).toBeFalse();
    expect(normal(overlay().textContent)).not.toContain('primero borre esos abonos');
  });

  it('«Anular flete»: el queso de la quesera no dice que deja la cartera (nunca estuvo); un flete de cliente sí', async () => {
    await armar(viajeCinco());
    const pagina = fixture.componentInstance;
    const mensaje = (): string => (open.calls.mostRecent().args[1] as { data: { mensaje: string } }).data.mensaje;
    pagina.anularServicio(QUESO);
    expect(mensaje()).toContain('deja de contar en el total de los fletes.');
    expect(mensaje()).not.toContain('cartera');
    pagina.anularServicio(YEFFER);
    expect(mensaje()).toContain('deja de contar en el total de los fletes y en la cartera.');
  });

  it('el flete anulado no tiene ⋮', async () => {
    await armar(viajeCinco());
    expect(raiz().querySelector('button[aria-label="Más opciones del flete de Juan"]')).toBeNull();
  });

  it('«Anular viaje» sale deshabilitado, con el motivo, si el viaje tiene cobros', async () => {
    await armar(viajeCinco());
    await abrirMenu('Más acciones del viaje');
    expect(itemMenu('Anular viaje')?.disabled).toBeTrue();
    expect(normal(overlay().textContent)).toContain('Tiene $ 1.100.000 cobrados en abonos');
  });

  it('«Anular viaje» queda habilitado si ningún flete tiene cobros', async () => {
    await armar(viajeCinco({ servicios: [JUAN, QUESO, YEFFER] }));
    await abrirMenu('Más acciones del viaje');
    expect(itemMenu('Anular viaje')?.disabled).toBeFalse();
    expect(normal(overlay().textContent)).not.toContain('cobrados en abonos');
  });

  it('el pie de gastos cuadra: registrados + conductor = total', async () => {
    await armar(viajeCinco());
    const t = texto();
    // La cifra del renglón, en su celda: «$ 970.000» también sale en la tarjeta Gastos.
    const reg = Array.from(raiz().querySelectorAll('.gastos tfoot tr.pie-linea:first-child td')).map((td) =>
      normal(td.textContent),
    );
    expect(reg).toEqual(['Gastos registrados (2)', '$ 970.000', '']);
    expect(t).toContain('Pago al conductor (Yojan Pérez)');
    expect(t).toContain('+ $ 300.000');
    // Las celdas de un renglón no llevan espacio entre sí: se leen una por una.
    const total = Array.from(raiz().querySelectorAll('.gastos tr.pie-total td')).map((td) => normal(td.textContent));
    expect(total[0]).toBe('Total gastos del viaje');
    expect(total[1]).toBe('= $ 1.270.000');
  });

  it('finalizado: aviso, sin agregar, ningún botón relleno, y Abonar sigue', async () => {
    await armar(viajeCinco({ estado: 'finalizado' }));
    expect(texto()).toContain('Viaje finalizado');
    expect(raiz().querySelector('.accion-principal')).toBeNull();
    expect(botonCon('Agregar flete')).toBeNull();
    expect(botonCon('Agregar gasto')).toBeNull();
    expect(botonCon('Finalizar viaje')).toBeNull();
    expect(raiz().querySelectorAll('[mat-flat-button]').length).toBe(0);
    expect(botonCon('Reabrir')?.hasAttribute('mat-stroked-button')).toBeTrue();
    expect(raiz().querySelectorAll('.btn-abonar').length).toBe(2);
  });

  /** Los encabezados de la tabla de gastos, en orden (el de las acciones va vacío). */
  const columnasDeGastos = (): string[] =>
    Array.from(raiz().querySelectorAll('.gastos thead th')).map((th) => normal(th.textContent));

  it('gastos: una columna opcional que no dice nada en ningún gasto no sale', async () => {
    // Ningún gasto trae concepto, odómetro ni adjunto; uno lo puso el conductor.
    await armar(viajeCinco());
    expect(columnasDeGastos()).toEqual(['Fecha', 'Categoría', 'Quién puso la plata', 'Valor', '']);
  });

  it('gastos: «Quién puso la plata» no sale si todo lo pagó la caja, y cada columna vuelve cuando algún gasto la usa', async () => {
    await armar(
      viajeCinco({
        gastos: [
          gasto({ id: 'g-1', pagado_por: 'caja', pagado_por_nombre: null, concepto: 'Peaje Pipiral' }),
          gasto({
            id: 'g-2', categoria: 'combustible', valor: '850000', pagado_por: 'caja', pagado_por_nombre: null,
            odometro: '54800', adjunto_url: 'gastos/recibo.jpg',
          }),
        ],
        gastos_pagados_caja: '970000', puesto_por_conductor: '0', caja_del_viaje: '-170000',
      }),
    );
    expect(columnasDeGastos()).toEqual(['Fecha', 'Categoría', 'Concepto', 'Odómetro', 'Adjunto', 'Valor', '']);
    // En una columna que sí sale, la casilla sin dato dice «—» en el PC y no ocupa sitio en la ficha.
    const [peaje, tanqueo] = Array.from(raiz().querySelectorAll<HTMLElement>('.gastos tbody tr'));
    const casilla = (fila: HTMLElement, col: string): HTMLElement => fila.querySelector<HTMLElement>(`td.mat-column-${col}`)!;
    expect(normal(casilla(peaje, 'odometro').textContent)).toBe('—');
    expect(casilla(peaje, 'odometro').classList).toContain('f-vacia');
    expect(casilla(peaje, 'adjunto').classList).toContain('f-vacia');
    expect(casilla(tanqueo, 'concepto').classList).toContain('f-vacia');
    expect(normal(casilla(tanqueo, 'odometro').textContent)).toBe('54.800 km');
    expect(casilla(tanqueo, 'adjunto').querySelector('a[aria-label="Ver el adjunto del gasto de Combustible"]')).not.toBeNull();
    expect(texto()).not.toContain('No cuadra');
  });

  it('pie de gastos: un renglón en $ 0 no sale y lo que se ve suma exacto el total', async () => {
    // Sin pago del conductor: el total es lo registrado (970.000), sin un «+ $ 0» de por medio.
    await armar(viajeCinco({ pago_conductor: '0', total_gastos_viaje: '970000', utilidad: '1730000', caja_del_viaje: '250000' }));
    const visibles = Array.from(raiz().querySelectorAll<HTMLTableRowElement>('.gastos tfoot tr'))
      .filter((tr) => !tr.hidden)
      .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => normal(td.textContent)));
    expect(visibles).toEqual([
      ['Gastos registrados (2)', '$ 970.000', ''],
      ['Total gastos del viaje', '= $ 970.000', ''],
    ]);
    expect(cifraDe('Gastos')).toBe('$ 970.000');
    expect(texto()).not.toContain('No cuadra');
  });

  it('sin gastos ni pago del conductor: una línea en vez de un pie y una cuenta en ceros', async () => {
    await armar(
      viajeCinco({
        gastos: [], pago_conductor: '0', total_gastos_viaje: '0', utilidad: '2700000',
        gastos_pagados_caja: '0', puesto_por_conductor: '0', caja_del_viaje: '1100000',
      }),
    );
    expect(normal(raiz().querySelector('.seccion-gastos')?.textContent)).toContain('Sin gastos registrados en este viaje.');
    expect(raiz().querySelector<HTMLTableRowElement>('.gastos thead tr')!.hidden).toBeTrue();
    expect(Array.from(raiz().querySelectorAll<HTMLTableRowElement>('.gastos tfoot tr')).every((tr) => tr.hidden)).toBeTrue();
    // «¿Quién puso la plata de los gastos?»: una sola línea, no cinco renglones en $ 0.
    const plata = normal(raiz().querySelector('.seccion-plata')?.textContent);
    expect(plata).toContain('Sin gastos en este viaje.');
    expect(plata).not.toContain('Gastos pagados con la caja');
    expect(texto()).not.toContain('No cuadra');
  });

  it('el queso de la quesera dice «No se cobra» en Estado (sin chip) y su valor va sin nota', async () => {
    await armar(viajeCinco());
    const filaQueso = sentido('ida').querySelectorAll<HTMLElement>('tbody tr')[1];
    expect(normal(filaQueso.querySelector('td.mat-column-cliente')?.textContent)).toBe('Queso de la quesera');
    const estado = filaQueso.querySelector<HTMLElement>('td.mat-column-estado')!;
    expect(normal(estado.querySelector('span.nota-fila')?.textContent)).toBe('No se cobra');
    expect(estado.querySelector('app-estado-chip')).toBeNull();
    const valor = filaQueso.querySelector<HTMLElement>('td.mat-column-valor')!;
    expect(normal(valor.textContent)).toBe('$ 200.000');
    expect(valor.querySelector('.nota-fila')).toBeNull();
    expect(texto()).not.toContain('valor de referencia');
    // Los fletes de clientes conservan su chip.
    const filaDonPedro = sentido('ida').querySelectorAll<HTMLElement>('tbody tr')[0];
    expect(filaDonPedro.querySelector('td.mat-column-estado app-estado-chip')).not.toBeNull();
  });

  it('gastos: la casilla de lo que pagó la caja dice «Caja de la turbo» en el PC y se oculta en el celular', async () => {
    await armar(
      viajeCinco({
        gastos: [
          gasto({ id: 'g-1', categoria: 'combustible', valor: '850000', pagado_por: 'caja', pagado_por_nombre: null }),
          gasto({ id: 'g-2', valor: '120000', pagado_por: 'quesera', pagado_por_nombre: null }),
        ],
        puesto_por_conductor: '0', puesto_por_quesera: '120000',
      }),
    );
    expect(columnasDeGastos()).toEqual(['Fecha', 'Categoría', 'Quién puso la plata', 'Valor', '']);
    const [deCaja, deQuesera] = Array.from(raiz().querySelectorAll<HTMLElement>('.gastos td.mat-column-pago'));
    expect(normal(deCaja.textContent)).toBe('Caja de la turbo');
    expect(deCaja.querySelector('.pago-caja')).not.toBeNull();
    expect(deCaja.classList).toContain('f-vacia');
    expect(deCaja.getAttribute('data-label')).toBe('Quién puso la plata');
    expect(normal(deQuesera.textContent)).toBe('La quesera');
    expect(deQuesera.classList).not.toContain('f-vacia');
    expect(texto()).not.toContain('No cuadra');
  });

  it('kilos y tarifa con centavos', async () => {
    await armar(
      viajeCinco({
        servicios: [
          servicio({
            tipo_cobro: 'por_kilo', kilos: '100.5', tarifa_kilo: '242.76',
            valor_total: '24397.38', abonado: '24397.38', estado: 'pagada',
          }),
        ],
      }),
    );
    const t = texto();
    expect(t).toContain('100,5 kg × $ 242,76/kg');
    expect(t).toContain('$ 24.397,38');
  });

  it('el selector cambia la vista sin sacar nada del DOM', async () => {
    await armar(viajeCinco());
    const opcion = Array.from(raiz().querySelectorAll<HTMLButtonElement>('.opcion-vista')).find((b) =>
      normal(b.textContent).includes('Regreso'),
    )!;
    opcion.click();
    await estabilizar();
    expect(opcion.getAttribute('aria-pressed')).toBe('true');
    expect(sentido('regreso').classList).not.toContain('fuera-de-vista');
    expect(sentido('ida').classList).toContain('fuera-de-vista');
    expect(texto()).toContain('Don Pedro');
  });

  it('la Plata del viaje escribe las dos cuentas', async () => {
    await armar(viajeCinco());
    const t = texto();
    expect(t).toContain('¿Quién puso la plata de los gastos?');
    expect(t).toContain('¿Cuánta plata le dejó el viaje a la caja?');
    expect(t).toContain('Hoy la turbo le debe a Yojan Pérez $ 120.000 en total.');
    const filaCaja = Array.from(raiz().querySelectorAll<HTMLElement>('table.plata tr.total')).find((tr) =>
      normal(tr.querySelector('th')?.textContent).includes('Caja del viaje'),
    )!;
    expect(filaCaja.querySelector('td.cifra')!.classList).toContain('negativa');
  });

  /** Cada cuenta de «Plata del viaje», renglón por renglón: [rótulo, signo, cifra]. */
  const cuentasPlata = (): string[][][] =>
    Array.from(raiz().querySelectorAll('table.plata')).map((tabla) =>
      Array.from(tabla.querySelectorAll('tr:not(.fila-accion)')).map((tr) => [
        normal(tr.querySelector('th')?.textContent),
        normal(tr.querySelector('td.signo')?.textContent),
        normal(tr.querySelector('td.cifra')?.textContent),
      ]),
    );

  it('la Plata del viaje no muestra renglones en $ 0, y lo que se ve suma exacto cada total', async () => {
    await armar(viajeCinco());
    const [quienPuso, caja] = cuentasPlata();
    // La quesera y lo fiado están en $ 0: no salen. 300.000 + 850.000 + 120.000 = 1.270.000.
    expect(quienPuso).toEqual([
      ['Pago al conductor', '', '$ 300.000'],
      ['Gastos pagados con la caja', '+', '$ 850.000'],
      ['Puestos por el conductor, de su bolsillo', '+', '$ 120.000'],
      ['Gastos del viaje', '=', '$ 1.270.000'],
    ]);
    expect(texto()).not.toContain('Puestos por la quesera');
    expect(texto()).not.toContain('Quedó fiado');
    // 1.100.000 − 300.000 − 850.000 = −50.000.
    expect(caja.slice(0, 3)).toEqual([
      ['Cobrado (lo que ya entró)', '', '$ 1.100.000'],
      ['Pago al conductor', '−', '$ 300.000'],
      ['Gastos pagados con la caja', '−', '$ 850.000'],
    ]);
    expect(caja[3][0]).toBe('Caja del viaje');
    expect(caja[3][1]).toBe('=');
    expect(caja[3][2]).toMatch(/^-\s?\$\s?50\.000$/);
    expect(texto()).not.toContain('No cuadra');
  });

  it('el pago que se le queda debiendo al conductor: está en los gastos pero no sale de la caja', async () => {
    // Mismo viaje Nº 5, pero el vehículo le debe el pago (se le paga el mes): la caja del viaje es
    // 1.100.000 − 850.000 = 250.000, y los gastos y la utilidad no cambian.
    await armar(
      viajeCinco({ pago_conductor_se_debe: true, pago_conductor_de_caja: '0', caja_del_viaje: '250000' }),
    );
    const [quienPuso, caja] = cuentasPlata();
    expect(quienPuso[0]).toEqual(['Pago al conductor (se le debe)', '', '$ 300.000']);
    expect(quienPuso[quienPuso.length - 1]).toEqual(['Gastos del viaje', '=', '$ 1.270.000']);
    expect(caja).toEqual([
      ['Cobrado (lo que ya entró)', '', '$ 1.100.000'],
      ['Gastos pagados con la caja', '−', '$ 850.000'],
      ['Caja del viaje', '=', '$ 250.000'],
    ]);
    expect(normal(raiz().querySelector('.gastos .pie-se-debe')?.textContent)).toBe(
      '· se le debe: no salió de la caja',
    );
    const filaPago = raiz().querySelector<HTMLTableRowElement>('.gastos tfoot tr.pie-conductor')!;
    expect(Array.from(filaPago.querySelectorAll('td')).map((td) => normal(td.textContent))).toEqual([
      'Pago al conductor (Yojan Pérez) · se le debe: no salió de la caja', '+ $ 300.000', 'edit',
    ]);
    expect(texto()).not.toContain('No cuadra');
  });

  it('el lápiz del pago al conductor abre «Editar» del viaje', async () => {
    await armar(viajeCinco());
    const lapiz = raiz().querySelector<HTMLButtonElement>('button[aria-label="Cambiar el pago al conductor"]');
    expect(lapiz).not.toBeNull();
    const editar = spyOn(fixture.componentInstance, 'editar');
    lapiz!.click();
    expect(editar).toHaveBeenCalled();
  });

  it('un viaje finalizado no trae el lápiz del pago (se reabre primero)', async () => {
    await armar(viajeCinco({ estado: 'finalizado' }));
    expect(raiz().querySelector('button[aria-label="Cambiar el pago al conductor"]')).toBeNull();
  });

  it('la Plata del viaje con todo en $ 0: una línea por cuenta', async () => {
    // Solo queso de la quesera (no entra a la caja) y ni un gasto.
    await armar(
      viajeCinco({
        servicios: [QUESO], gastos: [], pago_conductor: '0',
        total_ingresos: '200000', ingresos_terceros: '0', ingresos_internos: '200000',
        total_gastos_viaje: '0', utilidad: '200000', saldo_cartera: '0', total_cobrado: '0',
        gastos_pagados_caja: '0', puesto_por_conductor: '0', caja_del_viaje: '0',
      }),
    );
    expect(cuentasPlata()).toEqual([]);
    const plata = normal(raiz().querySelector('.seccion-plata')?.textContent);
    expect(plata).toContain('Sin gastos en este viaje.');
    expect(plata).toContain('Por este viaje no ha entrado ni salido plata de la caja.');
    expect(raiz().querySelector('.plata-notas')).toBeNull();
    // El $ 0 por cobrar dice por qué, en una línea corta.
    expect(normal(tarjeta('Por cobrar')?.querySelector('.sub')?.textContent)).toBe('No hay fletes de clientes que cobrar');
    expect(texto()).not.toContain('No cuadra');
  });

  // Las notas de la plata hablan de ESTE viaje: solo dicen lo que es cierto en él.
  const notasPlata = (): string => normal(raiz().querySelector('.plata-notas')?.textContent);
  // Lo que vale para cualquier viaje va plegado en «¿Qué es esto?».
  const explicacionPlata = (): HTMLDetailsElement | null =>
    raiz().querySelector<HTMLDetailsElement>('.seccion-plata details.explicacion');

  it('lo que vale para cualquier viaje va plegado; la nota de ESTE viaje, a la vista', async () => {
    await armar(viajeCinco());
    const explicacion = explicacionPlata()!;
    expect(explicacion).not.toBeNull();
    expect(explicacion.open).toBeFalse();
    expect(normal(explicacion.querySelector('summary')?.textContent)).toBe('¿Qué es esto?');
    const plegado = normal(explicacion.textContent);
    expect(plegado).toContain('La utilidad dice si el viaje fue buen negocio; esto dice qué pasó con la plata.');
    expect(plegado).toContain('Lo que pusieron el conductor o la quesera no salió de la caja: la turbo se lo quedó debiendo.');
    // Enlaza a la caja en vez de repetirla.
    expect(Array.from(explicacion.querySelectorAll('a')).some((a) => normal(a.textContent) === 'Caja y deudas')).toBeTrue();
    // La nota de este viaje no va plegada.
    expect(notasPlata()).toContain('Todavía falta por cobrar $ 1.400.000; esa plata aún no está en la caja.');
    expect(explicacion.contains(raiz().querySelector('.plata-notas'))).toBeFalse();
  });

  it('en la ficha del celular, «Cobrado» o «Por cobrar» en $ 0 no salen; una cifra distinta de cero, siempre', async () => {
    await armar(viajeCinco());
    const casilla = (s: 'ida' | 'regreso', fila: number, col: string): HTMLElement =>
      sentido(s).querySelectorAll('tbody tr')[fila].querySelector<HTMLElement>(`td.mat-column-${col}`)!;
    // La ida: Don Pedro (pagada), queso de la quesera, Doña Rosa (parcial) y Juan (anulado).
    expect(casilla('ida', 0, 'cobrado').classList).not.toContain('f-vacia'); // cobró $ 1.000.000
    expect(casilla('ida', 0, 'porCobrar').classList).toContain('f-vacia'); // $ 0: la pagada no debe nada
    expect(casilla('ida', 2, 'cobrado').classList).not.toContain('f-vacia');
    expect(casilla('ida', 2, 'porCobrar').classList).not.toContain('f-vacia');
    expect(casilla('ida', 1, 'cobrado').classList).toContain('f-vacia'); // queso de la quesera: «—»
    // El regreso: YEFFER, pendiente: no ha abonado nada y debe todo.
    expect(casilla('regreso', 0, 'cobrado').classList).toContain('f-vacia');
    expect(casilla('regreso', 0, 'porCobrar').classList).not.toContain('f-vacia');
    // En el PC la tabla sigue con sus columnas de plata completas.
    expect(normal(casilla('regreso', 0, 'cobrado').textContent)).toBe('$ 0');
  });

  /** Queso de la quesera de 1.500.000 y un flete de 400.000 pagado de contado; la caja puso 600.000 de
   *  combustible y el pago de 300.000. Utilidad 1.000.000, nada por cobrar, caja −500.000. */
  const viajeQuesoPropio = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
    viajeCinco({
      servicios: [
        servicio({
          id: 's-6', es_interno: true, cliente_id: null, cliente_nombre: null, estado: 'interno',
          descripcion: 'Queso propio', valor_total: '1500000.00',
        }),
        servicio({
          id: 's-7', cliente_nombre: 'Don Pedro', estado: 'pagada', valor_total: '400000.00',
          abonado: '400000.00', saldo: '0.00', abonos: [abono('400000.00')],
        }),
      ],
      gastos: [gasto({ id: 'g-1', categoria: 'combustible', valor: '600000', pagado_por: 'caja', pagado_por_nombre: null })],
      pago_conductor: '300000',
      total_ingresos: '1900000', ingresos_terceros: '400000', ingresos_internos: '1500000',
      total_gastos_viaje: '900000', utilidad: '1000000', saldo_cartera: '0', total_cobrado: '400000',
      gastos_pagados_caja: '600000', puesto_por_conductor: '0', puesto_por_quesera: '0',
      caja_del_viaje: '-500000',
      ...extra,
    });

  it('caja en rojo sin nada por cobrar: no dice que falta un cobro, dice que es el queso de la quesera', async () => {
    await armar(viajeQuesoPropio());
    const t = texto();
    expect(t).not.toContain('No cuadra'); // los datos son los del servidor: todo cuadra
    expect(t).toContain('Los clientes ya pagaron todo');
    const notas = notasPlata();
    expect(notas).toContain('En rojo: el viaje ha sacado de la caja más de lo que ha cobrado.');
    expect(notas).toContain('El queso de la quesera ($ 1.500.000) cuenta en la utilidad pero no entra a la caja.');
    expect(t).not.toContain('cobro que falta');
    expect(notas).not.toContain('falta por cobrar');
  });

  it('caja en rojo por pérdida y sin queso de la quesera: solo dice lo que pasó, sin inventar la causa', async () => {
    // Flete pagado de 500.000 contra 600.000 de la caja y 300.000 de pago: pérdida de 400.000.
    await armar(
      viajeQuesoPropio({
        servicios: [
          servicio({
            id: 's-7', cliente_nombre: 'Don Pedro', estado: 'pagada', valor_total: '500000.00',
            abonado: '500000.00', saldo: '0.00', abonos: [abono('500000.00')],
          }),
        ],
        total_ingresos: '500000', ingresos_terceros: '500000', ingresos_internos: '0',
        utilidad: '-400000', total_cobrado: '500000', caja_del_viaje: '-400000',
      }),
    );
    expect(texto()).not.toContain('No cuadra');
    expect(notasPlata()).toBe('En rojo: el viaje ha sacado de la caja más de lo que ha cobrado.');
  });

  it('viaje anulado: ni la caja en rojo ni la deuda con el conductor, porque ya no cuentan', async () => {
    // Anular no toca los gastos: el servidor sigue mandando caja −500.000 y 50.000 puestos por el
    // chofer, pero la caja y las deudas de la turbo ya no cuentan un viaje anulado.
    await armar(
      viajeCinco({
        estado: 'anulado',
        servicios: [servicio({ id: 's-8', cliente_nombre: 'Don Pedro', estado: 'anulada', valor_total: '700000.00' })],
        gastos: [
          gasto({ id: 'g-1', categoria: 'combustible', valor: '200000', pagado_por: 'caja', pagado_por_nombre: null }),
          gasto({ id: 'g-2', valor: '50000' }),
        ],
        pago_conductor: '300000',
        total_ingresos: '0', ingresos_terceros: '0', ingresos_internos: '0',
        total_gastos_viaje: '550000', utilidad: '-550000', saldo_cartera: '0', total_cobrado: '0',
        gastos_pagados_caja: '200000', puesto_por_conductor: '50000', puesto_por_quesera: '0',
        caja_del_viaje: '-500000',
      }),
    );
    const t = texto();
    expect(t).not.toContain('se lo quedó debiendo');
    expect(t).not.toContain('En rojo');
    expect(notasPlata()).toBe(
      'Viaje anulado: sus gastos y el pago al conductor ya no cuentan en la caja ni en las deudas de la turbo.',
    );
  });

  describe('lo fiado', () => {
    /** Renglón de «Plata del viaje» por su rótulo: [signo, cifra]. */
    const renglonPlata = (rotulo: string): [string, string] | null => {
      const fila = Array.from(raiz().querySelectorAll<HTMLElement>('table.plata tr')).find(
        (tr) => normal(tr.querySelector('th')?.textContent) === rotulo,
      );
      if (!fila) return null;
      return [normal(fila.querySelector('td.signo')?.textContent), normal(fila.querySelector('td.cifra')?.textContent)];
    };
    const FIADO = gasto({
      id: 'g-3', categoria: 'combustible', valor: '95000', pagado_por: 'proveedor', pagado_por_nombre: 'Bomba Texaco',
    });
    /** El viaje Nº 5 con un tanqueo fiado en la bomba: sube el gasto y baja la utilidad; la caja, igual. */
    const conFiado = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
      viajeCinco({
        gastos: [...viajeCinco().gastos, FIADO],
        total_gastos_viaje: '1365000', utilidad: '1335000', puesto_por_proveedor: '95000',
        ...extra,
      });

    it('«¿Quién puso la plata?» trae el renglón «Quedó fiado» y la cuenta cuadra', async () => {
      await armar(conFiado());
      expect(renglonPlata('Quedó fiado')).toEqual(['+', '$ 95.000']);
      expect(renglonPlata('Gastos del viaje')).toEqual(['=', '$ 1.365.000']);
      // 300.000 + 850.000 + 120.000 + 0 + 95.000 = 1.365.000
      expect(texto()).not.toContain('No cuadra');
      // Lo fiado no salió de la caja: la caja del viaje sigue en −50.000.
      expect(renglonPlata('Caja del viaje')?.[1]).toMatch(/-\s?\$\s?50\.000/);
    });

    it('la explicación dice que lo fiado no salió de la caja, sin afirmar que se siga debiendo', async () => {
      await armar(conFiado());
      // Vale para cualquier fiado: va plegada en «¿Qué es esto?», pero sigue en la página.
      const plegado = normal(explicacionPlata()?.textContent);
      expect(plegado).toContain(
        'Lo que quedó fiado ($ 95.000) no salió de la caja: la turbo se lo quedó debiendo a quien se lo fió. Si ya se le pagó, se ve en «Caja y deudas».',
      );
      // La del conductor sigue, porque el conductor también puso.
      expect(plegado).toContain('Lo que pusieron el conductor o la quesera no salió de la caja');
      expect(notasPlata()).not.toContain('fiado');
    });

    it('«Quién puso la plata» dice «Quedó fiado: Bomba Texaco» como texto atenuado, sin chip de color (no es un estado)', async () => {
      await armar(conFiado());
      const pagos = Array.from(raiz().querySelectorAll('.gastos td.mat-column-pago')).map((td) => normal(td.textContent));
      // El segundo lo pagó la caja: en el PC lo dice («Caja de la turbo»).
      expect(pagos).toEqual(['Conductor: Yojan Pérez', 'Caja de la turbo', 'Quedó fiado: Bomba Texaco']);
      expect(raiz().querySelector('.gastos .chip-pago')).toBeNull();
      // Al pasar el mouse dice qué es lo fiado.
      const fiado = Array.from(raiz().querySelectorAll<HTMLElement>('.gastos .pago')).find(
        (s) => normal(s.textContent) === 'Quedó fiado: Bomba Texaco',
      );
      expect(fiado?.title).toContain('no salió de la caja');
    });

    it('solo fiado: ni nota del conductor ni «Reintegrar al conductor» (eso es solo para el conductor)', async () => {
      await armar(
        conFiado({
          gastos: [viajeCinco().gastos[1], FIADO],
          total_gastos_viaje: '1245000', utilidad: '1455000', puesto_por_conductor: '0',
        }),
      );
      expect(texto()).not.toContain('No cuadra');
      expect(botonCon('Reintegrar al conductor')).toBeNull();
      const plegado = normal(explicacionPlata()?.textContent);
      expect(plegado).not.toContain('Lo que pusieron el conductor o la quesera');
      expect(plegado).toContain('Lo que quedó fiado ($ 95.000)');
    });

    it('un servidor de antes de lo fiado (sin puesto_por_proveedor): vale $ 0, el renglón no sale y todo cuadra', async () => {
      const viejo = viajeCinco();
      expect(viejo.puesto_por_proveedor).toBeUndefined();
      await armar(viejo);
      expect(renglonPlata('Quedó fiado')).toBeNull();
      // El total no cambia: 300.000 + 850.000 + 120.000 = 1.270.000.
      expect(renglonPlata('Gastos del viaje')).toEqual(['=', '$ 1.270.000']);
      expect(texto()).not.toContain('No cuadra');
      expect(normal(explicacionPlata()?.textContent)).not.toContain('fiado');
    });

    it('si el total del viaje no incluye lo fiado que dice el servidor, lo avisa con la cuenta', async () => {
      await armar(conFiado({ total_gastos_viaje: '1270000', utilidad: '1430000' }));
      expect(texto()).toContain(
        'No cuadra: estas partes suman $ 1.365.000 y los gastos del viaje son $ 1.270.000.',
      );
      // Sin cuadre, el total no lleva «=»: no se afirma que los renglones lo den.
      expect(renglonPlata('Gastos del viaje')).toEqual(['', '$ 1.270.000']);
    });
  });

  describe('viáticos', () => {
    const entrada = (): HTMLElement | null => raiz().querySelector<HTMLElement>('.viaticos-entrada');
    const enlaceDe = (dentro: ParentNode, t: string): HTMLAnchorElement | null =>
      Array.from(dentro.querySelectorAll<HTMLAnchorElement>('a')).find((a) => normal(a.textContent).includes(t)) ?? null;
    /** Los renglones visibles del pie de gastos, casilla por casilla. */
    const pieVisible = (): string[][] =>
      Array.from(raiz().querySelectorAll<HTMLTableRowElement>('.gastos tfoot tr'))
        .filter((tr) => !tr.hidden)
        .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => normal(td.textContent)));
    /** Cada cuenta de «Plata del viaje», renglón por renglón: [rótulo, signo, cifra]. */
    const cuentas = (): string[][][] =>
      Array.from(raiz().querySelectorAll('table.plata')).map((tabla) =>
        Array.from(tabla.querySelectorAll('tr:not(.fila-accion)')).map((tr) => [
          normal(tr.querySelector('th')?.textContent),
          normal(tr.querySelector('td.signo')?.textContent),
          normal(tr.querySelector('td.cifra')?.textContent),
        ]),
      );

    it('la fila-tarjeta va arriba, fuera de las secciones, con lo entregado, lo gastado y lo que le queda', async () => {
      await armar(conViaticos());
      const e = entrada()!;
      expect(e).not.toBeNull();
      expect(normal(e.querySelector('.ve-titulo')?.textContent)).toBe('Viáticos de Yojan Pérez');
      expect(normal(e.querySelector('.ve-linea')?.textContent)).toBe(
        'Se le entregó $ 300.000 · gastó $ 120.000 · le quedan $ 180.000 por gastar o devolver, según lo anotado',
      );
      const ver = enlaceDe(e, 'Ver viáticos del viaje')!;
      expect(ver.getAttribute('href')).toBe('/transporte/viajes/v-1/viaticos');
      expect(ver.hasAttribute('mat-stroked-button')).toBeTrue();
      // A la vista en todas las secciones del celular: justo debajo de la tarjeta del viaje (con sus
      // cifras) y antes de cualquier sección.
      expect(e.closest('.fuera-de-vista, [data-vista], [data-sentido]')).toBeNull();
      const cifras = raiz().querySelector('.hero-viaje .kpi-grid')!;
      expect(e.compareDocumentPosition(cifras) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
      const primeraSeccion = raiz().querySelector('[data-sentido]')!;
      expect(e.compareDocumentPosition(primeraSeccion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Sigue habiendo un solo botón relleno.
      expect(raiz().querySelectorAll('[mat-flat-button]:not(.solo-celular)').length).toBe(1);
    });

    it('con un servidor de antes de los viáticos no sale la tarjeta y todo cuadra como antes', async () => {
      await armar(viajeCinco());
      expect(entrada()).toBeNull();
      expect(pieVisible().map((f) => f[0])).not.toContain('Pagado con viáticos (0 gastos)');
      expect(texto()).not.toContain('No cuadra');
    });

    it('en curso y sin viáticos: lo dice y «Entregar viáticos» abre la entrega aquí mismo', async () => {
      await armar(sinViaticos(), { cierre: { id: 'm-1' } as ViaticoMovimiento });
      const e = entrada()!;
      expect(normal(e.querySelector('.ve-linea')?.textContent)).toBe('Todavía no se le ha entregado plata de viáticos.');
      const boton = botonCon('Entregar viáticos', e)!;
      expect(boton.hasAttribute('mat-stroked-button')).toBeTrue();
      const cargasAntes = detalleSpy.calls.count();
      boton.click();
      await estabilizar();
      expect(obtenerViaticos).toHaveBeenCalledWith('v-1');
      const [componente, config] = open.calls.mostRecent().args;
      expect(componente).toBe(ViaticosMovimientoDialog);
      expect(config.data).toEqual({ modo: 'entrega', resumen: RESUMEN_VIATICOS });
      expect(snack).toHaveBeenCalledWith('Entrega registrada', 'OK', { duration: 3000 });
      expect(detalleSpy.calls.count()).toBe(cargasAntes + 1);
    });

    it('sin permiso de crear no ofrece «Entregar viáticos» (solo lo dice)', async () => {
      await armar(sinViaticos(), { permiso: (_m, a) => a === 'consultar' });
      expect(normal(entrada()?.querySelector('.ve-linea')?.textContent)).toBe('Todavía no se le ha entregado plata de viáticos.');
      expect(botonCon('Entregar viáticos')).toBeNull();
    });

    it('sin conductor no ofrece entregar (el servidor lo rechaza): dice qué falta', async () => {
      await armar(sinViaticos({ conductor_nombre: null }));
      const e = entrada()!;
      expect(normal(e.querySelector('.ve-titulo')?.textContent)).toBe('Viáticos');
      expect(normal(e.querySelector('.ve-linea')?.textContent)).toBe(
        'Para entregarle viáticos, primero escriba quién maneja este viaje («Editar»).',
      );
      expect(e.querySelector('a, button')).toBeNull();
    });

    it('anulado sin viáticos: la tarjeta no sale', async () => {
      await armar(sinViaticos({ estado: 'anulado' }));
      expect(entrada()).toBeNull();
    });

    it('finalizado sin viáticos: la tarjeta deja entregarlos (el aviso dice que se pueden seguir anotando)', async () => {
      await armar(sinViaticos({ estado: 'finalizado' }));
      const e = entrada()!;
      expect(normal(e.querySelector('.ve-linea')?.textContent)).toBe(
        'Según lo anotado, en este viaje no se le entregó plata de viáticos.',
      );
      expect(botonCon('Entregar viáticos', e)).not.toBeNull();
      expect(texto()).toContain('Los abonos y los viáticos se pueden seguir anotando.');
      TestBed.resetTestingModule();
      await armar(sinViaticos({ estado: 'finalizado' }), { permiso: (_m, a) => a === 'consultar' });
      expect(entrada()).toBeNull();
    });

    it('finalizado con plata sin gastar: «debe devolver», y sí se pueden seguir anotando', async () => {
      await armar(conViaticos({ estado: 'finalizado' }));
      expect(normal(entrada()?.querySelector('.ve-linea')?.textContent)).toBe(
        'Se le entregó $ 300.000 · gastó $ 120.000 · debe devolver $ 180.000, según lo anotado',
      );
      expect(texto()).toContain('Los abonos y los viáticos se pueden seguir anotando.');
    });

    it('la tabla no trae los gastos de viáticos (no se corrigen aquí): van en un renglón del pie que suma exacto', async () => {
      await armar(conViaticos());
      expect(raiz().querySelectorAll('.gastos tbody tr').length).toBe(2);
      expect(raiz().querySelector('button[aria-label="Editar el gasto de Viáticos"]')).toBeNull();
      expect(raiz().querySelector('button[aria-label="Eliminar el gasto de Viáticos"]')).toBeNull();
      // 970.000 + 120.000 + 300.000 = 1.390.000
      const pie = pieVisible();
      expect(pie[0]).toEqual(['Gastos registrados (2)', '$ 970.000', '']);
      expect(pie[1][1]).toBe('+ $ 120.000');
      // El pago no es un gasto de la lista: su lápiz abre «Editar» del viaje (en curso).
      expect(pie[2]).toEqual(['Pago al conductor (Yojan Pérez)', '+ $ 300.000', 'edit']);
      expect(pie[3]).toEqual(['Total gastos del viaje', '= $ 1.390.000', '']);
      // El rótulo y el enlace, parte por parte.
      const viat = raiz().querySelector('.gastos tr.pie-viaticos td')!;
      expect(normal(viat.querySelector('span')?.textContent)).toBe('Pagado con viáticos (3 gastos)');
      expect(enlaceDe(viat, 'Ver')?.getAttribute('href')).toBe('/transporte/viajes/v-1/viaticos');
      expect(texto()).not.toContain('No cuadra');
      // Ninguno vino del bot: no se habla de Telegram.
      expect(viat.querySelector('.marca-telegram-pie')).toBeNull();
    });

    it('el renglón «Pagado con viáticos» dice cuántos llegaron por Telegram (el bot solo anota con viáticos)', async () => {
      const deTelegram = (g: VehiculoGasto): VehiculoGasto => ({
        ...g,
        origen: 'telegram',
        reportado_por: 'Yojan Pérez',
        mensaje_original: 'almuerzo 25 mil',
      });
      await armar(conViaticos({ gastos: [...viajeCinco().gastos, deTelegram(VIATICOS_GASTOS[0]), ...VIATICOS_GASTOS.slice(1)] }));
      const viat = raiz().querySelector('.gastos tr.pie-viaticos td')!;
      expect(normal(viat.querySelector('span')?.textContent)).toBe('Pagado con viáticos (3 gastos)');
      const marca = viat.querySelector('.marca-telegram-pie');
      expect(normal(marca?.textContent)).toBe('· send 1 por Telegram');
      expect(marca?.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
      // La suma no cambia por la marca.
      expect(pieVisible()[1][1]).toBe('+ $ 120.000');

      TestBed.resetTestingModule();
      await armar(conViaticos({ gastos: [...viajeCinco().gastos, ...VIATICOS_GASTOS.map(deTelegram)] }));
      expect(normal(raiz().querySelector('.gastos tr.pie-viaticos .marca-telegram-pie')?.textContent)).toBe(
        '· send todos por Telegram',
      );
    });

    it('un gasto normal de la tabla que vino por Telegram lleva la marca junto a la fecha', async () => {
      await armar(
        viajeCinco({
          gastos: [
            gasto({ id: 'g-1', valor: '120000', origen: 'telegram', reportado_por: 'Yojan Pérez', mensaje_original: 'peaje 120 mil' }),
            gasto({ id: 'g-2', categoria: 'combustible', valor: '850000', pagado_por: 'caja', pagado_por_nombre: null }),
          ],
        }),
      );
      const marcas = raiz().querySelectorAll('.gastos tbody app-marca-telegram .marca');
      expect(marcas.length).toBe(1);
      expect(marcas[0].getAttribute('aria-label')).toBe('Anotado por Telegram por Yojan Pérez');
      expect(botonCon('Ver mensaje')).not.toBeNull();
    });

    it('el contador de «Gastos» del celular cuenta las filas de la tabla', async () => {
      await armar(conViaticos());
      const op = Array.from(raiz().querySelectorAll<HTMLButtonElement>('.opcion-vista')).find(
        (b) => normal(b.querySelector('.op-nombre')?.textContent) === 'Gastos',
      )!;
      expect(normal(op.querySelector('.op-cuenta')?.textContent)).toBe('2');
    });

    it('solo con gastos de viáticos: la tabla dice que no hay otros y el pie suma sin «+» de más', async () => {
      await armar(
        conViaticos({
          gastos: VIATICOS_GASTOS, pago_conductor: '0', total_gastos_viaje: '120000', utilidad: '2580000',
          gastos_pagados_caja: '0', puesto_por_conductor: '0', caja_del_viaje: '800000',
        }),
      );
      expect(normal(raiz().querySelector('.seccion-gastos .vacio-seccion p')?.textContent)).toBe(
        'No hay otros gastos (combustible, peajes…) en este viaje.',
      );
      expect(raiz().querySelector<HTMLTableRowElement>('.gastos thead tr')!.hidden).toBeTrue();
      const pie = pieVisible();
      expect(pie.length).toBe(2);
      expect(pie[0][1]).toBe('$ 120.000');
      expect(pie[1]).toEqual(['Total gastos del viaje', '= $ 120.000', '']);
      expect(texto()).not.toContain('No cuadra');
    });

    it('Plata: «Pagado con viáticos» en quién puso, y entregados y devueltos en la caja; las dos cuentas cuadran', async () => {
      await armar(
        conViaticos({
          viaticos_devueltos: '40000.00', viaticos_saldo: '140000.00', viaticos_por_devolver: '140000.00',
          caja_del_viaje: '-310000',
        }),
      );
      const [quien, caja] = cuentas();
      expect(quien).toEqual([
        ['Pago al conductor', '', '$ 300.000'],
        ['Gastos pagados con la caja', '+', '$ 850.000'],
        ['Puestos por el conductor, de su bolsillo', '+', '$ 120.000'],
        ['Pagado con viáticos', '+', '$ 120.000'],
        ['Gastos del viaje', '=', '$ 1.390.000'],
      ]);
      expect(normal(raiz().querySelector('.nota-viaticos')?.textContent)).toBe(
        'Esa plata salió de la caja cuando se le entregó a Yojan Pérez.',
      );
      // 1.100.000 − 300.000 − 850.000 − 300.000 + 40.000 = −310.000
      expect(caja.slice(0, 5)).toEqual([
        ['Cobrado (lo que ya entró)', '', '$ 1.100.000'],
        ['Pago al conductor', '−', '$ 300.000'],
        ['Gastos pagados con la caja', '−', '$ 850.000'],
        ['Viáticos entregados', '−', '$ 300.000'],
        ['Viáticos devueltos', '+', '$ 40.000'],
      ]);
      expect(caja[5][0]).toBe('Caja del viaje');
      expect(caja[5][1]).toBe('=');
      expect(caja[5][2]).toMatch(/^-\s?\$\s?310\.000$/);
      expect(normal(raiz().querySelector('.plata-notas')?.textContent)).toContain(
        'Según lo anotado, Yojan Pérez tiene $ 140.000 de viáticos sin gastar: lo que no gaste lo devuelve y vuelve a la caja.',
      );
      expect(texto()).not.toContain('No cuadra');
    });

    it('si gastó más de lo entregado: de dónde salió cada parte, el enlace para pagarle y el punto en «Plata»', async () => {
      await armar(
        conViaticos({
          gastos: [...viajeCinco().gastos, ...VIATICOS_GASTOS, viatico('gv-4', 'Hotel', '230000')],
          total_gastos_viaje: '1620000', utilidad: '1080000',
          viaticos_gastados: '350000.00', viaticos_saldo: '-50000.00', viaticos_por_devolver: '0.00',
          viaticos_puesto_de_mas: '50000.00',
        }),
      );
      expect(normal(entrada()?.querySelector('.ve-linea')?.textContent)).toBe(
        'Se le entregó $ 300.000 · gastó $ 350.000 · puso $ 50.000 de su bolsillo, según lo anotado: la turbo se lo debe',
      );
      const fila = raiz().querySelector('.nota-viaticos')!.closest('td')!;
      expect(normal(fila.querySelector('.nota-viaticos')?.textContent)).toBe(
        '$ 300.000 salieron de la caja cuando se le entregaron y $ 50.000 los puso Yojan Pérez de su bolsillo, según lo anotado: la turbo se los debe.',
      );
      expect(enlaceDe(fila, 'Ver viáticos del viaje')?.getAttribute('href')).toBe('/transporte/viajes/v-1/viaticos');
      const plata = Array.from(raiz().querySelectorAll<HTMLButtonElement>('.opcion-vista')).find(
        (b) => normal(b.querySelector('.op-nombre')?.textContent) === 'Plata',
      )!;
      expect(plata.querySelector('.op-punto')).not.toBeNull();
      expect(texto()).not.toContain('No cuadra');
    });

    it('si las filas de viáticos no dan lo que dice el servidor, lo avisa (por un centavo)', async () => {
      await armar(conViaticos({ viaticos_gastados: '120000.01' }));
      expect(texto()).toContain(
        'No cuadra: los gastos pagados con viáticos suman $ 120.000 y el viaje dice que se gastaron $ 120.000,01 de viáticos.',
      );
    });

    it('«Anular viaje» se deshabilita con gastos de viáticos, con el motivo a la vista', async () => {
      await armar(conViaticos({ servicios: [JUAN, QUESO, YEFFER] }));
      await abrirMenu('Más acciones del viaje');
      expect(itemMenu('Anular viaje')?.disabled).toBeTrue();
      expect(normal(overlay().querySelector('.motivo-menu')?.textContent)).toBe(
        'Tiene $ 120.000 en gastos de viáticos. Si el viaje se hizo, aunque sea en parte, finalícelo en vez de anularlo. Si no se hizo, elimine esos gastos en «Viáticos del viaje» y registre la devolución de la plata.',
      );
    });

    it('«Anular viaje» con gastos de viáticos sin plata entregada: no pide una devolución que no existe', async () => {
      // Gastó $ 120.000 sin que se le entregara nada (los puso de su bolsillo): borrar esos gastos no le
      // deja plata en la mano. El servidor dice lo mismo (mensaje_anular_con_gastos_de_viaticos).
      await armar(
        conViaticos({
          servicios: [JUAN, QUESO, YEFFER],
          viaticos_entregados: '0.00', viaticos_saldo: '-120000.00', viaticos_por_devolver: '0.00',
          viaticos_puesto_de_mas: '120000.00', caja_del_viaje: '-50000',
        }),
      );
      await abrirMenu('Más acciones del viaje');
      expect(itemMenu('Anular viaje')?.disabled).toBeTrue();
      expect(normal(overlay().querySelector('.motivo-menu')?.textContent)).toBe(
        'Tiene $ 120.000 en gastos de viáticos. Si el viaje se hizo, aunque sea en parte, finalícelo en vez de anularlo. Si no se hizo, elimine esos gastos en «Viáticos del viaje».',
      );
    });

    it('«Anular viaje» se deshabilita si el conductor todavía tiene viáticos sin devolver', async () => {
      await armar(
        sinViaticos({
          servicios: [JUAN, QUESO, YEFFER],
          viaticos_entregados: '300000.00', viaticos_saldo: '300000.00', viaticos_por_devolver: '300000.00',
          caja_del_viaje: '-350000',
        }),
      );
      await abrirMenu('Más acciones del viaje');
      expect(itemMenu('Anular viaje')?.disabled).toBeTrue();
      expect(normal(overlay().querySelector('.motivo-menu')?.textContent)).toBe(
        'Según lo anotado, Yojan Pérez todavía tiene $ 300.000 de viáticos de este viaje: registre primero la devolución en «Viáticos del viaje».',
      );
    });

    it('con los viáticos devueltos se puede anular, y la confirmación dice que siguen en la caja', async () => {
      await armar(
        sinViaticos({
          servicios: [JUAN, QUESO, YEFFER],
          viaticos_entregados: '300000.00', viaticos_devueltos: '300000.00',
        }),
      );
      expect(normal(entrada()?.querySelector('.ve-linea')?.textContent)).toBe(
        'Se le entregó $ 300.000 · devolvió $ 300.000 · cuadrado: no sobra ni falta plata',
      );
      await abrirMenu('Más acciones del viaje');
      const item = itemMenu('Anular viaje')!;
      expect(item.disabled).toBeFalse();
      item.click();
      await estabilizar();
      expect(open.calls.mostRecent().args[1].data.mensaje).toContain(
        'Los viáticos que se le entregaron y devolvió siguen en la caja: fueron plata de verdad.',
      );
    });

    it('viaje anulado con viáticos devueltos: la nota dice que esa plata sí pasó por la caja', async () => {
      await armar(sinViaticos({ estado: 'anulado', viaticos_entregados: '300000.00', viaticos_devueltos: '300000.00' }));
      expect(normal(raiz().querySelector('.plata-notas')?.textContent)).toContain(
        'Los viáticos que se le entregaron y devolvió sí pasaron por la caja en sus fechas.',
      );
    });

    it('viáticos viejos anotados como gasto normal: la tarjeta lo dice en vez de «todavía no se le ha entregado»', async () => {
      await armar(
        sinViaticos({
          gastos: [...viajeCinco().gastos, gasto({ id: 'g-v', categoria: 'viaticos', valor: '20000', pagado_por: 'caja', pagado_por_nombre: null })],
          total_gastos_viaje: '1290000', utilidad: '1410000', gastos_pagados_caja: '870000', caja_del_viaje: '-70000',
        }),
      );
      const linea = normal(entrada()?.querySelector('.ve-linea')?.textContent);
      expect(linea).toContain('Los viáticos de este viaje ($ 20.000) están anotados como gasto normal');
      expect(linea).not.toContain('Todavía no');
    });

    it('?vista=gastos (la vuelta desde «Viáticos del viaje») abre los gastos en el celular; una vista desconocida se ignora', async () => {
      await armar(conViaticos(), { vista: 'gastos' });
      expect(raiz().querySelector('.seccion-gastos')!.classList).not.toContain('fuera-de-vista');
      expect(sentido('ida').classList).toContain('fuera-de-vista');
      TestBed.resetTestingModule();
      await armar(conViaticos(), { vista: 'otra' });
      expect(sentido('ida').classList).not.toContain('fuera-de-vista');
    });
  });

  it('permisos: solo consultar', async () => {
    await armar(viajeCinco(), { permiso: (_m, a) => a === 'consultar' });
    expect(botonCon('Agregar flete')).toBeNull();
    expect(botonCon('Finalizar viaje')).toBeNull();
    expect(botonCon('Editar')).toBeNull();
    expect(raiz().querySelectorAll('.btn-abonar').length).toBe(0);
    expect(raiz().querySelector('button[aria-label="Más acciones del viaje"]')).toBeNull();
    expect(raiz().querySelector('button[aria-label="Más opciones del flete de Queso de la quesera"]')).toBeNull();
    await abrirMenu('Más opciones del flete de Don Pedro');
    const items = Array.from(overlay().querySelectorAll('.mat-mdc-menu-item')).map((b) => normal(b.textContent));
    expect(items.length).toBe(1);
    expect(items[0]).toContain('Ver abonos (1)');
  });
});
