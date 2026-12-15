import { VehiculoGasto, ViajeDetalle, ViajeServicio } from '../../core/models';
import {
  cts,
  cuadresDelViaje,
  entradaViaticos,
  esDeViaticos,
  gastosDeViaticos,
  gastosNormales,
  grupoDeSentido,
  pagoConductorSeDebe,
  porCobrarDe,
  rutaDe,
  sentidoDe,
  viaticosDelViaje,
} from './viaje-cuentas';

/**
 * Las cuentas del detalle del viaje: el reparto por sentido suma con las MISMAS reglas que el
 * servidor (models.py) y en centavos enteros, y el cuadre dice cuándo el reparto no da la cifra
 * grande. Los montos van como string, igual que los manda el servidor.
 */

function flete(extra: Partial<ViajeServicio>): ViajeServicio {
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
    valor_total: '0.00',
    abonado: '0.00',
    saldo: '0.00',
    observaciones: null,
    abonos: [],
    lineas: [],
    ...extra,
  };
}

const A = flete({ id: 'a', estado: 'pagada', valor_total: '1000000.00', abonado: '1000000.00', saldo: '0.00' });
const B = flete({ id: 'b', estado: 'anulada', valor_total: '500000.00' });
const C = flete({ id: 'c', estado: 'interno', es_interno: true, cliente_id: null, cliente_nombre: null, valor_total: '200000.00' });
const D = flete({ id: 'd', estado: 'parcial', valor_total: '300000.00', abonado: '100000.00', saldo: '200000.00' });
const E = flete({ id: 'e', sentido: 'regreso', estado: 'pendiente', valor_total: '1200000.00', saldo: '1200000.00' });
const SERVICIOS = [A, B, C, D, E];

function gasto(valor: string, pagadoPor: string): VehiculoGasto {
  return {
    id: 'g-' + valor,
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    vehiculo_id: 'veh-1',
    viaje_id: 'v-1',
    fecha: '2026-03-10',
    categoria: 'peajes',
    concepto: null,
    valor,
    odometro: null,
    adjunto_url: null,
    pagado_por: pagadoPor,
    pagado_por_nombre:
      pagadoPor === 'conductor' ? 'Yojan Pérez' : pagadoPor === 'proveedor' ? 'Bomba Texaco' : null,
  };
}

/** Un viaje coherente: las cifras del servidor son exactamente las de sus fletes y gastos. */
function viaje(extra: Partial<ViajeDetalle> = {}): ViajeDetalle {
  return {
    id: 'v-1',
    origen: 'Gucamayas',
    destino: 'Bogota',
    pago_conductor: '300000.00',
    servicios: SERVICIOS,
    gastos: [gasto('120000.00', 'conductor'), gasto('850000.00', 'caja')],
    total_ingresos: '2700000.00',
    ingresos_terceros: '2500000.00',
    ingresos_internos: '200000.00',
    total_gastos_viaje: '1270000.00',
    utilidad: '1430000.00',
    saldo_cartera: '1400000.00',
    total_cobrado: '1100000.00',
    gastos_pagados_caja: '850000.00',
    puesto_por_conductor: '120000.00',
    puesto_por_quesera: '0.00',
    caja_del_viaje: '-50000.00',
    ...extra,
  } as ViajeDetalle;
}

describe('viaje-cuentas: ida y regreso, al centavo', () => {
  it('reparte por sentido y no pierde ninguno: lo que no dice regreso va a la ida', () => {
    const raro = flete({ id: 'raro', sentido: 'otro', valor_total: '1000.00', saldo: '1000.00' });
    const servicios = [...SERVICIOS, raro];
    const ida = grupoDeSentido(servicios, 'ida');
    const regreso = grupoDeSentido(servicios, 'regreso');
    expect(ida.filas).toContain(raro);
    expect(regreso.filas).not.toContain(raro);
    expect(ida.filas.length + regreso.filas.length).toBe(servicios.length);
    expect(sentidoDe(raro)).toBe('ida');
  });

  it('suma como el servidor', () => {
    const ida = grupoDeSentido(SERVICIOS, 'ida');
    expect(ida.filas).toEqual([A, C, D, B]); // vigentes en su orden y el anulado al final
    expect(ida.vigentes).toBe(3);
    expect(ida.anulados).toBe(1);
    expect(ida.valorCts).toBe(150_000_000);
    expect(ida.quesoPropioCts).toBe(20_000_000);
    expect(ida.cobradoCts).toBe(110_000_000);
    expect(ida.porCobrarCts).toBe(20_000_000);

    const regreso = grupoDeSentido(SERVICIOS, 'regreso');
    expect(regreso.filas).toEqual([E]);
    expect(regreso.valorCts).toBe(120_000_000);
    expect(regreso.cobradoCts).toBe(0);
    expect(regreso.porCobrarCts).toBe(120_000_000);
  });

  it('en cada sentido, valor − queso propio = cobrado + por cobrar', () => {
    for (const sentido of ['ida', 'regreso'] as const) {
      const g = grupoDeSentido(SERVICIOS, sentido);
      expect(g.valorCts - g.quesoPropioCts).toBe(g.cobradoCts + g.porCobrarCts);
    }
  });

  it('centavos exactos: no suma decimales', () => {
    const servicios = [
      flete({ id: 'x', estado: 'pagada', valor_total: '24397.38', abonado: '24397.38' }),
      flete({ id: 'y', estado: 'pagada', valor_total: '0.62', abonado: '0.62' }),
    ];
    const ida = grupoDeSentido(servicios, 'ida');
    expect(ida.valorCts).toBe(2_439_800);
    expect(ida.cobradoCts).toBe(2_439_800);
    expect(cts('0.1') + cts('0.2')).toBe(cts('0.3'));
  });

  it('porCobrarDe: pendiente su saldo, pagada 0, interno y anulada no entran (—)', () => {
    expect(porCobrarDe(E)).toBe(120_000_000);
    expect(porCobrarDe(D)).toBe(20_000_000);
    expect(porCobrarDe(A)).toBe(0);
    expect(porCobrarDe(C)).toBeNull();
    expect(porCobrarDe(B)).toBeNull();
  });

  it('cuadresDelViaje con datos coherentes da todo true', () => {
    const v = viaje();
    const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    expect(c.ingresos).toBeTrue();
    expect(c.porCobrar).toBeTrue();
    expect(c.cobrado).toBeTrue();
    expect(c.gastos).toBeTrue();
    expect(c.utilidad).toBeTrue();
    expect(c.quienPuso).toBeTrue();
    expect(c.caja).toBeTrue();
    expect(c.sumaGastosCts).toBe(127_000_000);
    expect(c.sumaQuienPusoCts).toBe(127_000_000);
    expect(c.sumaCajaCts).toBe(-5_000_000);
  });

  it('un total_ingresos distinto solo descuadra los ingresos', () => {
    const v = viaje({ total_ingresos: '2800000.00', utilidad: '1530000.00' });
    const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    expect(c.ingresos).toBeFalse();
    expect(c.porCobrar).toBeTrue();
    expect(c.cobrado).toBeTrue();
    expect(c.gastos).toBeTrue();
    expect(c.utilidad).toBeTrue();
    expect(c.quienPuso).toBeTrue();
    expect(c.caja).toBeTrue();
  });

  it('un saldo_cartera distinto descuadra el por cobrar', () => {
    const v = viaje({ saldo_cartera: '1300000.00' });
    const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    expect(c.porCobrar).toBeFalse();
    expect(c.ingresos).toBeTrue();
  });

  it('un flete en la lista que el servidor no suma descuadra ingresos y por cobrar', () => {
    const fantasma = flete({ id: 'f', estado: 'pendiente', valor_total: '50000.00', saldo: '50000.00' });
    const v = viaje({ servicios: [...SERVICIOS, fantasma] });
    const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    expect(c.ingresos).toBeFalse();
    expect(c.porCobrar).toBeFalse();
    expect(c.cobrado).toBeTrue();
  });

  it('sin los campos de la plata, sus cuadres quedan en null (no hay con qué comparar)', () => {
    const v = viaje({
      total_cobrado: undefined,
      gastos_pagados_caja: undefined,
      puesto_por_conductor: undefined,
      puesto_por_quesera: undefined,
      caja_del_viaje: undefined,
    });
    const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    expect(c.quienPuso).toBeNull();
    expect(c.caja).toBeNull();
    expect(c.cobrado).toBeNull();
    expect(c.ingresos).toBeTrue();
    expect(c.gastos).toBeTrue();
  });

  describe('lo fiado (puesto_por_proveedor)', () => {
    /** El mismo viaje con un tanqueo fiado en la bomba: sube el gasto, no toca la caja. */
    const conFiado = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
      viaje({
        gastos: [gasto('120000.00', 'conductor'), gasto('850000.00', 'caja'), gasto('95000.50', 'proveedor')],
        total_gastos_viaje: '1365000.50',
        utilidad: '1334999.50',
        puesto_por_proveedor: '95000.50',
        ...extra,
      });

    it('con lo fiado, pago + caja + chofer + quesera + fiado da exacto los gastos del viaje', () => {
      const v = conFiado();
      const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
      expect(c.quienPuso).toBeTrue();
      expect(c.sumaQuienPusoCts).toBe(136_500_050);
      expect(c.gastos).toBeTrue();
      expect(c.utilidad).toBeTrue();
      // Lo fiado no salió de la caja: la caja del viaje es la misma que sin él.
      expect(c.caja).toBeTrue();
      expect(c.sumaCajaCts).toBe(-5_000_000);
    });

    it('un servidor de antes de lo fiado (sin puesto_por_proveedor) sigue cuadrando: vale 0', () => {
      const v = viaje();
      expect(v.puesto_por_proveedor).toBeUndefined();
      const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
      expect(c.quienPuso).toBeTrue();
      expect(c.sumaQuienPusoCts).toBe(127_000_000);
    });

    it('si el total trae lo fiado pero el reparto no lo dice, el cuadre lo delata', () => {
      const v = conFiado({ puesto_por_proveedor: undefined });
      const c = cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
      expect(c.quienPuso).toBeFalse();
      expect(c.sumaQuienPusoCts).toBe(127_000_000);
      // Lo demás sigue cuadrando: el problema es solo ese reparto.
      expect(c.gastos).toBeTrue();
      expect(c.caja).toBeTrue();
    });
  });

  describe('viáticos (pagado_por viaticos y los viaticos_* del viaje)', () => {
    const deViaticos = (valor: string): VehiculoGasto => ({ ...gasto(valor, 'viaticos'), id: 'gv-' + valor, categoria: 'viaticos' });
    /**
     * El mismo viaje con $ 300.000 entregados, $ 120.000 gastados en tres gastos y $ 40.000
     * devueltos: gastos = 1.270.000 + 120.000; caja = −50.000 − 300.000 + 40.000.
     */
    const conViaticos = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
      viaje({
        gastos: [
          gasto('120000.00', 'conductor'),
          gasto('850000.00', 'caja'),
          deViaticos('25000.00'),
          deViaticos('80000.00'),
          deViaticos('15000.00'),
        ],
        total_gastos_viaje: '1390000.00',
        utilidad: '1310000.00',
        caja_del_viaje: '-310000.00',
        viaticos_entregados: '300000.00',
        viaticos_gastados: '120000.00',
        viaticos_devueltos: '40000.00',
        viaticos_saldo: '140000.00',
        viaticos_por_devolver: '140000.00',
        viaticos_puesto_de_mas: '0.00',
        ...extra,
      });
    const cuadres = (v: ViajeDetalle) =>
      cuadresDelViaje(v, grupoDeSentido(v.servicios, 'ida'), grupoDeSentido(v.servicios, 'regreso'));
    const sinEspacios = (t: string | undefined): string => (t ?? '').replace(/\s+/g, ' ');

    it('los seis pedazos de «quién puso» y la caja con entregas y devoluciones dan exacto el servidor', () => {
      const c = cuadres(conViaticos());
      expect(c.gastos).toBeTrue();
      expect(c.sumaGastosCts).toBe(139_000_000);
      expect(c.quienPuso).toBeTrue();
      expect(c.sumaQuienPusoCts).toBe(139_000_000);
      expect(c.caja).toBeTrue();
      expect(c.sumaCajaCts).toBe(-31_000_000);
      expect(c.viaticos).toBeTrue();
      expect(c.sumaViaticosCts).toBe(12_000_000);
      expect(c.utilidad).toBeTrue();
    });

    it('un centavo de diferencia en lo gastado con viáticos lo delata (y también «quién puso»)', () => {
      const c = cuadres(conViaticos({ viaticos_gastados: '120000.01' }));
      expect(c.viaticos).toBeFalse();
      expect(c.quienPuso).toBeFalse();
      expect(c.gastos).toBeTrue();
    });

    it('si el servidor no cuenta la entrega en la caja del viaje, el cuadre de la caja falla', () => {
      const c = cuadres(conViaticos({ caja_del_viaje: '-10000.00' }));
      expect(c.caja).toBeFalse();
      expect(c.sumaCajaCts).toBe(-31_000_000);
    });

    it('un servidor de antes de los viáticos: el cuadre de viáticos es null y lo demás cuadra como antes', () => {
      const c = cuadres(viaje());
      expect(c.viaticos).toBeNull();
      expect(c.sumaViaticosCts).toBe(0);
      expect(c.quienPuso).toBeTrue();
      expect(c.caja).toBeTrue();
      expect(viaticosDelViaje(viaje())).toBeNull();
    });

    it('gastosNormales y gastosDeViaticos reparten todas las filas, sin perder ni repetir ninguna', () => {
      const v = conViaticos();
      const normales = gastosNormales(v.gastos);
      const deViat = gastosDeViaticos(v.gastos);
      expect(normales.length).toBe(2);
      expect(deViat.length).toBe(3);
      expect(normales.every((g) => !esDeViaticos(g))).toBeTrue();
      expect(deViat.every((g) => esDeViaticos(g))).toBeTrue();
      expect(normales.length + deViat.length).toBe(v.gastos.length);
    });

    it('viaticosDelViaje: centavos del servidor y los viáticos viejos anotados como gasto normal', () => {
      const viejo = { ...gasto('20000.00', 'caja'), id: 'g-viejo', categoria: 'viaticos' };
      const r = viaticosDelViaje(conViaticos({ gastos: [...conViaticos().gastos, viejo] }))!;
      expect(r.entregadoCts).toBe(30_000_000);
      expect(r.gastadoCts).toBe(12_000_000);
      expect(r.devueltoCts).toBe(4_000_000);
      expect(r.porDevolverCts).toBe(14_000_000);
      expect(r.puestoDeMasCts).toBe(0);
      expect(r.hay).toBeTrue();
      // Solo el viejo: los pagados con viáticos ya están en la cuenta de viáticos.
      expect(r.comoGastoNormalCts).toBe(2_000_000);
    });

    describe('entradaViaticos (la fila-tarjeta del detalle)', () => {
      const todo = { crear: true, editar: true };
      const nada = (extra: Partial<ViajeDetalle> = {}): ViajeDetalle =>
        viaje({
          estado: 'en_curso',
          conductor_nombre: 'Yojan Pérez',
          viaticos_entregados: '0.00',
          viaticos_gastados: '0.00',
          viaticos_devueltos: '0.00',
          viaticos_saldo: '0.00',
          viaticos_por_devolver: '0.00',
          viaticos_puesto_de_mas: '0.00',
          ...extra,
        });
      const linea = (v: ViajeDetalle, puede = todo): string => sinEspacios(entradaViaticos(v, puede)?.linea);

      it('con un servidor de antes no sale', () => {
        expect(entradaViaticos(viaje({ estado: 'en_curso' }), todo)).toBeNull();
      });

      it('en curso con plata sin gastar: «le quedan … por gastar o devolver, según lo anotado»', () => {
        const e = entradaViaticos(conViaticos({ estado: 'en_curso', conductor_nombre: 'Yojan Pérez' }), todo)!;
        expect(e.titulo).toBe('Viáticos de Yojan Pérez');
        expect(sinEspacios(e.linea)).toBe(
          'Se le entregó $ 300.000 · gastó $ 120.000 · devolvió $ 40.000 · le quedan $ 140.000 por gastar o devolver, según lo anotado',
        );
        expect(e.accion).toBe('ver');
      });

      it('finalizado con plata sin gastar: «debe devolver»', () => {
        expect(linea(conViaticos({ estado: 'finalizado' }))).toBe(
          'Se le entregó $ 300.000 · gastó $ 120.000 · devolvió $ 40.000 · debe devolver $ 140.000, según lo anotado',
        );
      });

      it('gastó de más, sin entrega: «Gastó … · puso … de su bolsillo» (sin cifras en $ 0)', () => {
        const v = nada({ viaticos_gastados: '50000.00', viaticos_saldo: '-50000.00', viaticos_puesto_de_mas: '50000.00' });
        expect(linea(v)).toBe('Gastó $ 50.000 · puso $ 50.000 de su bolsillo, según lo anotado: la turbo se lo debe');
      });

      it('cuadrado: no sobra ni falta plata', () => {
        const v = nada({ viaticos_entregados: '300000.00', viaticos_gastados: '260000.00', viaticos_devueltos: '40000.00' });
        expect(linea(v)).toBe('Se le entregó $ 300.000 · gastó $ 260.000 · devolvió $ 40.000 · cuadrado: no sobra ni falta plata');
      });

      it('en curso sin nada: «todavía no…» y «Entregar» solo con permiso de crear', () => {
        expect(entradaViaticos(nada(), todo)).toEqual({
          titulo: 'Viáticos de Yojan Pérez',
          linea: 'Todavía no se le ha entregado plata de viáticos.',
          accion: 'entregar',
        });
        expect(entradaViaticos(nada(), { crear: false, editar: false })?.accion).toBeNull();
      });

      it('sin conductor no ofrece entregar (el servidor lo rechaza); sin permiso de crear, no sale', () => {
        const v = nada({ conductor_nombre: '  ' });
        expect(entradaViaticos(v, todo)).toEqual({
          titulo: 'Viáticos',
          linea: 'Para entregarle viáticos, primero escriba quién maneja este viaje («Editar»).',
          accion: null,
        });
        expect(linea(v, { crear: true, editar: false })).toBe(
          'Para entregarle viáticos, primero hay que anotar quién maneja este viaje.',
        );
        expect(entradaViaticos(v, { crear: false, editar: false })).toBeNull();
      });

      it('anulado sin viáticos: no sale', () => {
        expect(entradaViaticos(nada({ estado: 'anulado' }), todo)).toBeNull();
      });

      it('finalizado sin viáticos: sale para poder anotarlos después (el servidor lo deja), sin «todavía no…»', () => {
        expect(entradaViaticos(nada({ estado: 'finalizado' }), todo)).toEqual({
          titulo: 'Viáticos de Yojan Pérez',
          linea: 'Según lo anotado, en este viaje no se le entregó plata de viáticos.',
          accion: 'entregar',
        });
        // Sin permiso de crear no hay nada que hacer; sin conductor el servidor rechaza la entrega.
        expect(entradaViaticos(nada({ estado: 'finalizado' }), { crear: false, editar: true })).toBeNull();
        expect(entradaViaticos(nada({ estado: 'finalizado', conductor_nombre: null }), todo)).toBeNull();
      });

      it('viáticos viejos como gasto normal: lo dice (no «todavía no se le ha entregado»)', () => {
        const viejo = { ...gasto('20000.00', 'caja'), id: 'g-viejo', categoria: 'viaticos' };
        const e = entradaViaticos(nada({ estado: 'finalizado', gastos: [viejo] }), todo)!;
        expect(sinEspacios(e.linea)).toBe(
          'Los viáticos de este viaje ($ 20.000) están anotados como gasto normal, en «Gastos del viaje». ' +
            'En «Viáticos del viaje» se lleva la plata que se le entrega al conductor por adelantado.',
        );
        expect(e.accion).toBe('ver');
      });
    });
  });

  it('rutaDe: la ida va de origen a destino y el regreso al revés', () => {
    const v = viaje();
    expect(rutaDe(v, 'ida')).toBe('Gucamayas → Bogota');
    expect(rutaDe(v, 'regreso')).toBe('Bogota → Gucamayas');
  });

  it('pagoConductorSeDebe: desde la fecha del vehículo (incluida) en adelante; sin fecha, nunca', () => {
    expect(pagoConductorSeDebe('2026-12-01', '2026-12-01')).toBeTrue();
    expect(pagoConductorSeDebe('2026-12-01', '2027-01-05')).toBeTrue();
    expect(pagoConductorSeDebe('2026-12-01', '2026-11-30')).toBeFalse();
    expect(pagoConductorSeDebe(null, '2026-12-05')).toBeFalse();
    expect(pagoConductorSeDebe(undefined, '2026-12-05')).toBeFalse();
    expect(pagoConductorSeDebe('2026-12-01', null)).toBeFalse();
  });
});
