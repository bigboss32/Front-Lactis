/**
 * El aspecto común de las pantallas de transporte: las tarjetas de cifras, las tablas y las barras de
 * filtros. Vive en un solo sitio para que Viajes, Caja, Resumen y el detalle del viaje se vean como
 * una misma cosa, y para que el día que se quiera retocar no haya que acordarse de cuatro copias.
 *
 * Todo sale de las variables del tema (claro/oscuro y el color de la sección se siguen solos). Los
 * tonos «de dato» (deuda, por cobrar…) son colores de medio tono que se leen sobre fondo claro y
 * oscuro; el relleno de los iconos es translúcido, así que no hace falta una variante por tema.
 *
 * Uso: `styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, \`…lo propio de la pantalla…\`]`.
 */

/**
 * Tarjeta de cifra: un acento de color a la izquierda, un icono en un recuadro suave y el valor
 * grande. El tono sale de la clase `tono-*` de la tarjeta; si la cifra está en rojo (`.negativa`)
 * la tarjeta entera pasa al color de error, para que un número malo no pase desapercibido.
 */
export const ESTILOS_CIFRAS = `
  .total-card,
  .franja-item {
    --tono: var(--mat-sys-primary);
    position: relative;
    overflow: hidden;
    border-radius: 16px;
    border: 1px solid color-mix(in srgb, var(--tono) 28%, var(--mat-sys-outline-variant));
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--tono) 11%, transparent), transparent 65%),
      var(--mat-sys-surface-container-low);
    box-shadow: none;
    transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
  }
  .total-card::before,
  .franja-item::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 4px;
    background: var(--tono);
  }
  .total-card { height: 100%; padding: 16px 16px 14px 22px; }

  .tono-caja    { --tono: var(--mat-sys-primary); }
  .tono-ingreso { --tono: #2e9e5b; }
  .tono-gasto   { --tono: #e8710a; }
  .tono-deuda   { --tono: #d99a00; }
  .tono-cobrar  { --tono: #3b82f6; }
  .tono-neto    { --tono: #8b5cf6; }
  .tono-dato    { --tono: #0e9aa7; }
  .total-card:has(.negativa),
  .franja-item:has(.negativa) { --tono: var(--mat-sys-error); }

  .total-card .icono,
  .franja-item .icono {
    position: absolute;
    top: 12px;
    right: 12px;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    font-size: 20px;
    border-radius: 10px;
    color: var(--tono);
    background: color-mix(in srgb, var(--tono) 16%, transparent);
  }

  .total-card .titulo {
    margin: 0;
    padding-right: 44px;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--mat-sys-on-surface-variant);
  }
  .total-card .valor {
    margin: 6px 0 4px;
    font-size: 1.6rem;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }
  .total-card .sub {
    margin: 0;
    font-size: 0.78rem;
    line-height: 1.35;
    color: var(--mat-sys-on-surface-variant);
  }
  .total-card .enlace-valor { display: flex; align-items: center; gap: 6px; font-size: 1.05rem; }

  .negativa { color: var(--mat-sys-error); }

  /* Las tarjetas que son enlaces se levantan un poco al pasar el cursor. */
  .kpi-enlace {
    display: block;
    border-radius: 16px;
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .kpi-enlace:hover .total-card,
  .kpi-enlace:focus-visible .total-card {
    transform: translateY(-2px);
    box-shadow: var(--mat-sys-level3, 0 4px 8px 3px rgba(0, 0, 0, 0.15));
  }
  .kpi-enlace:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .total-card, .franja-item { transition: none; }
    .kpi-enlace:hover .total-card, .kpi-enlace:focus-visible .total-card { transform: none; }
  }

  /* En el celular las cifras van de a dos por fila (ver _transporte-movil.scss): la tarjeta se
     compacta para que quepan dos sin apretarse, y la cifra no se parte a media mitad. */
  @media (max-width: 700px) {
    .total-card { padding: 11px 10px 10px 16px; border-radius: 14px; }
    .total-card::before, .franja-item::before { width: 3px; }
    .total-card .icono, .franja-item .icono {
      top: 8px;
      right: 8px;
      width: 28px;
      height: 28px;
      font-size: 16px;
      border-radius: 8px;
    }
    .total-card .titulo { padding-right: 32px; font-size: 0.64rem; letter-spacing: 0.04em; line-height: 1.25; }
    .total-card .valor { margin: 4px 0 2px; font-size: 1.18rem; overflow-wrap: anywhere; }
    .total-card .sub {
      font-size: 0.7rem;
      line-height: 1.3;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .total-card .enlace-valor { font-size: 0.95rem; }
  }
`;

/**
 * Tablas: la tarjeta con borde fino en vez de sombra, el encabezado en versalitas pequeñas, las filas
 * que se iluminan con el color de la sección al pasar el cursor, y las cifras alineadas.
 */
export const ESTILOS_TABLAS = `
  .table-card {
    border-radius: 16px;
    border: 1px solid var(--mat-sys-outline-variant);
    box-shadow: none;
  }
  .table-card th.mat-mdc-header-cell {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--mat-sys-on-surface-variant);
  }
  /* Solo donde hay cursor: en pantalla táctil el «hover» se queda pegado tras tocar una fila. */
  @media (hover: hover) {
    .table-card tr.mat-mdc-row:hover td.mat-mdc-cell,
    .table-card tr.fila-click:hover td.mat-mdc-cell {
      background: color-mix(in srgb, var(--mat-sys-primary) 7%, transparent);
    }
  }
  .table-card td.mat-mdc-cell { font-variant-numeric: tabular-nums; }
`;

/** La barra de filtros como una tarjeta suave, para que no flote suelta sobre la página. */
export const ESTILOS_BARRA_FILTROS = `
  .page-toolbar {
    padding: 14px 16px 6px;
    border-radius: 16px;
    border: 1px solid var(--mat-sys-outline-variant);
    background: var(--mat-sys-surface-container-low);
  }
`;
