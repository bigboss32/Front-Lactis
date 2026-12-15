import { ChartData, ChartOptions } from 'chart.js';

import {
  ClienteAnalisis,
  DeudaTurbo,
  EgresosPorPagador,
  EntradasCaja,
  EstadoCajaTurbo,
  GranularidadCaja,
  Monto,
  MovimientoTurbo,
  Pagador,
  PagadorLeido,
  PuntoCajaTurbo,
  ResumenTransporte,
  SalidasCaja,
  TipoAjusteCaja,
  TipoMovimientoLeido,
  TipoMovimientoTurbo,
  ViajeAnalisis,
} from '../../core/models';
import { CHART_COLORS } from '../../shared/chart';
import { comoFecha } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { CATEGORIAS_GASTO_VEHICULO, ETIQUETAS_CATEGORIA_GASTO } from './transporte-gastos.service';

/**
 * Las cuentas de la caja y las deudas de la turbo que NO dependen de la pantalla: reglas del
 * pago, datos de las gráficas, indicadores. Son funciones puras para poder probarlas sin armar
 * ningún componente, y para que un diálogo y una página nunca apliquen dos reglas distintas a
 * lo mismo.
 *
 * El servidor calcula las cifras grandes; aquí solo se acomodan para mostrarlas. Nada de aquí
 * inventa plata: lo que no se puede calcular (divisor en cero) se devuelve como `null` y la
 * pantalla lo pinta "—", nunca NaN ni Infinity.
 */

// ------------------------------------------------------------------ números
/** Un monto del servidor (string o number) como número; lo ilegible vale 0. */
export function aNumero(valor: Monto | null | undefined): number {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

/** Plata en centavos enteros: así 0,1 + 0,2 no estorba al comparar un pago con una deuda. */
export function centavos(valor: number): number {
  return Math.round(valor * 100);
}

/** a / b, o null si no se puede (divisor en cero o cifras que no son números). */
export function dividir(dividendo: number, divisor: number): number | null {
  if (!Number.isFinite(dividendo) || !Number.isFinite(divisor) || divisor === 0) return null;
  return dividendo / divisor;
}

/** 12,3 % — o "—" si no hay cifra. */
export function textoPorcentaje(valor: number | null): string {
  if (valor === null || !Number.isFinite(valor)) return '—';
  return `${valor.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;
}

// ------------------------------------------------------------------- quién pagó
export const ETIQUETAS_PAGADOR: Record<Pagador, string> = {
  caja: 'Caja de la turbo',
  conductor: 'El conductor, de su bolsillo',
  quesera: 'La quesera',
  proveedor: 'Fiado: la turbo quedó debiendo',
};

/**
 * Cómo se lee un gasto pagado con los viáticos del conductor (en las filas y en «¿Quién puso la
 * plata?»). No dice «el conductor» ni su nombre: esa plata la puso la caja al entregársela.
 */
export const ROTULO_PAGADO_CON_VIATICOS = 'Pagado con viáticos';

/**
 * Lo que llegue del servidor como pagador; lo desconocido se trata como caja (lo de siempre).
 * 'viaticos' (un gasto pagado con la plata de viáticos que la caja le entregó al conductor) se
 * reconoce para no pintarlo como «Caja de la turbo», pero NO está en `ETIQUETAS_PAGADOR`: nadie lo
 * escoge en un formulario, solo lo pone «Viáticos del viaje».
 */
export function normalizarPagador(valor: string | null | undefined): PagadorLeido {
  return valor === 'conductor' || valor === 'quesera' || valor === 'proveedor' || valor === 'viaticos'
    ? valor
    : 'caja';
}

/**
 * ¿Ese pagador necesita un nombre? El chofer (a quién se le devuelve) y lo fiado (a quién se le
 * quedó debiendo): cada uno es una deuda aparte por su nombre. La caja y la quesera no llevan.
 */
export function pagadorLlevaNombre(pagadoPor: string | null | undefined): boolean {
  const pagador = normalizarPagador(pagadoPor);
  return pagador === 'conductor' || pagador === 'proveedor';
}

/** Qué se manda al servidor: el nombre solo cuenta si pagó el chofer o si quedó fiado. */
export function cuerpoPagador(
  pagadoPor: Pagador,
  nombre: string | null | undefined,
): { pagado_por: Pagador; pagado_por_nombre: string | null } {
  if (!pagadorLlevaNombre(pagadoPor)) return { pagado_por: pagadoPor, pagado_por_nombre: null };
  const limpio = (nombre ?? '').split(/\s+/).filter(Boolean).join(' ');
  return { pagado_por: pagadoPor, pagado_por_nombre: limpio || null };
}

/**
 * Quién puso la plata, en las filas de las tablas: null cuando pagó la caja (lo normal, no hace
 * falta decirlo). Para el conductor incluye su nombre («Conductor: Yojan»): es a quien hay que
 * devolverle. Lo fiado dice a quién se le quedó debiendo («Quedó fiado: Bomba Texaco»).
 */
export function etiquetaPagador(
  pagadoPor: string | null | undefined,
  nombre: string | null | undefined,
): string | null {
  const pagador = normalizarPagador(pagadoPor);
  if (pagador === 'caja') return null;
  if (pagador === 'quesera') return 'La quesera';
  if (pagador === 'viaticos') return ROTULO_PAGADO_CON_VIATICOS;
  if (pagador === 'proveedor') return nombre ? `Quedó fiado: ${nombre}` : 'Quedó fiado';
  return nombre ? `Conductor: ${nombre}` : 'El conductor';
}

/**
 * Lo que dice el chip al pasar el mouse. Lo fiado NO lo «puso» nadie: no salió plata de ningún
 * lado, quedó como deuda. No se afirma que se siga debiendo: pudo pagarse después desde «Caja y
 * deudas», y el gasto no lo sabe.
 */
export function explicacionPagador(
  pagadoPor: string | null | undefined,
  nombre: string | null | undefined,
): string | null {
  const etiqueta = etiquetaPagador(pagadoPor, nombre);
  if (etiqueta === null) return null;
  if (normalizarPagador(pagadoPor) === 'viaticos') {
    // No lo «puso» el conductor: es plata de la turbo que ya había salido de la caja al entregársela.
    return 'Se pagó con los viáticos que la caja le entregó al conductor: se ve en «Viáticos del viaje».';
  }
  if (normalizarPagador(pagadoPor) === 'proveedor') {
    const quien = nombre?.trim() ? ` a ${nombre.trim()}` : '';
    return `Quedó debiendo${quien} (fiado): no salió de la caja. Lo que ya se le pagó se ve en «Caja y deudas».`;
  }
  if (normalizarPagador(pagadoPor) === 'conductor') {
    // «Esta plata la puso: Conductor: Yojan» tenía dos «:» seguidos; se dice de corrido.
    const quien = nombre?.trim() ? ` ${nombre.trim()}` : '';
    return `Esta plata la puso el conductor${quien}, de su bolsillo`;
  }
  return `Esta plata la puso: ${etiqueta}`;
}

/**
 * El chofer a quien más hay que reintegrarle de los gastos de un viaje: el nombre que más plata
 * puso de su bolsillo (los nombres se juntan sin importar mayúsculas ni espacios de sobra).
 * Null si el chofer no puso nada.
 */
export function choferQuePusoMas(
  gastos: { valor: Monto; pagado_por?: string | null; pagado_por_nombre?: string | null }[],
): { nombre: string; total: number } | null {
  const porChofer = new Map<string, { nombre: string; centavos: number }>();
  for (const gasto of gastos) {
    if (normalizarPagador(gasto.pagado_por) !== 'conductor') continue;
    const nombre = (gasto.pagado_por_nombre ?? '').split(/\s+/).filter(Boolean).join(' ');
    if (!nombre) continue;
    const clave = claveDeNombre(nombre);
    const fila = porChofer.get(clave) ?? { nombre, centavos: 0 };
    fila.centavos += centavos(aNumero(gasto.valor));
    porChofer.set(clave, fila);
  }
  let mejor: { nombre: string; centavos: number } | null = null;
  for (const fila of porChofer.values()) {
    if (mejor === null || fila.centavos > mejor.centavos) mejor = fila;
  }
  return mejor ? { nombre: mejor.nombre, total: mejor.centavos / 100 } : null;
}

/**
 * ¿Alguna fila la pagó alguien que no es la caja? Las tablas de gastos, mantenimientos y
 * documentos solo muestran la columna «Pagó» cuando hay algo que decir.
 */
export function hayPagoAjeno(filas: { pagado_por?: string | null }[]): boolean {
  return filas.some((fila) => normalizarPagador(fila.pagado_por) !== 'caja');
}

// ------------------------------------------------------------------- movimientos
/** «Qué fue» de cada movimiento en la lista (y el título del diálogo de registrar). */
export const ETIQUETAS_MOVIMIENTO: Record<TipoMovimientoLeido, string> = {
  prestamo: 'Préstamo',
  pago: 'Pago de deuda',
  aporte: 'Aporte',
  retiro: 'Retiro',
  prestamo_dado: 'Préstamo de la turbo',
  devolucion: 'Devolución de préstamo',
  ajuste_entra: 'Cuadre con el banco (sobraba)',
  ajuste_sale: 'Cuadre con el banco (faltaba)',
};

/** Las frases con las que el dueño elige qué hizo (en vez de "préstamo / pago / aporte / retiro"). */
export const FRASES_MOVIMIENTO: { tipo: TipoMovimientoTurbo; frase: string; ayuda: string }[] = [
  {
    tipo: 'prestamo',
    frase: 'Le presté plata a la turbo',
    ayuda: 'Entra a la caja de la turbo y ella queda debiéndola.',
  },
  {
    tipo: 'pago',
    frase: 'La turbo paga lo que debe',
    ayuda: 'Sale de la caja de la turbo y baja lo que debe.',
  },
  {
    tipo: 'aporte',
    frase: 'Puse plata que no se devuelve',
    ayuda: 'Entra a la caja de la turbo y no queda como deuda.',
  },
  {
    tipo: 'retiro',
    frase: 'Saqué plata de la caja',
    ayuda: 'Sale de la caja de la turbo; no es el pago de una deuda.',
  },
  {
    tipo: 'prestamo_dado',
    frase: 'La turbo le prestó plata a alguien',
    ayuda:
      'Sale de la caja de la turbo y esa persona le queda debiendo. Al chofer se le descuenta de lo que ' +
      'la turbo le debe a él.',
  },
  {
    tipo: 'devolucion',
    frase: 'Le devolvieron plata que la turbo prestó',
    ayuda: 'Entra a la caja de la turbo y baja lo que esa persona le debe.',
  },
];

/** Los tipos que mueven plata entre la turbo y alguien: quien le presta o le cobra, o a quien ella le presta. */
export function tipoLlevaContraparte(tipo: TipoMovimientoTurbo): boolean {
  return tipo === 'prestamo' || tipo === 'pago' || tipo === 'prestamo_dado' || tipo === 'devolucion';
}

/** ¿Entra plata a la caja de la turbo (true) o sale de ella (false)? */
export function entraALaCaja(tipo: string): boolean {
  return (
    tipo === 'prestamo' || tipo === 'aporte' || tipo === 'ajuste_entra' || tipo === 'devolucion'
  );
}

/** ¿Es un ajuste para cuadrar con el banco? (No es plata de nadie: solo mueve la caja.) */
export function esAjusteDeCaja(tipo: string): tipo is TipoAjusteCaja {
  return tipo === 'ajuste_entra' || tipo === 'ajuste_sale';
}

/**
 * ¿Esa contraparte es una deuda por nombre? El chofer y el proveedor que fió sí (cada nombre es una
 * cuenta aparte); la quesera y el administrador son una sola cuenta cada uno, sin nombre.
 */
export function contraparteLlevaNombre(contraparte: string | null | undefined): boolean {
  return contraparte === 'conductor' || contraparte === 'proveedor' || contraparte === 'persona';
}

/**
 * "La quesera", "El administrador", el nombre del chofer o «Bomba Texaco (fiado)». Un ajuste para
 * cuadrar con el banco no es de nadie (contraparte 'ninguna'): «—».
 */
export function nombreDeLaContraparte(contraparte: string, nombre: string | null): string {
  if (contraparte === 'ninguna') return '—';
  if (contraparte === 'admin') return 'El administrador';
  // Sin el viaje (ver `nombreDeLaDeuda`, que sí lo dice): al menos que no se lea «La quesera».
  if (contraparte === 'viaticos') return nombre?.trim() ? `${nombre.trim()} · viáticos` : 'Viáticos de un viaje';
  if (contraparte === 'proveedor') return `${nombre?.trim() || 'Proveedor sin nombre'} (fiado)`;
  if (contraparte === 'persona') return nombre?.trim() || 'Persona sin nombre';
  return contraparte === 'conductor' ? (nombre?.trim() || 'Conductor sin nombre') : 'La quesera';
}

// ------------------------------------------------------------------------ deudas
/**
 * ¿Es la deuda de los viáticos de UN viaje (lo que el conductor puso de su bolsillo)? Esa no se paga
 * con un pago suelto (el servidor lo rechaza): se le paga con una entrega en «Viáticos del viaje».
 */
export function esDeudaDeViaticos(deuda: Pick<DeudaTurbo, 'contraparte'>): boolean {
  return deuda.contraparte === 'viaticos';
}

/** La ruta de «Viáticos del viaje» de ese viaje. */
export function rutaDeViaticos(viajeId: string): string {
  return `/transporte/viajes/${viajeId}/viaticos`;
}

/** «Nº 8», o «» si el servidor no manda el número. */
function numeroDeViaje(numero: number | null | undefined): string {
  return numero === null || numero === undefined ? '' : ` Nº ${numero}`;
}

/**
 * Cómo se llama una fila de «Lo que debe la turbo». La de viáticos dice de quién y de qué viaje
 * («Yojan · viáticos del viaje Nº 8»): un conductor puede tener una por viaje, y la de sus otros
 * gastos de bolsillo va aparte, con su nombre solo.
 */
export function nombreDeLaDeuda(deuda: DeudaTurbo): string {
  if (!esDeudaDeViaticos(deuda)) return nombreDeLaContraparte(deuda.contraparte, deuda.nombre);
  const viaje = `viáticos del viaje${numeroDeViaje(deuda.viaje_numero)}`;
  const nombre = deuda.nombre?.trim();
  return nombre ? `${nombre} · ${viaje}` : `Conductor · ${viaje}`;
}

/**
 * "Yojan" y "yojan  " son el mismo chofer (así los junta el servidor). También lo son
 * "Pérez" con la é de una sola pieza y con la "e" más el acento suelto: se ven iguales y
 * no son iguales para el computador (pasa con nombres pegados desde otro programa), por
 * eso se normaliza a NFC antes de comparar, igual que el servidor.
 */
export function claveDeNombre(nombre: string | null | undefined): string {
  return (nombre ?? '').normalize('NFC').split(/\s+/).filter(Boolean).join(' ').toLowerCase();
}

function esLaMisma(deuda: DeudaTurbo, contraparte: string, nombre: string | null): boolean {
  if (contraparteLlevaNombre(contraparte)) {
    // El chofer y el proveedor, por su nombre (un proveedor nunca es un chofer, aunque se llamen igual)
    return deuda.contraparte === contraparte && claveDeNombre(deuda.nombre) === claveDeNombre(nombre);
  }
  // La quesera y el administrador son una sola cuenta cada uno, sin nombre
  return deuda.contraparte === contraparte;
}

/**
 * Identifica una deuda para elegirla en una lista: 'quesera', 'admin', 'conductor:yojan perez' o
 * 'proveedor:bomba texaco'. El chofer y el proveedor se juntan por su nombre sin importar
 * mayúsculas ni espacios de sobra, como en el servidor.
 */
export function llaveDeDeuda(
  contraparte: string,
  nombre: string | null,
  viajeId?: string | null,
): string {
  if (contraparte === 'conductor') return `conductor:${claveDeNombre(nombre)}`;
  if (contraparte === 'proveedor') return `proveedor:${claveDeNombre(nombre)}`;
  if (contraparte === 'persona') return `persona:${claveDeNombre(nombre)}`;
  // Una por viaje: el mismo conductor puede tener la de varios viajes.
  if (contraparte === 'viaticos') return `viaticos:${viajeId ?? ''}`;
  return contraparte === 'admin' ? 'admin' : 'quesera';
}

/** Lo que la turbo debe a esa contraparte según el estado (0 si nunca le ha debido). */
export function deudaCon(
  estado: EstadoCajaTurbo | null | undefined,
  contraparte: string,
  nombre: string | null,
): number {
  const fila = estado?.deudas.find((d) => esLaMisma(d, contraparte, nombre));
  return fila ? aNumero(fila.saldo) : 0;
}

/**
 * Las contrapartes a las que la turbo SÍ les debe hoy (saldo mayor que cero) y que se pueden pagar
 * con un pago suelto («Pagar deuda»). La de los viáticos de un viaje no está: se paga con una entrega
 * en «Viáticos del viaje» (ver `deudasDeViaticosPendientes`).
 */
export function deudasPendientes(estado: EstadoCajaTurbo | null | undefined): DeudaTurbo[] {
  return (estado?.deudas ?? []).filter((d) => !esDeudaDeViaticos(d) && centavos(aNumero(d.saldo)) > 0);
}

/**
 * Las contrapartes que le DEBEN a la turbo (saldo menor que cero): a quien ella le prestó y no le ha
 * devuelto ni se le ha descontado, o a quien se le pagó de más. Lo que cada una debe es −saldo.
 */
export function deudasALaTurbo(estado: EstadoCajaTurbo | null | undefined): DeudaTurbo[] {
  return (estado?.deudas ?? []).filter((d) => !esDeudaDeViaticos(d) && centavos(aNumero(d.saldo)) < 0);
}

/** Lo que esa contraparte le debe a la turbo (−saldo si es negativo; 0 si no le debe nada). */
export function loQueLeDebe(estado: EstadoCajaTurbo | null | undefined, contraparte: string, nombre: string | null): number {
  const saldo = deudaCon(estado, contraparte, nombre);
  return centavos(saldo) < 0 ? -saldo : 0;
}

/**
 * Lo que la turbo le debía a esa contraparte SIN contar lo que ella le prestó ni lo que le devolvió:
 * prestado + gastos + pago de sus viajes − pagado (como `se_le_debia` del servidor). En «Lo que le
 * deben a la turbo» es lo que se le descontó del préstamo.
 */
export function seLeDebia(deuda: DeudaTurbo): number {
  return (
    (centavos(aNumero(deuda.prestado)) +
      centavos(aNumero(deuda.gastos_pagados)) +
      centavos(aNumero(deuda.pago_viajes ?? 0)) -
      centavos(aNumero(deuda.pagado))) /
    100
  );
}

/** Lo que la turbo le prestó y aún no le ha devuelto (le_presto − devolvio). */
export function prestadoSinDevolver(deuda: DeudaTurbo): number {
  return (centavos(aNumero(deuda.le_presto ?? 0)) - centavos(aNumero(deuda.devolvio ?? 0))) / 100;
}

/** Lo que la turbo le debe al conductor por el pago de sus viajes (0 si no hay). */
export function pagoDeViajesDe(deuda: DeudaTurbo): number {
  return aNumero(deuda.pago_viajes ?? 0);
}

/** Lo que el conductor de cada viaje puso de su bolsillo en los viáticos y todavía se le debe. */
export function deudasDeViaticosPendientes(estado: EstadoCajaTurbo | null | undefined): DeudaTurbo[] {
  return (estado?.deudas ?? []).filter((d) => esDeudaDeViaticos(d) && centavos(aNumero(d.saldo)) > 0);
}

export interface ResumenDeDeudas {
  /** Saldo con la quesera (negativo = la turbo le pagó de más). */
  quesera: number;
  /** Saldo con el administrador (negativo = la turbo le pagó de más). */
  administrador: number;
  /** Suma de los saldos con todos los choferes. */
  choferes: number;
  /** Suma de los saldos con los proveedores que le fiaron (la bomba, el taller…). */
  proveedores: number;
  /** Lo que los conductores pusieron de su bolsillo en los viáticos de sus viajes (nunca negativo). */
  viaticos: number;
  /**
   * quesera + administrador + choferes + proveedores + viáticos: es lo mismo que `total_deuda` del
   * servidor.
   */
  total: number;
}

/**
 * Cuánto de lo que debe la turbo es a la quesera, al administrador, a choferes, a proveedores
 * por lo fiado y a los conductores por los viáticos (suma exacta, en centavos).
 */
export function resumenDeDeudas(deudas: DeudaTurbo[]): ResumenDeDeudas {
  let quesera = 0;
  let administrador = 0;
  let choferes = 0;
  let proveedores = 0;
  let viaticos = 0;
  for (const deuda of deudas) {
    const cts = centavos(aNumero(deuda.saldo));
    if (deuda.contraparte === 'conductor') choferes += cts;
    else if (deuda.contraparte === 'proveedor') proveedores += cts;
    else if (deuda.contraparte === 'admin') administrador += cts;
    else if (esDeudaDeViaticos(deuda)) viaticos += cts;
    else quesera += cts;
  }
  return {
    quesera: quesera / 100,
    administrador: administrador / 100,
    choferes: choferes / 100,
    proveedores: proveedores / 100,
    viaticos: viaticos / 100,
    total: (quesera + administrador + choferes + proveedores + viaticos) / 100,
  };
}

/** Suma exacta (en centavos) de una columna de montos. */
export function sumarMontos(valores: Monto[]): number {
  return valores.reduce<number>((suma, valor) => suma + centavos(aNumero(valor)), 0) / 100;
}

/**
 * Cómo se rotula el saldo de una deuda. Un saldo negativo NO se esconde ni se pinta en cero:
 * quiere decir que la turbo le pagó de más a esa persona y le quedó a favor.
 */
export function rotuloDelSaldo(saldo: Monto): { texto: string; aFavor: boolean; alDia: boolean } {
  const cts = centavos(aNumero(saldo));
  if (cts < 0) return { texto: 'Le debe a la turbo', aFavor: true, alDia: false };
  if (cts === 0) return { texto: 'Al día', aFavor: false, alDia: true };
  return { texto: 'Debe', aFavor: false, alDia: false };
}

export type ProblemaDelPago = 'sin-deuda' | 'sin-valor' | 'excede';

/**
 * LA regla del pago de una deuda, en un solo sitio: el diálogo la usa para el botón y el aviso,
 * y es la misma que aplica el servidor ("no se le puede pagar a alguien más de lo que se le
 * debe"). Devuelve null si el pago es válido.
 */
export function problemaDelPago(
  valor: number | null | undefined,
  deuda: number,
): ProblemaDelPago | null {
  if (centavos(deuda) <= 0) return 'sin-deuda';
  if (valor === null || valor === undefined || !Number.isFinite(valor) || centavos(valor) <= 0) {
    return 'sin-valor';
  }
  return centavos(valor) > centavos(deuda) ? 'excede' : null;
}

export function pagoValido(valor: number | null | undefined, deuda: number): boolean {
  return problemaDelPago(valor, deuda) === null;
}

/**
 * El aviso de un problema del pago, en palabras; null para el que no merece aviso (vacío).
 * A un proveedor (lo fiado) no se le sugiere aporte ni retiro: lo que se le pague de más
 * es un gasto nuevo, no plata de la quesera.
 */
export function mensajeDelProblema(
  problema: ProblemaDelPago | null,
  deuda: number,
  quien: string,
  esProveedor = false,
): string | null {
  if (problema === 'sin-deuda') return `La turbo no le debe nada a ${quien}.`;
  if (problema === 'excede') {
    return (
      `La turbo solo le debe ${pesosExactos(deuda)} a ${quien}: no se puede pagar más. ` +
      (esProveedor
        ? 'Si es un gasto nuevo, anótelo como gasto del vehículo.'
        : 'Si es otra cosa, regístrela como aporte o retiro.')
    );
  }
  return null;
}

/**
 * El aviso de una devolución que no se puede: `debe` es lo que esa persona le debe a la turbo (la
 * misma regla del servidor: no se devuelve más de lo que se debe). Null si no hay problema o si solo
 * falta el valor.
 */
export function mensajeDeLaDevolucion(
  problema: ProblemaDelPago | null,
  debe: number,
  quien: string,
): string | null {
  if (problema === 'sin-deuda') return `${quien} no le debe nada a la turbo.`;
  if (problema === 'excede') {
    return `${quien} solo le debe ${pesosExactos(debe)} a la turbo: no puede devolver más.`;
  }
  return null;
}

// ------------------------------------------------------- cuadrar con el banco
/**
 * La cifra más grande que cabe en una columna de plata del servidor: 14 dígitos con 2 decimales
 * (Numeric(14, 2)). Es el tope del saldo del banco y del valor de UN ajuste; por encima, el
 * servidor rechaza el cuadre.
 */
export const MAX_VALOR_CAJA = 999_999_999_999.99;

export interface CuadreCalculado {
  /** Lo que hay en el banco menos lo que dice Lactis, en pesos, con signo y exacto al centavo. */
  diferencia: number;
  /** Qué ajuste se anotará: entra (sobraba en el banco), sale (faltaba) o null si ya cuadra. */
  tipo: TipoAjusteCaja | null;
  /** El valor del ajuste: la diferencia sin signo. */
  valor: number;
  /** Cómo queda la caja después del ajuste: lo que hay en el banco. */
  cajaDespues: number;
}

/** Centavos enteros → pesos, sin el «−0» que la resta de dos cifras iguales puede dejar. */
function pesosDeCentavos(cts: number): number {
  return cts === 0 ? 0 : cts / 100;
}

/**
 * LA cuenta del cuadre, en centavos enteros (como el servidor, que trabaja con Decimal):
 * diferencia = saldo del banco − caja de Lactis. Positiva = sobra en el banco (el ajuste mete esa
 * plata a la caja); negativa = falta en el banco (el ajuste la saca); cero = ya cuadra.
 */
export function calcularCuadre(cajaLactis: number, saldoBanco: number): CuadreCalculado {
  const banco = centavos(saldoBanco);
  const diferencia = banco - centavos(cajaLactis);
  return {
    diferencia: pesosDeCentavos(diferencia),
    tipo: diferencia > 0 ? 'ajuste_entra' : diferencia < 0 ? 'ajuste_sale' : null,
    valor: pesosDeCentavos(Math.abs(diferencia)),
    cajaDespues: pesosDeCentavos(banco),
  };
}

/**
 * ¿La diferencia no cabe en un solo ajuste? (Solo pasa con una caja en rojo de billones.) Es la
 * misma pregunta que se hace el servidor antes de anotarlo.
 */
export function ajusteDemasiadoGrande(cuadre: CuadreCalculado): boolean {
  return centavos(cuadre.valor) > centavos(MAX_VALOR_CAJA);
}

/** La diferencia del cuadre dicha en palabras, con lo que se va a anotar. */
export function textoDelCuadre(cuadre: CuadreCalculado): string {
  const valor = pesosExactos(cuadre.valor);
  if (cuadre.tipo === 'ajuste_sale') {
    return `En el banco hay ${valor} menos de lo que dice Lactis: se sacarán ${valor} de la caja para que quede igual al banco.`;
  }
  if (cuadre.tipo === 'ajuste_entra') {
    return `En el banco hay ${valor} más de lo que dice Lactis: se sumarán ${valor} a la caja para que quede igual al banco.`;
  }
  return 'Ya cuadra: no hay nada que anotar.';
}

/**
 * Lo que dice la confirmación al borrar un ajuste. Borrarlo quita su efecto: la caja vuelve a ser
 * la que sería sin él (desde su fecha), y nada más cambia.
 */
export function mensajeAlEliminarAjuste(
  movimiento: Pick<MovimientoTurbo, 'tipo' | 'valor' | 'fecha'>,
): string {
  const valor = pesosExactos(movimiento.valor);
  const entra = movimiento.tipo === 'ajuste_entra';
  return (
    `Se borrará el cuadre con el banco de ${valor} del ${comoFecha(movimiento.fecha)} ` +
    `(${entra ? 'sobraba' : 'faltaba'} en el banco). La caja vuelve a quedar como antes del cuadre: ` +
    `${valor} ${entra ? 'menos' : 'más'} desde esa fecha. No cambia lo que debe la turbo ni la utilidad de los viajes.`
  );
}

// ------------------------------------------------------ cómo se movió la caja
export interface FilaDelFlujo {
  etiqueta: string;
  valor: number;
}

export interface DesgloseDelFlujo {
  /** Los renglones que se muestran, en orden. */
  filas: FilaDelFlujo[];
  /** El total que manda el servidor. */
  total: number;
  /** ¿Los renglones suman exacto (al centavo) el total? */
  cuadra: boolean;
}

/** Los ajustes del período, en pesos; 0 si el servidor es de antes del cuadre y no los manda. */
export function ajustesDe(lado: { ajustes?: Monto } | null | undefined): number {
  return aNumero(lado?.ajustes ?? 0);
}

const ROTULO_AJUSTES = 'Cuadres con el banco';
export const ROTULO_VIATICOS_DEVUELTOS = 'Viáticos devueltos por conductores';
export const ROTULO_VIATICOS_ENTREGADOS = 'Viáticos entregados a conductores';
export const ROTULO_PRESTAMOS_DEVUELTOS = 'Le devolvieron préstamos';
export const ROTULO_PRESTAMOS_DADOS = 'Préstamos que hizo la turbo';

/** Un renglón que solo se agrega si no es cero (los ajustes y los viáticos: casi siempre lo son). */
interface FilaOpcional extends FilaDelFlujo {
  opcional?: boolean;
}

/**
 * Arma un lado del flujo: los renglones fijos siempre, y los opcionales (ajustes con el banco,
 * viáticos) solo si no son cero. Se escondan o no, los renglones suman exacto el total: un renglón
 * escondido vale 0.
 */
function desglose(renglones: FilaOpcional[], total: Monto): DesgloseDelFlujo {
  const filas: FilaDelFlujo[] = renglones
    .filter((fila) => !fila.opcional || centavos(fila.valor) !== 0)
    .map(({ etiqueta, valor }) => ({ etiqueta, valor }));
  const suma = filas.reduce((acumulado, fila) => acumulado + centavos(fila.valor), 0);
  const totalNumero = aNumero(total);
  return { filas, total: totalNumero, cuadra: suma === centavos(totalNumero) };
}

/** Lo que los conductores devolvieron de los viáticos en el período; 0 si el servidor no lo manda. */
export function viaticosDevueltosDe(entradas: EntradasCaja | null | undefined): number {
  return aNumero(entradas?.viaticos_devueltos ?? 0);
}

/** Lo que se les entregó a los conductores para viáticos en el período; 0 si el servidor no lo manda. */
export function viaticosEntregadosDe(salidas: SalidasCaja | null | undefined): number {
  return aNumero(salidas?.viaticos_entregados ?? 0);
}

/**
 * Las entradas de la caja del período, renglón por renglón (como las manda el servidor):
 * total = cobros + préstamos + aportes + viáticos devueltos + ajustes.
 */
export function desgloseDeEntradas(entradas: EntradasCaja): DesgloseDelFlujo {
  return desglose(
    [
      { etiqueta: 'Cobros de fletes', valor: aNumero(entradas.cobros_fletes) },
      { etiqueta: 'Préstamos recibidos', valor: aNumero(entradas.prestamos) },
      { etiqueta: 'Aportes (plata que no se devuelve)', valor: aNumero(entradas.aportes) },
      { etiqueta: ROTULO_VIATICOS_DEVUELTOS, valor: viaticosDevueltosDe(entradas), opcional: true },
      {
        etiqueta: ROTULO_PRESTAMOS_DEVUELTOS,
        valor: aNumero(entradas.prestamos_devueltos ?? 0),
        opcional: true,
      },
      { etiqueta: ROTULO_AJUSTES, valor: ajustesDe(entradas), opcional: true },
    ],
    entradas.total,
  );
}

/**
 * Las salidas de la caja del período, renglón por renglón (como las manda el servidor). Los
 * viáticos salen el día que se le entregan al conductor; lo que él gaste con ellos ya no vuelve a
 * salir (no está en «Gastos del vehículo»).
 */
export function desgloseDeSalidas(salidas: SalidasCaja): DesgloseDelFlujo {
  return desglose(
    [
      { etiqueta: 'Gastos del vehículo (los que pagó la caja)', valor: aNumero(salidas.gastos) },
      { etiqueta: 'Pago a conductores', valor: aNumero(salidas.pago_conductores) },
      { etiqueta: ROTULO_VIATICOS_ENTREGADOS, valor: viaticosEntregadosDe(salidas), opcional: true },
      { etiqueta: 'Mantenimientos', valor: aNumero(salidas.mantenimientos) },
      { etiqueta: 'Documentos', valor: aNumero(salidas.documentos) },
      {
        etiqueta: 'Pagos de deudas (quesera, administrador, conductores y fiados)',
        valor: aNumero(salidas.pagos_deudas),
      },
      { etiqueta: 'Retiros', valor: aNumero(salidas.retiros) },
      { etiqueta: ROTULO_PRESTAMOS_DADOS, valor: aNumero(salidas.prestamos_dados ?? 0), opcional: true },
      { etiqueta: ROTULO_AJUSTES, valor: ajustesDe(salidas), opcional: true },
    ],
    salidas.total,
  );
}

// ------------------------------------------------- quién puso la plata de los gastos
export const ROTULO_PAGADOR_CAJA = 'La caja de la turbo';

/**
 * «¿Quién puso la plata de los gastos?», renglón por renglón, con su cuadre contra el total del
 * servidor: total = caja + conductores + quesera + fiado + pagado con viáticos. Lo fiado y lo pagado
 * con viáticos solo van si no son cero (un servidor de antes no los manda: valen 0). Los demás van
 * siempre: la pantalla esconde los que están en $0, y esconder un cero no cambia la suma.
 */
export function desgloseDePagadores(egresos: EgresosPorPagador): DesgloseDelFlujo {
  return desglose(
    [
      { etiqueta: ROTULO_PAGADOR_CAJA, valor: aNumero(egresos.caja) },
      { etiqueta: 'Los conductores, de su bolsillo', valor: aNumero(egresos.conductor) },
      // Su pago, cuando el vehículo se lo queda debiendo: no lo pusieron ellos ni salió de la caja
      { etiqueta: 'Pago de sus viajes, se les debe', valor: aNumero(egresos.pago_debido ?? 0), opcional: true },
      { etiqueta: 'La quesera', valor: aNumero(egresos.quesera) },
      { etiqueta: 'Quedó fiado', valor: aNumero(egresos.proveedor ?? 0), opcional: true },
      { etiqueta: ROTULO_PAGADO_CON_VIATICOS, valor: aNumero(egresos.viaticos ?? 0), opcional: true },
    ],
    egresos.total,
  );
}

// ------------------------------------------- si cobra y paga todo, y los viáticos sin gastar
/** Los viáticos que los conductores tienen sin gastar al corte; 0 si el servidor no lo manda. */
export function viaticosEnPoderDe(estado: EstadoCajaTurbo | null | undefined): number {
  return aNumero(estado?.viaticos_en_poder ?? 0);
}

/** Un viaje cuyo conductor tiene viáticos sin gastar, listo para pintar. */
export interface ViaticosSinGastar {
  viajeId: string;
  /** «Yojan Pérez · viaje Nº 8» (o «Viaje Nº 8» si el viaje no tiene conductor anotado). */
  etiqueta: string;
  /** Solo el conductor (null si el viaje no tiene). */
  conductor: string | null;
  /** «viaje Nº 8» (en minúscula: va dentro de una frase). */
  viaje: string;
  valor: number;
  /** /transporte/viajes/:id/viaticos */
  ruta: string;
}

/**
 * Quién tiene viáticos sin gastar y de qué viaje, en el orden del servidor (por número de viaje).
 * Solo los mayores que cero.
 */
export function viaticosSinGastarPorViaje(estado: EstadoCajaTurbo | null | undefined): ViaticosSinGastar[] {
  return (estado?.viaticos_por_viaje ?? [])
    .filter((fila) => centavos(aNumero(fila.por_devolver)) > 0)
    .map((fila) => {
      const conductor = fila.conductor?.trim() || null;
      const viaje = `viaje${numeroDeViaje(fila.viaje_numero)}`;
      return {
        viajeId: fila.viaje_id,
        etiqueta: conductor ? `${conductor} · ${viaje}` : viaje.charAt(0).toUpperCase() + viaje.slice(1),
        conductor,
        viaje,
        valor: aNumero(fila.por_devolver),
        ruta: rutaDeViaticos(fila.viaje_id),
      };
    });
}

/**
 * Quién tiene los viáticos sin gastar de un viaje, como lo anotado y no como un hecho (pudo
 * gastarlos y no haberlo anotado todavía): «Según lo anotado, los tiene Yojan Pérez (viaje Nº 8)».
 */
export function textoQuienTieneViaticos(fila: ViaticosSinGastar): string {
  return fila.conductor
    ? `Según lo anotado, los tiene ${fila.conductor} (${fila.viaje})`
    : `Según lo anotado, son del ${fila.viaje}`;
}

/** ¿La lista por viaje suma exacto (al centavo) los viáticos sin gastar del servidor? */
export function viaticosSinGastarCuadra(estado: EstadoCajaTurbo | null | undefined): boolean {
  const suma = viaticosSinGastarPorViaje(estado).reduce((total, fila) => total + centavos(fila.valor), 0);
  return suma === centavos(viaticosEnPoderDe(estado));
}

/**
 * La cuenta escrita debajo de «Si cobra y paga todo, quedaría». Los viáticos sin gastar solo se
 * nombran si no son cero: salieron de la caja pero siguen siendo de la turbo, y el servidor los suma.
 * `porCobrarAl` (dd/MM/aaaa) dice a qué fecha es lo por cobrar cuando en la pantalla hay dos cifras de
 * cartera (la del corte y la de hoy).
 */
export function subtituloPosicion(
  estado: EstadoCajaTurbo | null | undefined,
  porCobrarAl: string | null = null,
): string {
  const porCobrar = porCobrarAl ? `por cobrar al ${porCobrarAl}` : 'por cobrar';
  const viaticos = centavos(viaticosEnPoderDe(estado)) !== 0 ? ' + viáticos sin gastar' : '';
  const leDeben = centavos(leDebenDe(estado)) !== 0 ? ' + lo que le deben' : '';
  return `Caja + ${porCobrar}${viaticos}${leDeben} − lo que debe`;
}

/** Lo que le deben a la turbo al corte; 0 si el servidor no lo manda. */
export function leDebenDe(estado: EstadoCajaTurbo | null | undefined): number {
  return aNumero(estado?.total_le_deben ?? 0);
}

/**
 * ¿La cuenta escrita da la cifra del servidor? caja + por cobrar + viáticos sin gastar − lo que debe
 * = si cobra y paga todo, al centavo. (Un servidor de antes de los viáticos no los manda: valen 0 y
 * la cuenta es la de siempre.)
 */
export function posicionCuadra(estado: EstadoCajaTurbo): boolean {
  const suma =
    centavos(aNumero(estado.caja)) +
    centavos(aNumero(estado.por_cobrar)) +
    centavos(viaticosEnPoderDe(estado)) +
    centavos(leDebenDe(estado)) -
    centavos(aNumero(estado.total_deuda));
  return suma === centavos(aNumero(estado.posicion_neta));
}

// ---------------------------------------------------------------- gráficas
/** 'YYYY-MM-DD' del primer día del tramo → 'dd/MM' (día y semana) o 'MM/yyyy' (mes). */
export function etiquetaDeTramo(periodo: string, granularidad: GranularidadCaja): string {
  const [anio, mes, dia] = periodo.split('-');
  return granularidad === 'mes' ? `${mes}/${anio}` : `${dia}/${mes}`;
}

/** Etiquetas de los rubros de egreso que manda el servidor (categorías + tres propios). */
export const ETIQUETAS_RUBRO: Record<string, string> = {
  ...ETIQUETAS_CATEGORIA_GASTO,
  // La gráfica es de un período (cada barra junta los viajes de un tramo): «Pago a conductores».
  pago_conductor: 'Pago a conductores',
  mantenimiento: 'Mantenimientos',
  documento: 'Documentos',
};

const ORDEN_RUBROS: string[] = [
  ...CATEGORIAS_GASTO_VEHICULO,
  'pago_conductor',
  'mantenimiento',
  'documento',
];

/** Caja de la turbo y lo que debe, al cierre de cada tramo (dos líneas). */
export function datosCajaYDeuda(
  serie: PuntoCajaTurbo[],
  granularidad: GranularidadCaja,
): ChartData<'line'> {
  return {
    labels: serie.map((p) => etiquetaDeTramo(p.periodo, granularidad)),
    datasets: [
      {
        label: 'Caja de la turbo',
        data: serie.map((p) => aNumero(p.saldo)),
        borderColor: CHART_COLORS[0],
        backgroundColor: CHART_COLORS[0],
        tension: 0.2,
        pointRadius: serie.length > 60 ? 0 : 3,
      },
      {
        label: 'Lo que debe la turbo',
        data: serie.map((p) => aNumero(p.deuda)),
        borderColor: CHART_COLORS[3],
        backgroundColor: CHART_COLORS[3],
        borderDash: [6, 4],
        tension: 0.2,
        pointRadius: serie.length > 60 ? 0 : 3,
      },
    ],
  };
}

/** Lo que entró y lo que salió de la caja en cada tramo (dos barras). */
export function datosEntradasSalidas(
  serie: PuntoCajaTurbo[],
  granularidad: GranularidadCaja,
): ChartData<'bar'> {
  return {
    labels: serie.map((p) => etiquetaDeTramo(p.periodo, granularidad)),
    datasets: [
      { label: 'Entradas', data: serie.map((p) => aNumero(p.entradas)), backgroundColor: CHART_COLORS[0] },
      { label: 'Salidas', data: serie.map((p) => aNumero(p.salidas)), backgroundColor: CHART_COLORS[3] },
    ],
  };
}

/** Los rubros con algún egreso en la serie, en un orden estable (primero los conocidos). */
export function rubrosConEgreso(serie: PuntoCajaTurbo[]): string[] {
  const total = new Map<string, number>();
  for (const punto of serie) {
    for (const [rubro, valor] of Object.entries(punto.egresos_por_rubro ?? {})) {
      total.set(rubro, (total.get(rubro) ?? 0) + aNumero(valor));
    }
  }
  const con = [...total.entries()].filter(([, suma]) => suma > 0).map(([rubro]) => rubro);
  const posicion = (rubro: string): number => {
    const i = ORDEN_RUBROS.indexOf(rubro);
    return i === -1 ? ORDEN_RUBROS.length : i;
  };
  return con.sort((a, b) => posicion(a) - posicion(b) || a.localeCompare(b));
}

/** Gastos por rubro en cada tramo, apilados (cada barra suma los egresos del tramo). */
export function datosEgresosPorRubro(
  serie: PuntoCajaTurbo[],
  granularidad: GranularidadCaja,
): ChartData<'bar'> {
  const rubros = rubrosConEgreso(serie);
  return {
    labels: serie.map((p) => etiquetaDeTramo(p.periodo, granularidad)),
    datasets: rubros.map((rubro, i) => ({
      label: ETIQUETAS_RUBRO[rubro] ?? rubro,
      data: serie.map((p) => aNumero(p.egresos_por_rubro?.[rubro])),
      backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
    })),
  };
}

/** Cuántos viajes caben en la gráfica de utilidad antes de volverse ilegible. */
export const MAX_VIAJES_EN_GRAFICA = 40;

export interface UtilidadPorViaje {
  datos: ChartData<'bar'>;
  mostrados: number;
  /** Viajes más viejos que no entraron en la gráfica (la tabla de viajes los tiene todos). */
  omitidos: number;
}

/** 'YYYY-MM-DD' → 'dd/MM'. */
function diaMes(fecha: string): string {
  const [, mes, dia] = fecha.split('-');
  return `${dia}/${mes}`;
}

/**
 * Utilidad de cada viaje, del más viejo al más nuevo y solo los últimos `max`. Las barras de
 * pérdida van en rojo y las de ganancia en azul (no en verde: el rojo y el verde se confunden).
 */
export function datosUtilidadPorViaje(
  viajes: ViajeAnalisis[],
  max = MAX_VIAJES_EN_GRAFICA,
): UtilidadPorViaje {
  const cronologicos = [...viajes].sort(
    (a, b) => a.fecha_salida.localeCompare(b.fecha_salida) || a.numero - b.numero,
  );
  const ultimos = cronologicos.slice(-max);
  return {
    datos: {
      labels: ultimos.map((v) => `Nº ${v.numero} · ${diaMes(v.fecha_salida)}`),
      datasets: [
        {
          label: 'Utilidad del viaje',
          data: ultimos.map((v) => aNumero(v.utilidad)),
          backgroundColor: ultimos.map((v) =>
            aNumero(v.utilidad) < 0 ? CHART_COLORS[3] : CHART_COLORS[0],
          ),
        },
      ],
    },
    mostrados: ultimos.length,
    omitidos: cronologicos.length - ultimos.length,
  };
}

// -------------------------------------------------------------------- por ruta
export interface RutaRentabilidad {
  ruta: string;
  viajes: number;
  ingresos: number;
  gastos: number;
  utilidad: number;
}

/** Agrupa los viajes por origen → destino (sin distinguir mayúsculas ni espacios de sobra). */
export function utilidadPorRuta(viajes: ViajeAnalisis[]): RutaRentabilidad[] {
  const limpio = (texto: string): string => texto.split(/\s+/).filter(Boolean).join(' ');
  const rutas = new Map<string, RutaRentabilidad>();
  for (const viaje of viajes) {
    const origen = limpio(viaje.origen);
    const destino = limpio(viaje.destino);
    const clave = `${origen.toLowerCase()}→${destino.toLowerCase()}`;
    const fila =
      rutas.get(clave) ??
      { ruta: `${origen} → ${destino}`, viajes: 0, ingresos: 0, gastos: 0, utilidad: 0 };
    fila.viajes += 1;
    fila.ingresos += aNumero(viaje.total_ingresos);
    fila.gastos += aNumero(viaje.total_gastos_viaje);
    fila.utilidad += aNumero(viaje.utilidad);
    rutas.set(clave, fila);
  }
  return [...rutas.values()].sort((a, b) => b.utilidad - a.utilidad || a.ruta.localeCompare(b.ruta));
}

export function datosUtilidadPorRuta(rutas: RutaRentabilidad[]): ChartData<'bar'> {
  return {
    labels: rutas.map((r) => r.ruta),
    datasets: [
      {
        label: 'Utilidad de la ruta',
        data: rutas.map((r) => r.utilidad),
        backgroundColor: rutas.map((r) => (r.utilidad < 0 ? CHART_COLORS[3] : CHART_COLORS[0])),
      },
    ],
  };
}

// --------------------------------------------------------------------- clientes
/** Lo cobrado y lo por cobrar de cada cliente (apilado = el valor de sus fletes). */
export function datosClientes(clientes: ClienteAnalisis[]): ChartData<'bar'> {
  const reales = clientes.filter((c) => !c.es_interno);
  return {
    labels: reales.map((c) => c.cliente_nombre),
    datasets: [
      { label: 'Cobrado', data: reales.map((c) => aNumero(c.abonado)), backgroundColor: CHART_COLORS[0] },
      { label: 'Por cobrar', data: reales.map((c) => aNumero(c.saldo)), backgroundColor: CHART_COLORS[2] },
    ],
  };
}

export const ROTULO_QUESO_PROPIO = 'Queso de la quesera (no se cobra)';

/** Cómo se llama la fila del cliente en la tabla: el queso de la quesera lleva su aclaración. */
export function nombreDelCliente(cliente: ClienteAnalisis): string {
  return cliente.es_interno ? ROTULO_QUESO_PROPIO : cliente.cliente_nombre;
}

// ------------------------------------------------------------------ indicadores
export interface IndicadoresTransporte {
  /** Utilidad neta sobre ingresos, en %. */
  margenPct: number | null;
  ingresoPorKm: number | null;
  costoPorKm: number | null;
  ingresoPorKilo: number | null;
  costoPorKilo: number | null;
  utilidadPorViaje: number | null;
  /**
   * El período tiene fletes cobrados en cajas, bultos, unidades o valor fijo: su plata cuenta pero su
   * peso no se sabe, así que lo «por kilo» no se puede calcular (saldría inflado) y se deja en null.
   */
  porKiloNoAplica: boolean;
}

/** Todo lo que gastó el vehículo en el período: gastos + conductores + mantenimientos + documentos. */
export function totalEgresosDe(r: ResumenTransporte): number {
  return (
    aNumero(r.total_gastos) +
    aNumero(r.total_pago_conductores) +
    aNumero(r.total_mantenimientos) +
    aNumero(r.total_documentos)
  );
}

/**
 * Indicadores derivados del resumen del período. Cada uno es null cuando el divisor es cero
 * (sin kilómetros, sin kilos, sin viajes, sin ingresos): la pantalla pinta "—".
 */
export function indicadoresDeTransporte(r: ResumenTransporte): IndicadoresTransporte {
  const ingresos = aNumero(r.total_ingresos);
  const egresos = totalEgresosDe(r);
  const kilometros = aNumero(r.kilometros);
  const kilos = aNumero(r.kilos_transportados);
  const margen = dividir(aNumero(r.utilidad_neta), ingresos);
  // Fletes sin kilos (en cajas, otras unidades o a precio fijo sin kilos): los kilos del resumen
  // no incluyen su carga, y los gastos del vehículo no se pueden repartir por flete; dividir daría
  // cifras infladas.
  const porKiloNoAplica = aNumero(r.ingresos_sin_kilos ?? 0) > 0;
  return {
    margenPct: margen === null ? null : margen * 100,
    ingresoPorKm: dividir(ingresos, kilometros),
    costoPorKm: dividir(egresos, kilometros),
    ingresoPorKilo: porKiloNoAplica ? null : dividir(ingresos, kilos),
    costoPorKilo: porKiloNoAplica ? null : dividir(egresos, kilos),
    utilidadPorViaje: dividir(aNumero(r.utilidad_neta), r.viajes_realizados),
    porKiloNoAplica,
  };
}

/**
 * Los kilómetros del resumen solo suman viajes con los dos odómetros, pero los ingresos son de
 * TODOS los viajes: si hay viajes sin odómetro, lo "por km" sale más alto de lo real.
 */
export function viajesSinOdometro(viajes: ViajeAnalisis[]): number {
  return viajes.filter((v) => v.kilometros === null || v.kilometros === undefined).length;
}

// ------------------------------------------------------------- opciones de gráfica
const COMPACTO = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });
const ENTERO = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

/** "$ 1,2 M" en el eje de las gráficas. */
export function pesosCompactos(valor: number | string): string {
  return `$ ${COMPACTO.format(Number(valor))}`;
}

/** "$ 1.250.000" en el aviso que sale al pasar el mouse. */
export function pesosEnteros(valor: number): string {
  return `$ ${ENTERO.format(valor)}`;
}

/** Opciones comunes de las gráficas de plata: el eje y el aviso en pesos. */
export function opcionesDePesos(extra: { apilado?: boolean; horizontal?: boolean } = {}): ChartOptions {
  const ejePlata = {
    ticks: { callback: (v: number | string) => pesosCompactos(v) },
    stacked: extra.apilado ?? false,
  };
  const ejeEtiquetas = { stacked: extra.apilado ?? false };
  return {
    indexAxis: extra.horizontal ? 'y' : 'x',
    plugins: {
      legend: { position: 'bottom' },
      tooltip: {
        callbacks: {
          label: (c) => {
            const valor = extra.horizontal ? c.parsed.x : c.parsed.y;
            return `${c.dataset.label}: ${pesosEnteros(Number(valor))}`;
          },
        },
      },
    },
    scales: extra.horizontal ? { x: ejePlata, y: ejeEtiquetas } : { y: ejePlata, x: ejeEtiquetas },
  };
}
