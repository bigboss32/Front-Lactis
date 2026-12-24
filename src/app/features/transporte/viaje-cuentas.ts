import { Monto, VehiculoGasto, ViajeDetalle, ViajeServicio } from '../../core/models';
import { pesosExactos } from '../../shared/pipes';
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

// ------------------------------------------------------------------------- viáticos
/**
 * ¿Se pagó con los viáticos del conductor? (pagado_por 'viaticos'). Esos gastos solo se anotan,
 * corrigen y borran en «Viáticos del viaje»: las rutas de los gastos normales los rechazan, así
 * que el detalle no les ofrece editar ni borrar.
 */
export function esDeViaticos(g: Pick<VehiculoGasto, 'pagado_por'>): boolean {
  return g.pagado_por === 'viaticos';
}

/** Los gastos de la tabla del viaje: todos menos los pagados con viáticos. */
export function gastosNormales<T extends Pick<VehiculoGasto, 'pagado_por'>>(gastos: readonly T[]): T[] {
  return gastos.filter((g) => !esDeViaticos(g));
}

/** Los pagados con viáticos: van en un solo renglón del pie, con el enlace a «Viáticos del viaje». */
export function gastosDeViaticos<T extends Pick<VehiculoGasto, 'pagado_por'>>(gastos: readonly T[]): T[] {
  return gastos.filter((g) => esDeViaticos(g));
}

/** Las cifras de viáticos del viaje en centavos (las del servidor: los `viaticos_*` de `Viaje`). */
export interface ViaticosDelViajeCts {
  entregadoCts: number;
  gastadoCts: number;
  devueltoCts: number;
  /** La parte de lo entregado que venía de otro viaje y la de lo devuelto que pasó a otro (sin caja). */
  recibidoCts: number;
  pasadoCts: number;
  porDevolverCts: number;
  puestoDeMasCts: number;
  /** Tiene algo anotado en «Viáticos del viaje»: entregas, gastos o devoluciones. */
  hay: boolean;
  /**
   * Gastos con categoría «Viáticos» anotados como gasto NORMAL (los de antes: pagados por la caja,
   * el conductor, la quesera o fiados). No entran en la cuenta de «Viáticos del viaje».
   */
  comoGastoNormalCts: number;
}

/** Null si el servidor no manda los viáticos (uno de antes): entonces no se dice nada de ellos. */
export function viaticosDelViaje(
  v: Pick<
    ViajeDetalle,
    | 'viaticos_entregados'
    | 'viaticos_gastados'
    | 'viaticos_devueltos'
    | 'viaticos_recibidos'
    | 'viaticos_pasados'
    | 'viaticos_por_devolver'
    | 'viaticos_puesto_de_mas'
    | 'gastos'
  >,
): ViaticosDelViajeCts | null {
  if (v.viaticos_entregados === undefined || v.viaticos_entregados === null) return null;
  const entregadoCts = cts(v.viaticos_entregados);
  const gastadoCts = cts(v.viaticos_gastados);
  const devueltoCts = cts(v.viaticos_devueltos);
  return {
    entregadoCts,
    gastadoCts,
    devueltoCts,
    recibidoCts: cts(v.viaticos_recibidos),
    pasadoCts: cts(v.viaticos_pasados),
    porDevolverCts: cts(v.viaticos_por_devolver),
    puestoDeMasCts: cts(v.viaticos_puesto_de_mas),
    hay: entregadoCts > 0 || gastadoCts > 0 || devueltoCts > 0,
    comoGastoNormalCts: sumaGastosCts(
      gastosNormales(v.gastos ?? []).filter((g) => g.categoria === 'viaticos'),
    ),
  };
}

/**
 * ¿El viaje tiene viáticos anotados (entregas, gastos o devoluciones)? Es la pregunta de
 * `Viaje.tiene_viaticos` del servidor, que con eso no deja quitarle el conductor ni borrar el viaje.
 * Cada movimiento vale más de cero, así que basta con mirar los totales. False con un servidor de
 * antes de los viáticos (no los manda) o sin viaje.
 */
export function tieneViaticosAnotados(
  v: Partial<Pick<ViajeDetalle, 'viaticos_entregados' | 'viaticos_gastados' | 'viaticos_devueltos'>> | null | undefined,
): boolean {
  if (!v) return false;
  return cts(v.viaticos_entregados) > 0 || cts(v.viaticos_gastados) > 0 || cts(v.viaticos_devueltos) > 0;
}

/** La fila-tarjeta de entrada a «Viáticos del viaje» en el detalle (null = no sale). */
export interface EntradaViaticos {
  titulo: string;
  linea: string;
  /** 'ver' = «Ver viáticos del viaje»; 'entregar' = «Entregar viáticos»; null = sin botón. */
  accion: 'ver' | 'entregar' | null;
}

/** Centavos → «$ 40.000» (o «$ 40.000,50»), como el resto de los textos del módulo. */
export function pesosCts(c: number): string {
  return pesosExactos(c / 100);
}

function conMayuscula(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Qué dice la fila-tarjeta de viáticos del detalle. Todo sale de los campos `viaticos_*` del viaje,
 * y lo que el conductor tiene o puso se dice «según lo anotado». No sale: con un servidor de antes,
 * ni en un viaje anulado sin viáticos. En uno finalizado sin nada anotado sale sin «todavía no…» (no
 * es un pendiente), y solo para quien puede anotarlos.
 */
export function entradaViaticos(
  v: ViajeDetalle,
  puede: { crear: boolean; editar: boolean },
): EntradaViaticos | null {
  const r = viaticosDelViaje(v);
  if (!r) return null;
  const conductor = v.conductor_nombre?.trim() || null;
  const titulo = conductor ? `Viáticos de ${conductor}` : 'Viáticos';
  if (r.hay) {
    const partes: string[] = [];
    if (r.recibidoCts > 0) partes.push(`traía ${pesosCts(r.recibidoCts)} de otro viaje`);
    if (r.entregadoCts > r.recibidoCts) partes.push(`se le entregó ${pesosCts(r.entregadoCts - r.recibidoCts)}`);
    if (r.gastadoCts > 0) partes.push(`gastó ${pesosCts(r.gastadoCts)}`);
    if (r.devueltoCts > r.pasadoCts) partes.push(`devolvió ${pesosCts(r.devueltoCts - r.pasadoCts)}`);
    if (r.pasadoCts > 0) partes.push(`pasó ${pesosCts(r.pasadoCts)} a otro viaje`);
    if (r.porDevolverCts > 0) {
      const p = pesosCts(r.porDevolverCts);
      partes.push(
        v.estado === 'en_curso'
          ? `le quedan ${p} por gastar o devolver, según lo anotado`
          : v.estado === 'finalizado'
            ? `debe devolver ${p}, según lo anotado`
            : `según lo anotado, tiene ${p} sin devolver`,
      );
    } else if (r.puestoDeMasCts > 0) {
      // Que se entienda que hay algo pendiente: la turbo se lo debe (se le paga en «Viáticos del viaje»).
      partes.push(
        `puso ${pesosCts(r.puestoDeMasCts)} de su bolsillo, según lo anotado` +
          (v.estado === 'anulado' ? '' : ': la turbo se lo debe'),
      );
    } else {
      partes.push('cuadrado: no sobra ni falta plata');
    }
    return { titulo, linea: conMayuscula(partes.join(' · ')), accion: 'ver' };
  }
  if (v.estado === 'anulado') return null;
  if (r.comoGastoNormalCts > 0) {
    return {
      titulo,
      linea:
        `Los viáticos de este viaje (${pesosCts(r.comoGastoNormalCts)}) están anotados como gasto ` +
        'normal, en «Gastos del viaje». En «Viáticos del viaje» se lleva la plata que se le entrega ' +
        'al conductor por adelantado.',
      accion: 'ver',
    };
  }
  if (v.estado === 'finalizado') {
    // El servidor deja entregar con el viaje finalizado (el conductor rinde cuentas al volver): sin
    // esta entrada, un viaje finalizado antes de anotar sus viáticos no tendría por dónde llegar a
    // ellos, y el aviso «Los abonos y los viáticos se pueden seguir anotando» sería falso. Solo a quien
    // puede anotarlos y con conductor (sin él, el servidor lo rechaza); a los demás no se les dice nada.
    if (!conductor || !puede.crear) return null;
    return {
      titulo,
      linea: 'Según lo anotado, en este viaje no se le entregó plata de viáticos.',
      accion: 'entregar',
    };
  }
  if (v.estado !== 'en_curso') return null;
  if (conductor) {
    return {
      titulo,
      linea: 'Todavía no se le ha entregado plata de viáticos.',
      accion: puede.crear ? 'entregar' : null,
    };
  }
  // Sin conductor el servidor no deja entregar: no se ofrece un botón que siempre falla.
  if (!puede.crear) return null;
  return {
    titulo,
    linea: puede.editar
      ? 'Para entregarle viáticos, primero escriba quién maneja este viaje («Editar»).'
      : 'Para entregarle viáticos, primero hay que anotar quién maneja este viaje.',
    accion: null,
  };
}

export interface CuadresViaje {
  /** ida.valor + regreso.valor = total_ingresos */
  ingresos: boolean;
  /** ida + regreso = saldo_cartera */
  porCobrar: boolean;
  /** ida + regreso = total_cobrado (null: el servidor no lo manda) */
  cobrado: boolean | null;
  /** Σ filas de gastos (las normales Y las pagadas con viáticos) + pago_conductor = total_gastos_viaje */
  gastos: boolean;
  /** total_ingresos − total_gastos_viaje = utilidad */
  utilidad: boolean;
  /**
   * pago + caja + chofer + quesera + fiado + viáticos gastados = total_gastos_viaje (null sin
   * campos de plata). Un servidor de antes de lo fiado no manda `puesto_por_proveedor`, ni uno de
   * antes de los viáticos los `viaticos_*`: valen 0 y sigue cuadrando.
   */
  quienPuso: boolean | null;
  /**
   * total_cobrado − pago de la caja − caja − viáticos entregados + viáticos devueltos = caja_del_viaje (null
   * sin campos de plata)
   */
  caja: boolean | null;
  /** Σ filas pagadas con viáticos = viaticos_gastados (null: el servidor no lo manda). */
  viaticos: boolean | null;
  /** Lo que dio la cuenta aquí, en centavos, para decirlo en el aviso. */
  sumaGastosCts: number;
  sumaQuienPusoCts: number;
  sumaCajaCts: number;
  sumaViaticosCts: number;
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
    cts(v.puesto_por_proveedor) +
    cts(v.viaticos_gastados);
  // Lo que del pago salió de la caja: nada si se le quedó debiendo al conductor (un servidor viejo no
  // lo manda: salía todo)
  const pagoDeCaja = v.pago_conductor_de_caja === undefined ? pago : cts(v.pago_conductor_de_caja);
  const sumaCaja =
    cts(v.total_cobrado) -
    pagoDeCaja -
    cts(v.gastos_pagados_caja) -
    cts(v.viaticos_entregados) +
    cts(v.viaticos_devueltos);
  const sumaViaticos = sumaGastosCts(gastosDeViaticos(v.gastos));
  return {
    ingresos: ida.valorCts + regreso.valorCts === cts(v.total_ingresos),
    porCobrar: ida.porCobrarCts + regreso.porCobrarCts === cts(v.saldo_cartera),
    cobrado:
      v.total_cobrado === undefined ? null : ida.cobradoCts + regreso.cobradoCts === cts(v.total_cobrado),
    gastos: sumaGastos === totalGastos,
    utilidad: cts(v.total_ingresos) - totalGastos === cts(v.utilidad),
    quienPuso: tienePlata ? sumaQuienPuso === totalGastos : null,
    caja: tienePlata ? sumaCaja === cts(v.caja_del_viaje) : null,
    viaticos: v.viaticos_gastados === undefined ? null : sumaViaticos === cts(v.viaticos_gastados),
    sumaGastosCts: sumaGastos,
    sumaQuienPusoCts: sumaQuienPuso,
    sumaCajaCts: sumaCaja,
    sumaViaticosCts: sumaViaticos,
  };
}

/**
 * ¿El pago de un viaje que sale ese día se le queda debiendo al conductor? Sí si el vehículo tiene la
 * fecha «se le debe desde» y el viaje sale ese día o después (la misma regla que
 * `Vehiculo.pago_conductor_se_debe` del servidor). Fechas ISO (aaaa-mm-dd): se comparan como texto.
 */
export function pagoConductorSeDebe(
  seDebeDesde: string | null | undefined,
  fechaSalida: string | null | undefined,
): boolean {
  return !!seDebeDesde && !!fechaSalida && fechaSalida >= seDebeDesde;
}
