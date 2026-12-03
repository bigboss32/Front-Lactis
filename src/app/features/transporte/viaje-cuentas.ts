import { Monto, VehiculoGasto, ViajeDetalle, ViajeServicio } from '../../core/models';
import { aNumero, centavos } from './caja-calculos';

/**
 * Las cuentas del detalle del viaje, sin pantalla. El servidor calcula las cifras grandes; aquí
 * solo se reparten por sentido las MISMAS sumas de `Viaje` (models.py, mismos estados) y se
 * comprueba al centavo que el reparto da la cifra del servidor. Nunca se suman decimales.
 */
export type Sentido = 'ida' | 'regreso';

/** Monto del servidor en centavos enteros. */
export function cts(monto: Monto | null | undefined): number {
  return centavos(aNumero(monto));
}

/** Todo flete cae en uno de los dos: lo que no diga 'regreso' se lista en la ida (nada se pierde). */
export function sentidoDe(s: Pick<ViajeServicio, 'sentido'>): Sentido {
  return s.sentido === 'regreso' ? 'regreso' : 'ida';
}

export function rutaDe(v: Pick<ViajeDetalle, 'origen' | 'destino'>, sentido: Sentido): string {
  return sentido === 'ida' ? `${v.origen} → ${v.destino}` : `${v.destino} → ${v.origen}`;
}

/** ¿Su abonado entra en «Cobrado»? (= total_cobrado: todo menos anulados y queso propio). */
export function cuentaEnCobrado(s: Pick<ViajeServicio, 'estado'>): boolean {
  return s.estado !== 'anulada' && s.estado !== 'interno';
}

const SALDO_A_LA_VISTA = new Set(['pendiente', 'parcial', 'pagada']);
/**
 * Lo que la fila muestra (y el pie suma) en «Por cobrar», en centavos; null = «—» (no entra).
 * La pagada aporta su saldo (0): si algún día no fuera 0, el cuadre contra saldo_cartera lo delata.
 */
export function porCobrarDe(s: Pick<ViajeServicio, 'estado' | 'saldo'>): number | null {
  return SALDO_A_LA_VISTA.has(s.estado) ? cts(s.saldo) : null;
}

export interface GrupoSentido {
  sentido: Sentido;
  /** Vigentes en el orden del servidor y, al final, los anulados. */
  filas: ViajeServicio[];
  vigentes: number;
  anulados: number;
  /** Σ valor_total, estado ≠ 'anulada' → parte de total_ingresos. */
  valorCts: number;
  /** Σ valor_total, estado = 'interno' → parte de ingresos_internos. */
  quesoPropioCts: number;
  /** Σ abonado, estado ∉ {anulada, interno} → parte de total_cobrado. */
  cobradoCts: number;
  /** Σ porCobrarDe (pendiente, parcial, pagada) → parte de saldo_cartera. */
  porCobrarCts: number;
}

export function grupoDeSentido(servicios: readonly ViajeServicio[], sentido: Sentido): GrupoSentido {
  const vigentes: ViajeServicio[] = [];
  const anulados: ViajeServicio[] = [];
  let valorCts = 0;
  let quesoPropioCts = 0;
  let cobradoCts = 0;
  let porCobrarCts = 0;
  for (const s of servicios) {
    if (sentidoDe(s) !== sentido) continue;
    if (s.estado === 'anulada') {
      anulados.push(s);
      continue;
    }
    vigentes.push(s);
    valorCts += cts(s.valor_total);
    if (s.estado === 'interno') quesoPropioCts += cts(s.valor_total);
    if (cuentaEnCobrado(s)) cobradoCts += cts(s.abonado);
    porCobrarCts += porCobrarDe(s) ?? 0;
  }
  return {
    sentido,
    filas: [...vigentes, ...anulados],
    vigentes: vigentes.length,
    anulados: anulados.length,
    valorCts,
    quesoPropioCts,
    cobradoCts,
    porCobrarCts,
  };
}

export function sumaGastosCts(gastos: readonly Pick<VehiculoGasto, 'valor'>[]): number {
  return gastos.reduce((a, g) => a + cts(g.valor), 0);
}

export interface CuadresViaje {
  /** ida.valor + regreso.valor = total_ingresos */
  ingresos: boolean;
  /** ida + regreso = saldo_cartera */
  porCobrar: boolean;
  /** ida + regreso = total_cobrado (null: el servidor no lo manda) */
  cobrado: boolean | null;
  /** Σ filas de gastos + pago_conductor = total_gastos_viaje */
  gastos: boolean;
  /** total_ingresos − total_gastos_viaje = utilidad */
  utilidad: boolean;
  /**
   * pago + caja + chofer + quesera + fiado = total_gastos_viaje (null sin campos de plata). Un
   * servidor de antes de lo fiado no manda `puesto_por_proveedor`: vale 0 y sigue cuadrando.
   */
  quienPuso: boolean | null;
  /** total_cobrado − pago − caja = caja_del_viaje (null sin campos de plata) */
  caja: boolean | null;
  /** Lo que dio la cuenta aquí, en centavos, para decirlo en el aviso. */
  sumaGastosCts: number;
  sumaQuienPusoCts: number;
  sumaCajaCts: number;
}

export function cuadresDelViaje(v: ViajeDetalle, ida: GrupoSentido, regreso: GrupoSentido): CuadresViaje {
  const tienePlata = v.gastos_pagados_caja !== undefined;
  const pago = cts(v.pago_conductor);
  const totalGastos = cts(v.total_gastos_viaje);
  const sumaGastos = sumaGastosCts(v.gastos) + pago;
  const sumaQuienPuso =
    pago +
    cts(v.gastos_pagados_caja) +
    cts(v.puesto_por_conductor) +
    cts(v.puesto_por_quesera) +
    cts(v.puesto_por_proveedor);
  const sumaCaja = cts(v.total_cobrado) - pago - cts(v.gastos_pagados_caja);
  return {
    ingresos: ida.valorCts + regreso.valorCts === cts(v.total_ingresos),
    porCobrar: ida.porCobrarCts + regreso.porCobrarCts === cts(v.saldo_cartera),
    cobrado:
      v.total_cobrado === undefined ? null : ida.cobradoCts + regreso.cobradoCts === cts(v.total_cobrado),
    gastos: sumaGastos === totalGastos,
    utilidad: cts(v.total_ingresos) - totalGastos === cts(v.utilidad),
    quienPuso: tienePlata ? sumaQuienPuso === totalGastos : null,
    caja: tienePlata ? sumaCaja === cts(v.caja_del_viaje) : null,
    sumaGastosCts: sumaGastos,
    sumaQuienPusoCts: sumaQuienPuso,
    sumaCajaCts: sumaCaja,
  };
}
