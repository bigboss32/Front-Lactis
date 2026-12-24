import { VehiculoGasto, ViaticoMovimiento, ViaticosDelViaje } from '../../core/models';
import { comoFecha } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { cts } from './viaje-cuentas';

/**
 * Las cuentas de «Viáticos del viaje», sin pantalla. El servidor calcula todas las cifras
 * (entregado, gastado, devuelto, saldo…); aquí solo se ponen en palabras y se comprueba AL
 * CENTAVO que las listas suman lo que dicen las tarjetas:
 *
 *   Σ gastos = gastado · Σ entregas = entregado · Σ devoluciones = devuelto
 *   saldo = entregado − gastado − devuelto = por_devolver − puesto_de_mas
 *
 * Ningún texto de aquí lleva signos ni números negativos (el dueño no es contador), y lo que se
 * afirma que alguien TIENE va con «según lo anotado»: es lo que dicen los registros, no un arqueo.
 */

// ------------------------------------------------------------------- ayudas
/** Centavos → «$ 40.000» (o «$ 40.000,50» si tiene centavos), como el resto de la app. */
export function pesosDeCts(c: number): string {
  return pesosExactos(c / 100);
}

/** El conductor del viaje (sin espacios sobrantes), o null si no tiene. */
export function conductorDe(r: Pick<ViaticosDelViaje, 'conductor_nombre'>): string | null {
  const nombre = r.conductor_nombre?.trim();
  return nombre ? nombre : null;
}

/** El nombre para una frase: el conductor, o «el conductor» si el viaje no tiene. */
function quien(r: Pick<ViaticosDelViaje, 'conductor_nombre'>): string {
  return conductorDe(r) ?? 'el conductor';
}

/** La primera letra en mayúscula (para empezar una frase con «el conductor»). */
function mayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** ¿Es una entrega? (también es una entrega lo que se le pagó por lo que puso de su bolsillo). */
export function esEntrega(m: Pick<ViaticoMovimiento, 'tipo'>): boolean {
  return m.tipo === 'entrega';
}

export function esDevolucion(m: Pick<ViaticoMovimiento, 'tipo'>): boolean {
  return m.tipo === 'devolucion';
}

/** ¿Esta plata pasó de un viaje a otro (sin salir de la caja ni volver a ella)? */
export function esTraspaso(m: Pick<ViaticoMovimiento, 'traspaso_id'>): boolean {
  return !!m.traspaso_id;
}

type ConOtroViaje = Pick<ViaticoMovimiento, 'traspaso_viaje_numero'>;
/** «al viaje Nº 9», o «a otro viaje» si el servidor no dijo cuál. */
const alOtroViaje = (m: ConOtroViaje): string =>
  m.traspaso_viaje_numero ? `al viaje Nº ${m.traspaso_viaje_numero}` : 'a otro viaje';
/** «del viaje Nº 8», o «de otro viaje». */
const delOtroViaje = (m: ConOtroViaje): string =>
  m.traspaso_viaje_numero ? `del viaje Nº ${m.traspaso_viaje_numero}` : 'de otro viaje';

/** «Entrega», «Devolución», «Venía del viaje Nº 8» o «Pasó al viaje Nº 9», como se lee en la lista. */
export function etiquetaMovimiento(
  m: Pick<ViaticoMovimiento, 'tipo' | 'traspaso_id' | 'traspaso_viaje_numero'>,
): string {
  if (esTraspaso(m)) return esEntrega(m) ? `Venía ${delOtroViaje(m)}` : `Pasó ${alOtroViaje(m)}`;
  if (esEntrega(m)) return 'Entrega';
  if (esDevolucion(m)) return 'Devolución';
  return m.tipo;
}

/** ¿No hay nada anotado (ni entregas, ni gastos, ni devoluciones)? */
export function sinNadaAnotado(r: ViaticosDelViaje): boolean {
  return (
    r.movimientos.length === 0 &&
    r.gastos.length === 0 &&
    cts(r.entregado) === 0 &&
    cts(r.gastado) === 0 &&
    cts(r.devuelto) === 0
  );
}

/** Anulado = solo lectura. Finalizado SÍ admite viáticos (el conductor rinde cuentas al volver). */
export function viaticosModificables(r: Pick<ViaticosDelViaje, 'estado'>): boolean {
  return r.estado === 'en_curso' || r.estado === 'finalizado';
}

// ------------------------------------------------------------------ cuadres
export interface CuadresViaticos {
  /** Σ gastos de la lista = «Gastó». */
  gastos: boolean;
  /** Σ entregas de la lista = «Se le entregó». */
  entregas: boolean;
  /** Σ devoluciones de la lista = «Devolvió». */
  devoluciones: boolean;
  /** entregado − gastado − devuelto = saldo = por_devolver − puesto_de_mas. */
  saldo: boolean;
  sumaGastosCts: number;
  sumaEntregasCts: number;
  sumaDevolucionesCts: number;
  /** entregado − gastado − devuelto, con las cifras del servidor. */
  saldoCalculadoCts: number;
}

/** Suma de una lista de montos, en centavos enteros (nunca se suman decimales). */
export function sumaCts(filas: readonly { valor: VehiculoGasto['valor'] }[]): number {
  return filas.reduce((a, f) => a + cts(f.valor), 0);
}

/**
 * ¿Las listas dan exacto las cifras del servidor? Si algo no cuadra la pantalla lo dice («No
 * cuadra…»). Un movimiento de un tipo desconocido no entra en ninguna de las dos sumas: así un
 * servidor que mandara algo nuevo se nota como descuadre y no como plata escondida.
 */
export function cuadresViaticos(r: ViaticosDelViaje): CuadresViaticos {
  const sumaGastosCts = sumaCts(r.gastos);
  const sumaEntregasCts = sumaCts(r.movimientos.filter(esEntrega));
  const sumaDevolucionesCts = sumaCts(r.movimientos.filter(esDevolucion));
  const saldoCalculadoCts = cts(r.entregado) - cts(r.gastado) - cts(r.devuelto);
  return {
    gastos: sumaGastosCts === cts(r.gastado),
    entregas: sumaEntregasCts === cts(r.entregado),
    devoluciones: sumaDevolucionesCts === cts(r.devuelto),
    saldo:
      saldoCalculadoCts === cts(r.saldo) &&
      cts(r.por_devolver) - cts(r.puesto_de_mas) === cts(r.saldo) &&
      cts(r.por_devolver) >= 0 &&
      cts(r.puesto_de_mas) >= 0,
    sumaGastosCts,
    sumaEntregasCts,
    sumaDevolucionesCts,
    saldoCalculadoCts,
  };
}

// ------------------------------------------------------------- encabezado
/**
 * «Yojan Pérez · Nápoles → Bogotá · en curso, salió el 23/11/2026». Cierto para cada estado: un
 * viaje en curso que todavía no sale dice «sale el…», uno finalizado dice cuándo salió y regresó
 * («finalizado (16/11/2026 → 02/12/2026)»).
 */
export function subtituloViaticos(r: ViaticosDelViaje, hoyIso: string): string {
  const partes = [conductorDe(r) ?? 'Sin conductor', `${r.origen} → ${r.destino}`];
  const salida = comoFecha(r.fecha_salida);
  if (r.estado === 'anulado') {
    partes.push('viaje anulado');
  } else if (r.estado === 'finalizado') {
    partes.push(
      r.fecha_regreso ? `finalizado (${salida} → ${comoFecha(r.fecha_regreso)})` : `finalizado, salió el ${salida}`,
    );
  } else if (r.fecha_salida > hoyIso) {
    partes.push(`sale el ${salida}`);
  } else {
    partes.push(`en curso, salió el ${salida}`);
  }
  return partes.join(' · ');
}

// -------------------------------------------------------------- resultado
export type CasoViaticos = 'vacio' | 'le-queda' | 'debe-devolver' | 'puso' | 'cuadrado';

export interface ResultadoViaticos {
  caso: CasoViaticos;
  /** La frase grande; null en el estado vacío (ahí solo va el texto). */
  titulo: string | null;
  textos: string[];
  /** La cuenta en palabras, sin signos: «Se le entregaron $ 300.000, gastó $ 260.000 y devolvió $ 40.000.» */
  frase: string | null;
  /** El botón que va con el resultado (si las acciones lo permiten): devolver o pagarle. */
  boton: 'devolver' | 'pagar' | null;
}

const TEXTO_ANULADO = 'El viaje está anulado: sus viáticos ya no se modifican.';

/** El estado vacío: sin nada anotado. Cada frase es cierta en su caso. */
function textoVacio(r: ViaticosDelViaje): string {
  if (r.estado === 'anulado') return 'Este viaje está anulado y no tiene viáticos entregados por adelantado.';
  if (!conductorDe(r)) {
    return 'Este viaje no tiene conductor. Escriba primero quién maneja en «Editar viaje»: a él se le entregan los viáticos.';
  }
  return `Todavía no se le ha entregado plata de viáticos a ${quien(r)} para este viaje.`;
}

/**
 * La cuenta en palabras, solo con lo que no es cero: «Se le entregaron $ 300.000 y gastó
 * $ 350.000.» Nunca un número negativo ni un signo menos.
 */
export function fraseViaticos(r: ViaticosDelViaje): string | null {
  const d = cts(r.entregado);
  const g = cts(r.gastado);
  const pasado = cts(r.pasado);
  const recibido = cts(r.recibido);
  const dev = cts(r.devuelto) - pasado;
  if (d === 0 && g === 0 && dev === 0 && pasado === 0) return null;
  const nuevo = d - recibido;
  const inicio =
    d === 0
      ? 'Todavía no se le ha entregado plata'
      : recibido === 0
        ? `Se le entregaron ${pesosDeCts(d)}`
        : nuevo === 0
          ? `Traía ${pesosDeCts(recibido)} de otro viaje`
          : `Traía ${pesosDeCts(recibido)} de otro viaje, se le entregaron ${pesosDeCts(nuevo)} más`;
  const resto: string[] = [];
  if (g > 0) resto.push(`gastó ${pesosDeCts(g)}`);
  if (dev > 0) resto.push(`devolvió ${pesosDeCts(dev)}`);
  if (pasado > 0) resto.push(`pasó ${pesosDeCts(pasado)} a otro viaje`);
  if (resto.length === 0) return `${inicio}.`;
  const ultimo = resto.pop();
  return `${[inicio, ...resto].join(', ')} y ${ultimo}.`;
}

/**
 * Qué hacer si lo que sobra se queda para el siguiente viaje. Si ese viaje ya existe, el botón lo
 * dice solo; si no, dónde aparecerá. Nada con un servidor de antes (no manda `siguiente`) ni sin
 * conductor.
 */
function paraElSiguiente(r: ViaticosDelViaje): string[] {
  if (r.siguiente === undefined || !conductorDe(r)) return [];
  return [
    r.siguiente
      ? `Si la va a usar en el viaje Nº ${r.siguiente.numero}, pásela a ese viaje: no vuelve a la caja.`
      : 'Si la va a usar en su siguiente viaje, no hay que devolverla: cuando cree ese viaje en Lactis, la podrá pasar.',
  ];
}

/**
 * Qué dice el resultado grande, según el saldo (que manda el servidor) y el estado del viaje.
 * El botón es una sugerencia: la pantalla solo lo muestra si `accionesViaticos` lo permite.
 */
export function resultadoViaticos(r: ViaticosDelViaje): ResultadoViaticos {
  if (sinNadaAnotado(r)) {
    return { caso: 'vacio', titulo: null, textos: [textoVacio(r)], frase: null, boton: null };
  }
  const frase = fraseViaticos(r);
  const anulado = r.estado === 'anulado';
  const saldo = cts(r.saldo);
  const c = quien(r);

  if (saldo > 0) {
    const x = pesosDeCts(cts(r.por_devolver));
    if (anulado) {
      return {
        caso: 'debe-devolver',
        titulo: `Según lo anotado, ${c} todavía tiene ${x}`,
        textos: [TEXTO_ANULADO],
        frase,
        boton: null,
      };
    }
    if (r.estado === 'finalizado') {
      return {
        caso: 'debe-devolver',
        titulo: `Debe devolver ${x}`,
        textos: [
          `Según lo anotado, ${c} todavía tiene esa plata de la turbo. Si ya la devolvió, registre la devolución; si la gastó, anote en qué.`,
          ...paraElSiguiente(r),
        ],
        frase,
        boton: 'devolver',
      };
    }
    return {
      caso: 'le-queda',
      titulo: `Le quedan ${x} por gastar o devolver`,
      textos: [
        `Según lo anotado, ${c} todavía tiene esa plata de la turbo. Anote en qué la gasta; lo que no gaste lo devuelve a la caja.`,
        ...paraElSiguiente(r),
      ],
      frase,
      boton: 'devolver',
    };
  }

  if (saldo < 0) {
    const x = pesosDeCts(cts(r.puesto_de_mas));
    return {
      caso: 'puso',
      titulo: `${mayuscula(c)} puso ${x} de su bolsillo`,
      textos: anulado
        ? ['Gastó más de lo que se le entregó.', TEXTO_ANULADO]
        : ['Gastó más de lo que se le entregó: la turbo se lo debe. Se le paga con una entrega más, que sale de la caja.'],
      frase,
      boton: anulado ? null : 'pagar',
    };
  }

  const gasto = cts(r.gastado) > 0;
  const pasado = cts(r.pasado);
  const devolvio = cts(r.devuelto) - pasado > 0;
  let texto = 'Lo que se le entregó es lo que gastó.';
  if (pasado > 0) {
    const partes = [...(gasto ? ['lo que gastó'] : []), ...(devolvio ? ['lo que devolvió'] : []), 'lo que pasó a otro viaje'];
    texto = `Lo que se le entregó es ${partes.join(' más ')}.`;
  } else if (devolvio) texto = gasto ? 'Lo que se le entregó es lo que gastó más lo que devolvió.' : 'Devolvió todo lo que se le entregó.';
  // Que diga que no queda nada pendiente (también después de «Pagarle»): con estos viáticos nadie le
  // debe a nadie. Solo de estos viáticos: el conductor puede tener otras cuentas en «Caja y deudas».
  if (!anulado) texto += ` Con estos viáticos, ni ${c} le debe plata a la turbo ni la turbo a él.`;
  return { caso: 'cuadrado', titulo: 'Cuadrado: no sobra ni falta plata', textos: [texto], frase, boton: null };
}

/**
 * Cómo quedaría la cuenta con otro saldo (para «Después: …» y la vista previa de los diálogos).
 * Sin signos: «a Yojan le quedarían $ 80.000 por gastar o devolver», «quedaría cuadrado…» o
 * «Yojan habría puesto $ 50.000 de su bolsillo».
 */
export function despuesDelCambio(
  saldoCts: number,
  r: Pick<ViaticosDelViaje, 'conductor_nombre' | 'estado'>,
): string {
  const c = quien(r);
  if (saldoCts > 0) {
    return r.estado === 'finalizado'
      ? `${c} debería devolver ${pesosDeCts(saldoCts)}`
      : `a ${c} le quedarían ${pesosDeCts(saldoCts)} por gastar o devolver`;
  }
  if (saldoCts < 0) return `${c} habría puesto ${pesosDeCts(-saldoCts)} de su bolsillo`;
  return 'quedaría cuadrado (no sobra ni falta plata)';
}

/**
 * Cómo está la cuenta ahora, en una frase (para el «Anotado: …» del diálogo de gastos):
 * «Según lo anotado, a Yojan le quedan $ 40.000 por gastar o devolver», «Cuadrado…» o
 * «Yojan puso $ 50.000 de su bolsillo».
 */
export function comoQuedaAhora(
  saldoCts: number,
  r: Pick<ViaticosDelViaje, 'conductor_nombre' | 'estado'>,
): string {
  const c = quien(r);
  if (saldoCts > 0) {
    return r.estado === 'finalizado'
      ? `Según lo anotado, ${c} debe devolver ${pesosDeCts(saldoCts)}`
      : `Según lo anotado, a ${c} le quedan ${pesosDeCts(saldoCts)} por gastar o devolver`;
  }
  if (saldoCts < 0) return `${mayuscula(c)} puso ${pesosDeCts(-saldoCts)} de su bolsillo`;
  return 'Cuadrado: no sobra ni falta plata';
}

/** «Además, este viaje tiene … como gasto normal…» (solo si hay viáticos viejos). */
export function notaViaticosViejos(r: ViaticosDelViaje): string | null {
  const viejo = cts(r.viaticos_como_gasto_normal);
  if (viejo <= 0) return null;
  const x = pesosDeCts(viejo);
  if (sinNadaAnotado(r)) {
    return `Los viáticos de este viaje (${x}) están anotados como gasto normal, en la lista de gastos del viaje. Aquí solo se lleva la plata que se le entrega al conductor por adelantado.`;
  }
  return `Además, este viaje tiene ${x} en viáticos anotados como gasto normal (en la lista de gastos del viaje). Esos no se descuentan de la plata que se le entregó aquí.`;
}

// ---------------------------------------------------------------- acciones
export type AccionPrincipalViaticos = 'entregar' | 'anotar';

export interface AccionesViaticos {
  entregar: boolean;
  anotar: boolean;
  devolver: boolean;
  pagar: boolean;
  /** Pasar lo que le queda al siguiente viaje (ya tiene que existir). */
  pasar: boolean;
  /** Traer a este viaje lo que le quedó del anterior. */
  traer: boolean;
  corregirGasto: boolean;
  eliminarGasto: boolean;
  eliminarMovimiento: boolean;
  /** Subir la foto de un gasto que no tiene (con `crear`). */
  subirFoto: boolean;
  /** Cambiar una foto que ya está (pide `editar`, como el adjunto de siempre). */
  cambiarFoto: boolean;
  /**
   * El único botón relleno de la pantalla (y el flotante del celular): «Entregar viáticos» si no
   * hay nada anotado; si no, «Anotar gasto». Null si no se puede ninguno.
   */
  principal: AccionPrincipalViaticos | null;
}

/**
 * Qué se ofrece: la MISMA pregunta que se hace el servidor (viaticos_service.py). Un viaje anulado
 * no admite nada; uno finalizado, todo. Entregar, anotar y devolver piden conductor; corregir,
 * borrar y la foto no. Devolver solo si le queda plata; pagarle solo si puso de su bolsillo.
 */
export function accionesViaticos(r: ViaticosDelViaje, puede: (accion: string) => boolean): AccionesViaticos {
  const vivo = viaticosModificables(r);
  const conConductor = conductorDe(r) !== null;
  const crear = vivo && conConductor && puede('crear');
  const entregar = crear;
  const anotar = crear;
  let principal: AccionPrincipalViaticos | null = null;
  if (sinNadaAnotado(r) && entregar) principal = 'entregar';
  else if (anotar) principal = 'anotar';
  return {
    entregar,
    anotar,
    devolver: crear && cts(r.por_devolver) > 0,
    pagar: crear && cts(r.puesto_de_mas) > 0,
    pasar: crear && cts(r.por_devolver) > 0 && !!r.siguiente,
    traer: crear && !!r.anterior && cts(r.anterior.por_devolver) > 0,
    corregirGasto: vivo && puede('editar'),
    eliminarGasto: vivo && puede('eliminar'),
    eliminarMovimiento: vivo && puede('eliminar'),
    subirFoto: vivo && puede('crear'),
    cambiarFoto: vivo && puede('editar'),
    principal,
  };
}

/** Por qué el servidor rechazaría borrar este movimiento (su mismo texto), o null. */
export function motivoParaNoEliminar(m: Pick<ViaticoMovimiento, 'motivo_para_no_eliminar'>): string | null {
  const motivo = m.motivo_para_no_eliminar?.trim();
  return motivo ? motivo : null;
}

// ---------------------------------------------------------- confirmaciones
/** Texto de «Eliminar gasto de viáticos», con cómo queda la cuenta después. */
export function mensajeEliminarGasto(r: ViaticosDelViaje, g: VehiculoGasto): string {
  const que = g.concepto?.trim() ? `«${g.concepto.trim()}»` : 'el gasto';
  const despues = despuesDelCambio(cts(r.saldo) + cts(g.valor), r);
  return `¿Eliminar ${que} de ${pesosDeCts(cts(g.valor))} del ${comoFecha(g.fecha)}? Deja de contar en los gastos y en la utilidad del viaje. Después: ${despues}.`;
}

/** Texto de «Eliminar entrega» o «Eliminar devolución», con cómo queda la cuenta después. */
export function mensajeEliminarMovimiento(r: ViaticosDelViaje, m: ViaticoMovimiento): string {
  const valor = cts(m.valor);
  const x = pesosDeCts(valor);
  if (esTraspaso(m)) {
    const despues = despuesDelCambio(cts(r.saldo) + (esDevolucion(m) ? valor : -valor), r);
    return esDevolucion(m)
      ? `¿Deshacer el paso de ${x} ${alOtroViaje(m)}? Esa plata vuelve a contar en este viaje y deja de contar en el otro. La caja no cambia. Después, en este viaje: ${despues}.`
      : `¿Deshacer el paso de ${x} que venían ${delOtroViaje(m)}? Esa plata vuelve a contar en ese viaje y deja de contar en este. La caja no cambia. Después, en este viaje: ${despues}.`;
  }
  if (esDevolucion(m)) {
    const despues = despuesDelCambio(cts(r.saldo) + valor, r);
    return `¿Eliminar la devolución de ${x} del ${comoFecha(m.fecha)}? La caja de la turbo tendrá ${x} menos desde ese día. Después: ${despues}.`;
  }
  const despues = despuesDelCambio(cts(r.saldo) - valor, r);
  return `¿Eliminar la entrega de ${x} del ${comoFecha(m.fecha)}? La caja de la turbo vuelve a tener esa plata desde ese día. Después: ${despues}.`;
}

// ------------------------------------------------------------------ fechas
const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** '2026-11-23' + n días (sin pasar por la zona horaria: todo en UTC). */
export function sumarDias(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d + n));
  return fecha.toISOString().slice(0, 10);
}

function diaSemana(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return DIAS_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

export interface DiaParaElegir {
  iso: string;
  etiqueta: string;
}

/**
 * Fichas para escoger la fecha de un gasto con un toque: «Hoy», «Ayer» y los días anteriores del
 * viaje hacia atrás («Mar 01/12», «Lun 30/11»…), y el día de salida si quedó fuera («Salida
 * 23/11»): los recibos llegan de varios días del viaje. Nunca un día futuro ni anterior a la
 * salida; un viaje que todavía no sale solo ofrece «Hoy».
 */
export function diasParaElegir(
  r: Pick<ViaticosDelViaje, 'fecha_salida' | 'fecha_regreso'>,
  hoyIso: string,
  maximo = 7,
): DiaParaElegir[] {
  const ayer = sumarDias(hoyIso, -1);
  const etiqueta = (iso: string): string =>
    iso === hoyIso ? 'Hoy' : iso === ayer ? 'Ayer' : `${diaSemana(iso)} ${comoFecha(iso).slice(0, 5)}`;
  const hasta = r.fecha_regreso && r.fecha_regreso < hoyIso ? r.fecha_regreso : hoyIso;
  const dias: DiaParaElegir[] = [{ iso: hoyIso, etiqueta: 'Hoy' }];
  for (let iso = hasta; iso >= r.fecha_salida && dias.length < maximo; iso = sumarDias(iso, -1)) {
    if (iso !== hoyIso) dias.push({ iso, etiqueta: etiqueta(iso) });
  }
  if (r.fecha_salida < hoyIso && !dias.some((d) => d.iso === r.fecha_salida)) {
    dias.push({ iso: r.fecha_salida, etiqueta: `Salida ${comoFecha(r.fecha_salida).slice(0, 5)}` });
  }
  return dias;
}

/**
 * Fecha con que abre un gasto nuevo: hoy; con el viaje ya finalizado, el día de regreso (los recibos
 * que se rinden al volver son de los días del viaje, no de hoy). Nunca futura.
 */
export function fechaInicialGasto(
  r: Pick<ViaticosDelViaje, 'estado' | 'fecha_regreso'>,
  hoyIso: string,
): string {
  return r.estado === 'finalizado' && r.fecha_regreso && r.fecha_regreso < hoyIso ? r.fecha_regreso : hoyIso;
}

/**
 * Fecha con que abre una entrega: la primera, el día de salida si ya pasó (se entrega al salir, y
 * a veces se anota días después); las siguientes, hoy. Nunca futura.
 */
export function fechaInicialEntrega(r: ViaticosDelViaje, hoyIso: string): string {
  const primera = !r.movimientos.some(esEntrega) && cts(r.entregado) === 0;
  return primera && r.fecha_salida <= hoyIso ? r.fecha_salida : hoyIso;
}
