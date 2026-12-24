import { VehiculoGasto, ViaticoMovimiento, ViaticosDelViaje } from '../../core/models';
import { pesosExactos } from '../../shared/pipes';
import {
  accionesViaticos,
  comoQuedaAhora,
  cuadresViaticos,
  despuesDelCambio,
  diasParaElegir,
  fechaInicialEntrega,
  fechaInicialGasto,
  fraseViaticos,
  mensajeEliminarGasto,
  mensajeEliminarMovimiento,
  motivoParaNoEliminar,
  notaViaticosViejos,
  resultadoViaticos,
  subtituloViaticos,
  sumarDias,
} from './viaticos-calculos';

/**
 * Las cuentas de «Viáticos del viaje», con el ejemplo del diseño: viaje Nº 12, Bogotá → Cali,
 * conductor Yojan. Se le entregan $ 300.000; gasta $ 120.000 + $ 80.000 + $ 60.000 = $ 260.000.
 *
 * Lo que se cuida: las listas suman exacto las tarjetas (al centavo), ningún texto lleva signos ni
 * números negativos, lo que alguien TIENE se dice «según lo anotado», y no se ofrece un botón que
 * el servidor rechazaría (anulado = solo lectura; finalizado = todo; sin conductor no se entrega).
 */

const p = (v: number): string => pesosExactos(v);

export function movimientoViatico(extra: Partial<ViaticoMovimiento> = {}): ViaticoMovimiento {
  return {
    id: 'm-1',
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-07-09T00:00:00Z',
    updated_at: '2026-07-09T00:00:00Z',
    viaje_id: 'v-1',
    tipo: 'entrega',
    fecha: '2026-07-09',
    valor: '300000.00',
    concepto: 'En efectivo',
    motivo_para_no_eliminar: null,
    ...extra,
  };
}

export function gastoViatico(extra: Partial<VehiculoGasto> = {}): VehiculoGasto {
  return {
    id: 'g-1',
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-07-10T00:00:00Z',
    updated_at: '2026-07-10T00:00:00Z',
    vehiculo_id: 'veh-1',
    viaje_id: 'v-1',
    fecha: '2026-07-10',
    categoria: 'viaticos',
    concepto: 'Hotel en Bogotá',
    valor: '120000.00',
    odometro: null,
    adjunto_url: null,
    pagado_por: 'viaticos',
    pagado_por_nombre: null,
    ...extra,
  };
}

/** Los tres gastos del ejemplo A: $ 260.000. */
export function gastosA(): VehiculoGasto[] {
  return [
    gastoViatico({ id: 'g-1', fecha: '2026-07-10', concepto: 'Hotel en Bogotá', valor: '120000.00' }),
    gastoViatico({ id: 'g-2', fecha: '2026-07-11', concepto: 'Almuerzos', valor: '80000.00' }),
    gastoViatico({ id: 'g-3', fecha: '2026-07-12', concepto: 'Parqueadero y comida', valor: '60000.00' }),
  ];
}

/** Ejemplo A en curso: entregó $ 300.000 y gastó $ 260.000 → le quedan $ 40.000. */
export function resumenViaticos(extra: Partial<ViaticosDelViaje> = {}): ViaticosDelViaje {
  return {
    viaje_id: 'v-1',
    numero: 12,
    estado: 'en_curso',
    vehiculo_id: 'veh-1',
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: 'La Turbo',
    conductor_nombre: 'Yojan',
    origen: 'Bogotá',
    destino: 'Cali',
    fecha_salida: '2026-07-10',
    fecha_regreso: null,
    entregado: '300000.00',
    gastado: '260000.00',
    devuelto: '0.00',
    saldo: '40000.00',
    por_devolver: '40000.00',
    puesto_de_mas: '0.00',
    movimientos: [movimientoViatico()],
    gastos: gastosA(),
    viaticos_como_gasto_normal: '0.00',
    ...extra,
  };
}

/** Sin nada anotado. */
export function resumenVacio(extra: Partial<ViaticosDelViaje> = {}): ViaticosDelViaje {
  return resumenViaticos({
    entregado: '0.00',
    gastado: '0.00',
    devuelto: '0.00',
    saldo: '0.00',
    por_devolver: '0.00',
    puesto_de_mas: '0.00',
    movimientos: [],
    gastos: [],
    ...extra,
  });
}

/** Ejemplo A cuadrado: devolvió los $ 40.000. */
export function resumenCuadrado(extra: Partial<ViaticosDelViaje> = {}): ViaticosDelViaje {
  return resumenViaticos({
    devuelto: '40000.00',
    saldo: '0.00',
    por_devolver: '0.00',
    movimientos: [
      movimientoViatico(),
      movimientoViatico({ id: 'm-2', tipo: 'devolucion', fecha: '2026-07-13', valor: '40000.00', concepto: null }),
    ],
    ...extra,
  });
}

/** Ejemplo B: gastó $ 350.000 con $ 300.000 entregados → puso $ 50.000 de su bolsillo. */
export function resumenPuso(extra: Partial<ViaticosDelViaje> = {}): ViaticosDelViaje {
  return resumenViaticos({
    gastado: '350000.00',
    saldo: '-50000.00',
    por_devolver: '0.00',
    puesto_de_mas: '50000.00',
    gastos: [...gastosA(), gastoViatico({ id: 'g-4', fecha: '2026-07-12', concepto: 'Llanta', valor: '90000.00' })],
    ...extra,
  });
}

const todo = (): boolean => true;
const solo = (...acciones: string[]) => (accion: string): boolean => acciones.includes(accion);

/** Ningún texto lleva un signo menos ni una cifra negativa. */
function sinNegativos(texto: string | null): void {
  expect(texto ?? '').not.toMatch(/[−-]\s*\$|\$\s*[−-]/);
}

describe('viaticos-calculos: cuadres al centavo', () => {
  it('las listas del ejemplo A suman exacto las tarjetas', () => {
    const c = cuadresViaticos(resumenCuadrado());
    expect(c).toEqual(
      jasmine.objectContaining({
        gastos: true,
        entregas: true,
        devoluciones: true,
        saldo: true,
        sumaGastosCts: 26_000_000,
        sumaEntregasCts: 30_000_000,
        sumaDevolucionesCts: 4_000_000,
        saldoCalculadoCts: 0,
      }),
    );
  });

  it('un centavo de diferencia en los gastos ya no cuadra', () => {
    const r = resumenViaticos({ gastado: '260000.01' });
    const c = cuadresViaticos(r);
    expect(c.gastos).toBeFalse();
    // Y el saldo tampoco: 300.000 − 260.000,01 no es 40.000.
    expect(c.saldo).toBeFalse();
  });

  it('una entrega o una devolución de más en la lista no cuadra con su tarjeta', () => {
    const r = resumenViaticos({ movimientos: [movimientoViatico(), movimientoViatico({ id: 'm-x', valor: '0.01' })] });
    expect(cuadresViaticos(r).entregas).toBeFalse();
    const d = resumenCuadrado({ devuelto: '39999.99', saldo: '0.01', por_devolver: '0.01' });
    expect(cuadresViaticos(d).devoluciones).toBeFalse();
  });

  it('el saldo tiene que ser por_devolver − puesto_de_mas', () => {
    expect(cuadresViaticos(resumenViaticos({ por_devolver: '30000.00' })).saldo).toBeFalse();
    expect(cuadresViaticos(resumenPuso()).saldo).toBeTrue();
  });

  it('un movimiento de un tipo desconocido no se esconde en ninguna suma: se nota como descuadre', () => {
    const r = resumenViaticos({ movimientos: [movimientoViatico(), movimientoViatico({ id: 'm-r', tipo: 'raro' })] });
    expect(cuadresViaticos(r).entregas).toBeTrue();
    const r2 = resumenViaticos({ movimientos: [movimientoViatico({ tipo: 'raro' })] });
    expect(cuadresViaticos(r2).entregas).toBeFalse();
  });
});

describe('viaticos-calculos: el resultado en palabras', () => {
  it('en curso con plata sin gastar: «Le quedan … por gastar o devolver», según lo anotado', () => {
    const r = resultadoViaticos(resumenViaticos());
    expect(r.caso).toBe('le-queda');
    expect(r.titulo).toBe(`Le quedan ${p(40000)} por gastar o devolver`);
    expect(r.textos).toEqual([
      'Según lo anotado, Yojan todavía tiene esa plata de la turbo. Anote en qué la gasta; lo que no gaste lo devuelve a la caja.',
    ]);
    expect(r.frase).toBe(`Se le entregaron ${p(300000)} y gastó ${p(260000)}.`);
    expect(r.boton).toBe('devolver');
  });

  it('finalizado con plata sin gastar: «Debe devolver …»', () => {
    const r = resultadoViaticos(resumenViaticos({ estado: 'finalizado' }));
    expect(r.caso).toBe('debe-devolver');
    expect(r.titulo).toBe(`Debe devolver ${p(40000)}`);
    expect(r.textos[0]).toContain('Según lo anotado, Yojan todavía tiene esa plata');
    expect(r.boton).toBe('devolver');
  });

  it('gastó más de lo entregado: «Yojan puso … de su bolsillo» y el botón para pagarle', () => {
    const r = resultadoViaticos(resumenPuso());
    expect(r.caso).toBe('puso');
    expect(r.titulo).toBe(`Yojan puso ${p(50000)} de su bolsillo`);
    expect(r.textos).toEqual([
      'Gastó más de lo que se le entregó: la turbo se lo debe. Se le paga con una entrega más, que sale de la caja.',
    ]);
    expect(r.frase).toBe(`Se le entregaron ${p(300000)} y gastó ${p(350000)}.`);
    expect(r.boton).toBe('pagar');
    sinNegativos(r.titulo);
    sinNegativos(r.frase);
  });

  it('sin entregas y con gastos: lo dice sin inventar una entrega', () => {
    const r = resultadoViaticos(
      resumenPuso({ entregado: '0.00', movimientos: [], saldo: '-350000.00', puesto_de_mas: '350000.00' }),
    );
    expect(r.titulo).toBe(`Yojan puso ${p(350000)} de su bolsillo`);
    expect(r.frase).toBe(`Todavía no se le ha entregado plata y gastó ${p(350000)}.`);
  });

  it('cuadrado con devolución, cuadrado sin ella y «devolvió todo» (y que no queda nada pendiente)', () => {
    // Después de «Pagarle» la cuenta queda en cero: la pantalla tiene que decir que ya no se debe nada.
    const NADIE = ' Con estos viáticos, ni Yojan le debe plata a la turbo ni la turbo a él.';
    const conDevolucion = resultadoViaticos(resumenCuadrado());
    expect(conDevolucion.caso).toBe('cuadrado');
    expect(conDevolucion.titulo).toBe('Cuadrado: no sobra ni falta plata');
    expect(conDevolucion.textos).toEqual(['Lo que se le entregó es lo que gastó más lo que devolvió.' + NADIE]);
    expect(conDevolucion.frase).toBe(`Se le entregaron ${p(300000)}, gastó ${p(260000)} y devolvió ${p(40000)}.`);
    expect(conDevolucion.boton).toBeNull();

    const exacto = resultadoViaticos(resumenViaticos({ entregado: '260000.00', saldo: '0.00', por_devolver: '0.00',
      movimientos: [movimientoViatico({ valor: '260000.00' })] }));
    expect(exacto.textos).toEqual(['Lo que se le entregó es lo que gastó.' + NADIE]);

    const todoDevuelto = resultadoViaticos(resumenVacio({ entregado: '300000.00', devuelto: '300000.00',
      movimientos: [movimientoViatico(), movimientoViatico({ id: 'm-2', tipo: 'devolucion' })] }));
    expect(todoDevuelto.textos).toEqual(['Devolvió todo lo que se le entregó.' + NADIE]);
    expect(todoDevuelto.frase).toBe(`Se le entregaron ${p(300000)} y devolvió ${p(300000)}.`);

    // Anulado: no se promete nada más que lo que dice el aviso del viaje anulado.
    const anulado = resultadoViaticos(resumenCuadrado({ estado: 'anulado' }));
    expect(anulado.textos).toEqual(['Lo que se le entregó es lo que gastó más lo que devolvió.']);
  });

  it('anulado: sin botón y diciendo que ya no se modifica', () => {
    const puso = resultadoViaticos(resumenPuso({ estado: 'anulado' }));
    expect(puso.boton).toBeNull();
    expect(puso.textos).toContain('El viaje está anulado: sus viáticos ya no se modifican.');
    const queda = resultadoViaticos(resumenViaticos({ estado: 'anulado' }));
    expect(queda.boton).toBeNull();
    expect(queda.titulo).toBe(`Según lo anotado, Yojan todavía tiene ${p(40000)}`);
  });

  it('los vacíos: en curso, finalizado, anulado y sin conductor', () => {
    expect(resultadoViaticos(resumenVacio()).textos).toEqual([
      'Todavía no se le ha entregado plata de viáticos a Yojan para este viaje.',
    ]);
    // Finalizado también admite viáticos: «todavía» es cierto.
    expect(resultadoViaticos(resumenVacio({ estado: 'finalizado' })).textos).toEqual([
      'Todavía no se le ha entregado plata de viáticos a Yojan para este viaje.',
    ]);
    expect(resultadoViaticos(resumenVacio({ estado: 'anulado' })).textos).toEqual([
      'Este viaje está anulado y no tiene viáticos entregados por adelantado.',
    ]);
    const sin = resultadoViaticos(resumenVacio({ conductor_nombre: '  ' }));
    expect(sin.caso).toBe('vacio');
    expect(sin.titulo).toBeNull();
    expect(sin.textos).toEqual([
      'Este viaje no tiene conductor. Escriba primero quién maneja en «Editar viaje»: a él se le entregan los viáticos.',
    ]);
  });

  it('la frase solo lleva lo que no es cero y nunca un signo', () => {
    expect(fraseViaticos(resumenVacio())).toBeNull();
    expect(fraseViaticos(resumenVacio({ entregado: '300000.00' }))).toBe(`Se le entregaron ${p(300000)}.`);
    for (const r of [resumenViaticos(), resumenCuadrado(), resumenPuso()]) {
      sinNegativos(fraseViaticos(r));
      const res = resultadoViaticos(r);
      sinNegativos(res.titulo);
      res.textos.forEach(sinNegativos);
    }
  });

  it('los centavos se ven: $ 40.000,50 y no $ 40.001', () => {
    const r = resultadoViaticos(resumenViaticos({ gastado: '259999.50', saldo: '40000.50', por_devolver: '40000.50' }));
    expect(r.titulo).toBe(`Le quedan ${p(40000.5)} por gastar o devolver`);
  });
});

describe('viaticos-calculos: después del cambio', () => {
  const r = resumenViaticos();

  it('los tres signos, en palabras', () => {
    expect(despuesDelCambio(8_000_000, r)).toBe(`a Yojan le quedarían ${p(80000)} por gastar o devolver`);
    expect(despuesDelCambio(0, r)).toBe('quedaría cuadrado (no sobra ni falta plata)');
    expect(despuesDelCambio(-5_000_000, r)).toBe(`Yojan habría puesto ${p(50000)} de su bolsillo`);
  });

  it('con el viaje finalizado lo que sobra «debería devolverlo»', () => {
    expect(despuesDelCambio(4_000_000, { ...r, estado: 'finalizado' })).toBe(`Yojan debería devolver ${p(40000)}`);
  });

  it('cómo queda ahora (para «Anotado: …»)', () => {
    expect(comoQuedaAhora(4_000_000, r)).toBe(`Según lo anotado, a Yojan le quedan ${p(40000)} por gastar o devolver`);
    expect(comoQuedaAhora(0, r)).toBe('Cuadrado: no sobra ni falta plata');
    expect(comoQuedaAhora(-100, r)).toBe(`Yojan puso ${p(1)} de su bolsillo`);
  });

  it('sin conductor dice «el conductor»', () => {
    expect(despuesDelCambio(-100, { ...r, conductor_nombre: null })).toBe(`el conductor habría puesto ${p(1)} de su bolsillo`);
    expect(comoQuedaAhora(-100, { ...r, conductor_nombre: null })).toBe(`El conductor puso ${p(1)} de su bolsillo`);
  });

  it('las confirmaciones de borrar dicen cómo queda la cuenta', () => {
    const [, almuerzos] = gastosA();
    expect(mensajeEliminarGasto(r, almuerzos)).toBe(
      `¿Eliminar «Almuerzos» de ${p(80000)} del 11/07/2026? Deja de contar en los gastos y en la utilidad del viaje. Después: a Yojan le quedarían ${p(120000)} por gastar o devolver.`,
    );
    expect(mensajeEliminarMovimiento(r, movimientoViatico())).toBe(
      `¿Eliminar la entrega de ${p(300000)} del 09/07/2026? La caja de la turbo vuelve a tener esa plata desde ese día. Después: Yojan habría puesto ${p(260000)} de su bolsillo.`,
    );
    const c = resumenCuadrado();
    expect(mensajeEliminarMovimiento(c, c.movimientos[1])).toBe(
      `¿Eliminar la devolución de ${p(40000)} del 13/07/2026? La caja de la turbo tendrá ${p(40000)} menos desde ese día. Después: a Yojan le quedarían ${p(40000)} por gastar o devolver.`,
    );
  });
});

describe('viaticos-calculos: qué se ofrece (la misma pregunta del servidor)', () => {
  it('en curso con todos los permisos: todo, y el principal es «Anotar gasto»', () => {
    const a = accionesViaticos(resumenViaticos(), todo);
    expect(a).toEqual({
      entregar: true,
      anotar: true,
      devolver: true,
      pagar: false,
      pasar: false,
      traer: false,
      corregirGasto: true,
      eliminarGasto: true,
      eliminarMovimiento: true,
      subirFoto: true,
      cambiarFoto: true,
      principal: 'anotar',
    });
  });

  it('sin nada anotado el principal es «Entregar viáticos»', () => {
    expect(accionesViaticos(resumenVacio(), todo).principal).toBe('entregar');
  });

  it('finalizado SÍ admite viáticos (el conductor rinde cuentas al volver)', () => {
    const a = accionesViaticos(resumenPuso({ estado: 'finalizado' }), todo);
    expect(a.entregar && a.anotar && a.corregirGasto && a.eliminarGasto && a.eliminarMovimiento && a.subirFoto).toBeTrue();
    expect(a.pagar).toBeTrue();
    expect(a.devolver).toBeFalse(); // no le queda nada
  });

  it('anulado: solo lectura', () => {
    const a = accionesViaticos(resumenViaticos({ estado: 'anulado' }), todo);
    expect(Object.entries(a).filter(([, v]) => v === true)).toEqual([]);
    expect(a.principal).toBeNull();
  });

  it('sin conductor no se entrega, ni se anota, ni se devuelve; corregir y borrar sí', () => {
    const a = accionesViaticos(resumenViaticos({ conductor_nombre: null }), todo);
    expect(a.entregar || a.anotar || a.devolver || a.pagar).toBeFalse();
    expect(a.corregirGasto && a.eliminarGasto && a.eliminarMovimiento).toBeTrue();
    expect(a.principal).toBeNull();
  });

  it('rol Consulta: nada; Auxiliar (crear): anota y sube fotos, pero no corrige ni borra', () => {
    const consulta = accionesViaticos(resumenViaticos(), solo('consultar'));
    expect(Object.values(consulta).filter((v) => v === true)).toEqual([]);
    const auxiliar = accionesViaticos(resumenViaticos(), solo('consultar', 'crear'));
    expect(auxiliar.anotar && auxiliar.entregar && auxiliar.devolver && auxiliar.subirFoto).toBeTrue();
    expect(auxiliar.corregirGasto || auxiliar.eliminarGasto || auxiliar.eliminarMovimiento || auxiliar.cambiarFoto).toBeFalse();
  });

  it('el motivo del servidor para no borrar se respeta tal cual (y un texto vacío no es motivo)', () => {
    const texto = 'No se puede eliminar esta entrega: sin ella, la devolución del 13/07/2026 sería mayor que lo que Yojan tenía sin gastar. Elimine primero esa devolución';
    expect(motivoParaNoEliminar(movimientoViatico({ motivo_para_no_eliminar: texto }))).toBe(texto);
    expect(motivoParaNoEliminar(movimientoViatico({ motivo_para_no_eliminar: '  ' }))).toBeNull();
    expect(motivoParaNoEliminar(movimientoViatico({ motivo_para_no_eliminar: undefined }))).toBeNull();
  });
});

describe('viaticos-calculos: encabezado, notas y fechas', () => {
  it('el encabezado es cierto para cada estado', () => {
    const hoy = '2026-07-12';
    expect(subtituloViaticos(resumenViaticos(), hoy)).toBe('Yojan · Bogotá → Cali · en curso, salió el 10/07/2026');
    expect(subtituloViaticos(resumenViaticos({ fecha_salida: '2026-07-15' }), hoy)).toBe('Yojan · Bogotá → Cali · sale el 15/07/2026');
    expect(subtituloViaticos(resumenViaticos({ estado: 'finalizado', fecha_regreso: '2026-07-13' }), hoy)).toBe(
      'Yojan · Bogotá → Cali · finalizado (10/07/2026 → 13/07/2026)',
    );
    expect(subtituloViaticos(resumenViaticos({ estado: 'finalizado' }), hoy)).toBe('Yojan · Bogotá → Cali · finalizado, salió el 10/07/2026');
    expect(subtituloViaticos(resumenViaticos({ estado: 'anulado' }), hoy)).toBe('Yojan · Bogotá → Cali · viaje anulado');
    expect(subtituloViaticos(resumenViaticos({ conductor_nombre: null }), hoy)).toBe('Sin conductor · Bogotá → Cali · en curso, salió el 10/07/2026');
  });

  it('la nota de los viáticos anotados como gasto normal, solo si los hay', () => {
    expect(notaViaticosViejos(resumenViaticos())).toBeNull();
    expect(notaViaticosViejos(resumenViaticos({ viaticos_como_gasto_normal: '20000.00' }))).toBe(
      `Además, este viaje tiene ${p(20000)} en viáticos anotados como gasto normal (en la lista de gastos del viaje). Esos no se descuentan de la plata que se le entregó aquí.`,
    );
    expect(notaViaticosViejos(resumenVacio({ viaticos_como_gasto_normal: '20000.00' }))).toBe(
      `Los viáticos de este viaje (${p(20000)}) están anotados como gasto normal, en la lista de gastos del viaje. Aquí solo se lleva la plata que se le entrega al conductor por adelantado.`,
    );
  });

  it('sumar días no se corre por la zona horaria', () => {
    expect(sumarDias('2026-07-01', -1)).toBe('2026-06-30');
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('las fichas de fecha: hoy, ayer y los días del viaje hacia atrás, nunca futuros', () => {
    const r = resumenViaticos({ fecha_salida: '2026-07-10' });
    expect(diasParaElegir(r, '2026-07-12')).toEqual([
      { iso: '2026-07-12', etiqueta: 'Hoy' },
      { iso: '2026-07-11', etiqueta: 'Ayer' },
      { iso: '2026-07-10', etiqueta: 'Vie 10/07' },
    ]);
    // Un viaje que todavía no sale: solo «Hoy».
    expect(diasParaElegir(resumenViaticos({ fecha_salida: '2026-07-15' }), '2026-07-12')).toEqual([
      { iso: '2026-07-12', etiqueta: 'Hoy' },
    ]);
  });

  it('un viaje largo ofrece los últimos días y también el de salida; uno que ya regresó, hasta el regreso', () => {
    const largo = diasParaElegir(resumenViaticos({ fecha_salida: '2026-07-01' }), '2026-07-20', 4);
    expect(largo.map((d) => d.etiqueta)).toEqual(['Hoy', 'Ayer', 'Sáb 18/07', 'Vie 17/07', 'Salida 01/07']);
    const regreso = diasParaElegir(resumenViaticos({ fecha_salida: '2026-07-10', fecha_regreso: '2026-07-11' }), '2026-07-20');
    expect(regreso.map((d) => d.iso)).toEqual(['2026-07-20', '2026-07-11', '2026-07-10']);
  });

  it('la primera entrega abre con el día de salida si ya pasó; las siguientes, con hoy', () => {
    expect(fechaInicialEntrega(resumenVacio({ fecha_salida: '2026-07-10' }), '2026-07-13')).toBe('2026-07-10');
    expect(fechaInicialEntrega(resumenVacio({ fecha_salida: '2026-07-15' }), '2026-07-13')).toBe('2026-07-13');
    expect(fechaInicialEntrega(resumenViaticos(), '2026-07-13')).toBe('2026-07-13');
  });

  it('un gasto nuevo abre con hoy; con el viaje finalizado, con el día de regreso (los recibos son del viaje)', () => {
    expect(fechaInicialGasto(resumenViaticos(), '2026-07-13')).toBe('2026-07-13');
    expect(fechaInicialGasto(resumenViaticos({ estado: 'finalizado', fecha_regreso: '2026-07-11' }), '2026-07-13')).toBe('2026-07-11');
    // Regresó hoy, o sin fecha de regreso: hoy.
    expect(fechaInicialGasto(resumenViaticos({ estado: 'finalizado', fecha_regreso: '2026-07-13' }), '2026-07-13')).toBe('2026-07-13');
    expect(fechaInicialGasto(resumenViaticos({ estado: 'finalizado', fecha_regreso: null }), '2026-07-13')).toBe('2026-07-13');
  });
});
