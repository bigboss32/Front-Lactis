import { Viaje } from '../../core/models';
import { cts, pesosCts } from './viaje-cuentas';

/**
 * «Adelantos al conductor»: una parte del pago del conductor de un viaje que la caja le da antes.
 *
 *   pago_conductor = adelantado_conductor + pago_conductor_restante
 *
 * Lo adelantado sale de la caja el día de cada adelanto; el resto, el día de salida. La utilidad
 * no cambia. Las preguntas de aquí son las MISMAS que hace el servidor (adelantos_service.py y
 * ViajeService), con sus cifras: la pantalla no ofrece un botón que el servidor siempre rechaza.
 */

/** El pago del conductor en centavos, en sus dos partes. Un servidor viejo no manda las partes: todo es resto. */
export interface PagoDelConductor {
  pagoCts: number;
  adelantadoCts: number;
  restanteCts: number;
}

export function pagoDelConductor(
  v: Pick<Viaje, 'pago_conductor' | 'adelantado_conductor' | 'pago_conductor_restante'>,
): PagoDelConductor {
  const pagoCts = cts(v.pago_conductor);
  const adelantadoCts = cts(v.adelantado_conductor);
  const restanteCts =
    v.pago_conductor_restante === undefined || v.pago_conductor_restante === null
      ? Math.max(pagoCts - adelantadoCts, 0)
      : cts(v.pago_conductor_restante);
  return { pagoCts, adelantadoCts, restanteCts };
}

function conductor(v: Pick<Viaje, 'conductor_nombre'>): string {
  return v.conductor_nombre?.trim() || 'el conductor';
}

/**
 * Por qué no se puede anular o eliminar el viaje por sus adelantos (null = no los tiene). Es el
 * texto de `mensaje_viaje_con_adelantos` del servidor.
 */
export function motivoViajeConAdelantos(
  v: Pick<Viaje, 'conductor_nombre' | 'adelantado_conductor'>,
  que: 'anular' | 'eliminar',
): string | null {
  const adelantadoCts = cts(v.adelantado_conductor);
  if (adelantadoCts <= 0) return null;
  const siSeHizo = que === 'anular' ? ' Si el viaje se hizo, finalícelo en vez de anularlo.' : '';
  return (
    `No se puede ${que}: a ${conductor(v)} se le adelantaron ${pesosCts(adelantadoCts)} de su pago en ` +
    `este viaje, y es plata que salió de la caja.${siSeHizo} Si el adelanto no va, elimínelo primero ` +
    '(en «Pago al conductor» del viaje).'
  );
}

/** Al editar el viaje, el pago no puede quedar por debajo de lo adelantado (mensaje_pago_menor_que_adelantado). */
export function mensajePagoMenorQueAdelantado(conductorNombre: string | null | undefined, adelantadoCts: number): string {
  const quien = conductorNombre?.trim() || 'el conductor';
  return (
    `A ${quien} ya se le adelantaron ${pesosCts(adelantadoCts)} de este viaje: el pago no puede quedar ` +
    'en menos. Si el adelanto estaba mal, elimínelo primero.'
  );
}

/** El renglón que explica el pago en dos partes, o null si no hay adelantos. */
export function textoPagoEnPartes(p: PagoDelConductor, fechaSalida: string, hoyIso: string): string | null {
  if (p.adelantadoCts <= 0) return null;
  if (p.restanteCts <= 0) return `Ya se le adelantó todo el pago (${pesosCts(p.pagoCts)}).`;
  const cuando = fechaSalida <= hoyIso ? 'se cuenta pagado el día de salida' : 'se cuenta el día de salida';
  return `Adelantado ${pesosCts(p.adelantadoCts)} · el resto, ${pesosCts(p.restanteCts)}, ${cuando}.`;
}
