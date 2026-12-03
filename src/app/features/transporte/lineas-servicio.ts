import { UnidadLinea } from '../../core/models';

/**
 * Los productos de un flete («200 cajas de tomate a $5.000 + 30 kg de queso a $1.200»): las
 * unidades que se ofrecen, el cálculo del valor de cada renglón y el texto resumen.
 *
 * El valor de cada renglón se calcula AQUÍ solo para mostrarlo mientras se escribe; el que manda
 * (y el que queda guardado) es el del servidor. Por eso se hace igual que él: cantidad × precio con
 * dos decimales, redondeando las mitades al par (el `quantize` de Python), y con enteros para que
 * ni un centavo dependa de la coma flotante.
 */

export interface UnidadInfo {
  valor: UnidadLinea;
  /** Como se lee en el selector. */
  nombre: string;
  /** Detrás de una cantidad: «200 cajas». Vacío en «fijo». */
  corta: string;
  /** Rótulo del precio de esa unidad. */
  precio: string;
  /** Rótulo de la cantidad de esa unidad. */
  cantidad: string;
}

export const UNIDADES: readonly UnidadInfo[] = [
  { valor: 'kg', nombre: 'Kilos', corta: 'kg', precio: 'Precio por kilo', cantidad: 'Kilos' },
  { valor: 'caja', nombre: 'Cajas', corta: 'cajas', precio: 'Precio por caja', cantidad: 'Cajas' },
  { valor: 'bulto', nombre: 'Bultos', corta: 'bultos', precio: 'Precio por bulto', cantidad: 'Bultos' },
  { valor: 'unidad', nombre: 'Unidades', corta: 'unid.', precio: 'Precio por unidad', cantidad: 'Unidades' },
  { valor: 'fijo', nombre: 'Valor fijo (sin cantidad)', corta: '', precio: 'Valor acordado', cantidad: '' },
];

/** La unidad que se pide; si llega algo desconocido del servidor se trata como kilos. */
export function infoUnidad(unidad: string | null | undefined): UnidadInfo {
  return UNIDADES.find((u) => u.valor === unidad) ?? UNIDADES[0];
}

const MAX_DESCRIPCION_SERVICIO = 200;

/** Centésimas enteras de un número (2 decimales de precisión, como las columnas del servidor). */
function centesimas(n: number | null | undefined): number {
  const x = Number(n ?? 0);
  return Number.isFinite(x) ? Math.round(x * 100) : 0;
}

/**
 * Valor de un renglón en CENTAVOS (entero): cantidad × precio a dos decimales, mitades al par.
 * Vacío o no positivo → 0.
 */
export function centavosDeLinea(cantidad: number | null | undefined, precio: number | null | undefined): number {
  const c = centesimas(cantidad);
  const p = centesimas(precio);
  if (c <= 0 || p <= 0) return 0;
  // (cantidad×100) × (precio×100) = valor × 10.000, un entero exacto.
  const diezmilesimas = c * p;
  let centavos = Math.floor(diezmilesimas / 100);
  const resto = diezmilesimas - centavos * 100;
  if (resto > 50 || (resto === 50 && centavos % 2 === 1)) centavos += 1;
  return centavos;
}

/** Valor de un renglón en pesos (con centavos). */
export function valorDeLinea(cantidad: number | null | undefined, precio: number | null | undefined): number {
  return centavosDeLinea(cantidad, precio) / 100;
}

/** Suma exacta de los renglones (en centavos, así que 0,1 + 0,2 da 0,3). */
export function totalDeLineas(
  lineas: ReadonlyArray<{ cantidad: number | null; precio: number | null }>,
): number {
  return lineas.reduce((s, l) => s + centavosDeLinea(l.cantidad, l.precio), 0) / 100;
}

/**
 * Texto corto del servicio: los nombres de los productos, sin repetir, unidos con « + » y cortados
 * a lo que cabe en la descripción del servicio. El servidor arma el suyo; este solo es el respaldo
 * que se manda por si el campo es obligatorio.
 */
export function resumenDeProductos(descripciones: readonly string[]): string {
  const vistos: string[] = [];
  for (const d of descripciones) {
    const limpio = d.trim().replace(/\s+/g, ' ');
    if (limpio && !vistos.includes(limpio)) vistos.push(limpio);
  }
  const texto = vistos.join(' + ');
  return texto.length > MAX_DESCRIPCION_SERVICIO
    ? texto.slice(0, MAX_DESCRIPCION_SERVICIO - 1) + '…'
    : texto;
}
