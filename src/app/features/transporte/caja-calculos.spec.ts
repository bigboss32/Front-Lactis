import {
  ClienteAnalisis,
  DeudaTurbo,
  EgresosPorPagador,
  EntradasCaja,
  EstadoCajaTurbo,
  PuntoCajaTurbo,
  ResumenTransporte,
  SalidasCaja,
  ViajeAnalisis,
} from '../../core/models';
import { CHART_COLORS } from '../../shared/chart';
import {
  ETIQUETAS_MOVIMIENTO,
  ETIQUETAS_PAGADOR,
  FRASES_MOVIMIENTO,
  MAX_VALOR_CAJA,
  MAX_VIAJES_EN_GRAFICA,
  ROTULO_PAGADO_CON_VIATICOS,
  ROTULO_QUESO_PROPIO,
  aNumero,
  ajusteDemasiadoGrande,
  ajustesDe,
  calcularCuadre,
  centavos,
  choferQuePusoMas,
  claveDeNombre,
  contraparteLlevaNombre,
  cuerpoPagador,
  datosCajaYDeuda,
  datosClientes,
  datosEgresosPorRubro,
  datosEntradasSalidas,
  datosUtilidadPorRuta,
  datosUtilidadPorViaje,
  desgloseDeEntradas,
  desgloseDePagadores,
  desgloseDeSalidas,
  deudaCon,
  deudasALaTurbo,
  deudasDeViaticosPendientes,
  deudasPendientes,
  dividir,
  entraALaCaja,
  esAjusteDeCaja,
  esDeudaDeViaticos,
  etiquetaDeTramo,
  etiquetaPagador,
  explicacionPagador,
  hayPagoAjeno,
  indicadoresDeTransporte,
  llaveDeDeuda,
  mensajeAlEliminarAjuste,
  mensajeDelProblema,
  nombreDeLaContraparte,
  nombreDeLaDeuda,
  nombreDelCliente,
  normalizarPagador,
  opcionesDePesos,
  pagadorLlevaNombre,
  pagoValido,
  pesosCompactos,
  pesosEnteros,
  leDebenDe,
  loQueLeDebe,
  mensajeDeLaDevolucion,
  pagoDeViajesDe,
  posicionCuadra,
  prestadoSinDevolver,
  seLeDebia,
  tipoLlevaContraparte,
  problemaDelPago,
  resumenDeDeudas,
  rotuloDelSaldo,
  rubrosConEgreso,
  rutaDeViaticos,
  subtituloPosicion,
  sumarMontos,
  textoDelCuadre,
  textoPorcentaje,
  textoQuienTieneViaticos,
  totalEgresosDe,
  utilidadPorRuta,
  viajesSinOdometro,
  viaticosEnPoderDe,
  viaticosSinGastarCuadra,
  viaticosSinGastarPorViaje,
} from './caja-calculos';

/** Una deuda de la turbo con lo mínimo que importa para las cuentas. */
function deuda(
  contraparte: 'quesera' | 'conductor' | 'admin' | 'proveedor',
  nombre: string | null,
  saldo: string | number,
): DeudaTurbo {
  return { contraparte, nombre, prestado: '0', gastos_pagados: '0', pagado: '0', saldo };
}

function estado(deudas: DeudaTurbo[]): EstadoCajaTurbo {
  return {
    hasta: null,
    vehiculo_id: null,
    caja: '0',
    deudas,
    total_deuda: String(sumarMontos(deudas.map((d) => d.saldo))),
    por_cobrar: '0',
    posicion_neta: '0',
  };
}

function punto(
  periodo: string,
  extra: Partial<PuntoCajaTurbo> = {},
): PuntoCajaTurbo {
  return {
    periodo,
    entradas: '0',
    salidas: '0',
    saldo: '0',
    deuda: '0',
    egresos_por_rubro: {},
    ...extra,
  };
}

function viaje(numero: number, extra: Partial<ViajeAnalisis> = {}): ViajeAnalisis {
  return {
    viaje_id: `v${numero}`,
    numero,
    fecha_salida: '2026-03-10',
    origen: 'Nápoles',
    destino: 'Cali',
    conductor_nombre: null,
    vehiculo_placa: 'ABC123',
    estado: 'finalizado',
    kilos: '1000',
    kilometros: '100',
    ingresos_terceros: '0',
    ingresos_internos: '0',
    total_ingresos: '0',
    total_gastos_viaje: '0',
    utilidad: '0',
    total_cobrado: '0',
    saldo_cartera: '0',
    caja_del_viaje: '0',
    ...extra,
  };
}

function resumen(extra: Partial<ResumenTransporte> = {}): ResumenTransporte {
  return {
    desde: '2026-03-01',
    hasta: '2026-03-31',
    vehiculo_id: null,
    viajes_realizados: 4,
    kilos_transportados: '4000',
    kilometros: '800',
    ingresos_terceros: '1000000',
    ingresos_internos: '200000',
    total_ingresos: '1200000',
    total_pago_conductores: '100000',
    gastos_por_categoria: {},
    total_gastos: '300000',
    total_mantenimientos: '50000',
    total_documentos: '50000',
    utilidad_operativa: '700000',
    utilidad_neta: '700000',
    por_cobrar: '0',
    serie_mensual: [],
    ...extra,
  };
}

describe('caja-calculos', () => {
  describe('números', () => {
    it('aNumero lee montos del servidor (string) y lo ilegible vale 0', () => {
      expect(aNumero('1250.50')).toBe(1250.5);
      expect(aNumero(80)).toBe(80);
      expect(aNumero(null)).toBe(0);
      expect(aNumero(undefined)).toBe(0);
      expect(aNumero('abc')).toBe(0);
      expect(aNumero(Infinity)).toBe(0);
    });

    it('centavos evita los errores de coma flotante (0,1 + 0,2)', () => {
      expect(0.1 + 0.2).not.toBe(0.3);
      expect(centavos(0.1) + centavos(0.2)).toBe(centavos(0.3));
    });

    it('dividir devuelve null cuando no se puede, nunca NaN ni Infinity', () => {
      expect(dividir(10, 4)).toBe(2.5);
      expect(dividir(10, 0)).toBeNull();
      expect(dividir(0, 0)).toBeNull();
      expect(dividir(NaN, 5)).toBeNull();
      expect(dividir(5, Infinity)).toBeNull();
    });

    it('textoPorcentaje pinta — si no hay cifra', () => {
      expect(textoPorcentaje(null)).toBe('—');
      expect(textoPorcentaje(NaN)).toBe('—');
      expect(textoPorcentaje(58.3333)).toContain('58,3');
      expect(textoPorcentaje(58.3333)).toContain('%');
    });
  });

  describe('quién pagó', () => {
    it('normalizarPagador trata lo desconocido como la caja (lo de siempre)', () => {
      expect(normalizarPagador('conductor')).toBe('conductor');
      expect(normalizarPagador('quesera')).toBe('quesera');
      expect(normalizarPagador('caja')).toBe('caja');
      expect(normalizarPagador('otro')).toBe('caja');
      expect(normalizarPagador(null)).toBe('caja');
      expect(normalizarPagador(undefined)).toBe('caja');
    });

    it('normalizarPagador reconoce lo fiado (proveedor)', () => {
      expect(normalizarPagador('proveedor')).toBe('proveedor');
    });

    it('«¿Quién puso la plata?» se dice con las palabras de todos los días (conductor, fiado)', () => {
      expect(ETIQUETAS_PAGADOR).toEqual({
        caja: 'Caja de la turbo',
        conductor: 'El conductor, de su bolsillo',
        quesera: 'La quesera',
        proveedor: 'Fiado: la turbo quedó debiendo',
      });
      for (const etiqueta of Object.values(ETIQUETAS_PAGADOR)) {
        expect(etiqueta.toLowerCase()).withContext(etiqueta).not.toContain('chofer');
      }
    });

    it('pagadorLlevaNombre: el chofer y lo fiado sí; la caja y la quesera no', () => {
      expect(pagadorLlevaNombre('conductor')).toBeTrue();
      expect(pagadorLlevaNombre('proveedor')).toBeTrue();
      expect(pagadorLlevaNombre('caja')).toBeFalse();
      expect(pagadorLlevaNombre('quesera')).toBeFalse();
      expect(pagadorLlevaNombre('raro')).toBeFalse();
      expect(pagadorLlevaNombre(null)).toBeFalse();
    });

    it('cuerpoPagador: lo fiado lleva a quién se le debe, sin espacios de sobra', () => {
      expect(cuerpoPagador('proveedor', '  Bomba   Texaco ')).toEqual({
        pagado_por: 'proveedor',
        pagado_por_nombre: 'Bomba Texaco',
      });
      // Vacío viaja como null: el servidor lo rechaza con su mensaje (y la pantalla no deja llegar ahí).
      expect(cuerpoPagador('proveedor', '   ')).toEqual({
        pagado_por: 'proveedor',
        pagado_por_nombre: null,
      });
    });

    it('cuerpoPagador: el nombre solo viaja si pagó el chofer, y sin espacios de sobra', () => {
      expect(cuerpoPagador('caja', 'Yojan')).toEqual({ pagado_por: 'caja', pagado_por_nombre: null });
      expect(cuerpoPagador('quesera', 'Yojan')).toEqual({
        pagado_por: 'quesera',
        pagado_por_nombre: null,
      });
      expect(cuerpoPagador('conductor', '  Yojan   Pérez ')).toEqual({
        pagado_por: 'conductor',
        pagado_por_nombre: 'Yojan Pérez',
      });
      expect(cuerpoPagador('conductor', '   ')).toEqual({
        pagado_por: 'conductor',
        pagado_por_nombre: null,
      });
      expect(cuerpoPagador('conductor', null).pagado_por_nombre).toBeNull();
    });

    it('etiquetaPagador: nada si pagó la caja, el nombre si pagó el conductor', () => {
      expect(etiquetaPagador('caja', null)).toBeNull();
      expect(etiquetaPagador(undefined, null)).toBeNull();
      expect(etiquetaPagador('quesera', null)).toBe('La quesera');
      expect(etiquetaPagador('conductor', 'Yojan')).toBe('Conductor: Yojan');
      expect(etiquetaPagador('conductor', null)).toBe('El conductor');
    });

    it('etiquetaPagador de lo fiado: «Quedó fiado: nombre»', () => {
      expect(etiquetaPagador('proveedor', 'Bomba Texaco')).toBe('Quedó fiado: Bomba Texaco');
      expect(etiquetaPagador('proveedor', null)).toBe('Quedó fiado');
    });

    it('explicacionPagador: lo fiado no dice que alguien «puso» la plata ni que se siga debiendo', () => {
      expect(explicacionPagador('caja', null)).toBeNull();
      expect(explicacionPagador('quesera', null)).toBe('Esta plata la puso: La quesera');
      expect(explicacionPagador('conductor', ' Yojan ')).toBe('Esta plata la puso el conductor Yojan, de su bolsillo');
      expect(explicacionPagador('conductor', null)).toBe('Esta plata la puso el conductor, de su bolsillo');
      const fiado = explicacionPagador('proveedor', ' Bomba Texaco ') as string;
      expect(fiado).toContain('Quedó debiendo a Bomba Texaco (fiado)');
      expect(fiado).toContain('no salió de la caja');
      expect(fiado).not.toContain('la puso');
      expect(explicacionPagador('proveedor', null)).toContain('Quedó debiendo (fiado)');
    });

    it('hayPagoAjeno solo es cierto si alguna fila no la pagó la caja', () => {
      expect(hayPagoAjeno([])).toBeFalse();
      expect(hayPagoAjeno([{ pagado_por: 'caja' }, { pagado_por: null }, {}])).toBeFalse();
      expect(hayPagoAjeno([{ pagado_por: 'caja' }, { pagado_por: 'quesera' }])).toBeTrue();
      expect(hayPagoAjeno([{ pagado_por: 'conductor' }])).toBeTrue();
      expect(hayPagoAjeno([{ pagado_por: 'caja' }, { pagado_por: 'proveedor' }])).toBeTrue();
    });

    it('choferQuePusoMas junta al mismo chofer sin importar mayúsculas ni espacios', () => {
      const ganador = choferQuePusoMas([
        { valor: '40000', pagado_por: 'conductor', pagado_por_nombre: 'Yojan Pérez' },
        { valor: '25000.50', pagado_por: 'conductor', pagado_por_nombre: 'yojan  pérez ' },
        { valor: '50000', pagado_por: 'conductor', pagado_por_nombre: 'Carlos' },
        { valor: '999999', pagado_por: 'caja', pagado_por_nombre: null },
        { valor: '999999', pagado_por: 'quesera', pagado_por_nombre: null },
        // Lo fiado no es plata del chofer, aunque el proveedor se llame como él.
        { valor: '999999', pagado_por: 'proveedor', pagado_por_nombre: 'Carlos' },
      ]);
      expect(ganador).toEqual({ nombre: 'Yojan Pérez', total: 65000.5 });
    });

    it('un gasto pagado con viáticos no se lee como de la caja ni como del bolsillo del conductor', () => {
      expect(normalizarPagador('viaticos')).toBe('viaticos');
      expect(etiquetaPagador('viaticos', 'Yojan')).toBe(ROTULO_PAGADO_CON_VIATICOS);
      expect(ROTULO_PAGADO_CON_VIATICOS).toBe('Pagado con viáticos');
      const explicacion = explicacionPagador('viaticos', 'Yojan') as string;
      expect(explicacion).toContain('viáticos que la caja le entregó al conductor');
      expect(explicacion).toContain('«Viáticos del viaje»');
      expect(explicacion).not.toContain('bolsillo');
      expect(pagadorLlevaNombre('viaticos')).toBeFalse();
      expect(hayPagoAjeno([{ pagado_por: 'caja' }, { pagado_por: 'viaticos' }])).toBeTrue();
      // Nadie lo escoge en un formulario: las opciones siguen siendo cuatro.
      expect(Object.keys(ETIQUETAS_PAGADOR)).toEqual(['caja', 'conductor', 'quesera', 'proveedor']);
      // Ni cuenta como plata que el conductor puso de su bolsillo.
      expect(
        choferQuePusoMas([{ valor: '50000', pagado_por: 'viaticos', pagado_por_nombre: 'Yojan' }]),
      ).toBeNull();
    });

    it('choferQuePusoMas es null si el chofer no puso nada (o puso sin nombre)', () => {
      expect(choferQuePusoMas([])).toBeNull();
      expect(choferQuePusoMas([{ valor: '10', pagado_por: 'caja' }])).toBeNull();
      expect(
        choferQuePusoMas([{ valor: '10', pagado_por: 'conductor', pagado_por_nombre: null }]),
      ).toBeNull();
    });
  });

  describe('movimientos', () => {
    it('solo el préstamo y el pago llevan contraparte', () => {
      expect(tipoLlevaContraparte('prestamo')).toBeTrue();
      expect(tipoLlevaContraparte('pago')).toBeTrue();
      expect(tipoLlevaContraparte('aporte')).toBeFalse();
      expect(tipoLlevaContraparte('retiro')).toBeFalse();
    });

    it('préstamo y aporte entran a la caja; pago y retiro salen', () => {
      expect(entraALaCaja('prestamo')).toBeTrue();
      expect(entraALaCaja('aporte')).toBeTrue();
      expect(entraALaCaja('pago')).toBeFalse();
      expect(entraALaCaja('retiro')).toBeFalse();
    });

    it('nombreDeLaContraparte', () => {
      expect(nombreDeLaContraparte('quesera', null)).toBe('La quesera');
      expect(nombreDeLaContraparte('conductor', ' Yojan ')).toBe('Yojan');
      expect(nombreDeLaContraparte('conductor', null)).toBe('Conductor sin nombre');
      expect(nombreDeLaContraparte('proveedor', ' Bomba Texaco ')).toBe('Bomba Texaco (fiado)');
      expect(nombreDeLaContraparte('proveedor', null)).toBe('Proveedor sin nombre (fiado)');
    });

    it('un ajuste con el banco no es de nadie: «Con quién» dice «—», no «La quesera»', () => {
      expect(nombreDeLaContraparte('ninguna', null)).toBe('—');
    });

    it('el ajuste que metió plata entra a la caja y el que la sacó sale', () => {
      expect(entraALaCaja('ajuste_entra')).toBeTrue();
      expect(entraALaCaja('ajuste_sale')).toBeFalse();
      expect(esAjusteDeCaja('ajuste_entra')).toBeTrue();
      expect(esAjusteDeCaja('ajuste_sale')).toBeTrue();
      for (const tipo of ['prestamo', 'pago', 'aporte', 'retiro', 'ajuste', '']) {
        expect(esAjusteDeCaja(tipo)).withContext(tipo).toBeFalse();
      }
    });

    it('«Qué fue» de un cuadre con el banco dice si sobraba o faltaba en el banco', () => {
      expect(ETIQUETAS_MOVIMIENTO.ajuste_entra).toBe('Cuadre con el banco (sobraba)');
      expect(ETIQUETAS_MOVIMIENTO.ajuste_sale).toBe('Cuadre con el banco (faltaba)');
      // Lo de siempre no cambia.
      expect(ETIQUETAS_MOVIMIENTO.prestamo).toBe('Préstamo');
      expect(ETIQUETAS_MOVIMIENTO.pago).toBe('Pago de deuda');
      expect(ETIQUETAS_MOVIMIENTO.aporte).toBe('Aporte');
      expect(ETIQUETAS_MOVIMIENTO.retiro).toBe('Retiro');
    });

    it('el retiro dice «Saqué plata de la caja»: no habla de utilidades (puede haber pérdida)', () => {
      const frases = Object.fromEntries(FRASES_MOVIMIENTO.map((f) => [f.tipo, f.frase]));
      expect(frases).toEqual({
        prestamo: 'Le presté plata a la turbo',
        pago: 'La turbo paga lo que debe',
        aporte: 'Puse plata que no se devuelve',
        retiro: 'Saqué plata de la caja',
        prestamo_dado: 'La turbo le prestó plata a alguien',
        devolucion: 'Le devolvieron plata que la turbo prestó',
      });
      for (const opcion of FRASES_MOVIMIENTO) {
        expect(opcion.frase.toLowerCase()).withContext(opcion.tipo).not.toContain('utilidad');
      }
      // La ayuda no cambia.
      expect(FRASES_MOVIMIENTO.find((f) => f.tipo === 'retiro')?.ayuda).toBe(
        'Sale de la caja de la turbo; no es el pago de una deuda.',
      );
    });

    it('contraparteLlevaNombre: el chofer y el proveedor son deudas por nombre', () => {
      expect(contraparteLlevaNombre('conductor')).toBeTrue();
      expect(contraparteLlevaNombre('proveedor')).toBeTrue();
      expect(contraparteLlevaNombre('quesera')).toBeFalse();
      expect(contraparteLlevaNombre('admin')).toBeFalse();
      expect(contraparteLlevaNombre(null)).toBeFalse();
    });
  });

  describe('deudas', () => {
    const deudas = [
      deuda('quesera', null, '500000'),
      deuda('conductor', 'Yojan Pérez', '120000.50'),
      deuda('conductor', 'Carlos', '0'),
      deuda('conductor', 'Pedro', '-30000'),
    ];

    it('claveDeNombre y llaveDeDeuda juntan "Yojan" y "yojan  "', () => {
      expect(claveDeNombre('  Yojan   PÉREZ ')).toBe('yojan pérez');
      expect(claveDeNombre(null)).toBe('');
      expect(llaveDeDeuda('quesera', 'ignorado')).toBe('quesera');
      expect(llaveDeDeuda('conductor', 'Yojan  Pérez')).toBe('conductor:yojan pérez');
    });

    it('la tilde escrita de dos maneras es el mismo chofer', () => {
      const compuesto = 'Yojan Pérez'; // "é" de una pieza
      const descompuesto = 'Yojan Pérez'; // "e" + acento suelto
      expect(compuesto).not.toBe(descompuesto);
      expect(claveDeNombre(descompuesto)).toBe(claveDeNombre(compuesto));
      const e = estado([deuda('conductor', compuesto, '40000')]);
      expect(deudaCon(e, 'conductor', descompuesto)).toBe(40000);
    });

    it('deudaCon encuentra al chofer por nombre y a la quesera sin nombre', () => {
      const e = estado(deudas);
      expect(deudaCon(e, 'quesera', null)).toBe(500000);
      expect(deudaCon(e, 'conductor', 'yojan  pérez')).toBe(120000.5);
      expect(deudaCon(e, 'conductor', 'Nadie')).toBe(0);
      expect(deudaCon(null, 'quesera', null)).toBe(0);
      expect(deudaCon(undefined, 'conductor', 'Yojan Pérez')).toBe(0);
    });

    it('deudasPendientes deja fuera lo saldado y lo pagado de más', () => {
      const pendientes = deudasPendientes(estado(deudas));
      expect(pendientes.map((d) => d.nombre)).toEqual([null, 'Yojan Pérez']);
      expect(deudasPendientes(null)).toEqual([]);
    });

    it('el administrador es una deuda aparte, sin nombre, que no se confunde con la quesera', () => {
      expect(nombreDeLaContraparte('admin', null)).toBe('El administrador');
      expect(llaveDeDeuda('admin', 'ignorado')).toBe('admin');
      const e = estado([
        deuda('quesera', null, '500000'),
        deuda('admin', null, '120000'),
        deuda('conductor', 'Yojan Pérez', '90000'),
      ]);
      expect(deudaCon(e, 'admin', null)).toBe(120000);
      expect(deudaCon(e, 'quesera', null)).toBe(500000);
      expect(deudaCon(estado([deuda('quesera', null, '500000')]), 'admin', null)).toBe(0);
      expect(deudaCon(estado([deuda('admin', null, '120000')]), 'quesera', null)).toBe(0);
    });

    it('resumenDeDeudas con administrador: los tres saldos suman el total', () => {
      const r = resumenDeDeudas([
        deuda('quesera', null, '500000'),
        deuda('admin', null, '120000.25'),
        deuda('conductor', 'Yojan Pérez', '90000'),
        deuda('conductor', 'Carlos', '10.1'),
      ]);
      expect(r.quesera).toBe(500000);
      expect(r.administrador).toBe(120000.25);
      expect(r.choferes).toBe(90010.1);
      expect(r.total).toBe(710010.35);
      expect(r.quesera + r.administrador + r.choferes).toBeCloseTo(r.total, 2);
    });

    it('cada proveedor que fió es una deuda por su nombre, aparte de la quesera y de los choferes', () => {
      expect(llaveDeDeuda('proveedor', '  Bomba   TEXACO ')).toBe('proveedor:bomba texaco');
      const e = estado([
        deuda('quesera', null, '500000'),
        deuda('proveedor', 'Bomba Texaco', '80000'),
        deuda('proveedor', 'Taller Don José', '150000'),
        // Un proveedor que se llama igual que un chofer sigue siendo otra deuda
        deuda('conductor', 'Carlos', '10000'),
        deuda('proveedor', 'Carlos', '7000'),
      ]);
      expect(deudaCon(e, 'proveedor', 'bomba  texaco')).toBe(80000);
      expect(deudaCon(e, 'proveedor', 'Taller Don José')).toBe(150000);
      expect(deudaCon(e, 'proveedor', 'Nadie')).toBe(0);
      expect(deudaCon(e, 'conductor', 'Carlos')).toBe(10000);
      expect(deudaCon(e, 'proveedor', 'Carlos')).toBe(7000);
      // El proveedor ya no se confunde con la quesera (antes todo lo desconocido caía en ella)
      expect(deudaCon(e, 'quesera', null)).toBe(500000);
      expect(llaveDeDeuda('proveedor', 'Carlos')).not.toBe(llaveDeDeuda('conductor', 'Carlos'));
    });

    it('deudasPendientes incluye a los proveedores con saldo y deja fuera al que ya se le pagó', () => {
      const pendientes = deudasPendientes(
        estado([deuda('proveedor', 'Bomba Texaco', '80000'), deuda('proveedor', 'Taller', '0')]),
      );
      expect(pendientes.map((d) => d.nombre)).toEqual(['Bomba Texaco']);
    });

    it('resumenDeDeudas con lo fiado: los cuatro saldos suman exacto el total', () => {
      const r = resumenDeDeudas([
        deuda('quesera', null, '500000'),
        deuda('admin', null, '120000.25'),
        deuda('conductor', 'Yojan Pérez', '90000'),
        deuda('proveedor', 'Bomba Texaco', '80000.10'),
        deuda('proveedor', 'Taller Don José', '150000'),
      ]);
      expect(r.quesera).toBe(500000);
      expect(r.administrador).toBe(120000.25);
      expect(r.choferes).toBe(90000);
      expect(r.proveedores).toBe(230000.1);
      expect(r.total).toBe(940000.35);
      expect(
        centavos(r.quesera) + centavos(r.administrador) + centavos(r.choferes) + centavos(r.proveedores),
      ).toBe(centavos(r.total));
    });

    it('resumenDeDeudas separa quesera y choferes y suma igual que el total', () => {
      const r = resumenDeDeudas(deudas);
      expect(r.quesera).toBe(500000);
      expect(r.choferes).toBe(90000.5);
      expect(r.total).toBe(590000.5);
      expect(r.quesera + r.choferes).toBe(r.total);
      expect(r.proveedores).toBe(0);
    });

    describe('la deuda de los viáticos de un viaje', () => {
      const VIATICOS_8: DeudaTurbo = {
        contraparte: 'viaticos',
        nombre: 'Yojan Pérez',
        prestado: '0.00',
        gastos_pagados: '50000.00',
        pagado: '0.00',
        saldo: '50000.00',
        viaje_id: 'viaje-8',
        viaje_numero: 8,
      };

      it('se rotula con quién y de qué viaje, nunca como «La quesera»', () => {
        expect(esDeudaDeViaticos(VIATICOS_8)).toBeTrue();
        expect(esDeudaDeViaticos(deuda('conductor', 'Yojan Pérez', '1'))).toBeFalse();
        expect(nombreDeLaDeuda(VIATICOS_8)).toBe('Yojan Pérez · viáticos del viaje Nº 8');
        expect(nombreDeLaDeuda({ ...VIATICOS_8, nombre: null })).toBe('Conductor · viáticos del viaje Nº 8');
        expect(nombreDeLaDeuda({ ...VIATICOS_8, viaje_numero: null })).toBe('Yojan Pérez · viáticos del viaje');
        expect(nombreDeLaContraparte('viaticos', 'Yojan')).toBe('Yojan · viáticos');
        expect(nombreDeLaContraparte('viaticos', null)).not.toBe('La quesera');
        // Las demás filas, como siempre.
        expect(nombreDeLaDeuda(deuda('proveedor', 'Bomba Texaco', '1'))).toBe('Bomba Texaco (fiado)');
        expect(nombreDeLaDeuda(deuda('quesera', null, '1'))).toBe('La quesera');
        expect(rutaDeViaticos('viaje-8')).toBe('/transporte/viajes/viaje-8/viaticos');
      });

      it('es una por viaje: no se junta con la del conductor por su nombre ni con la de otro viaje', () => {
        const llave = llaveDeDeuda('viaticos', 'Yojan Pérez', 'viaje-8');
        expect(llave).toBe('viaticos:viaje-8');
        expect(llave).not.toBe(llaveDeDeuda('conductor', 'Yojan Pérez'));
        expect(llave).not.toBe(llaveDeDeuda('viaticos', 'Yojan Pérez', 'viaje-9'));
        expect(llave).not.toBe(llaveDeDeuda('quesera', null));
        // Lo que se le debe al conductor por nombre (lo que valida un pago suelto) no la cuenta.
        const e = estado([deuda('conductor', 'Yojan Pérez', '20000'), VIATICOS_8]);
        expect(deudaCon(e, 'conductor', 'Yojan Pérez')).toBe(20000);
        expect(deudaCon(e, 'quesera', null)).toBe(0);
      });

      it('no se ofrece para un pago suelto (el servidor lo rechaza): se paga en «Viáticos del viaje»', () => {
        const e = estado([deuda('quesera', null, '100000'), VIATICOS_8, { ...VIATICOS_8, viaje_id: 'v9', saldo: '0.00' }]);
        expect(deudasPendientes(e).map((d) => d.contraparte)).toEqual(['quesera']);
        expect(deudasDeViaticosPendientes(e)).toEqual([VIATICOS_8]);
        expect(deudasDeViaticosPendientes(null)).toEqual([]);
        expect(deudasPendientes(estado([VIATICOS_8]))).toEqual([]);
      });

      it('resumenDeDeudas la cuenta aparte, y los cinco saldos suman exacto el total del servidor', () => {
        const r = resumenDeDeudas([
          deuda('quesera', null, '500000'),
          deuda('admin', null, '120000.25'),
          deuda('conductor', 'Yojan Pérez', '90000'),
          deuda('proveedor', 'Bomba Texaco', '80000.10'),
          VIATICOS_8,
          { ...VIATICOS_8, viaje_id: 'viaje-9', viaje_numero: 9, saldo: '0.15' },
        ]);
        expect(r.quesera).toBe(500000);
        expect(r.viaticos).toBe(50000.15);
        expect(r.total).toBe(840000.5);
        expect(
          centavos(r.quesera) +
            centavos(r.administrador) +
            centavos(r.choferes) +
            centavos(r.proveedores) +
            centavos(r.viaticos),
        ).toBe(centavos(r.total));
      });
    });

    it('sumarMontos suma en centavos sin arrastrar error de coma flotante', () => {
      expect(sumarMontos(['0.1', '0.2'])).toBe(0.3);
      expect(sumarMontos([])).toBe(0);
      expect(sumarMontos(['100', 50, 'x'])).toBe(150);
    });

    it('rotuloDelSaldo: un saldo negativo no se esconde ni se pinta en cero', () => {
      expect(rotuloDelSaldo('-30000')).toEqual({
        texto: 'Le debe a la turbo',
        aFavor: true,
        alDia: false,
      });
      expect(rotuloDelSaldo('0')).toEqual({ texto: 'Al día', aFavor: false, alDia: true });
      expect(rotuloDelSaldo('0.004')).toEqual({ texto: 'Al día', aFavor: false, alDia: true });
      expect(rotuloDelSaldo(500)).toEqual({ texto: 'Debe', aFavor: false, alDia: false });
    });
  });

  describe('pago contra deuda (la misma regla del servidor)', () => {
    it('un pago menor o igual a la deuda es válido', () => {
      expect(problemaDelPago(100000, 250000)).toBeNull();
      expect(problemaDelPago(250000, 250000)).toBeNull();
      expect(pagoValido(250000, 250000)).toBeTrue();
    });

    it('un pago por encima de la deuda se rechaza, hasta por un centavo', () => {
      expect(problemaDelPago(250000.01, 250000)).toBe('excede');
      expect(problemaDelPago(300000, 250000)).toBe('excede');
      expect(pagoValido(300000, 250000)).toBeFalse();
    });

    it('con la deuda en cero (o a favor de la turbo) no hay nada que pagar', () => {
      expect(problemaDelPago(1, 0)).toBe('sin-deuda');
      expect(problemaDelPago(1, -30000)).toBe('sin-deuda');
      expect(problemaDelPago(0.004, 0.004)).toBe('sin-deuda');
      expect(pagoValido(1, 0)).toBeFalse();
    });

    it('sin valor, en cero o ilegible no se puede guardar', () => {
      for (const valor of [null, undefined, 0, -5, NaN, Infinity]) {
        expect(problemaDelPago(valor, 1000)).toBe('sin-valor');
        expect(pagoValido(valor, 1000)).toBeFalse();
      }
    });

    it('compara en centavos: 0,1 + 0,2 contra una deuda de 0,3 es válido', () => {
      expect(pagoValido(0.1 + 0.2, 0.3)).toBeTrue();
    });

    it('el aviso nombra a la persona y la deuda real; el vacío no merece aviso', () => {
      expect(mensajeDelProblema('sin-deuda', 0, 'Yojan')).toBe('La turbo no le debe nada a Yojan.');
      const excede = mensajeDelProblema('excede', 250000, 'La quesera') ?? '';
      expect(excede).toContain('La turbo solo le debe');
      expect(excede).toContain('250.000');
      expect(excede).toContain('La quesera');
      expect(excede).toContain('aporte o retiro');
      // A un proveedor lo de más sería un gasto nuevo, no un aporte ni un retiro de la quesera
      const deMasAlProveedor = mensajeDelProblema('excede', 50000, 'Bomba Texaco (fiado)', true) ?? '';
      expect(deMasAlProveedor).toContain('50.000');
      expect(deMasAlProveedor).toContain('Bomba Texaco (fiado)');
      expect(deMasAlProveedor).toContain('anótelo como gasto del vehículo');
      expect(deMasAlProveedor).not.toContain('aporte');
      expect(mensajeDelProblema('sin-valor', 1000, 'Yojan')).toBeNull();
      expect(mensajeDelProblema(null, 1000, 'Yojan')).toBeNull();
    });
  });

  describe('gráficas de la caja', () => {
    it('etiquetaDeTramo: dd/MM para día y semana, MM/yyyy para el mes', () => {
      expect(etiquetaDeTramo('2026-03-09', 'dia')).toBe('09/03');
      expect(etiquetaDeTramo('2026-03-09', 'semana')).toBe('09/03');
      expect(etiquetaDeTramo('2026-03-01', 'mes')).toBe('03/2026');
    });

    it('datosCajaYDeuda: dos líneas, caja y deuda, con montos como número', () => {
      const serie = [
        punto('2026-03-01', { saldo: '100000.5', deuda: '40000' }),
        punto('2026-03-02', { saldo: '-5000', deuda: '40000' }),
      ];
      const datos = datosCajaYDeuda(serie, 'dia');
      expect(datos.labels).toEqual(['01/03', '02/03']);
      expect(datos.datasets.length).toBe(2);
      expect(datos.datasets[0].label).toBe('Caja de la turbo');
      expect(datos.datasets[0].data).toEqual([100000.5, -5000]);
      expect(datos.datasets[1].label).toBe('Lo que debe la turbo');
      expect(datos.datasets[1].data).toEqual([40000, 40000]);
    });

    it('datosCajaYDeuda sin datos da líneas vacías (la página muestra "sin movimientos")', () => {
      const datos = datosCajaYDeuda([], 'mes');
      expect(datos.labels).toEqual([]);
      expect(datos.datasets[0].data).toEqual([]);
    });

    it('datosEntradasSalidas: una barra de entradas y otra de salidas por tramo', () => {
      const serie = [
        punto('2026-01-01', { entradas: '900000', salidas: '300000' }),
        punto('2026-02-01', { entradas: '0', salidas: '150000' }),
      ];
      const datos = datosEntradasSalidas(serie, 'mes');
      expect(datos.labels).toEqual(['01/2026', '02/2026']);
      expect(datos.datasets.map((d) => d.label)).toEqual(['Entradas', 'Salidas']);
      expect(datos.datasets[0].data).toEqual([900000, 0]);
      expect(datos.datasets[1].data).toEqual([300000, 150000]);
    });

    it('rubrosConEgreso ordena los conocidos primero y descarta los rubros en cero', () => {
      const serie = [
        punto('2026-03-01', {
          egresos_por_rubro: { documento: '1000', combustible: '5000', raro: '10', peajes: '0' },
        }),
        punto('2026-03-02', { egresos_por_rubro: { pago_conductor: '2000', combustible: '1000' } }),
      ];
      const rubros = rubrosConEgreso(serie);
      expect(rubros).not.toContain('peajes');
      expect(rubros[0]).toBe('combustible');
      expect(rubros.indexOf('pago_conductor')).toBeLessThan(rubros.indexOf('documento'));
      expect(rubros[rubros.length - 1]).toBe('raro');
    });

    it('datosEgresosPorRubro: cada barra apilada suma los egresos del tramo, con rótulos en español', () => {
      const serie = [
        punto('2026-03-01', {
          egresos_por_rubro: { combustible: '5000', pago_conductor: '2000', mantenimiento: '3000' },
        }),
        punto('2026-03-02', { egresos_por_rubro: { combustible: '1000' } }),
      ];
      const datos = datosEgresosPorRubro(serie, 'dia');
      const etiquetas = datos.datasets.map((d) => d.label);
      expect(etiquetas).toContain('Pago a conductores');
      expect(etiquetas).toContain('Mantenimientos');
      expect(etiquetas.every((e) => e !== 'pago_conductor' && e !== 'mantenimiento')).toBeTrue();
      const totalPorTramo = datos.labels?.map((_, i) =>
        datos.datasets.reduce((suma, d) => suma + Number(d.data[i]), 0),
      );
      expect(totalPorTramo).toEqual([10000, 1000]);
    });

    it('un rubro que el servidor agregue después sale con su nombre, no se pierde', () => {
      const datos = datosEgresosPorRubro(
        [punto('2026-03-01', { egresos_por_rubro: { rubro_nuevo: '700' } })],
        'dia',
      );
      expect(datos.datasets.length).toBe(1);
      expect(datos.datasets[0].label).toBe('rubro_nuevo');
      expect(datos.datasets[0].data).toEqual([700]);
    });
  });

  describe('utilidad por viaje', () => {
    it('va del más viejo al más nuevo y pinta la pérdida con otro color que la ganancia', () => {
      const r = datosUtilidadPorViaje([
        viaje(2, { fecha_salida: '2026-03-12', utilidad: '-80000' }),
        viaje(1, { fecha_salida: '2026-03-05', utilidad: '250000' }),
      ]);
      expect(r.datos.labels).toEqual(['Nº 1 · 05/03', 'Nº 2 · 12/03']);
      expect(r.datos.datasets[0].data).toEqual([250000, -80000]);
      expect(r.datos.datasets[0].backgroundColor).toEqual([CHART_COLORS[0], CHART_COLORS[3]]);
      expect(r.mostrados).toBe(2);
      expect(r.omitidos).toBe(0);
    });

    it(`solo entran los últimos ${MAX_VIAJES_EN_GRAFICA} y avisa cuántos quedaron fuera`, () => {
      const muchos = Array.from({ length: 55 }, (_, i) =>
        viaje(i + 1, { fecha_salida: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, utilidad: '1' }),
      );
      const r = datosUtilidadPorViaje(muchos);
      expect(r.mostrados).toBe(MAX_VIAJES_EN_GRAFICA);
      expect(r.omitidos).toBe(55 - MAX_VIAJES_EN_GRAFICA);
      expect(r.datos.labels?.length).toBe(MAX_VIAJES_EN_GRAFICA);
    });

    it('con la misma fecha desempata por el número del viaje', () => {
      const r = datosUtilidadPorViaje([viaje(7), viaje(3)]);
      expect(r.datos.labels).toEqual(['Nº 3 · 10/03', 'Nº 7 · 10/03']);
    });

    it('sin viajes no revienta', () => {
      const r = datosUtilidadPorViaje([]);
      expect(r.mostrados).toBe(0);
      expect(r.omitidos).toBe(0);
      expect(r.datos.labels).toEqual([]);
    });
  });

  describe('rentabilidad por ruta', () => {
    const viajes = [
      viaje(1, { origen: 'Nápoles', destino: 'Cali', total_ingresos: '1000000', total_gastos_viaje: '400000', utilidad: '600000' }),
      viaje(2, { origen: ' nápoles ', destino: 'CALI', total_ingresos: '500000', total_gastos_viaje: '700000', utilidad: '-200000' }),
      viaje(3, { origen: 'Mira Valle', destino: 'Cali', total_ingresos: '300000', total_gastos_viaje: '100000', utilidad: '200000' }),
    ];

    it('agrupa por origen → destino sin distinguir mayúsculas ni espacios', () => {
      const rutas = utilidadPorRuta(viajes);
      expect(rutas.length).toBe(2);
      const napoles = rutas.find((r) => r.ruta === 'Nápoles → Cali');
      expect(napoles).toEqual({
        ruta: 'Nápoles → Cali',
        viajes: 2,
        ingresos: 1500000,
        gastos: 1100000,
        utilidad: 400000,
      });
    });

    it('ordena de la más rentable a la menos y la suma de rutas es la suma de viajes', () => {
      const rutas = utilidadPorRuta(viajes);
      expect(rutas.map((r) => r.ruta)).toEqual(['Nápoles → Cali', 'Mira Valle → Cali']);
      expect(rutas.reduce((s, r) => s + r.utilidad, 0)).toBe(600000);
      expect(rutas.reduce((s, r) => s + r.viajes, 0)).toBe(viajes.length);
    });

    it('la gráfica de rutas pinta en rojo la ruta con pérdida', () => {
      const datos = datosUtilidadPorRuta([
        { ruta: 'A → B', viajes: 1, ingresos: 1, gastos: 5, utilidad: -4 },
        { ruta: 'C → D', viajes: 1, ingresos: 5, gastos: 1, utilidad: 4 },
      ]);
      expect(datos.datasets[0].backgroundColor).toEqual([CHART_COLORS[3], CHART_COLORS[0]]);
      expect(datos.labels).toEqual(['A → B', 'C → D']);
    });
  });

  describe('clientes', () => {
    const cliente = (extra: Partial<ClienteAnalisis>): ClienteAnalisis => ({
      cliente_id: 'c1',
      cliente_nombre: 'Lácteos del Valle',
      es_interno: false,
      servicios: 2,
      kilos: '1000',
      facturado: '1000000',
      abonado: '400000',
      saldo: '600000',
      ...extra,
    });

    it('la gráfica apila lo cobrado y lo por cobrar, y deja fuera el queso de la quesera', () => {
      const datos = datosClientes([
        cliente({}),
        cliente({ cliente_id: null, cliente_nombre: 'Queso propio', es_interno: true }),
      ]);
      expect(datos.labels).toEqual(['Lácteos del Valle']);
      expect(datos.datasets.map((d) => d.label)).toEqual(['Cobrado', 'Por cobrar']);
      expect(datos.datasets[0].data).toEqual([400000]);
      expect(datos.datasets[1].data).toEqual([600000]);
    });

    it('el queso de la quesera lleva su aclaración en la tabla: no se cobra', () => {
      expect(ROTULO_QUESO_PROPIO).toBe('Queso de la quesera (no se cobra)');
      expect(nombreDelCliente(cliente({ es_interno: true }))).toBe(ROTULO_QUESO_PROPIO);
      expect(nombreDelCliente(cliente({}))).toBe('Lácteos del Valle');
    });
  });

  describe('indicadores', () => {
    it('totalEgresosDe junta gastos, conductores, mantenimientos y documentos', () => {
      expect(totalEgresosDe(resumen())).toBe(500000);
    });

    it('calcula margen, por km, por kilo y utilidad por viaje', () => {
      const i = indicadoresDeTransporte(resumen());
      expect(i.margenPct).toBeCloseTo(58.333, 2);
      expect(i.ingresoPorKm).toBe(1500);
      expect(i.costoPorKm).toBe(625);
      expect(i.ingresoPorKilo).toBe(300);
      expect(i.costoPorKilo).toBe(125);
      expect(i.utilidadPorViaje).toBe(175000);
    });

    it('con divisor en cero devuelve null: nunca NaN ni Infinity', () => {
      const i = indicadoresDeTransporte(
        resumen({
          total_ingresos: '0',
          utilidad_neta: '0',
          kilometros: '0',
          kilos_transportados: '0',
          viajes_realizados: 0,
        }),
      );
      expect(i).toEqual({
        margenPct: null,
        ingresoPorKm: null,
        costoPorKm: null,
        ingresoPorKilo: null,
        costoPorKilo: null,
        utilidadPorViaje: null,
        porKiloNoAplica: false,
      });
    });

    it('con fletes en cajas u otras unidades lo por kilo no se calcula (saldría inflado), lo demás sí', () => {
      const i = indicadoresDeTransporte(resumen({ ingresos_sin_kilos: '1000000' }));
      expect(i.porKiloNoAplica).toBeTrue();
      expect(i.ingresoPorKilo).toBeNull();
      expect(i.costoPorKilo).toBeNull();
      // Lo que no depende del peso se calcula igual.
      expect(i.ingresoPorKm).toBe(1500);
      expect(i.margenPct).not.toBeNull();
    });

    it('con ingresos_sin_kilos en cero, o sin el campo, lo por kilo se calcula como siempre', () => {
      expect(indicadoresDeTransporte(resumen({ ingresos_sin_kilos: '0' })).ingresoPorKilo).toBe(300);
      expect(indicadoresDeTransporte(resumen({ ingresos_sin_kilos: '0.00' })).porKiloNoAplica).toBeFalse();
      expect(indicadoresDeTransporte(resumen()).porKiloNoAplica).toBeFalse();
    });

    it('si falta solo el odómetro, lo por kilómetro es null pero lo demás se calcula', () => {
      const i = indicadoresDeTransporte(resumen({ kilometros: '0' }));
      expect(i.ingresoPorKm).toBeNull();
      expect(i.costoPorKm).toBeNull();
      expect(i.ingresoPorKilo).toBe(300);
      expect(i.margenPct).not.toBeNull();
    });

    it('una pérdida da margen negativo, no null', () => {
      const i = indicadoresDeTransporte(resumen({ utilidad_neta: '-120000' }));
      expect(i.margenPct).toBeCloseTo(-10, 5);
    });

    it('viajesSinOdometro cuenta los viajes sin kilómetros', () => {
      expect(
        viajesSinOdometro([
          viaje(1),
          viaje(2, { kilometros: null }),
          viaje(3, { kilometros: '0' }),
          viaje(4, { kilometros: null }),
        ]),
      ).toBe(2);
    });
  });

  describe('formato y opciones de gráfica', () => {
    it('pesosCompactos y pesosEnteros', () => {
      expect(pesosCompactos(1500000)).toMatch(/^\$ /);
      expect(pesosCompactos('0')).toBe('$ 0');
      expect(pesosEnteros(1250000)).toBe('$ 1.250.000');
    });

    it('opcionesDePesos: vertical por defecto; horizontal pone la plata en el eje x', () => {
      const vertical = opcionesDePesos();
      expect(vertical.indexAxis).toBe('x');
      expect(Object.keys(vertical.scales ?? {})).toContain('y');

      const horizontal = opcionesDePesos({ horizontal: true, apilado: true });
      expect(horizontal.indexAxis).toBe('y');
      const escalas = horizontal.scales as Record<string, { stacked?: boolean }>;
      expect(escalas['x'].stacked).toBeTrue();
      expect(escalas['y'].stacked).toBeTrue();
    });

    it('el aviso de la gráfica muestra pesos enteros con el rótulo de la serie', () => {
      const opciones = opcionesDePesos();
      const etiqueta = opciones.plugins?.tooltip?.callbacks?.label;
      const texto = etiqueta?.call(
        {} as never,
        { dataset: { label: 'Entradas' }, parsed: { y: 1250000, x: 0 } } as never,
      );
      expect(texto).toBe('Entradas: $ 1.250.000');
    });
  });

  describe('cuadrar con el banco', () => {
    /** Los pesos llevan un espacio duro entre «$» y la cifra; aquí se leen como un espacio común. */
    const leer = (texto: string): string => texto.replace(/\u00a0/g, ' ');

    it('falta plata en el banco: la diferencia es negativa y el ajuste la saca de la caja', () => {
      const cuadre = calcularCuadre(500000, 450000);
      expect(cuadre).toEqual({ diferencia: -50000, tipo: 'ajuste_sale', valor: 50000, cajaDespues: 450000 });
      expect(leer(textoDelCuadre(cuadre))).toBe(
        'En el banco hay $ 50.000 menos de lo que dice Lactis: se sacarán $ 50.000 de la caja para que quede igual al banco.',
      );
    });

    it('sobra plata en el banco: la diferencia es positiva y el ajuste la mete a la caja', () => {
      const cuadre = calcularCuadre(500000, 520000.5);
      expect(cuadre).toEqual({ diferencia: 20000.5, tipo: 'ajuste_entra', valor: 20000.5, cajaDespues: 520000.5 });
      expect(leer(textoDelCuadre(cuadre))).toBe(
        'En el banco hay $ 20.000,50 más de lo que dice Lactis: se sumarán $ 20.000,50 a la caja para que quede igual al banco.',
      );
    });

    it('si es la misma plata ya cuadra y no hay ajuste', () => {
      const cuadre = calcularCuadre(500000, 500000);
      expect(cuadre.tipo).toBeNull();
      expect(cuadre.valor).toBe(0);
      expect(leer(textoDelCuadre(cuadre))).toBe('Ya cuadra: no hay nada que anotar.');
    });

    it('la cuenta es en centavos enteros: 0,1 + 0,2 no estorba', () => {
      // En coma flotante 999.999,95 − 1.000.000,10 da −0,1500000000232…
      const cuadre = calcularCuadre(1000000.1, 999999.95);
      expect(cuadre.diferencia).toBe(-0.15);
      expect(cuadre.valor).toBe(0.15);
      expect(cuadre.tipo).toBe('ajuste_sale');
      expect(leer(textoDelCuadre(cuadre))).toContain('En el banco hay $ 0,15 menos de lo que dice Lactis');
      // Y la caja de Lactis más la diferencia da exacto lo del banco.
      expect(centavos(1000000.1) + centavos(cuadre.diferencia)).toBe(centavos(999999.95));
      // 0,1 + 0,2 contra 0,3: ya cuadra.
      expect(calcularCuadre(0.1 + 0.2, 0.3).tipo).toBeNull();
    });

    it('con la caja en rojo, la diferencia es todo lo del banco más lo que faltaba', () => {
      const cuadre = calcularCuadre(-100000, 0);
      expect(cuadre).toEqual({ diferencia: 100000, tipo: 'ajuste_entra', valor: 100000, cajaDespues: 0 });
    });

    it('nunca dice «−$ 0»: un cero que viene de una resta es cero', () => {
      const cuadre = calcularCuadre(-0.001, 0);
      expect(Object.is(cuadre.diferencia, -0)).toBeFalse();
      expect(Object.is(cuadre.valor, -0)).toBeFalse();
      expect(leer(textoDelCuadre(cuadre))).toBe('Ya cuadra: no hay nada que anotar.');
    });

    it('el tope del saldo y de un ajuste es el del servidor: 14 dígitos con 2 decimales', () => {
      expect(MAX_VALOR_CAJA).toBe(999999999999.99);
      expect(ajusteDemasiadoGrande(calcularCuadre(0, 999999999999.99))).toBeFalse();
      // Con la caja en rojo, la diferencia puede pasar del tope aunque el banco no.
      expect(ajusteDemasiadoGrande(calcularCuadre(-0.01, 999999999999.99))).toBeTrue();
      expect(ajusteDemasiadoGrande(calcularCuadre(999999999999.99, 0))).toBeFalse();
    });

    it('borrar un cuadre con el banco dice que la caja vuelve a quedar como antes, y en cuánto', () => {
      const entra = leer(mensajeAlEliminarAjuste({ tipo: 'ajuste_entra', valor: '20000.50', fecha: '2026-12-01' }));
      expect(entra).toContain('Se borrará el cuadre con el banco de $ 20.000,50 del 01/12/2026');
      expect(entra).toContain('sobraba en el banco');
      expect(entra).toContain('La caja vuelve a quedar como antes del cuadre: $ 20.000,50 menos');
      expect(entra).not.toContain('ajuste');
      expect(entra).toContain('No cambia lo que debe la turbo ni la utilidad de los viajes');

      const sale = leer(mensajeAlEliminarAjuste({ tipo: 'ajuste_sale', valor: 50000, fecha: '2026-12-02' }));
      expect(sale).toContain('faltaba en el banco');
      expect(sale).toContain('$ 50.000 más desde esa fecha');
    });
  });

  describe('cómo se movió la caja (desglose de entradas y salidas)', () => {
    const ENTRADAS_VIEJAS: EntradasCaja = {
      cobros_fletes: '800000.00', prestamos: '300000.00', aportes: '0.00', total: '1100000.00',
    };
    const SALIDAS_VIEJAS: SalidasCaja = {
      gastos: '200000.00', pago_conductores: '100000.00', mantenimientos: '0.00', documentos: '0.00',
      pagos_deudas: '50000.00', retiros: '0.00', total: '350000.00',
    };

    const suma = (filas: { valor: number }[]): number =>
      filas.reduce((total, fila) => total + centavos(fila.valor), 0);

    it('un servidor de antes del cuadre (sin «ajustes»): los renglones de siempre y suman exacto', () => {
      const entradas = desgloseDeEntradas(ENTRADAS_VIEJAS);
      expect(entradas.filas.map((f) => f.etiqueta)).toEqual([
        'Cobros de fletes', 'Préstamos recibidos', 'Aportes (plata que no se devuelve)',
      ]);
      expect(entradas.cuadra).toBeTrue();
      expect(suma(entradas.filas)).toBe(centavos(1100000));

      const salidas = desgloseDeSalidas(SALIDAS_VIEJAS);
      expect(salidas.filas.map((f) => f.etiqueta)).toEqual([
        'Gastos del vehículo (los que pagó la caja)', 'Pago a conductores', 'Mantenimientos', 'Documentos',
        'Pagos de deudas (quesera, administrador, conductores y fiados)', 'Retiros',
      ]);
      expect(salidas.cuadra).toBeTrue();
      expect(suma(salidas.filas)).toBe(centavos(350000));
      expect(ajustesDe(ENTRADAS_VIEJAS)).toBe(0);
      expect(ajustesDe(SALIDAS_VIEJAS)).toBe(0);
    });

    it('con ajustes en cero no se agrega el renglón, y sigue cuadrando', () => {
      const entradas = desgloseDeEntradas({ ...ENTRADAS_VIEJAS, ajustes: '0.00' });
      expect(entradas.filas.length).toBe(3);
      expect(entradas.cuadra).toBeTrue();
      const salidas = desgloseDeSalidas({ ...SALIDAS_VIEJAS, ajustes: 0 });
      expect(salidas.filas.length).toBe(6);
      expect(salidas.cuadra).toBeTrue();
    });

    it('con ajustes, su renglón va al final de cada lado y el total sigue sumando exacto', () => {
      const entradas = desgloseDeEntradas({ ...ENTRADAS_VIEJAS, ajustes: '20000.50', total: '1120000.50' });
      expect(entradas.filas.at(-1)).toEqual({ etiqueta: 'Cuadres con el banco', valor: 20000.5 });
      expect(entradas.cuadra).toBeTrue();
      expect(suma(entradas.filas)).toBe(centavos(1120000.5));

      const salidas = desgloseDeSalidas({ ...SALIDAS_VIEJAS, ajustes: '0.15', total: '350000.15' });
      expect(salidas.filas.at(-1)).toEqual({ etiqueta: 'Cuadres con el banco', valor: 0.15 });
      expect(salidas.cuadra).toBeTrue();
      expect(suma(salidas.filas)).toBe(centavos(350000.15));
    });

    it('si los renglones no suman el total que manda el servidor, lo dice (no lo esconde)', () => {
      // Un total que trae unos ajustes que no vinieron desglosados.
      expect(desgloseDeEntradas({ ...ENTRADAS_VIEJAS, total: '1120000.00' }).cuadra).toBeFalse();
      expect(desgloseDeSalidas({ ...SALIDAS_VIEJAS, total: '350000.01' }).cuadra).toBeFalse();
    });

    it('caja al empezar + entradas − salidas = caja al final, al centavo, con ajustes de los dos lados', () => {
      const inicial = 100000.1;
      const entradas = desgloseDeEntradas({ ...ENTRADAS_VIEJAS, ajustes: '0.2', total: '1100000.20' });
      const salidas = desgloseDeSalidas({ ...SALIDAS_VIEJAS, ajustes: '20000', total: '370000.00' });
      const final = centavos(inicial) + suma(entradas.filas) - suma(salidas.filas);
      expect(final).toBe(centavos(830000.3));
    });

    it('con viáticos: «entregados» sale después del pago a conductores, «devueltos» entra, y todo suma exacto', () => {
      const entradas = desgloseDeEntradas({
        ...ENTRADAS_VIEJAS,
        ajustes: '0.00',
        viaticos_devueltos: '40000.00',
        total: '1140000.00',
      });
      expect(entradas.filas.map((f) => f.etiqueta)).toEqual([
        'Cobros de fletes',
        'Préstamos recibidos',
        'Aportes (plata que no se devuelve)',
        'Viáticos devueltos por conductores',
      ]);
      expect(entradas.cuadra).toBeTrue();
      expect(suma(entradas.filas)).toBe(centavos(1140000));

      const salidas = desgloseDeSalidas({
        ...SALIDAS_VIEJAS,
        ajustes: '0.00',
        viaticos_entregados: '300000.00',
        total: '650000.00',
      });
      expect(salidas.filas.map((f) => f.etiqueta)).toEqual([
        'Gastos del vehículo (los que pagó la caja)',
        'Pago a conductores',
        'Viáticos entregados a conductores',
        'Mantenimientos',
        'Documentos',
        'Pagos de deudas (quesera, administrador, conductores y fiados)',
        'Retiros',
      ]);
      expect(salidas.cuadra).toBeTrue();
      expect(suma(salidas.filas)).toBe(centavos(650000));
      // Caja: 100.000 + 1.140.000 − 650.000 = 590.000 (el ejemplo A: entregó 300.000 y le devolvieron 40.000).
      expect(centavos(100000) + suma(entradas.filas) - suma(salidas.filas)).toBe(centavos(590000));
    });

    it('con viáticos y cuadres a la vez, los cuadres siguen al final y la suma sigue exacta', () => {
      const entradas = desgloseDeEntradas({
        ...ENTRADAS_VIEJAS, viaticos_devueltos: '0.10', ajustes: '0.20', total: '1100000.30',
      });
      expect(entradas.filas.slice(-2).map((f) => f.etiqueta)).toEqual([
        'Viáticos devueltos por conductores', 'Cuadres con el banco',
      ]);
      expect(entradas.cuadra).toBeTrue();
      const salidas = desgloseDeSalidas({
        ...SALIDAS_VIEJAS, viaticos_entregados: '0.10', ajustes: '0.20', total: '350000.30',
      });
      expect(salidas.filas.at(-1)?.etiqueta).toBe('Cuadres con el banco');
      expect(salidas.cuadra).toBeTrue();
    });

    it('viáticos en cero (o un servidor de antes que no los manda): sin renglón, y cuadra como siempre', () => {
      const entradas = desgloseDeEntradas({ ...ENTRADAS_VIEJAS, viaticos_devueltos: '0.00' });
      expect(entradas.filas.map((f) => f.etiqueta)).not.toContain('Viáticos devueltos por conductores');
      expect(entradas.cuadra).toBeTrue();
      const salidas = desgloseDeSalidas({ ...SALIDAS_VIEJAS, viaticos_entregados: 0 });
      expect(salidas.filas.map((f) => f.etiqueta)).not.toContain('Viáticos entregados a conductores');
      expect(salidas.cuadra).toBeTrue();
    });

    it('un total que trae viáticos que no vinieron desglosados NO cuadra (no se esconde)', () => {
      // El servidor sumó 300.000 entregados, pero el renglón no llegó.
      expect(desgloseDeSalidas({ ...SALIDAS_VIEJAS, total: '650000.00' }).cuadra).toBeFalse();
      // Un centavo de diferencia también.
      expect(
        desgloseDeEntradas({ ...ENTRADAS_VIEJAS, viaticos_devueltos: '40000', total: '1140000.01' }).cuadra,
      ).toBeFalse();
    });
  });

  describe('¿quién puso la plata de los gastos?', () => {
    const EGRESOS: EgresosPorPagador = {
      caja: '500000.00', conductor: '30000.00', quesera: '0.00', proveedor: '80000.00', viaticos: '260000.00',
      total: '870000.00',
    };

    it('lleva «Pagado con viáticos» y los renglones suman exacto el total de gastos', () => {
      const d = desgloseDePagadores(EGRESOS);
      expect(d.filas.map((f) => f.etiqueta)).toEqual([
        'La caja de la turbo',
        'Los conductores, de su bolsillo',
        'La quesera',
        'Quedó fiado',
        'Pagado con viáticos',
      ]);
      expect(d.filas.at(-1)?.valor).toBe(260000);
      expect(d.cuadra).toBeTrue();
      expect(d.filas.reduce((t, f) => t + centavos(f.valor), 0)).toBe(centavos(870000));
    });

    it('el pago de los viajes que se les debe a los conductores va en su renglón, y cuadra', () => {
      const d = desgloseDePagadores({
        caja: '500000', conductor: '0', quesera: '0', proveedor: '0', viaticos: '0',
        pago_debido: '1200000', total: '1700000',
      });
      expect(d.filas.map((f) => [f.etiqueta, f.valor])).toEqual([
        ['La caja de la turbo', 500000],
        ['Los conductores, de su bolsillo', 0],
        ['Pago de sus viajes, se les debe', 1200000],
        ['La quesera', 0],
      ]);
      expect(d.cuadra).toBeTrue();
    });

    it('un servidor de antes de lo fiado y de los viáticos: los tres de siempre, y cuadra', () => {
      const d = desgloseDePagadores({ caja: '300000', conductor: '120000', quesera: '0', total: '420000' });
      expect(d.filas.map((f) => f.etiqueta)).toEqual([
        'La caja de la turbo', 'Los conductores, de su bolsillo', 'La quesera',
      ]);
      expect(d.cuadra).toBeTrue();
    });

    it('si los renglones no suman el total, lo dice', () => {
      expect(desgloseDePagadores({ ...EGRESOS, viaticos: '0.00' }).cuadra).toBeFalse();
      expect(desgloseDePagadores({ ...EGRESOS, total: '870000.01' }).cuadra).toBeFalse();
    });
  });

  describe('si cobra y paga todo, y los viáticos sin gastar', () => {
    const conViaticos = (extra: Partial<EstadoCajaTurbo> = {}): EstadoCajaTurbo => ({
      hasta: '2026-12-03',
      vehiculo_id: null,
      caja: '1000000.00',
      deudas: [],
      total_deuda: '300000.00',
      por_cobrar: '200000.00',
      viaticos_en_poder: '140000.00',
      viaticos_por_viaje: [
        { viaje_id: 'v8', viaje_numero: 8, conductor: 'Yojan Pérez', por_devolver: '40000.00' },
        { viaje_id: 'v14', viaje_numero: 14, conductor: '  Pedro ', por_devolver: '100000.00' },
      ],
      posicion_neta: '1040000.00',
      ...extra,
    });

    it('la cuenta escrita nombra los viáticos sin gastar solo si los hay, y da la cifra del servidor', () => {
      const e = conViaticos();
      expect(subtituloPosicion(e)).toBe('Caja + por cobrar + viáticos sin gastar − lo que debe');
      expect(subtituloPosicion(e, '31/12/2026')).toBe(
        'Caja + por cobrar al 31/12/2026 + viáticos sin gastar − lo que debe',
      );
      // 1.000.000 + 200.000 + 140.000 − 300.000 = 1.040.000
      expect(posicionCuadra(e)).toBeTrue();
      expect(viaticosEnPoderDe(e)).toBe(140000);

      const sin = conViaticos({ viaticos_en_poder: '0.00', viaticos_por_viaje: [], posicion_neta: '900000.00' });
      expect(subtituloPosicion(sin)).toBe('Caja + por cobrar − lo que debe');
      expect(posicionCuadra(sin)).toBeTrue();
    });

    it('un servidor de antes de los viáticos (sin el campo): la cuenta de siempre, y cuadra', () => {
      const viejo: EstadoCajaTurbo = {
        hasta: null, vehiculo_id: null, caja: '850000', deudas: [], total_deuda: '340000',
        por_cobrar: '200000', posicion_neta: '710000',
      };
      expect(subtituloPosicion(viejo)).toBe('Caja + por cobrar − lo que debe');
      expect(posicionCuadra(viejo)).toBeTrue();
      expect(viaticosEnPoderDe(viejo)).toBe(0);
      expect(viaticosSinGastarPorViaje(viejo)).toEqual([]);
      expect(viaticosSinGastarCuadra(viejo)).toBeTrue();
      expect(subtituloPosicion(null)).toBe('Caja + por cobrar − lo que debe');
    });

    it('si la cifra del servidor no da la cuenta (ni por un centavo), lo dice', () => {
      expect(posicionCuadra(conViaticos({ posicion_neta: '900000.00' }))).toBeFalse();
      expect(posicionCuadra(conViaticos({ posicion_neta: '1040000.01' }))).toBeFalse();
    });

    it('dice quién tiene la plata y de qué viaje, con su enlace, y la lista suma exacto la cifra', () => {
      const filas = viaticosSinGastarPorViaje(conViaticos());
      expect(filas).toEqual([
        {
          viajeId: 'v8', etiqueta: 'Yojan Pérez · viaje Nº 8', conductor: 'Yojan Pérez', viaje: 'viaje Nº 8',
          valor: 40000, ruta: '/transporte/viajes/v8/viaticos',
        },
        {
          viajeId: 'v14', etiqueta: 'Pedro · viaje Nº 14', conductor: 'Pedro', viaje: 'viaje Nº 14',
          valor: 100000, ruta: '/transporte/viajes/v14/viaticos',
        },
      ]);
      expect(viaticosSinGastarCuadra(conViaticos())).toBeTrue();
      expect(viaticosSinGastarCuadra(conViaticos({ viaticos_en_poder: '140000.01' }))).toBeFalse();
    });

    it('lo que tiene alguien se dice «según lo anotado»; sin conductor no inventa uno', () => {
      const [yojan] = viaticosSinGastarPorViaje(conViaticos());
      expect(textoQuienTieneViaticos(yojan)).toBe('Según lo anotado, los tiene Yojan Pérez (viaje Nº 8)');
      const [sinConductor] = viaticosSinGastarPorViaje(
        conViaticos({
          viaticos_en_poder: '5000',
          viaticos_por_viaje: [{ viaje_id: 'v3', viaje_numero: 3, conductor: null, por_devolver: '5000' }],
        }),
      );
      expect(sinConductor.etiqueta).toBe('Viaje Nº 3');
      expect(textoQuienTieneViaticos(sinConductor)).toBe('Según lo anotado, son del viaje Nº 3');
    });

    it('un viaje en cero en la lista no se pinta', () => {
      const e = conViaticos({
        viaticos_en_poder: '40000',
        viaticos_por_viaje: [
          { viaje_id: 'v8', viaje_numero: 8, conductor: 'Yojan', por_devolver: '40000' },
          { viaje_id: 'v9', viaje_numero: 9, conductor: 'Yojan', por_devolver: '0.00' },
        ],
      });
      expect(viaticosSinGastarPorViaje(e).map((f) => f.viajeId)).toEqual(['v8']);
      expect(viaticosSinGastarCuadra(e)).toBeTrue();
    });
  });

  describe('préstamos de la turbo y pago de los viajes que se le debe al conductor', () => {
    /** Yeffer: la turbo le debe el pago de 2 viajes (1.200.000), le pagó 500.000 y le prestó 800.000. */
    const YEFFER: DeudaTurbo = {
      contraparte: 'conductor',
      nombre: 'Yeffer Garzón',
      prestado: '0',
      gastos_pagados: '0',
      pago_viajes: '1200000',
      pagado: '500000',
      le_presto: '800000',
      devolvio: '0',
      saldo: '-100000',
    };
    const PEDRO: DeudaTurbo = {
      contraparte: 'persona',
      nombre: 'Pedro Pérez',
      prestado: '0',
      gastos_pagados: '0',
      pagado: '0',
      le_presto: '300000',
      devolvio: '120000',
      saldo: '-180000',
    };
    const QUESERA_D: DeudaTurbo = {
      contraparte: 'quesera', nombre: null, prestado: '300000', gastos_pagados: '0', pagado: '0', saldo: '300000',
    };
    const estado = (deudas: DeudaTurbo[], leDeben = '280000'): EstadoCajaTurbo => ({
      hasta: '2026-12-31',
      vehiculo_id: null,
      caja: '1000000',
      deudas,
      total_deuda: '300000',
      total_le_deben: leDeben,
      por_cobrar: '0',
      posicion_neta: '980000',
    });

    it('el saldo del servidor es lo que se le debía menos lo que se le prestó sin devolver', () => {
      // 0 + 0 + 1.200.000 − 500.000 = 700.000 que se le debía; − 800.000 prestados = −100.000.
      expect(seLeDebia(YEFFER)).toBe(700000);
      expect(prestadoSinDevolver(YEFFER)).toBe(800000);
      expect(pagoDeViajesDe(YEFFER)).toBe(1200000);
      expect(centavos(seLeDebia(YEFFER) - prestadoSinDevolver(YEFFER))).toBe(centavos(aNumero(YEFFER.saldo)));
      expect(seLeDebia(PEDRO) - prestadoSinDevolver(PEDRO)).toBe(aNumero(PEDRO.saldo));
      // Un servidor de antes no manda los campos nuevos: valen 0.
      expect(seLeDebia(QUESERA_D)).toBe(300000);
      expect(prestadoSinDevolver(QUESERA_D)).toBe(0);
      expect(pagoDeViajesDe(QUESERA_D)).toBe(0);
    });

    it('lo que le deben a la turbo: solo los saldos negativos, y suman exacto `total_le_deben`', () => {
      const e = estado([QUESERA_D, YEFFER, PEDRO]);
      expect(deudasALaTurbo(e).map((d) => d.nombre)).toEqual(['Yeffer Garzón', 'Pedro Pérez']);
      const suma = deudasALaTurbo(e).reduce((t, d) => t - centavos(aNumero(d.saldo)), 0);
      expect(suma).toBe(centavos(leDebenDe(e)));
      expect(loQueLeDebe(e, 'conductor', 'yeffer  garzón')).toBe(100000);
      expect(loQueLeDebe(e, 'persona', 'Pedro Pérez')).toBe(180000);
      expect(loQueLeDebe(e, 'quesera', null)).toBe(0);
      expect(leDebenDe(null)).toBe(0);
    });

    it('una persona es una deuda por nombre, aparte de un conductor con el mismo nombre', () => {
      expect(contraparteLlevaNombre('persona')).toBeTrue();
      expect(llaveDeDeuda('persona', '  Pedro   Pérez ')).toBe('persona:pedro pérez');
      expect(llaveDeDeuda('persona', 'Pedro')).not.toBe(llaveDeDeuda('conductor', 'Pedro'));
      expect(tipoLlevaContraparte('prestamo_dado')).toBeTrue();
      expect(tipoLlevaContraparte('devolucion')).toBeTrue();
      expect(entraALaCaja('devolucion')).toBeTrue();
      expect(entraALaCaja('prestamo_dado')).toBeFalse();
    });

    it('la devolución: no más de lo que debe, y el mensaje dice lo cierto', () => {
      expect(mensajeDeLaDevolucion('sin-deuda', 0, 'Pedro')).toBe('Pedro no le debe nada a la turbo.');
      expect(mensajeDeLaDevolucion('excede', 180000, 'Pedro')).toMatch(
        /^Pedro solo le debe \$\s?180\.000 a la turbo: no puede devolver más\.$/,
      );
      expect(mensajeDeLaDevolucion(null, 180000, 'Pedro')).toBeNull();
    });

    it('con lo que le deben, la cuenta de «Si cobra y paga todo» lo suma y cuadra', () => {
      // 1.000.000 + 0 + 280.000 − 300.000 = 980.000
      const e = estado([QUESERA_D, YEFFER, PEDRO]);
      expect(subtituloPosicion(e)).toBe('Caja + por cobrar + lo que le deben − lo que debe');
      expect(posicionCuadra(e)).toBeTrue();
      expect(posicionCuadra({ ...e, total_le_deben: '0' })).toBeFalse();
    });
  });
});
