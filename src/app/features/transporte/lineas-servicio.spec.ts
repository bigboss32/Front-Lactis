import {
  UNIDADES,
  centavosDeLinea,
  infoUnidad,
  resumenDeProductos,
  totalDeLineas,
  valorDeLinea,
} from './lineas-servicio';

describe('lineas-servicio: valor de cada producto del flete', () => {
  it('cantidad × precio, en pesos', () => {
    expect(valorDeLinea(200, 5000)).toBe(1_000_000);
    expect(valorDeLinea(30, 1200)).toBe(36_000);
    expect(valorDeLinea(116, 1200)).toBe(139_200);
  });

  it('decimales sin errores de coma flotante', () => {
    expect(valorDeLinea(100.5, 242.76)).toBe(24_397.38); // el caso que ya existía en el formulario
    expect(valorDeLinea(33.33, 3.5)).toBe(116.66); // 116,655 → mitad al par
    expect(valorDeLinea(7, 0.33)).toBe(2.31);
    expect(valorDeLinea(0.1, 3)).toBe(0.3);
  });

  it('las mitades de centavo van al par, igual que el servidor (quantize de Python)', () => {
    expect(centavosDeLinea(33.33, 0.5)).toBe(1666); // 16,665 → 16,66
    expect(centavosDeLinea(33.35, 0.5)).toBe(1668); // 16,675 → 16,68
    expect(centavosDeLinea(0.01, 0.5)).toBe(0); // 0,005 → 0,00
    expect(centavosDeLinea(0.03, 0.5)).toBe(2); // 0,015 → 0,02
  });

  it('vacío, cero o negativo vale 0', () => {
    expect(valorDeLinea(null, 5000)).toBe(0);
    expect(valorDeLinea(200, null)).toBe(0);
    expect(valorDeLinea(0, 5000)).toBe(0);
    expect(valorDeLinea(-3, 5000)).toBe(0);
    expect(valorDeLinea(Number.NaN, 5000)).toBe(0);
  });

  it('el total suma los renglones en centavos', () => {
    expect(
      totalDeLineas([
        { cantidad: 200, precio: 5000 },
        { cantidad: 30, precio: 1200 },
      ]),
    ).toBe(1_036_000);
    expect(
      totalDeLineas([
        { cantidad: 0.1, precio: 1 },
        { cantidad: 0.2, precio: 1 },
      ]),
    ).toBe(0.3);
    expect(totalDeLineas([])).toBe(0);
  });
});

describe('lineas-servicio: unidades y texto resumen', () => {
  it('ofrece kilos, cajas, bultos, unidades y valor fijo', () => {
    expect(UNIDADES.map((u) => u.valor)).toEqual(['kg', 'caja', 'bulto', 'unidad', 'fijo']);
  });

  it('una unidad desconocida se trata como kilos', () => {
    expect(infoUnidad('caja').corta).toBe('cajas');
    expect(infoUnidad('rara').valor).toBe('kg');
    expect(infoUnidad(null).valor).toBe('kg');
  });

  it('el resumen une nombres distintos con « + » y limpia espacios', () => {
    expect(resumenDeProductos(['  Cajas de   tomate ', 'Queso', 'Cajas de tomate', ''])).toBe(
      'Cajas de tomate + Queso',
    );
  });

  it('el resumen se corta a 200 caracteres con puntos suspensivos', () => {
    const largo = resumenDeProductos(['a'.repeat(150), 'b'.repeat(150)]);
    expect(largo.length).toBe(200);
    expect(largo.endsWith('…')).toBeTrue();
  });
});
