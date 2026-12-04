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
 * Tarjeta de cifra: sobria a propósito, igual para todas. Sin color por tipo de dato, sin icono y sin
 * degradado: con cuatro o cinco tarjetas de colores distintos la pantalla se veía «sucia» y el color
 * dejaba de decir nada. El color queda solo para lo que significa algo: una cifra mala va en rojo
 * (`.negativa`). La etiqueta arriba, la cifra grande y, solo si hace falta, UNA línea corta debajo.
 *
 * Las clases `tono-*` que todavía lleven las plantillas ya no pintan nada.
 */
export const ESTILOS_CIFRAS = `
  .total-card,
  .franja-item {
    position: relative;
    border-radius: 12px;
    border: 1px solid var(--mat-sys-outline-variant);
    background: var(--mat-sys-surface-container-low);
    box-shadow: none;
    transition: border-color 0.15s ease;
  }
  .total-card { height: 100%; padding: 14px 16px; box-sizing: border-box; }

  /* El icono decorativo de la tarjeta ya no se muestra: era ruido de color. */
  .total-card .icono,
  .franja-item .icono { display: none; }

  .total-card .titulo {
    margin: 0;
    font-size: 0.82rem;
    font-weight: 500;
    line-height: 1.3;
    color: var(--mat-sys-on-surface-variant);
  }
  .total-card .valor {
    margin: 4px 0 0;
    font-size: 1.5rem;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }
  .total-card .sub {
    margin: 4px 0 0;
    font-size: 0.78rem;
    line-height: 1.35;
    color: var(--mat-sys-on-surface-variant);
  }
  .total-card .enlace-valor {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 1rem;
    color: var(--mat-sys-primary);
  }

  .negativa { color: var(--mat-sys-error); }

  /* Las tarjetas que son enlaces marcan el borde al pasar el cursor. */
  .kpi-enlace {
    display: block;
    border-radius: 12px;
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .kpi-enlace:hover .total-card,
  .kpi-enlace:focus-visible .total-card { border-color: var(--mat-sys-primary); }
  .kpi-enlace:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 2px; }

  @media (prefers-reduced-motion: reduce) {
    .total-card, .franja-item { transition: none; }
  }

  /* En el celular las cifras van de a dos por fila (ver _transporte-movil.scss): la tarjeta se
     compacta para que quepan dos sin apretarse, y la cifra no se parte a media mitad. */
  @media (max-width: 700px) {
    .total-card { padding: 10px 12px; }
    .total-card .titulo { font-size: 0.74rem; line-height: 1.25; }
    .total-card .valor { margin-top: 2px; font-size: 1.15rem; overflow-wrap: anywhere; }
    .total-card .sub {
      font-size: 0.7rem;
      line-height: 1.3;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .total-card .enlace-valor { font-size: 0.95rem; }
  }
`;

/**
 * Tablas: la tarjeta con borde fino en vez de sombra, el encabezado en letra normal (en mayúsculas
 * sostenidas cada columna «gritaba»), las filas que se iluminan con el color de la sección al pasar el
 * cursor, y las cifras alineadas.
 */
export const ESTILOS_TABLAS = `
  .table-card {
    border-radius: 12px;
    border: 1px solid var(--mat-sys-outline-variant);
    box-shadow: none;
  }
  .table-card th.mat-mdc-header-cell {
    font-size: 0.8rem;
    font-weight: 600;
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

/**
 * La barra de filtros: un fondo suave sin borde, para que se lea como «herramientas» y no como un
 * dato más. Los campos van compactos (densidad en _transporte-comun.scss).
 */
export const ESTILOS_BARRA_FILTROS = `
  .page-toolbar {
    padding: 10px 12px 2px;
    border-radius: 12px;
    background: var(--mat-sys-surface-container-low);
  }
`;
