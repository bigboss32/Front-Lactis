import { SugerenciaConductorTransporte } from '../../core/models';
import { claveDeNombre } from './caja-calculos';

/**
 * El «Conductor» del viaje y el Telegram vinculado (enmienda U0). En transporte no hay tabla de
 * conductores: el viaje guarda el nombre tal como se escribió, y el bot encuentra el viaje del
 * conductor POR ESE NOMBRE. Si en el viaje dice «Pedro Perez» y el vínculo dice «Yojan», el bot no
 * tiene cómo saber que es el mismo, y los gastos que mande no se anotan. Por eso el formulario del
 * viaje avisa cuando lo escrito no es el nombre de ningún vinculado.
 *
 * Las reglas son una copia exacta de las del servidor (app/modules/telegram/nombres.py), para que
 * la pantalla no diga «no lo va a encontrar» de un nombre que el bot SÍ encuentra, ni al revés:
 *   1. Clave exacta (`claveConductor`: la de la caja, `claveDeNombre`, y además sin tildes:
 *      «Pedro Perez» y «Pedro Pérez» son el mismo conductor para el bot).
 *   2. Si no, coincidencia flexible: sin «don», «doña», «sr», «señor» al comienzo, un nombre es el
 *      comienzo del otro palabra por palabra («Don Pedro» ~ «Pedro»; «Ana» no ~ «Anabel»).
 *   3. Si la flexible da dos o más vinculados, no vale: el bot no escoge entre dos conductores.
 */

/**
 * La clave con la que el bot reconoce a un conductor: copia de `clave_conductor` del servidor
 * (app/modules/telegram/nombres.py). Es `claveDeNombre` (NFC, sin espacios de sobra, minúsculas)
 * y además SIN TILDES: «Pedro Perez» escrito en el celular y «Pedro Pérez» en el viaje son el mismo
 * conductor. Paso por paso como el servidor: NFC, espacios, minúsculas (con la «ß» como «ss», igual
 * que `casefold()` de Python), NFD y fuera las marcas (la tilde, la virgulilla de la ñ, la diéresis).
 */
export function claveConductor(nombre: string | null | undefined): string {
  return claveDeNombre(nombre).replace(/ß/g, 'ss').normalize('NFD').replace(/\p{Mn}/gu, '');
}

/** Solo al COMIENZO del nombre. «sr.» es la misma palabra con punto. Sin tildes, como la clave
 * («doña» → «dona»). */
const TRATAMIENTOS = new Set(['don', 'dona', 'sr', 'sr.', 'senor']);

/** Por debajo de este parecido no se sugiere ningún nombre (el mismo corte que difflib en U0). */
export const PARECIDO_MINIMO = 0.6;

/** «Don  Pedro Pérez» → ['pedro', 'perez']. Un nombre que es solo «Don» queda vacío. */
export function palabrasDeNombre(nombre: string | null | undefined): string[] {
  const palabras = claveConductor(nombre).split(' ').filter(Boolean);
  while (palabras.length && TRATAMIENTOS.has(palabras[0])) palabras.shift();
  return palabras;
}

/** Uno de los dos nombres es el comienzo del otro, palabra por palabra (regla 2). */
export function coincideFlexible(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = palabrasDeNombre(a);
  const pb = palabrasDeNombre(b);
  if (!pa.length || !pb.length) return false;
  const [corto, largo] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  return corto.every((palabra, i) => largo[i] === palabra);
}

/**
 * Qué tan parecidos son dos textos, de 0 a 1: el `ratio()` de `difflib.SequenceMatcher` de Python
 * (2 × letras en común ÷ letras de los dos), con el mismo método: el pedazo común más largo y,
 * a cada lado de él, lo mismo otra vez. Así «el más parecido» es el mismo que escogería el
 * servidor. Se compara letra por letra (Array.from), no por unidades de UTF-16.
 */
export function parecido(a: string, b: string): number {
  const la = Array.from(a);
  const lb = Array.from(b);
  const total = la.length + lb.length;
  if (!total) return 1;
  return (2 * letrasEnComun(la, 0, la.length, lb, 0, lb.length)) / total;
}

function letrasEnComun(a: string[], alo: number, ahi: number, b: string[], blo: number, bhi: number): number {
  // El pedazo común más largo; en un empate gana el que empieza antes en `a` (como difflib).
  let mejorI = alo;
  let mejorJ = blo;
  let mejorK = 0;
  let anterior = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const actual = new Map<number, number>();
    for (let j = blo; j < bhi; j++) {
      if (a[i] !== b[j]) continue;
      const k = (anterior.get(j - 1) ?? 0) + 1;
      actual.set(j, k);
      if (k > mejorK) {
        mejorI = i - k + 1;
        mejorJ = j - k + 1;
        mejorK = k;
      }
    }
    anterior = actual;
  }
  if (!mejorK) return 0;
  return (
    mejorK +
    letrasEnComun(a, alo, mejorI, b, blo, mejorJ) +
    letrasEnComun(a, mejorI + mejorK, ahi, b, mejorJ + mejorK, bhi)
  );
}

/**
 * ¿El bot le encontraría este viaje a algún conductor vinculado? Sí si la clave es la de un
 * vinculado, o si la coincidencia flexible da exactamente UNO (reglas 1 a 3).
 */
export function loEncuentraElBot(escrito: string | null | undefined, vinculados: readonly string[]): boolean {
  const clave = claveConductor(escrito);
  if (!clave) return false;
  if (vinculados.some((n) => claveConductor(n) === clave)) return true;
  return vinculados.filter((n) => coincideFlexible(escrito, n)).length === 1;
}

/** El vinculado más parecido a lo escrito (parecido ≥ 0,6), o null. */
export function vinculadoMasParecido(escrito: string | null | undefined, vinculados: readonly string[]): string | null {
  const clave = claveConductor(escrito);
  if (!clave) return null;
  let mejor: string | null = null;
  let mejorParecido = 0;
  for (const nombre of vinculados) {
    const p = parecido(clave, claveConductor(nombre));
    if (p >= PARECIDO_MINIMO && p > mejorParecido) {
      mejor = nombre;
      mejorParecido = p;
    }
  }
  return mejor;
}

/**
 * El aviso bajo «Conductor» del viaje, o null si no hay nada que decir. Solo avisa si la empresa
 * tiene conductores vinculados (si nadie usa el bot, el aviso sería ruido) y lo escrito no es el
 * nombre de ninguno, según las mismas reglas del bot. El campo sigue siendo opcional: esto no
 * impide guardar.
 */
export function avisoConductorSinTelegram(
  escrito: string | null | undefined,
  sugerencias: readonly SugerenciaConductorTransporte[],
): string | null {
  if (!claveConductor(escrito)) return null;
  const vinculados = sugerencias.filter((s) => s.vinculado).map((s) => s.nombre);
  if (!vinculados.length || loEncuentraElBot(escrito, vinculados)) return null;
  const sugerencia = vinculadoMasParecido(escrito, vinculados);
  return sugerencia
    ? `Ojo: ningún conductor vinculado a Telegram se llama así. Si es ${sugerencia}, escríbalo igual para que el bot le anote los gastos.`
    : 'Ojo: ningún conductor vinculado a Telegram se llama así. Si él manda los gastos por Telegram, escriba el nombre igual que en «Transporte › Telegram» para que el bot se los anote.';
}
