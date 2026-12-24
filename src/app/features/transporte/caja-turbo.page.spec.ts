import { OverlayContainer } from '@angular/cdk/overlay';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AbstractControl } from '@angular/forms';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CajaTurbo,
  CuadreCaja,
  DeudaTurbo,
  MovimientoTurbo,
  Page,
  PuntoCajaTurbo,
  Vehiculo,
} from '../../core/models';
import { AppChart } from '../../shared/chart';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { CajaTurboPage } from './caja-turbo.page';
import { CajaTurboService } from './caja.service';
import { CuadreCajaDialog } from './cuadre-caja.dialog';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * Lo barato de la página «Caja y deudas»: que pinte las cifras tal como las manda el servidor,
 * que el desglose de deudas sume el total, que un saldo negativo se vea (y no se pueda «pagar»),
 * que un fallo de red NO se lea como "caja en cero" y que una respuesta vieja no pise la nueva.
 *
 * Y la presentación: lo que no dice nada no se pinta (renglones en $0, columnas vacías, el vehículo
 * cuando hay uno solo) sin que lo que SE VE deje de sumar exacto la cifra grande, y las acciones
 * que se movieron al menú «Más» siguen haciendo lo mismo, con el mismo permiso.
 */

const QUESERA: DeudaTurbo = {
  contraparte: 'quesera',
  nombre: null,
  prestado: '300000',
  gastos_pagados: '0',
  pagado: '50000',
  saldo: '250000',
};
const YOJAN: DeudaTurbo = {
  contraparte: 'conductor',
  nombre: 'Yojan Pérez',
  prestado: '0',
  gastos_pagados: '120000',
  pagado: '0',
  saldo: '120000',
};
/**
 * A Pedro la turbo le pagó de más: el saldo es negativo. No va en «Lo que debe la turbo» sino en
 * «Lo que le deben a la turbo» (el servidor lo suma en `total_le_deben`, no en `total_deuda`).
 */
const PEDRO: DeudaTurbo = {
  contraparte: 'conductor',
  nombre: 'Pedro',
  prestado: '0',
  gastos_pagados: '10000',
  pagado: '40000',
  saldo: '-30000',
};

const SERIE: PuntoCajaTurbo[] = [
  {
    periodo: '2026-03-01',
    entradas: '1100000',
    salidas: '350000',
    saldo: '850000',
    deuda: '340000',
    egresos_por_rubro: { combustible: '200000' },
  },
];

function cajaCon(deudas: DeudaTurbo[], extra: Partial<CajaTurbo> = {}): CajaTurbo {
  // Como el servidor: lo que le deben a la turbo (saldos negativos) va aparte y no le resta a lo que
  // debe. La posición no cambia: + lo que le deben − (lo que debe + lo mismo).
  const leDebenCts = deudas.reduce((suma, d) => suma + Math.min(0, Math.round(Number(d.saldo) * 100)), 0) * -1;
  return {
    desde: '2026-03-01',
    hasta: '2026-03-31',
    vehiculo_id: null,
    granularidad: 'dia',
    caja_inicial: '100000',
    entradas: { cobros_fletes: '800000', prestamos: '300000', aportes: '0', total: '1100000' },
    salidas: {
      gastos: '200000',
      pago_conductores: '100000',
      mantenimientos: '0',
      documentos: '0',
      pagos_deudas: '50000',
      retiros: '0',
      total: '350000',
    },
    variacion: '750000',
    caja_final: '850000',
    egresos_por_pagador: { caja: '300000', conductor: '120000', quesera: '0', total: '420000' },
    estado: {
      hasta: '2026-03-31',
      vehiculo_id: null,
      caja: '850000',
      deudas,
      total_deuda: String(340000 + leDebenCts / 100),
      total_le_deben: String(leDebenCts / 100),
      por_cobrar: '200000',
      posicion_neta: '710000',
    },
    serie: SERIE,
    ...extra,
  };
}

const CAJA = cajaCon([QUESERA, YOJAN, PEDRO]);

const MOVIMIENTO: MovimientoTurbo = {
  id: 'mov-1',
  empresa_id: 'emp-1',
  estado: 'activo',
  created_at: '2026-03-02T00:00:00Z',
  updated_at: '2026-03-02T00:00:00Z',
  vehiculo_id: 'veh-1',
  vehiculo_placa: 'ABC123',
  vehiculo_nombre: 'La turbo',
  fecha: '2026-03-02',
  tipo: 'prestamo',
  contraparte: 'conductor',
  contraparte_nombre: 'Yojan Pérez',
  valor: '120000',
  metodo: 'efectivo',
  concepto: 'Arreglo de la llanta',
};

/** El camión del dueño: el único vehículo activo en la vida real. */
const VEHICULO: Vehiculo = {
  id: 'veh-1',
  empresa_id: 'emp-1',
  estado: 'activo',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  placa: 'ABC123',
  nombre: 'La turbo',
  marca: null,
  linea: null,
  anio: null,
  capacidad_kg: null,
  tarifa_kilo: '0',
  odometro_actual: '0',
  observaciones: null,
};
const OTRO_VEHICULO: Vehiculo = { ...VEHICULO, id: 'veh-2', placa: 'XYZ789', nombre: null };

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class ServicioFalso {
  respuestaCaja: Observable<CajaTurbo> = of(CAJA);
  respuestaMovimientos: Observable<Page<MovimientoTurbo>> = of(pagina([MOVIMIENTO]));
  caja = jasmine.createSpy('caja').and.callFake((): Observable<CajaTurbo> => this.respuestaCaja);
  movimientos = jasmine
    .createSpy('movimientos')
    .and.callFake((): Observable<Page<MovimientoTurbo>> => this.respuestaMovimientos);
  eliminarMovimiento = jasmine.createSpy('eliminarMovimiento').and.returnValue(of(undefined));
}

/** La gráfica real dibuja en un canvas; aquí basta con saber qué datos le llegan. */
@Component({ selector: 'app-chart', template: '' })
class GraficaFalsa {
  readonly type = input.required<string>();
  readonly data = input.required<unknown>();
  readonly options = input<unknown>({});
}

describe('CajaTurboPage', () => {
  let fixture: ComponentFixture<CajaTurboPage>;
  let componente: CajaTurboPage;
  let servicio: ServicioFalso;
  let dialogoAbierto: jasmine.Spy;
  let avisar: jasmine.Spy;
  /** Lo que responde cada diálogo al cerrarse. */
  let alCerrar: {
    movimiento: MovimientoTurbo | undefined;
    confirmar: boolean;
    cuadre: CuadreCaja | undefined;
  };
  /** ¿El usuario tiene transporte:crear? (Los demás permisos, siempre.) Se cambia ANTES de `armar`. */
  let puedeCrear: boolean;
  /**
   * Los vehículos activos que devuelve el servicio (por omisión ninguno, como antes), o un Error si
   * la lista no se puede traer. Se cambia ANTES de `armar`.
   */
  let vehiculosActivos: Vehiculo[] | Error;
  /** Los filtros que «recuerda» la sesión: `vincular` los restaura sin avisar, como el de verdad. */
  let filtrosGuardados: Record<string, unknown>;
  beforeEach(() => {
    puedeCrear = true;
    vehiculosActivos = [];
    filtrosGuardados = {};
  });

  const armar = async (preparar?: (s: ServicioFalso) => void): Promise<void> => {
    servicio = new ServicioFalso();
    preparar?.(servicio);
    alCerrar = { movimiento: undefined, confirmar: true, cuadre: undefined };
    avisar = jasmine.createSpy('open');
    dialogoAbierto = jasmine.createSpy('open').and.callFake((cual: unknown) => ({
      afterClosed: () =>
        of(
          cual === ConfirmDialog
            ? alCerrar.confirmar
            : cual === CuadreCajaDialog
              ? alCerrar.cuadre
              : alCerrar.movimiento,
        ),
    }));
    TestBed.overrideComponent(CajaTurboPage, {
      remove: { imports: [AppChart] },
      add: { imports: [GraficaFalsa] },
    });
    await TestBed.configureTestingModule({
      imports: [CajaTurboPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: CajaTurboService, useValue: servicio },
        {
          provide: VehiculosService,
          useValue: {
            list: () => {
              const lista = vehiculosActivos;
              return lista instanceof Error
                ? throwError(() => lista)
                : of({ items: lista, total: lista.length, page: 1, page_size: 100, pages: 1 });
            },
          },
        },
        { provide: MatDialog, useValue: { open: dialogoAbierto } },
        { provide: MatSnackBar, useValue: { open: avisar } },
        {
          provide: EstadoFiltrosService,
          useValue: {
            vincular: (_clave: string, controles: Record<string, AbstractControl>) => {
              for (const [nombre, valor] of Object.entries(filtrosGuardados)) {
                controles[nombre]?.setValue(valor, { emitEvent: false });
              }
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (_modulo: string, accion?: string) => accion !== 'crear' || puedeCrear,
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CajaTurboPage);
    componente = fixture.componentInstance;
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const limpio = (texto: string | null): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const texto = (): string => limpio(fixture.nativeElement.textContent);

  /** De una cifra como se lee («$ 1.100.000», «+ $ 20.000,50», «-$ 30.000») a centavos enteros, con su signo. */
  const aCentavos = (cifra: string): number =>
    Math.round(Number(cifra.replace(/[^\d,-]/g, '').replace(',', '.')) * 100);

  /** La tarjeta de cifra con ese título. */
  const tarjeta = (titulo: string): HTMLElement => {
    const encontrada = (Array.from(fixture.nativeElement.querySelectorAll('.total-card')) as HTMLElement[]).find(
      (t) => limpio(t.querySelector('.titulo')?.textContent ?? null) === titulo,
    );
    expect(encontrada).withContext(titulo).toBeDefined();
    return encontrada!;
  };
  const valorDe = (titulo: string): string => limpio(tarjeta(titulo).querySelector('.valor')?.textContent ?? null);
  const subDe = (titulo: string): string | null => {
    const sub = tarjeta(titulo).querySelector('.sub');
    return sub ? limpio(sub.textContent) : null;
  };

  /** Las celdas de una fila de la tabla de deudas, como se leen. */
  const filaDeDeuda = (i: number): string[] =>
    Array.from(
      (fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-row')[i] as HTMLElement)
        .querySelectorAll('td'),
    ).map((td) => limpio((td as HTMLElement).textContent));

  const pieDeDeudas = (): string[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-footer-row td'),
    ).map((td) => limpio((td as HTMLElement).textContent));

  /** Lo que suman, en centavos, los saldos de las filas que se ven (solo la cifra, sin su rótulo). */
  const centavosDeLosSaldos = (): number =>
    (
      Array.from(
        fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-row td.deuda-saldo > span:first-child'),
      ) as HTMLElement[]
    ).reduce((suma, span) => suma + aCentavos(limpio(span.textContent)), 0);

  /** El valor de un renglón de las tablas de flujo, buscado por su rótulo (null si no se pinta). */
  const valorDelFlujo = (rotulo: string): string | null => {
    const fila = (
      Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[]
    ).find((tr) => limpio(tr.querySelector('th')?.textContent ?? null) === rotulo);
    return fila ? limpio(fila.querySelector('td')?.textContent ?? null) : null;
  };

  /** Los valores de todos los renglones con ese rótulo (las entradas primero, luego las salidas). */
  const valoresDelFlujo = (rotulo: string): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[])
      .filter((tr) => limpio(tr.querySelector('th')?.textContent ?? null) === rotulo)
      .map((tr) => limpio(tr.querySelector('td')?.textContent ?? null));

  /** Los rótulos de «Cómo se movió la caja», en el orden en que se leen. */
  const rotulosDelFlujo = (): string[] =>
    (
      Array.from(
        fixture.nativeElement.querySelectorAll('.flujo-card:not(.pagadores-card) table.flujo tr'),
      ) as HTMLElement[]
    )
      .map((tr) => limpio(tr.querySelector('th')?.textContent ?? null))
      .filter((rotulo) => rotulo !== '');

  /**
   * Lo que suman, en centavos, los renglones que SE VEN de un grupo («Entradas» o «Salidas») hasta
   * su total. Sin el título del grupo (el grupo entero en $0) no hay renglones: 0.
   */
  const centavosDelGrupo = (grupo: string): number => {
    const filas = Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[];
    const desde = filas.findIndex((tr) => limpio(tr.textContent) === grupo);
    if (desde < 0) return 0;
    let suma = 0;
    for (const tr of filas.slice(desde + 1)) {
      if (tr.classList.contains('subtotal')) break;
      suma += aCentavos(limpio(tr.querySelector('td')?.textContent ?? null));
    }
    return suma;
  };

  /** Lo que suman, en centavos, los renglones que se ven de «¿Quién puso la plata de los gastos?» (sin el total). */
  const centavosDePagadores = (): number =>
    (
      Array.from(
        fixture.nativeElement.querySelectorAll('.pagadores-card table.flujo tr:not(.total)'),
      ) as HTMLElement[]
    ).reduce((suma, tr) => suma + aCentavos(limpio(tr.querySelector('td')?.textContent ?? null)), 0);

  const botonesPagar = (): HTMLButtonElement[] =>
    (
      Array.from(fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-row button')) as HTMLButtonElement[]
    ).filter((b) => limpio(b.textContent) === 'Pagar');

  /** Un botón del encabezado por su texto (sin el nombre del icono que lo acompaña). */
  const botonDelEncabezado = (rotulo: string): HTMLButtonElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('app-page-header button')) as HTMLButtonElement[]).find(
      (b) => limpio(b.querySelector('.mdc-button__label')?.textContent ?? null) === rotulo,
    );

  const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();

  /** Abre el menú «Más» del encabezado y devuelve la opción con esa clase (las opciones viven en el overlay). */
  const opcionDelMenu = async (clase: string): Promise<HTMLButtonElement> => {
    const disparador = botonDelEncabezado('Más');
    expect(disparador).withContext('botón «Más»').toBeDefined();
    disparador!.click();
    await estabilizar();
    const opciones = Array.from(overlay().querySelectorAll(`.mat-mdc-menu-panel .${clase}`)) as HTMLButtonElement[];
    expect(opciones.length).withContext(clase).toBeGreaterThan(0);
    return opciones[opciones.length - 1];
  };

  const campoVehiculo = (): HTMLElement | null => fixture.nativeElement.querySelector('.campo-vehiculo');
  const encabezadosDeMovimientos = (): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll('.mov-card th.mat-mdc-header-cell')) as HTMLElement[]).map(
      (th) => limpio(th.textContent),
    );

  it('pide la caja del mes en curso y pinta las cifras tal como las manda el servidor', async () => {
    await armar();
    const [desde, hasta] = servicio.caja.calls.mostRecent().args as string[];
    expect(desde).toMatch(/^\d{4}-\d{2}-01$/);
    expect(hasta).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const t = texto();
    expect(t).toContain('Caja de la turbo');
    expect(t).toContain('$ 850.000');
    expect(t).toContain('Debe la turbo');
    expect(t).toContain('$ 370.000');
    // Lo que Pedro le debe a la turbo va aparte, no le resta a lo que ella debe
    expect(t).toContain('Le deben a la turbo');
    expect(t).toContain('$ 30.000');
    expect(t).toContain('Por cobrar');
    expect(t).toContain('$ 200.000');
    expect(t).toContain('Si cobra y paga todo, quedaría');
    expect(t).toContain('$ 710.000');
    expect(t).not.toContain('Posición neta');
  });

  /** Los títulos de las cuatro cifras, en el orden en que se leen. */
  const titulosDeLasCifras = (): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll('.kpi-grid .total-card .titulo')) as HTMLElement[]).map(
      (p) => limpio(p.textContent),
    );
  const lineaDeCorte = (): string => limpio(fixture.nativeElement.querySelector('.corte-kpi')?.textContent ?? null);

  it('las cuatro cifras van en el orden de la cuenta: caja + por cobrar − lo que debe = lo que quedaría', async () => {
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, YOJAN]))));
    expect(titulosDeLasCifras()).toEqual([
      'Caja de la turbo',
      'Por cobrar',
      'Debe la turbo',
      'Si cobra y paga todo, quedaría',
    ]);
  });

  it('si le deben a la turbo, esa cifra se suma antes de lo que debe', async () => {
    await armar();
    expect(titulosDeLasCifras()).toEqual([
      'Caja de la turbo',
      'Por cobrar',
      'Le deben a la turbo',
      'Debe la turbo',
      'Si cobra y paga todo, quedaría',
    ]);
    expect(subDe('Si cobra y paga todo, quedaría')).toBe(
      'Caja + por cobrar + lo que le deben − lo que debe',
    );
    // 850.000 + 200.000 + 30.000 − 370.000 = 710.000
    expect(
      aCentavos(valorDe('Caja de la turbo')) + aCentavos(valorDe('Por cobrar')) +
        aCentavos(valorDe('Le deben a la turbo')) - aCentavos(valorDe('Debe la turbo')),
    ).toBe(aCentavos(valorDe('Si cobra y paga todo, quedaría')));
    expect(fixture.nativeElement.querySelector('.no-cuadra-kpi')).toBeNull();
  });

  it('cada cifra lleva el signo de la cuenta y el color solo dice algo: lo por cobrar en ámbar, lo que quedaría en verde', async () => {
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, YOJAN]))));
    const signos = (Array.from(fixture.nativeElement.querySelectorAll('.hero-caja .kpi-grid > *')) as HTMLElement[]).map(
      (el) => el.getAttribute('data-op'),
    );
    expect(signos).toEqual([null, '+', '−', '=']);
    expect(tarjeta('Por cobrar').querySelector('.valor')!.classList).toContain('pendiente');
    // 850.000 + 200.000 − 340.000 = 710.000: positivo, en verde.
    const quedaria = tarjeta('Si cobra y paga todo, quedaría');
    expect(quedaria.classList).toContain('cifra-final');
    expect(quedaria.querySelector('.valor')!.classList).toContain('positiva');
    expect(quedaria.querySelector('.valor')!.classList).not.toContain('negativa');
    // Ni la caja ni lo que debe llevan color mientras no sean una cifra mala.
    expect(tarjeta('Caja de la turbo').querySelector('.valor')!.className).not.toMatch(/positiva|pendiente|negativa/);
    expect(tarjeta('Debe la turbo').querySelector('.valor')!.className).not.toMatch(/positiva|pendiente|negativa/);
  });

  it('la tabla «Lo que debe la turbo» va justo debajo de las cifras, antes de «Cómo se movió la caja»', async () => {
    await armar();
    // Las cifras van en la tarjeta principal (.hero-caja), y la tabla justo después de ella.
    const kpis = fixture.nativeElement.querySelector('.kpi-grid') as HTMLElement;
    const tarjeta = kpis.closest('.hero-caja') as HTMLElement;
    expect(tarjeta).not.toBeNull();
    expect((tarjeta.nextElementSibling as HTMLElement).classList).toContain('deudas-card');
    const deudas = fixture.nativeElement.querySelector('.deudas-card') as HTMLElement;
    // Si alguien le debe a la turbo, su tabla va justo después, y luego el flujo
    const leDeben = deudas.nextElementSibling as HTMLElement;
    expect(leDeben.classList).toContain('le-deben-card');
    expect((leDeben.nextElementSibling as HTMLElement).classList).toContain('fila-flujo');
  });

  it('con la fecha final antes de hoy, la línea de las cifras dice a qué fecha son y que no es hoy', async () => {
    await armar(); // la caja de prueba va hasta el 31/03/2026, antes de hoy
    expect(lineaDeCorte()).toBe(
      'Cómo estaba la turbo al 31/03/2026 — no es hoy: para ver hoy, ponga la fecha final en hoy.',
    );
    // La línea va antes de las cifras, y la tarjeta de la caja ya no repite la fecha.
    expect((fixture.nativeElement.querySelector('.corte-kpi') as HTMLElement).nextElementSibling?.classList).toContain(
      'kpi-grid',
    );
    expect(subDe('Caja de la turbo')).toBeNull();
  });

  it('con la fecha final en hoy, la línea de las cifras no dice «no es hoy»', async () => {
    const hoy = dateToIso(hoyDate());
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, YOJAN, PEDRO], { hasta: hoy }))));
    expect(lineaDeCorte()).toBe(`Cómo está la turbo hoy, ${comoFecha(hoy)}`);
    expect(texto()).not.toContain('no es hoy');
  });

  it('con la fecha final después de hoy, la línea no dice «estaba» (esa fecha aún no llega) y avisa que no es hoy', async () => {
    const manana = hoyDate();
    manana.setDate(manana.getDate() + 1);
    const iso = dateToIso(manana) as string;
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, YOJAN, PEDRO], { hasta: iso }))));
    expect(lineaDeCorte()).toBe(
      `Cómo quedaría la turbo al ${comoFecha(iso)}, según lo anotado — no es hoy: para ver hoy, ponga la fecha final en hoy.`,
    );
    expect(lineaDeCorte()).not.toContain('estaba');
  });

  it('las cifras: la deuda sin renglón, lo por cobrar lleva a la cartera y «Si cobra y paga todo» con su cuenta', async () => {
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, YOJAN]))));
    expect(valorDe('Caja de la turbo')).toBe('$ 850.000');
    // La fecha de corte va en la línea de encima de las cifras, no en la tarjeta.
    expect(subDe('Caja de la turbo')).toBeNull();
    // El detalle por persona está en la tabla de abajo; lo por cobrar, en la cartera (la tarjeta lleva allá y lo dice).
    expect(subDe('Debe la turbo')).toBeNull();
    expect(subDe('Por cobrar')).toBe('Ver la cartera →');
    expect(tarjeta('Por cobrar').closest('a.kpi-enlace')?.getAttribute('href')).toBe('/transporte/cartera');
    // La cuenta es exacta con las otras tres cifras: 850.000 + 200.000 − 340.000.
    expect(subDe('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar − lo que debe');
    expect(
      aCentavos(valorDe('Caja de la turbo')) + aCentavos(valorDe('Por cobrar')) - aCentavos(valorDe('Debe la turbo')),
    ).toBe(aCentavos(valorDe('Si cobra y paga todo, quedaría')));
    // Sin iconos de adorno ni un color por tarjeta.
    expect(fixture.nativeElement.querySelector('.kpi-grid .icono')).toBeNull();
    expect(fixture.nativeElement.querySelector('[class*="tono-"]')).toBeNull();
  });

  it('el flujo se lee de arriba abajo: caja al empezar + entradas − salidas = caja al final', async () => {
    await armar();
    expect(valorDelFlujo('Caja al empezar')).toBe('$ 100.000');
    expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.100.000');
    expect(valorDelFlujo('Total salidas')).toBe('− $ 350.000');
    expect(valorDelFlujo('Caja al final')).toBe('$ 850.000');
    // Cada desglose es lo que dice el servidor, sin recalcular nada.
    expect(valorDelFlujo('Cobros de fletes')).toBe('$ 800.000');
    expect(valorDelFlujo('Pagos de deudas (quesera, administrador, conductores y fiados)')).toBe('$ 50.000');
    // 100.000 + 1.100.000 − 350.000 = 850.000
    expect(
      aCentavos(valorDelFlujo('Caja al empezar')!) +
        aCentavos(valorDelFlujo('Total entradas')!) -
        aCentavos(valorDelFlujo('Total salidas')!),
    ).toBe(aCentavos(valorDelFlujo('Caja al final')!));
  });

  it('el flujo esconde los renglones en $0 y lo que se ve suma exacto cada total', async () => {
    await armar();
    expect(rotulosDelFlujo()).toEqual([
      'Caja al empezar',
      'Entradas',
      'Cobros de fletes',
      'Préstamos recibidos',
      'Total entradas',
      'Salidas',
      'Gastos del vehículo (los que pagó la caja)',
      'Pago a conductores',
      'Pagos de deudas (quesera, administrador, conductores y fiados)',
      'Total salidas',
      'Caja al final',
    ]);
    // Aportes, mantenimientos, documentos y retiros venían en $0: no se pintan…
    for (const rotulo of ['Aportes (plata que no se devuelve)', 'Mantenimientos', 'Documentos', 'Retiros']) {
      expect(valorDelFlujo(rotulo)).withContext(rotulo).toBeNull();
    }
    // …y lo que queda sigue sumando exacto el total del servidor.
    expect(centavosDelGrupo('Entradas')).toBe(aCentavos(valorDelFlujo('Total entradas')!));
    expect(centavosDelGrupo('Salidas')).toBe(aCentavos(valorDelFlujo('Total salidas')!));
    expect(texto()).not.toContain('No cuadra');
  });

  it('si un grupo entero está en $0 queda solo su total (sin título ni renglones en cero)', async () => {
    await armar((s) => {
      s.respuestaCaja = of(
        cajaCon([QUESERA], {
          caja_inicial: '600000',
          entradas: { cobros_fletes: '0', prestamos: '0', aportes: '0', ajustes: '0', total: '0' },
          variacion: '-350000',
          caja_final: '250000',
        }),
      );
    });
    expect(rotulosDelFlujo()).toEqual([
      'Caja al empezar',
      'Total entradas',
      'Salidas',
      'Gastos del vehículo (los que pagó la caja)',
      'Pago a conductores',
      'Pagos de deudas (quesera, administrador, conductores y fiados)',
      'Total salidas',
      'Caja al final',
    ]);
    expect(valorDelFlujo('Total entradas')).toBe('+ $ 0');
    expect(centavosDelGrupo('Entradas')).toBe(0);
    expect(centavosDelGrupo('Salidas')).toBe(35000000);
    // 600.000 + 0 − 350.000 = 250.000
    expect(valorDelFlujo('Caja al final')).toBe('$ 250.000');
    expect(texto()).not.toContain('No cuadra');
  });

  it('las explicaciones del flujo van plegadas («¿Cómo se calcula?») y siguen en la página', async () => {
    await armar();
    const plegada = fixture.nativeElement.querySelector(
      '.flujo-card:not(.pagadores-card) details.explicacion',
    ) as HTMLDetailsElement | null;
    expect(plegada).not.toBeNull();
    expect(plegada!.open).toBeFalse();
    expect(limpio(plegada!.querySelector('summary')!.textContent)).toBe('¿Cómo se calcula?');
    expect(limpio(plegada!.textContent)).toContain('Caja al final = caja al empezar + entradas − salidas.');
    // A la vista, fuera del plegado, solo queda la línea del período.
    const sueltos = Array.from(
      fixture.nativeElement.querySelectorAll('.flujo-card:not(.pagadores-card) > p'),
    ) as HTMLElement[];
    expect(sueltos.map((p) => limpio(p.textContent))).toEqual(['Del 01/03/2026 al 31/03/2026']);
  });

  it('con la caja en rojo la explicación plegada dice por qué, y la línea de las cifras sigue con su fecha', async () => {
    await armar((s) => {
      const base = cajaCon([QUESERA]);
      s.respuestaCaja = of({
        ...base,
        caja_final: '-50000',
        estado: { ...base.estado, caja: '-50000', posicion_neta: '-190000' },
      });
    });
    expect(tarjeta('Caja de la turbo').querySelector('.valor')!.classList).toContain('negativa');
    expect(lineaDeCorte()).toContain('Cómo estaba la turbo al 31/03/2026');
    const plegada = fixture.nativeElement.querySelector('.flujo-card details.explicacion') as HTMLElement;
    expect(limpio(plegada.textContent)).toContain('En rojo: la turbo ha pagado más de lo que le ha entrado.');
  });

  it('con la caja en positivo no habla de rojo', async () => {
    await armar();
    expect(texto()).not.toContain('En rojo');
  });

  it('dice quién puso la plata de los gastos: solo quien puso algo, y el total cuadra', async () => {
    await armar();
    // Con gastos, la tarjeta aclara qué cuenta como gasto.
    expect(limpio(fixture.nativeElement.querySelector('.pagadores-card .chart-sub')?.textContent ?? null)).toBe(
      'Gastos, pago a conductores, mantenimientos y documentos del período',
    );
    expect(valorDelFlujo('La caja de la turbo')).toBe('$ 300.000');
    expect(valorDelFlujo('Los conductores, de su bolsillo')).toBe('$ 120.000');
    // La quesera no puso nada y nada quedó fiado (un servidor de antes de lo fiado ni lo manda): no se pintan.
    expect(valorDelFlujo('La quesera')).toBeNull();
    expect(valorDelFlujo('Quedó fiado')).toBeNull();
    expect(valorDelFlujo('Total de gastos')).toBe('$ 420.000');
    // 300.000 + 120.000 = 420.000
    expect(centavosDePagadores()).toBe(aCentavos(valorDelFlujo('Total de gastos')!));
  });

  it('sin gastos en el período, una sola línea en vez de cuatro renglones en $0', async () => {
    await armar((s) => {
      s.respuestaCaja = of(
        cajaCon([QUESERA], {
          egresos_por_pagador: { caja: '0', conductor: '0', quesera: '0', proveedor: '0', total: '0' },
        }),
      );
    });
    const tarjetaPagadores = fixture.nativeElement.querySelector('.pagadores-card') as HTMLElement;
    // El título y una sola línea: ni la tabla de ceros ni la aclaración de qué cuenta como gasto.
    expect(
      (Array.from(tarjetaPagadores.querySelectorAll('p')) as HTMLElement[]).map((p) => limpio(p.textContent)),
    ).toEqual(['Sin gastos en el período']);
    expect(tarjetaPagadores.querySelector('table')).toBeNull();
    expect(tarjetaPagadores.querySelector('.chart-sub')).toBeNull();
    expect(valorDelFlujo('La caja de la turbo')).toBeNull();
    expect(valorDelFlujo('Total de gastos')).toBeNull();
  });

  it('con renglones en cero pero un total de gastos distinto de cero, NO dice «Sin gastos»: se ve el total', async () => {
    await armar((s) => {
      s.respuestaCaja = of(
        cajaCon([QUESERA], {
          egresos_por_pagador: { caja: '0', conductor: '0', quesera: '0', total: '90000' },
        }),
      );
    });
    const tarjetaPagadores = fixture.nativeElement.querySelector('.pagadores-card') as HTMLElement;
    expect(limpio(tarjetaPagadores.textContent)).not.toContain('Sin gastos en el período');
    expect(valorDelFlujo('Total de gastos')).toBe('$ 90.000');
  });

  describe('viáticos', () => {
    /** Lo que Yojan puso de su bolsillo en los viáticos del viaje Nº 8 (una fila propia, por viaje). */
    const VIATICOS_8: DeudaTurbo = {
      contraparte: 'viaticos',
      nombre: 'Yojan Pérez',
      prestado: '0.00',
      gastos_pagados: '50000.00',
      pagado: '0.00',
      saldo: '50000.00',
      viaje_id: 'viaje-8',
      viaje_numero: 8,
    };
    /**
     * El período con viáticos: se le entregaron 300.000 a los conductores y devolvieron 40.000; gastaron
     * 260.000 con esa plata. Del viaje Nº 9 Yojan tiene todavía 40.000 sin gastar, y en el Nº 8 puso
     * 50.000 de su bolsillo. Todas las cifras cuadran como en el servidor:
     *   caja final = 100.000 + 1.140.000 − 650.000 = 590.000
     *   debe = 250.000 + 120.000 + 50.000 = 420.000
     *   si cobra y paga todo = 590.000 + 200.000 + 40.000 − 420.000 = 410.000
     */
    const base = cajaCon([QUESERA, YOJAN, VIATICOS_8]);
    const CON_VIATICOS: CajaTurbo = {
      ...base,
      entradas: {
        cobros_fletes: '800000', prestamos: '300000', aportes: '0', ajustes: '0',
        viaticos_devueltos: '40000.00', total: '1140000.00',
      },
      salidas: {
        gastos: '200000', pago_conductores: '100000', mantenimientos: '0', documentos: '0',
        pagos_deudas: '50000', retiros: '0', ajustes: '0', viaticos_entregados: '300000.00',
        total: '650000.00',
      },
      variacion: '490000',
      caja_final: '590000',
      egresos_por_pagador: {
        caja: '300000', conductor: '120000', quesera: '0', proveedor: '0', viaticos: '260000.00',
        total: '680000.00',
      },
      estado: {
        ...base.estado,
        caja: '590000',
        total_deuda: '420000',
        por_cobrar: '200000',
        viaticos_en_poder: '40000.00',
        viaticos_por_viaje: [{ viaje_id: 'viaje-9', viaje_numero: 9, conductor: 'Yojan Pérez', por_devolver: '40000.00' }],
        posicion_neta: '410000',
      },
    };
    const conCaja = (caja: CajaTurbo) => (s: ServicioFalso) => (s.respuestaCaja = of(caja));

    /** El enlace de la fila de viáticos en la tabla de deudas (null si no lo hay). */
    const enlaceDeViaticos = (): HTMLAnchorElement | null =>
      fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) tr.mat-mdc-row a.ir-viaticos');

    it('«Cómo se movió la caja»: entregados salen, devueltos entran, y lo que se ve suma exacto cada total', async () => {
      await armar(conCaja(CON_VIATICOS));
      expect(rotulosDelFlujo()).toEqual([
        'Caja al empezar',
        'Entradas',
        'Cobros de fletes',
        'Préstamos recibidos',
        'Viáticos devueltos por conductores',
        'Total entradas',
        'Salidas',
        'Gastos del vehículo (los que pagó la caja)',
        'Pago a conductores',
        'Viáticos entregados a conductores',
        'Pagos de deudas (quesera, administrador, conductores y fiados)',
        'Total salidas',
        'Caja al final',
      ]);
      expect(valorDelFlujo('Viáticos devueltos por conductores')).toBe('$ 40.000');
      expect(valorDelFlujo('Viáticos entregados a conductores')).toBe('$ 300.000');
      expect(centavosDelGrupo('Entradas')).toBe(aCentavos(valorDelFlujo('Total entradas')!));
      expect(centavosDelGrupo('Salidas')).toBe(aCentavos(valorDelFlujo('Total salidas')!));
      expect(
        aCentavos(valorDelFlujo('Caja al empezar')!) +
          aCentavos(valorDelFlujo('Total entradas')!) -
          aCentavos(valorDelFlujo('Total salidas')!),
      ).toBe(aCentavos(valorDelFlujo('Caja al final')!));
      expect(texto()).not.toContain('No cuadra');
      // La explicación plegada dice cuándo salen y entran, y dónde se ven las entregas.
      const plegada = fixture.nativeElement.querySelector(
        '.flujo-card:not(.pagadores-card) details.explicacion',
      ) as HTMLElement;
      expect(limpio(plegada.textContent)).toContain(
        'Los viáticos salen de la caja el día que se le entregan al conductor',
      );
      expect(limpio(plegada.textContent)).toContain('no en la lista de movimientos de abajo');
    });

    it('sin viáticos no hay renglones ni explicación de viáticos (todo en cero no se ve)', async () => {
      await armar(conCaja(cajaCon([QUESERA, YOJAN], {
        entradas: { cobros_fletes: '800000', prestamos: '300000', aportes: '0', viaticos_devueltos: '0.00', total: '1100000' },
      })));
      expect(valorDelFlujo('Viáticos devueltos por conductores')).toBeNull();
      expect(valorDelFlujo('Viáticos entregados a conductores')).toBeNull();
      expect(valorDelFlujo('Pagado con viáticos')).toBeNull();
      expect(texto()).not.toContain('viáticos');
      expect(texto()).not.toContain('Viáticos');
    });

    it('si el total trae viáticos que no vinieron desglosados, dice «No cuadra»', async () => {
      await armar(conCaja({ ...CON_VIATICOS, salidas: { ...CON_VIATICOS.salidas, viaticos_entregados: undefined } }));
      expect(texto()).toContain('No cuadra: los renglones de las salidas no suman el total.');
    });

    it('«¿Quién puso la plata?» tiene «Pagado con viáticos», suma exacto el total y dice de dónde salió esa plata', async () => {
      await armar(conCaja(CON_VIATICOS));
      expect(valorDelFlujo('Pagado con viáticos')).toBe('$ 260.000');
      expect(valorDelFlujo('Total de gastos')).toBe('$ 680.000');
      expect(centavosDePagadores()).toBe(aCentavos(valorDelFlujo('Total de gastos')!));
      // A la vista (no en un tooltip): esa plata ya había salido de la caja al entregarla.
      const nota = limpio(fixture.nativeElement.querySelector('.pagadores-card .nota-viaticos')?.textContent ?? null);
      expect(nota).toContain('Lo pagado con viáticos salió de la caja el día que se le entregó la plata al conductor.');
      expect(nota).toContain('lo de más lo puso él y está en lo que debe la turbo');
    });

    it('«¿Quién puso la plata?» dice «No cuadra» si los renglones no suman el total', async () => {
      await armar(conCaja({
        ...CON_VIATICOS,
        egresos_por_pagador: { ...CON_VIATICOS.egresos_por_pagador, total: '680000.01' },
      }));
      const tarjeta = limpio(fixture.nativeElement.querySelector('.pagadores-card')?.textContent ?? null);
      expect(tarjeta).toContain('No cuadra: los renglones no suman el total de gastos.');
    });

    it('la cifra «Viáticos sin gastar» va en la cuenta y las cinco cifras dan exacto lo que quedaría', async () => {
      await armar(conCaja(CON_VIATICOS));
      expect(titulosDeLasCifras()).toEqual([
        'Caja de la turbo',
        'Por cobrar',
        'Viáticos sin gastar',
        'Debe la turbo',
        'Si cobra y paga todo, quedaría',
      ]);
      expect(valorDe('Viáticos sin gastar')).toBe('$ 40.000');
      expect(subDe('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar + viáticos sin gastar − lo que debe');
      // 590.000 + 200.000 + 40.000 − 420.000 = 410.000
      expect(
        aCentavos(valorDe('Caja de la turbo')) +
          aCentavos(valorDe('Por cobrar')) +
          aCentavos(valorDe('Viáticos sin gastar')) -
          aCentavos(valorDe('Debe la turbo')),
      ).toBe(aCentavos(valorDe('Si cobra y paga todo, quedaría')));
      expect(fixture.nativeElement.querySelector('.no-cuadra-kpi')).toBeNull();
    });

    it('con un solo viaje dice quién los tiene «según lo anotado» y la tarjeta lleva a sus viáticos', async () => {
      await armar(conCaja(CON_VIATICOS));
      const subs = (Array.from(tarjeta('Viáticos sin gastar').querySelectorAll('.sub')) as HTMLElement[]).map((p) =>
        limpio(p.textContent),
      );
      expect(subs).toEqual(['Según lo anotado, los tiene Yojan Pérez (viaje Nº 9)', 'Ver viáticos del viaje →']);
      expect(tarjeta('Viáticos sin gastar').closest('a.kpi-enlace')?.getAttribute('href')).toBe(
        '/transporte/viajes/viaje-9/viaticos',
      );
      // En el celular van de a dos: la de viáticos al lado de «Debe la turbo», y la última sola a lo ancho.
      expect(tarjeta('Viáticos sin gastar').closest('.kpi-ancho')).toBeNull();
      expect(tarjeta('Si cobra y paga todo, quedaría').classList).toContain('kpi-ancho');
    });

    it('con varios viajes, cada uno con su enlace y su cifra, y la lista suma exacto la tarjeta', async () => {
      await armar(conCaja({
        ...CON_VIATICOS,
        estado: {
          ...CON_VIATICOS.estado,
          viaticos_en_poder: '140000.00',
          viaticos_por_viaje: [
            { viaje_id: 'viaje-9', viaje_numero: 9, conductor: 'Yojan Pérez', por_devolver: '40000.00' },
            { viaje_id: 'viaje-14', viaje_numero: 14, conductor: 'Pedro', por_devolver: '100000.00' },
          ],
          posicion_neta: '510000',
        },
      }));
      const card = tarjeta('Viáticos sin gastar');
      expect(card.closest('a.kpi-enlace')).toBeNull();
      const filas = Array.from(card.querySelectorAll('.viaticos-por-viaje li')) as HTMLElement[];
      expect(filas.map((li) => limpio(li.querySelector('a')!.textContent))).toEqual([
        'Yojan Pérez · viaje Nº 9',
        'Pedro · viaje Nº 14',
      ]);
      expect(filas.map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual([
        '/transporte/viajes/viaje-9/viaticos',
        '/transporte/viajes/viaje-14/viaticos',
      ]);
      const suma = filas.reduce((t, li) => t + aCentavos(limpio(li.querySelector('.cifra-viaje')!.textContent)), 0);
      expect(suma).toBe(aCentavos(valorDe('Viáticos sin gastar')));
      expect(limpio(card.textContent)).toContain('Según lo anotado, los tienen:');
      expect(card.querySelector('.no-cuadra-kpi')).toBeNull();
      // En el celular la lista va a lo ancho (sin estirar la tarjeta de al lado), y «Debe la turbo» y
      // la última quedan de a dos.
      expect(card.classList).toContain('kpi-ancho');
      expect(tarjeta('Si cobra y paga todo, quedaría').classList).not.toContain('kpi-ancho');
    });

    it('si la lista por viaje no suma la cifra, lo dice', async () => {
      await armar(conCaja({
        ...CON_VIATICOS,
        estado: { ...CON_VIATICOS.estado, viaticos_en_poder: '40000.01', posicion_neta: '410000.01' },
      }));
      expect(limpio(tarjeta('Viáticos sin gastar').textContent)).toContain('No cuadra: los viajes no suman esta cifra.');
    });

    it('si «Si cobra y paga todo» no da la cuenta de las otras cifras, lo dice', async () => {
      await armar(conCaja({ ...CON_VIATICOS, estado: { ...CON_VIATICOS.estado, posicion_neta: '370000' } }));
      expect(limpio(tarjeta('Si cobra y paga todo, quedaría').textContent)).toContain(
        'No cuadra: las cifras de arriba no dan esta cuenta.',
      );
    });

    it('sin viáticos sin gastar no hay tarjeta y la cuenta escrita es la de siempre', async () => {
      await armar(conCaja({
        ...CON_VIATICOS,
        estado: { ...CON_VIATICOS.estado, viaticos_en_poder: '0.00', viaticos_por_viaje: [], posicion_neta: '370000' },
      }));
      expect(titulosDeLasCifras()).not.toContain('Viáticos sin gastar');
      expect(subDe('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar − lo que debe');
      expect(fixture.nativeElement.querySelector('.no-cuadra-kpi')).toBeNull();
    });

    it('la fila de viáticos dice quién y de qué viaje, y suma en el total como las demás', async () => {
      await armar(conCaja(CON_VIATICOS));
      expect(filaDeDeuda(2)[0]).toBe('Yojan Pérez · viáticos del viaje Nº 8');
      // Aparte de la fila de Yojan por sus otros gastos de bolsillo.
      expect(filaDeDeuda(1)[0]).toBe('Yojan Pérez');
      expect(centavosDeLosSaldos()).toBe(aCentavos(valorDe('Debe la turbo')));
      expect(pieDeDeudas()).toContain('$ 420.000');
    });

    it('su acción NO abre el pago suelto (el servidor lo rechaza): lleva a «Viáticos del viaje» del viaje', async () => {
      await armar(conCaja(CON_VIATICOS));
      // «Pagar» solo en la quesera y en Yojan por nombre; la de viáticos tiene su enlace.
      expect(botonesPagar().length).toBe(2);
      const enlace = enlaceDeViaticos();
      expect(enlace).not.toBeNull();
      expect(limpio(enlace!.querySelector('.mdc-button__label')!.textContent)).toBe('Pagarle');
      expect(enlace!.getAttribute('href')).toBe('/transporte/viajes/viaje-8/viaticos');
      // Y aunque se llamara, no abre el diálogo del pago.
      componente.pagarDeuda(VIATICOS_8);
      expect(dialogoAbierto).not.toHaveBeenCalled();
      // A la vista dice dónde se le paga (en el celular no hay tooltip).
      expect(limpio(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) .nota-viaticos')?.textContent ?? null)).toContain(
        'se le paga desde «Viáticos del viaje», no con «Pagar deuda»',
      );
    });

    it('a quien solo consulta, el enlace dice «Ver viáticos» (no le promete pagar)', async () => {
      puedeCrear = false;
      await armar(conCaja(CON_VIATICOS));
      expect(botonesPagar().length).toBe(0);
      const enlace = enlaceDeViaticos();
      expect(limpio(enlace!.querySelector('.mdc-button__label')!.textContent)).toBe('Ver viáticos');
      expect(enlace!.getAttribute('href')).toBe('/transporte/viajes/viaje-8/viaticos');
    });

    it('ya cubierta (saldo en cero) la fila se ve con «Ver viáticos», sin «Pagarle»', async () => {
      const cubierta: DeudaTurbo = { ...VIATICOS_8, pagado: '50000.00', saldo: '0.00' };
      await armar(conCaja({
        ...CON_VIATICOS,
        estado: { ...CON_VIATICOS.estado, deudas: [QUESERA, YOJAN, cubierta], total_deuda: '370000', posicion_neta: '460000' },
      }));
      expect(limpio(enlaceDeViaticos()!.querySelector('.mdc-button__label')!.textContent)).toBe('Ver viáticos');
    });

    it('sin fila de viáticos no hay enlace ni nota de viáticos en la tabla', async () => {
      await armar();
      expect(enlaceDeViaticos()).toBeNull();
      expect(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) .nota-viaticos')).toBeNull();
    });
  });

  describe('lo fiado', () => {
    const BOMBA: DeudaTurbo = {
      contraparte: 'proveedor',
      nombre: 'Bomba Texaco',
      prestado: '0',
      gastos_pagados: '80000',
      pagado: '0',
      saldo: '80000',
    };
    const CON_FIADO: CajaTurbo = {
      ...cajaCon([QUESERA, YOJAN, BOMBA]),
      egresos_por_pagador: {
        caja: '300000', conductor: '120000', quesera: '0', proveedor: '80000', total: '500000',
      },
    };
    CON_FIADO.estado = { ...CON_FIADO.estado, total_deuda: '450000', posicion_neta: '600000' };

    it('dice cuánto quedó fiado entre quién puso la plata de los gastos, y el total cuadra', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_FIADO)));
      expect(valorDelFlujo('La caja de la turbo')).toBe('$ 300.000');
      expect(valorDelFlujo('Los conductores, de su bolsillo')).toBe('$ 120.000');
      expect(valorDelFlujo('La quesera')).toBeNull(); // $ 0: no se pinta
      expect(valorDelFlujo('Quedó fiado')).toBe('$ 80.000');
      expect(valorDelFlujo('Total de gastos')).toBe('$ 500.000');
      // 300.000 + 120.000 + 80.000 = 500.000
      expect(centavosDePagadores()).toBe(50000000);
      expect(texto()).toContain('y lo que quedó fiado, no sale de la caja');
    });

    it('cada proveedor es su propia deuda «(fiado)», el desglose suma exacto lo que debe la turbo', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_FIADO)));
      expect(filaDeDeuda(2).slice(0, 5)).toEqual([
        'Bomba Texaco (fiado)', '$ 0', '$ 80.000', '$ 0', '$ 80.000',
      ]);
      expect(pieDeDeudas()[4]).toBe('$ 450.000');
      // 250.000 + 120.000 + 80.000 = 450.000: las filas, el pie y la tarjeta dicen lo mismo.
      expect(centavosDeLosSaldos()).toBe(45000000);
      expect(valorDe('Debe la turbo')).toBe('$ 450.000');
    });

    it('«Pagar» del proveedor abre el pago de esa deuda, con su nombre y lo que se le debe', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_FIADO)));
      expect(botonesPagar().length).toBe(3);
      botonesPagar()[2].click();
      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(MovimientoFormDialog);
      expect(config.data).toEqual({
        tipo: 'pago',
        vehiculoId: null,
        contraparte: 'proveedor',
        contraparteNombre: 'Bomba Texaco',
        valor: 80000,
      });
    });

    it('el pago a un proveedor se lista con su nombre, y se pueden filtrar los fiados', async () => {
      await armar((s) => {
        s.respuestaMovimientos = of(
          pagina([{ ...MOVIMIENTO, tipo: 'pago', contraparte: 'proveedor', contraparte_nombre: 'Bomba Texaco' }]),
        );
      });
      const fila = limpio(
        (fixture.nativeElement.querySelector('.alto-limitado tr.mat-mdc-row') as HTMLElement).textContent,
      );
      expect(fila).toContain('Pago de deuda');
      expect(fila).toContain('Sale de la caja');
      expect(fila).toContain('Bomba Texaco (fiado)');

      componente.contraparte.setValue('proveedor');
      await estabilizar();
      expect(servicio.movimientos.calls.mostRecent().args[0].contraparte).toBe('proveedor');
    });
  });

  it('«Debe la turbo» va sin desglose debajo: el detalle por persona es la tabla, que suma exacto la cifra', async () => {
    await armar();
    expect(subDe('Debe la turbo')).toBeNull();
    expect(texto()).not.toContain('A la quesera $');
    expect(texto()).not.toContain('por lo fiado');
    // 250.000 + 120.000 = 370.000 (lo que Pedro le debe a la turbo va en su propia tabla)
    expect(centavosDeLosSaldos()).toBe(aCentavos(valorDe('Debe la turbo')));
  });

  it('la tabla de deudas suma por columna y el pie es el total de deuda del servidor', async () => {
    await armar();
    expect(filaDeDeuda(0).slice(0, 5)).toEqual([
      'La quesera', '$ 300.000', '$ 0', '$ 50.000', '$ 250.000',
    ]);
    expect(filaDeDeuda(1)[0]).toBe('Yojan Pérez');
    expect(pieDeDeudas().slice(0, 5)).toEqual([
      'Total', '$ 300.000', '$ 120.000', '$ 50.000', '$ 370.000',
    ]);
    // Los saldos de las filas suman el pie: quesera 250.000 + Yojan 120.000.
    expect(centavosDeLosSaldos()).toBe(aCentavos(pieDeDeudas()[4]));
  });

  it('una deuda en cero en todo no se pinta y el pie no cambia', async () => {
    const CERO: DeudaTurbo = {
      contraparte: 'admin', nombre: null, prestado: '0', gastos_pagados: '0', pagado: '0', saldo: '0.00',
    };
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, CERO, YOJAN, PEDRO]))));
    const nombres = (
      Array.from(fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-row')) as HTMLElement[]
    ).map((tr) => limpio(tr.querySelector('td')!.textContent));
    expect(nombres).toEqual(['La quesera', 'Yojan Pérez']);
    expect(pieDeDeudas().slice(0, 5)).toEqual([
      'Total', '$ 300.000', '$ 120.000', '$ 50.000', '$ 370.000',
    ]);
    expect(centavosDeLosSaldos()).toBe(aCentavos(pieDeDeudas()[4]));
  });

  it('una deuda saldada (saldo en cero, con plata que fue y volvió) sí se ve: sus cifras están en el pie', async () => {
    const AL_DIA: DeudaTurbo = {
      contraparte: 'conductor', nombre: 'Don Luis', prestado: '0', gastos_pagados: '76000', pagado: '76000', saldo: '0',
    };
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, AL_DIA]))));
    expect(filaDeDeuda(1).slice(0, 5)).toEqual(['Don Luis', '$ 0', '$ 76.000', '$ 76.000', '$ 0']);
    // Sin deuda no hay «Pagar»: solo el de la quesera.
    expect(botonesPagar().length).toBe(1);
  });

  it('en el celular, los renglones en $0 de cada ficha llevan la clase que los esconde; el saldo nunca', async () => {
    const AL_DIA: DeudaTurbo = {
      contraparte: 'conductor', nombre: 'Don Luis', prestado: '0', gastos_pagados: '76000', pagado: '76000', saldo: '0',
    };
    await armar((s) => (s.respuestaCaja = of(cajaCon([QUESERA, AL_DIA]))));
    const ceros = (i: number): boolean[] =>
      Array.from(
        (fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) tr.mat-mdc-row')[i] as HTMLElement).querySelectorAll(
          'td.deuda-linea',
        ),
      ).map((td) => td.classList.contains('cero'));
    // Prestó, gastos, ya se le pagó.
    expect(ceros(0)).toEqual([false, true, false]); // la quesera no puso gastos
    expect(ceros(1)).toEqual([true, false, false]); // Don Luis no prestó
    // El saldo (aunque sea $ 0) y los totales del pie siempre se ven.
    expect(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) td.deuda-saldo.cero')).toBeNull();
    expect(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) td.mat-mdc-footer-cell.cero')).toBeNull();
  });

  it('la fórmula del saldo va plegada bajo la tabla de deudas, no como subtítulo', async () => {
    await armar();
    const deudas = fixture.nativeElement.querySelector('.deudas-card') as HTMLElement;
    expect(deudas.querySelector('.chart-sub')).toBeNull();
    const plegada = deudas.querySelector('details.explicacion') as HTMLDetailsElement;
    expect(plegada.open).toBeFalse();
    expect(limpio(plegada.querySelector('summary')!.textContent)).toBe('¿Cómo se calcula el saldo?');
    expect(limpio(plegada.textContent)).toContain(
      'Saldo = lo que prestó + los gastos que puso de su bolsillo o le fió a la turbo − lo que ya se le pagó.',
    );
  });

  it('el pago de sus viajes y lo que la turbo le prestó tienen su columna, y las filas suman el pie', async () => {
    // Yojan: la turbo le debe 600.000 de sus viajes (y 76.000 de gastos, ya pagados) y le prestó 200.000.
    const YOJAN_MES: DeudaTurbo = {
      contraparte: 'conductor', nombre: 'Yojan Pérez', prestado: '0', gastos_pagados: '76000',
      pago_viajes: '600000', pagado: '76000', le_presto: '200000', devolvio: '0', saldo: '400000',
    };
    const base = cajaCon([QUESERA, YOJAN_MES]);
    base.estado = { ...base.estado, total_deuda: '650000', total_le_deben: '0', posicion_neta: '400000' };
    await armar((s) => (s.respuestaCaja = of(base)));
    const encabezados = (
      Array.from(fixture.nativeElement.querySelectorAll('.deudas-card:not(.le-deben-card) th')) as HTMLElement[]
    ).map((th) => limpio(th.textContent));
    expect(encabezados.slice(0, 7)).toEqual([
      'A quién', 'Prestó', 'Gastos que puso o fió', 'Pago de sus viajes', 'Ya se le pagó', 'Le prestó la turbo', 'Saldo',
    ]);
    // Un cero va como «$ 0», nunca «-$ 0».
    expect(filaDeDeuda(0).slice(0, 7)).toEqual([
      'La quesera', '$ 300.000', '$ 0', '$ 0', '$ 50.000', '$ 0', '$ 250.000',
    ]);
    expect(filaDeDeuda(1).slice(0, 7)).toEqual([
      'Yojan Pérez', '$ 0', '$ 76.000', '$ 600.000', '$ 76.000', '-$ 200.000', '$ 400.000',
    ]);
    expect(pieDeDeudas().slice(0, 7)).toEqual([
      'Total', '$ 300.000', '$ 76.000', '$ 600.000', '$ 126.000', '-$ 200.000', '$ 650.000',
    ]);
    expect(centavosDeLosSaldos()).toBe(aCentavos(valorDe('Debe la turbo')));
    // Nadie le debe a la turbo: esa tabla no se pinta.
    expect(fixture.nativeElement.querySelector('.le-deben-card')).toBeNull();
  });

  it('un saldo negativo va en «Lo que le deben a la turbo», suma exacto su cifra y no ofrece «Pagar»', async () => {
    await armar();
    const filas = Array.from(
      fixture.nativeElement.querySelectorAll('.le-deben-card tr.mat-mdc-row'),
    ) as HTMLElement[];
    expect(filas.length).toBe(1);
    const pedro = Array.from(filas[0].querySelectorAll('td')).map((td) => limpio(td.textContent));
    // Quién, le prestó, devolvió, lo que la turbo le debía (−30.000: se le pagaron 40.000 por 10.000 de gastos), debe
    expect(pedro.slice(0, 5)).toEqual(['Pedro', '$ 0', '$ 0', '-$ 30.000', '$ 30.000']);
    expect(pedro[5]).toBe('Devolvió');
    const pie = Array.from(
      fixture.nativeElement.querySelectorAll('.le-deben-card tr.mat-mdc-footer-row td'),
    ).map((td) => limpio((td as HTMLElement).textContent));
    expect(pie[4]).toBe(valorDe('Le deben a la turbo')!);
    expect(fixture.nativeElement.querySelector('.le-deben-card .no-cuadra-kpi')).toBeNull();
    // «Pagar» solo en quienes de verdad se les debe algo: la quesera y Yojan.
    expect(botonesPagar().length).toBe(2);
    expect(componente.puedePagarse(PEDRO)).toBeFalse();
    expect(componente.puedePagarse(QUESERA)).toBeTrue();
  });

  it('«Pagar» de una fila abre el diálogo de pago con esa deuda y su valor', async () => {
    await armar();
    botonesPagar()[1].click();

    const [cual, config] = dialogoAbierto.calls.mostRecent().args;
    expect(cual).toBe(MovimientoFormDialog);
    expect(config.data).toEqual({
      tipo: 'pago',
      vehiculoId: null,
      contraparte: 'conductor',
      contraparteNombre: 'Yojan Pérez',
      valor: 120000,
    });
  });

  it('«Pagar deuda» del encabezado abre el pago sin deuda elegida', async () => {
    await armar();
    botonDelEncabezado('Pagar deuda')!.click();
    const [cual, config] = dialogoAbierto.calls.mostRecent().args;
    expect(cual).toBe(MovimientoFormDialog);
    expect(config.data.tipo).toBe('pago');
    expect(config.data.contraparte).toBeUndefined();
    expect(config.data.valor).toBeNull();
  });

  describe('encabezado', () => {
    it('sin subtítulo y con un solo botón relleno: «Registrar préstamo»', async () => {
      await armar();
      expect(fixture.nativeElement.querySelector('app-page-header .titulos p')).toBeNull();
      expect(texto()).not.toContain('La plata de la turbo: lo que hay en caja');
      const rellenos = Array.from(
        fixture.nativeElement.querySelectorAll('.mat-mdc-unelevated-button'),
      ) as HTMLButtonElement[];
      expect(rellenos.length).toBe(1);
      expect(limpio(rellenos[0].textContent)).toContain('Registrar préstamo');
      expect(rellenos[0].classList).toContain('accion-principal');
    });

    it('al lado solo van «Pagar deuda» y el botón «Más»: «Cuadrar con el banco» y «Otros movimientos» ya no son botones', async () => {
      await armar();
      const rotulos = (
        Array.from(fixture.nativeElement.querySelectorAll('app-page-header button')) as HTMLButtonElement[]
      ).map((b) => limpio(b.querySelector('.mdc-button__label')?.textContent ?? null));
      expect(rotulos).toEqual(['Registrar préstamo', 'Pagar deuda', 'Más']);
      // «Más» es un botón con borde y con texto: su nombre es lo que se lee, sin aria-label aparte.
      const menu = botonDelEncabezado('Más')!;
      expect(menu).toBeDefined();
      expect(menu.classList).toContain('mat-mdc-outlined-button');
      expect(menu.classList).toContain('boton-mas');
      expect(menu.hasAttribute('aria-label')).toBeFalse();
      expect(limpio(menu.querySelector('mat-icon')?.textContent ?? null)).toBe('more_vert');
      expect(fixture.nativeElement.querySelector('button[aria-label="Más acciones"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('button[aria-label="Otros movimientos"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('button.boton-cuadrar')).toBeNull();
    });

    it('el menú «Más» trae préstamos de la turbo, aporte, retiro y «Cuadrar con el banco», y cada uno abre lo de siempre', async () => {
      await armar();
      const aporte = await opcionDelMenu('item-aporte');
      // El menú se anuncia con su nombre (lector de pantalla).
      expect(overlay().querySelector('.mat-mdc-menu-panel')?.getAttribute('aria-label')).toBe('Más acciones');
      const rotulos = (Array.from(overlay().querySelectorAll('.mat-mdc-menu-item')) as HTMLElement[]).map((b) =>
        limpio(b.querySelector('.mat-mdc-menu-item-text')?.textContent ?? b.textContent),
      );
      expect(rotulos).toEqual([
        'La turbo le prestó plata a alguien',
        'Le devolvieron un préstamo',
        'Aporte: puse plata que no se devuelve',
        'Retiro: saqué plata de la caja',
        'Cuadrar con el banco',
      ]);
      aporte.click();
      await estabilizar();
      expect(dialogoAbierto.calls.mostRecent().args[0]).toBe(MovimientoFormDialog);
      expect(dialogoAbierto.calls.mostRecent().args[1].data).toEqual({ tipo: 'aporte', vehiculoId: null });

      (await opcionDelMenu('item-retiro')).click();
      await estabilizar();
      expect(dialogoAbierto.calls.mostRecent().args[0]).toBe(MovimientoFormDialog);
      expect(dialogoAbierto.calls.mostRecent().args[1].data).toEqual({ tipo: 'retiro', vehiculoId: null });

      (await opcionDelMenu('item-cuadrar')).click();
      await estabilizar();
      expect(dialogoAbierto.calls.mostRecent().args[0]).toBe(CuadreCajaDialog);
      expect(dialogoAbierto.calls.mostRecent().args[1].data).toEqual({ vehiculoId: null });
    });

    it('el menú lleva el vehículo del filtro a lo que abre', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      (await opcionDelMenu('item-aporte')).click();
      await estabilizar();
      expect(dialogoAbierto.calls.mostRecent().args[1].data).toEqual({ tipo: 'aporte', vehiculoId: 'veh-1' });
    });
  });

  it('al registrar un movimiento avisa y vuelve a consultar la caja', async () => {
    await armar();
    const consultasAntes = servicio.caja.calls.count();
    // Con fecha de hoy: cae dentro del mes en curso que muestra la página
    alCerrar.movimiento = { ...MOVIMIENTO, fecha: dateToIso(hoyDate()) };

    componente.registrarPrestamo();
    await estabilizar();

    expect(avisar).toHaveBeenCalledWith('Movimiento registrado', 'OK', jasmine.anything());
    expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
  });

  it('un movimiento fechado DESPUÉS del período amplía «Hasta» para que se vea, y lo dice', async () => {
    await armar();
    const consultasAntes = servicio.caja.calls.count();
    componente.hasta.setValue(new Date(2026, 2, 31)); // la página mira marzo
    componente.desde.setValue(new Date(2026, 2, 1));
    await estabilizar();
    const antes = servicio.caja.calls.count();
    expect(antes).toBeGreaterThan(consultasAntes);

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-04-05' };
    componente.registrarPrestamo();
    await estabilizar();

    expect(dateToIso(componente.hasta.value)).toBe('2026-04-05');
    expect(dateToIso(componente.desde.value)).toBe('2026-03-01'); // lo demás no se toca
    // Cambiar una fecha ya recarga: una sola consulta nueva, ya con el período ampliado
    expect(servicio.caja.calls.count()).toBe(antes + 1);
    expect(servicio.caja.calls.mostRecent().args.slice(0, 2)).toEqual(['2026-03-01', '2026-04-05']);
    const [mensaje] = avisar.calls.mostRecent().args;
    expect(mensaje).toContain('05/04/2026');
    expect(mensaje).toContain('se amplió el período');
  });

  it('un movimiento fechado ANTES del período amplía «Desde»', async () => {
    await armar();
    componente.desde.setValue(new Date(2026, 2, 10));
    componente.hasta.setValue(new Date(2026, 2, 31));
    await estabilizar();

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-03-02' };
    componente.registrarPrestamo();
    await estabilizar();

    expect(dateToIso(componente.desde.value)).toBe('2026-03-02');
    expect(dateToIso(componente.hasta.value)).toBe('2026-03-31');
    expect(avisar.calls.mostRecent().args[0]).toContain('se amplió el período');
  });

  it('un movimiento dentro del período no mueve las fechas y recarga una vez', async () => {
    await armar();
    componente.desde.setValue(new Date(2026, 2, 1));
    componente.hasta.setValue(new Date(2026, 2, 31));
    await estabilizar();
    const antes = servicio.caja.calls.count();

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-03-02' };
    componente.registrarPrestamo();
    await estabilizar();

    expect(dateToIso(componente.desde.value)).toBe('2026-03-01');
    expect(dateToIso(componente.hasta.value)).toBe('2026-03-31');
    expect(servicio.caja.calls.count()).toBe(antes + 1);
    expect(avisar).toHaveBeenCalledWith('Movimiento registrado', 'OK', jasmine.anything());
  });

  it('un movimiento de OTRO vehículo que el de la pantalla no mueve las fechas ni promete que se vea', async () => {
    await armar();
    componente.vehiculoId.setValue('veh-1');
    componente.hasta.setValue(new Date(2026, 2, 31));
    componente.desde.setValue(new Date(2026, 2, 1));
    await estabilizar();

    alCerrar.movimiento = { ...MOVIMIENTO, vehiculo_id: 'veh-2', vehiculo_placa: 'XYZ789', fecha: '2026-04-05' };
    componente.registrarPrestamo();
    await estabilizar();

    // Con ninguna fecha saldría: es de otro vehículo.
    expect(dateToIso(componente.desde.value)).toBe('2026-03-01');
    expect(dateToIso(componente.hasta.value)).toBe('2026-03-31');
    expect(avisar.calls.mostRecent().args[0]).toBe(
      'Movimiento registrado. No sale aquí: es de XYZ789 y la pantalla está mostrando otro vehículo.',
    );
  });

  it('si los filtros de la lista lo esconden, amplía el período pero no promete que se vea', async () => {
    await armar();
    componente.hasta.setValue(new Date(2026, 2, 31));
    componente.desde.setValue(new Date(2026, 2, 1));
    componente.tipo.setValue('pago');
    await estabilizar();

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-04-05' }; // un préstamo
    componente.registrarPrestamo();
    await estabilizar();

    expect(dateToIso(componente.hasta.value)).toBe('2026-04-05');
    expect(avisar.calls.mostRecent().args[0]).toBe(
      'Movimiento registrado con fecha 05/04/2026: se amplió el período, pero los filtros de la lista lo esconden.',
    );
  });

  it('dentro del período y escondido por la búsqueda: lo dice y recarga', async () => {
    await armar();
    componente.hasta.setValue(new Date(2026, 2, 31));
    componente.desde.setValue(new Date(2026, 2, 1));
    componente.buscar.setValue('gasolina');
    await estabilizar();
    const antes = servicio.caja.calls.count();

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-03-02' }; // «Arreglo de la llanta», de Yojan
    componente.registrarPrestamo();
    await estabilizar();

    expect(servicio.caja.calls.count()).toBe(antes + 1);
    expect(avisar.calls.mostRecent().args[0]).toBe('Movimiento registrado. Los filtros de la lista lo esconden.');
  });

  it('con filtros que sí lo dejan ver (mismo vehículo, tipo, quién y búsqueda) promete que se ve', async () => {
    await armar();
    componente.vehiculoId.setValue('veh-1');
    componente.hasta.setValue(new Date(2026, 2, 31));
    componente.desde.setValue(new Date(2026, 2, 10));
    componente.tipo.setValue('prestamo');
    componente.contraparte.setValue('conductor');
    componente.buscar.setValue('YOJAN'); // el servidor busca sin importar mayúsculas
    await estabilizar();

    alCerrar.movimiento = { ...MOVIMIENTO, fecha: '2026-03-02' };
    componente.registrarPrestamo();
    await estabilizar();

    expect(dateToIso(componente.desde.value)).toBe('2026-03-02');
    expect(avisar.calls.mostRecent().args[0]).toBe(
      'Movimiento registrado con fecha 02/03/2026: se amplió el período para que lo vea.',
    );
  });

  it('si se cierra el diálogo sin registrar nada, no se vuelve a consultar', async () => {
    await armar();
    const consultasAntes = servicio.caja.calls.count();
    alCerrar.movimiento = undefined;
    componente.registrarPrestamo();
    await estabilizar();
    expect(servicio.caja.calls.count()).toBe(consultasAntes);
    expect(avisar).not.toHaveBeenCalled();
  });

  it('sin deudas dice que la turbo no le debe nada a nadie', async () => {
    await armar((s) => {
      const base = cajaCon([], { serie: [] });
      s.respuestaCaja = of({ ...base, estado: { ...base.estado, total_deuda: '0', posicion_neta: '1050000' } });
    });
    expect(texto()).toContain('La turbo no le debe nada a nadie');
    expect(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) table')).toBeNull();
  });

  it('sin filas pero con un total de deuda distinto de cero NO dice que no le debe nada a nadie', async () => {
    await armar((s) => {
      s.respuestaCaja = of(cajaCon([], { serie: [] })); // total_deuda 340.000 sin filas: no cuadra
    });
    expect(texto()).not.toContain('La turbo no le debe nada a nadie');
    expect(fixture.nativeElement.querySelector('.deudas-card:not(.le-deben-card) table')).not.toBeNull();
    expect(pieDeDeudas()[4]).toBe('$ 340.000');
  });

  it('un fallo de red NO se lee como caja en cero: no pinta cifras y dice que es la consulta', async () => {
    await armar((s) => {
      s.respuestaCaja = throwError(() => new Error('sin red'));
    });
    const t = texto();
    expect(t).toContain('No se pudo cargar la caja de la turbo');
    expect(t).toContain('Esto no quiere decir que la caja esté en cero');
    expect(t).not.toContain('Si cobra y paga todo');
    expect(fixture.nativeElement.querySelector('.corte-kpi')).toBeNull();
    expect(componente.caja()).toBeNull();
  });

  it('el mensaje del servidor se muestra tal cual y «Reintentar» consulta de nuevo', async () => {
    await armar((s) => {
      s.respuestaCaja = throwError(
        () =>
          new HttpErrorResponse({
            status: 500,
            error: { error: { detail: 'La caja está en mantenimiento.' } },
          }),
      );
    });
    expect(componente.errorCarga()).toBe('La caja está en mantenimiento.');

    servicio.respuestaCaja = of(CAJA);
    const reintentar = (
      Array.from(fixture.nativeElement.querySelectorAll('.error-state button')) as HTMLButtonElement[]
    ).find((b) => limpio(b.textContent).includes('Reintentar'));
    reintentar!.click();
    await estabilizar();

    expect(componente.errorCarga()).toBeNull();
    expect(texto()).toContain('$ 850.000');
  });

  it('una respuesta vieja no pisa la de la última consulta', async () => {
    const lenta = new Subject<CajaTurbo>();
    const rapida = new Subject<CajaTurbo>();
    await armar((s) => {
      s.respuestaCaja = of(cajaCon([]));
    });

    // Dos consultas seguidas: la primera tarda, la segunda responde antes.
    servicio.respuestaCaja = lenta;
    const primera = componente.cargar();
    servicio.respuestaCaja = rapida;
    const segunda = componente.cargar();

    rapida.next(cajaCon([QUESERA], { caja_final: '111111' }));
    rapida.complete();
    await segunda;
    expect(componente.caja()?.caja_final).toBe('111111');

    // Llega tarde la vieja: no debe sobrescribir lo que ya se mostró.
    lenta.next(cajaCon([YOJAN], { caja_final: '999999' }));
    lenta.complete();
    await primera;
    expect(componente.caja()?.caja_final).toBe('111111');
    expect(componente.cargando()).toBeFalse();
  });

  describe('«Todo el historial»', () => {
    const VACIO: PuntoCajaTurbo = {
      periodo: '2025-09-01', entradas: '0', salidas: '0.00', saldo: '0', deuda: '0', egresos_por_rubro: {},
    };
    const pulsar = async (): Promise<void> => {
      const boton = (
        Array.from(fixture.nativeElement.querySelectorAll('app-rango-fechas-rapido button')) as HTMLElement[]
      ).find((b) => limpio(b.textContent) === 'Todo el historial');
      expect(boton).toBeDefined();
      boton!.click();
      await estabilizar();
    };

    it('pone las fechas del mes del primer registro hasta hoy y recarga cifras y lista', async () => {
      await armar();
      componente.hasta.setValue(new Date(2026, 2, 31));
      servicio.respuestaCaja = of(
        cajaCon([], {
          serie: [
            VACIO,
            // Un gasto que puso otro: no movió la caja, pero ya es historial.
            { ...VACIO, periodo: '2025-10-01', egresos_por_rubro: { combustible: '20000' } },
            { ...VACIO, periodo: '2025-11-01', entradas: '5000' },
          ],
        }),
      );
      await pulsar();
      const hoy = dateToIso(hoyDate());
      expect(dateToIso(componente.desde.value)).toBe('2025-10-01');
      expect(dateToIso(componente.hasta.value)).toBe(hoy);
      expect(servicio.caja.calls.mostRecent().args).toEqual(['2025-10-01', hoy, null]);
      expect(servicio.movimientos.calls.mostRecent().args[0]).toEqual(
        jasmine.objectContaining({ desde: '2025-10-01', hasta: hoy }),
      );
    });

    it('sin nada anotado, o si falla la red, no toca las fechas y lo dice', async () => {
      await armar();
      const antes = dateToIso(componente.desde.value);
      servicio.respuestaCaja = of(cajaCon([], { serie: [VACIO] }));
      await pulsar();
      expect(avisar.calls.mostRecent().args[0]).toContain('Todavía no hay nada anotado');
      servicio.respuestaCaja = throwError(() => new HttpErrorResponse({ status: 0 }));
      await pulsar();
      expect(avisar).toHaveBeenCalledTimes(2);
      expect(dateToIso(componente.desde.value)).toBe(antes);
      expect(componente.buscandoHistorial()).toBeFalse();
    });

    it('si mientras busca se cambian las fechas, manda lo último que se eligió', async () => {
      await armar();
      const lenta = new Subject<CajaTurbo>();
      servicio.respuestaCaja = lenta;
      await pulsar();
      servicio.respuestaCaja = of(CAJA);
      componente.desde.setValue(new Date(2026, 1, 5));
      lenta.next(CAJA);
      await estabilizar();
      expect(dateToIso(componente.desde.value)).toBe('2026-02-05');
    });
  });

  it('con un rango de fechas que no sirve no consulta ni deja cifras viejas', async () => {
    await armar();
    expect(componente.caja()).not.toBeNull();
    const consultasAntes = servicio.caja.calls.count();

    // «Hasta» primero: así ninguno de los dos pasos deja un rango válido que sí consulte.
    componente.hasta.setValue(new Date(2020, 0, 1));
    componente.desde.setValue(new Date(2020, 5, 20));
    await estabilizar();

    expect(servicio.caja.calls.count()).toBe(consultasAntes);
    expect(componente.caja()).toBeNull();
    expect(componente.problemaDeFechas()).not.toBeNull();
    expect(texto()).toContain('Corrija las fechas');
  });

  it('lista los movimientos con lo que hacen a la caja y quién es la contraparte', async () => {
    await armar();
    const fila = limpio(
      (fixture.nativeElement.querySelector('.alto-limitado tr.mat-mdc-row') as HTMLElement).textContent,
    );
    expect(fila).toContain('02/03/2026');
    expect(fila).toContain('Préstamo');
    expect(fila).toContain('Entra a la caja');
    expect(fila).toContain('Yojan Pérez');
    expect(fila).toContain('$ 120.000');
    expect(fila).toContain('Arreglo de la llanta');
    // El método se lee en palabras, con mayúscula: «Efectivo», no «efectivo».
    expect(limpio(fixture.nativeElement.querySelector('.mov-card td.mov-metodo')?.textContent ?? null)).toBe('Efectivo');
  });

  it('la lista se llama con las palabras de todos los días y sus filtros también', async () => {
    await armar();
    expect(limpio(fixture.nativeElement.querySelector('h2.titulo-seccion')?.textContent ?? null)).toBe(
      'Préstamos, pagos, aportes, retiros y cuadres con el banco',
    );
    const buscador = fixture.nativeElement.querySelector('.campo-buscar input') as HTMLInputElement;
    expect(buscador.placeholder).toBe('Concepto, conductor o proveedor…');
    componente.contraparte.setValue('conductor');
    await estabilizar();
    const elegidos = (
      Array.from(fixture.nativeElement.querySelectorAll('#filtros-movimientos .mat-mdc-select-value-text')) as HTMLElement[]
    ).map((e) => limpio(e.textContent));
    expect(elegidos).toContain('Conductores');
    expect(servicio.movimientos.calls.mostRecent().args[0].contraparte).toBe('conductor');
    expect(texto()).not.toContain('hofer');
  });

  it('si ninguna fila tiene concepto, la columna «Concepto» no se pinta; con uno, vuelve', async () => {
    await armar((s) => {
      s.respuestaMovimientos = of(
        pagina([{ ...MOVIMIENTO, concepto: null }, { ...MOVIMIENTO, id: 'mov-2', concepto: '   ' }]),
      );
    });
    expect(encabezadosDeMovimientos()).not.toContain('Concepto');
    expect(fixture.nativeElement.querySelector('.mov-card td.mov-concepto')).toBeNull();
    // Las columnas de plata, fecha, identificación y acciones siguen ahí.
    expect(encabezadosDeMovimientos()).toEqual(['Fecha', 'Qué fue', 'Con quién', 'Vehículo', 'Valor', 'Método', '']);

    servicio.respuestaMovimientos = of(pagina([{ ...MOVIMIENTO, concepto: null }, MOVIMIENTO]));
    componente.recargarMovimientos();
    await estabilizar();
    expect(encabezadosDeMovimientos()).toContain('Concepto');
    const conceptos = (
      Array.from(fixture.nativeElement.querySelectorAll('.mov-card td.mov-concepto')) as HTMLElement[]
    ).map((td) => limpio(td.textContent));
    expect(conceptos).toEqual(['—', 'Arreglo de la llanta']);
  });

  describe('un solo vehículo', () => {
    it('con un solo vehículo y todas las filas suyas, no hay filtro ni columna «Vehículo»', async () => {
      vehiculosActivos = [VEHICULO];
      await armar();
      expect(campoVehiculo()).toBeNull();
      expect(encabezadosDeMovimientos()).not.toContain('Vehículo');
      expect(fixture.nativeElement.querySelector('.mov-card td.mov-vehiculo')).toBeNull();
      // Las fechas siguen mandando sobre toda la pantalla.
      expect(fixture.nativeElement.querySelector('.page-toolbar app-rango-de-fechas')).not.toBeNull();
      // Y la consulta sigue siendo de todos (el único).
      expect(servicio.caja.calls.mostRecent().args[2]).toBeNull();
    });

    it('con dos vehículos vuelven el filtro y la columna', async () => {
      vehiculosActivos = [VEHICULO, OTRO_VEHICULO];
      await armar();
      expect(campoVehiculo()).not.toBeNull();
      expect(encabezadosDeMovimientos()).toContain('Vehículo');
    });

    it('con un solo vehículo activo pero una fila de otro (uno ya inactivo), se ven', async () => {
      vehiculosActivos = [VEHICULO];
      await armar((s) => {
        s.respuestaMovimientos = of(
          pagina([MOVIMIENTO, { ...MOVIMIENTO, id: 'mov-9', vehiculo_id: 'veh-9', vehiculo_placa: 'OLD001' }]),
        );
      });
      expect(campoVehiculo()).not.toBeNull();
      expect(encabezadosDeMovimientos()).toContain('Vehículo');
      expect(limpio(fixture.nativeElement.querySelector('.mov-card').textContent)).toContain('OLD001');
    });

    it('un filtro de vehículo puesto (restaurado de la sesión) nunca queda escondido', async () => {
      vehiculosActivos = [VEHICULO];
      filtrosGuardados = { vehiculoId: 'veh-1' };
      await armar();
      expect(servicio.caja.calls.mostRecent().args[2]).toBe('veh-1');
      expect(campoVehiculo()).not.toBeNull();

      // Vuelto a «Todos», con un solo camión ya no hay a qué cambiar: se esconde.
      componente.vehiculoId.setValue(null);
      await estabilizar();
      expect(campoVehiculo()).toBeNull();
    });

    it('si la lista de vehículos no se puede traer, el filtro se queda (como antes)', async () => {
      vehiculosActivos = new Error('sin red');
      await armar();
      expect(campoVehiculo()).not.toBeNull();
      expect(encabezadosDeMovimientos()).toContain('Vehículo');
    });
  });

  it('si los movimientos no cargan lo dice, sin tabla vacía que parezca "no hay movimientos"', async () => {
    await armar((s) => {
      s.respuestaMovimientos = throwError(() => new Error('sin red'));
    });
    const t = texto();
    expect(t).toContain('No se pudieron cargar los movimientos');
    expect(t).toContain('Esto no quiere decir que no haya movimientos');
    expect(t).not.toContain('No hay movimientos para los filtros seleccionados');
  });

  it('eliminar pide confirmar, avisa lo que cambia y recarga', async () => {
    await armar();
    const consultasAntes = servicio.caja.calls.count();

    componente.eliminar(MOVIMIENTO);
    await estabilizar();

    const [cual, config] = dialogoAbierto.calls.mostRecent().args;
    expect(cual).toBe(ConfirmDialog);
    const mensaje = limpio(config.data.mensaje);
    expect(mensaje).toContain('préstamo');
    expect(mensaje).toContain('$ 120.000');
    expect(mensaje).toContain('02/03/2026');
    expect(mensaje).toContain('Yojan Pérez');
    expect(mensaje).toContain('Esto cambia la caja y lo que debe la turbo.');
    expect(servicio.eliminarMovimiento).toHaveBeenCalledOnceWith('mov-1');
    expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
  });

  it('borrar un pago también avisa que cambia lo que debe la turbo', async () => {
    await armar();
    componente.eliminar({ ...MOVIMIENTO, tipo: 'pago' });
    await estabilizar();
    const mensaje = limpio(dialogoAbierto.calls.mostRecent().args[1].data.mensaje);
    expect(mensaje).toContain('Esto cambia la caja y lo que debe la turbo.');
  });

  it('borrar un aporte o un retiro solo cambia la caja: no dice que cambia lo que debe la turbo', async () => {
    await armar();
    for (const tipo of ['aporte', 'retiro']) {
      componente.eliminar({ ...MOVIMIENTO, tipo, contraparte: 'quesera', contraparte_nombre: null });
      await estabilizar();
      const mensaje = limpio(dialogoAbierto.calls.mostRecent().args[1].data.mensaje);
      expect(mensaje).toContain(`Se borrará el ${tipo} de $ 120.000 del 02/03/2026. Con quién: La quesera.`);
      expect(mensaje).toContain('Esto cambia la caja; no cambia lo que debe la turbo.');
      expect(mensaje).not.toContain('y lo que debe la turbo');
    }
  });

  it('si no confirma, no elimina nada', async () => {
    await armar();
    alCerrar.confirmar = false;
    componente.eliminar(MOVIMIENTO);
    await estabilizar();
    expect(servicio.eliminarMovimiento).not.toHaveBeenCalled();
  });

  it('si el servidor no deja eliminar, avisa con su mensaje y no recarga', async () => {
    await armar((s) => {
      s.eliminarMovimiento.and.returnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { error: { detail: 'Ese pago ya no se puede borrar.' } },
            }),
        ),
      );
    });
    const consultasAntes = servicio.caja.calls.count();
    componente.eliminar(MOVIMIENTO);
    await estabilizar();
    expect(avisar.calls.mostRecent().args[0]).toBe('Ese pago ya no se puede borrar.');
    expect(servicio.caja.calls.count()).toBe(consultasAntes);
  });

  describe('cuadrar con el banco', () => {
    const AJUSTE_ENTRA: MovimientoTurbo = {
      ...MOVIMIENTO,
      id: 'mov-entra',
      tipo: 'ajuste_entra',
      contraparte: 'ninguna',
      contraparte_nombre: null,
      valor: '20000.50',
      metodo: 'ajuste',
      concepto: 'Ajuste para cuadrar con el banco: en el banco había $ 870.000,50 y Lactis decía $ 850.000',
    };
    const AJUSTE_SALE: MovimientoTurbo = {
      ...AJUSTE_ENTRA,
      id: 'mov-sale',
      tipo: 'ajuste_sale',
      valor: '70000',
      concepto: null,
    };

    /** El mismo período con un ajuste que metió 20.000,50 y otro que sacó 70.000. */
    const CON_AJUSTES = cajaCon([QUESERA, YOJAN, PEDRO], {
      entradas: {
        cobros_fletes: '800000', prestamos: '300000', aportes: '0', ajustes: '20000.50', total: '1120000.50',
      },
      salidas: {
        gastos: '200000',
        pago_conductores: '100000',
        mantenimientos: '0',
        documentos: '0',
        pagos_deudas: '50000',
        retiros: '0',
        ajustes: '70000',
        total: '420000',
      },
      variacion: '700000.50',
      caja_final: '800000.50',
    });

    it('un servidor de antes del cuadre (sin «ajustes»): el flujo es el de siempre y cuadra', async () => {
      await armar();
      expect(valoresDelFlujo('Cuadres con el banco')).toEqual([]);
      expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.100.000');
      expect(valorDelFlujo('Total salidas')).toBe('− $ 350.000');
      expect(centavosDelGrupo('Entradas')).toBe(110000000);
      expect(centavosDelGrupo('Salidas')).toBe(35000000);
      expect(texto()).not.toContain('No cuadra');
      expect(texto()).not.toContain('Los cuadres con el banco solo mueven la caja');
    });

    it('con ajustes: un renglón en entradas y otro en salidas, y cada lado suma exacto su total', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_AJUSTES)));
      expect(valoresDelFlujo('Cuadres con el banco')).toEqual(['$ 20.000,50', '$ 70.000']);
      expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.120.000,50');
      expect(valorDelFlujo('Total salidas')).toBe('− $ 420.000');
      expect(centavosDelGrupo('Entradas')).toBe(112000050);
      expect(centavosDelGrupo('Salidas')).toBe(42000000);
      // 100.000 + 1.120.000,50 − 420.000 = 800.000,50
      expect(valorDelFlujo('Caja al final')).toBe('$ 800.000,50');
      expect(texto()).not.toContain('No cuadra');
      expect(texto()).toContain(
        'Los cuadres con el banco solo mueven la caja: no cuentan en la utilidad de los viajes ni en lo que debe la turbo.',
      );
    });

    it('con ajustes en cero no muestra su renglón ni la nota de los ajustes', async () => {
      await armar((s) => {
        const base = cajaCon([QUESERA]);
        s.respuestaCaja = of({
          ...base,
          entradas: { ...base.entradas, ajustes: '0.00' },
          salidas: { ...base.salidas, ajustes: '0.00' },
        });
      });
      expect(valoresDelFlujo('Cuadres con el banco')).toEqual([]);
      expect(texto()).not.toContain('Los cuadres con el banco solo mueven la caja');
      expect(texto()).not.toContain('No cuadra');
    });

    it('si los renglones no suman el total que manda el servidor, lo dice', async () => {
      await armar((s) => {
        const base = cajaCon([QUESERA]);
        // Un total que incluye unos ajustes que no vinieron desglosados.
        s.respuestaCaja = of({ ...base, entradas: { ...base.entradas, total: '1120000' } });
      });
      expect(texto()).toContain('No cuadra: los renglones de las entradas no suman el total.');
      expect(texto()).not.toContain('No cuadra: los renglones de las salidas');
      // El aviso se ve, no está plegado.
      expect(fixture.nativeElement.querySelector('details tr.no-cuadra')).toBeNull();
      expect(fixture.nativeElement.querySelector('table.flujo tr.no-cuadra td[role="alert"]')).not.toBeNull();
    });

    it('si TODOS los renglones vienen en cero pero el total no, también lo dice', async () => {
      await armar((s) => {
        const base = cajaCon([QUESERA]);
        s.respuestaCaja = of({
          ...base,
          entradas: { cobros_fletes: '0', prestamos: '0', aportes: '0', total: '50000' },
        });
      });
      expect(texto()).toContain('No cuadra: los renglones de las entradas no suman el total.');
      expect(valorDelFlujo('Total entradas')).toBe('+ $ 50.000');
    });

    it('el supuesto de la pantalla dice que, si el banco dice otra cosa, se puede cuadrar (y dónde)', async () => {
      await armar();
      expect(texto()).toContain(
        'La caja es lo que debería haber según lo registrado. Si en el banco hay otra cifra, falta registrar algo',
      );
      expect(texto()).toContain('se puede «Cuadrar con el banco» (en el botón «Más» de arriba)');
    });

    it('a quien solo consulta no le aconseja registrar ni cuadrar: no tiene esos botones', async () => {
      puedeCrear = false;
      await armar();
      const t = texto();
      expect(botonDelEncabezado('Más')).toBeUndefined();
      expect(fixture.nativeElement.querySelector('button.boton-mas')).toBeNull();
      expect(fixture.nativeElement.querySelector('.mat-mdc-unelevated-button')).toBeNull();
      expect(botonDelEncabezado('Pagar deuda')).toBeUndefined();
      expect(t).toContain(
        'La caja es lo que debería haber según lo registrado. Si en el banco hay otra cifra, falta ' +
          'registrar algo: avísele a quien registra los movimientos de la turbo.',
      );
      expect(t).not.toContain('Cuadrar con el banco');
      expect(t).not.toContain('(un gasto, un préstamo, un retiro)');
    });

    it('«Cuadrar con el banco» (menú «Más») abre el diálogo con el vehículo del filtro; al guardar avisa y recarga', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      const consultasAntes = servicio.caja.calls.count();
      alCerrar.cuadre = {
        movimiento: { ...AJUSTE_SALE, fecha: dateToIso(hoyDate()) },
        caja_antes: '520000',
        saldo_real: '450000',
        diferencia: '-70000',
        caja_despues: '450000.00',
      };

      (await opcionDelMenu('item-cuadrar')).click();
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(CuadreCajaDialog);
      expect(config.data).toEqual({ vehiculoId: 'veh-1' });
      expect(limpio(avisar.calls.mostRecent().args[0])).toBe(
        `Cuadre anotado: la caja de ABC123 quedó en $ 450.000 al ${comoFecha(dateToIso(hoyDate()))}.`,
      );
      expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
    });

    it('un ajuste fechado antes del período amplía «Desde» para que se vea', async () => {
      await armar();
      componente.desde.setValue(new Date(2026, 2, 10));
      componente.hasta.setValue(new Date(2026, 2, 31));
      await estabilizar();
      alCerrar.cuadre = {
        movimiento: { ...AJUSTE_SALE, fecha: '2026-03-02' },
        caja_antes: '520000',
        saldo_real: '450000',
        diferencia: '-70000',
        caja_despues: '450000',
      };
      componente.cuadrarConElBanco();
      await estabilizar();
      expect(dateToIso(componente.desde.value)).toBe('2026-03-02');
      expect(avisar.calls.mostRecent().args[0]).toBe(
        'Cuadre anotado con fecha 02/03/2026: se amplió el período para que lo vea.',
      );
    });

    it('un ajuste no es de nadie: con «Con quién» puesto no promete que se vea en la lista', async () => {
      await armar();
      componente.desde.setValue(new Date(2026, 2, 10));
      componente.hasta.setValue(new Date(2026, 2, 31));
      componente.contraparte.setValue('quesera');
      await estabilizar();
      alCerrar.cuadre = {
        movimiento: { ...AJUSTE_SALE, fecha: '2026-03-02' },
        caja_antes: '520000',
        saldo_real: '450000',
        diferencia: '-70000',
        caja_despues: '450000',
      };
      componente.cuadrarConElBanco();
      await estabilizar();
      expect(dateToIso(componente.desde.value)).toBe('2026-03-02');
      expect(avisar.calls.mostRecent().args[0]).toBe(
        'Cuadre anotado con fecha 02/03/2026: se amplió el período, pero los filtros de la lista lo esconden.',
      );
    });

    it('si se cierra el diálogo sin cuadrar, no avisa ni recarga', async () => {
      await armar();
      const consultasAntes = servicio.caja.calls.count();
      componente.cuadrarConElBanco();
      await estabilizar();
      expect(avisar).not.toHaveBeenCalled();
      expect(servicio.caja.calls.count()).toBe(consultasAntes);
    });

    it('la lista dice qué fue cada cuadre, si entra o sale de la caja, y «—» en con quién y en el método', async () => {
      await armar((s) => (s.respuestaMovimientos = of(pagina([AJUSTE_ENTRA, AJUSTE_SALE]))));
      const filas = (
        Array.from(fixture.nativeElement.querySelectorAll('.alto-limitado tr.mat-mdc-row')) as HTMLElement[]
      ).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => limpio(td.textContent)));

      expect(filas[0][1]).toBe('Cuadre con el banco (sobraba) Entra a la caja');
      expect(filas[0][2]).toBe('—');
      expect(filas[0][4]).toBe('$ 20.000,50');
      expect(filas[1][1]).toBe('Cuadre con el banco (faltaba) Sale de la caja');
      expect(filas[1][2]).toBe('—');
      expect(filas[1][4]).toBe('$ 70.000');
      // Un cuadre no se pagó de ninguna forma: el método dice «—», no la palabra interna «ajuste».
      const metodos = (Array.from(fixture.nativeElement.querySelectorAll('.mov-card td.mov-metodo')) as HTMLElement[]).map(
        (td) => limpio(td.textContent),
      );
      expect(metodos).toEqual(['—', '—']);
      // Nunca «La quesera»: un ajuste no es de nadie.
      expect(filas.flat().join(' ')).not.toContain('La quesera');
    });

    it('«Qué fue» tiene «Cuadres con el banco», que pide los dos juntos', async () => {
      await armar();
      componente.tipo.setValue('ajuste');
      await estabilizar();
      expect(servicio.movimientos.calls.mostRecent().args[0].tipo).toBe('ajuste');
      const elegido = fixture.nativeElement.querySelector('#filtros-movimientos .mat-mdc-select-value-text');
      expect(limpio((elegido as HTMLElement).textContent)).toBe('Cuadres con el banco');
      expect(componente.contarFiltros()).toBe(1);
    });

    it('borrar un cuadre dice que la caja vuelve a quedar como antes y no habla de deudas que no toca', async () => {
      await armar();
      const consultasAntes = servicio.caja.calls.count();
      componente.eliminar(AJUSTE_ENTRA);
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(ConfirmDialog);
      expect(config.data.titulo).toBe('Eliminar cuadre con el banco');
      const mensaje = limpio(config.data.mensaje);
      expect(mensaje).toContain('$ 20.000,50');
      expect(mensaje).toContain('02/03/2026');
      expect(mensaje).toContain('Se borrará el cuadre con el banco de');
      expect(mensaje).toContain('La caja vuelve a quedar como antes del cuadre');
      expect(mensaje).not.toContain('La quesera');
      expect(servicio.eliminarMovimiento).toHaveBeenCalledOnceWith('mov-entra');
      expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
    });
  });
});
