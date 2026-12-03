import { HttpErrorResponse } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CajaTurbo,
  DeudaTurbo,
  MovimientoTurbo,
  Page,
  PuntoCajaTurbo,
} from '../../core/models';
import { AppChart } from '../../shared/chart';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { CajaTurboPage } from './caja-turbo.page';
import { CajaTurboService } from './caja.service';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * Lo barato de la página «Caja y deudas»: que pinte las cifras tal como las manda el servidor,
 * que el desglose de deudas sume el total, que un saldo negativo se vea (y no se pueda «pagar»),
 * que un fallo de red NO se lea como "caja en cero" y que una respuesta vieja no pise la nueva.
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
/** A Pedro la turbo le pagó de más: el saldo es negativo y se ve así. */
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
      total_deuda: '340000',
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
  let alCerrar: { movimiento: MovimientoTurbo | undefined; confirmar: boolean };

  const armar = async (preparar?: (s: ServicioFalso) => void): Promise<void> => {
    servicio = new ServicioFalso();
    preparar?.(servicio);
    alCerrar = { movimiento: undefined, confirmar: true };
    avisar = jasmine.createSpy('open');
    dialogoAbierto = jasmine.createSpy('open').and.callFake((cual: unknown) => ({
      afterClosed: () => of(cual === ConfirmDialog ? alCerrar.confirmar : alCerrar.movimiento),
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
          useValue: { list: () => of({ items: [], total: 0, page: 1, page_size: 100, pages: 1 }) },
        },
        { provide: MatDialog, useValue: { open: dialogoAbierto } },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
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

  /** Las celdas de una fila de la tabla de deudas, como se leen. */
  const filaDeDeuda = (i: number): string[] =>
    Array.from(
      (fixture.nativeElement.querySelectorAll('.deudas-card tr.mat-mdc-row')[i] as HTMLElement)
        .querySelectorAll('td'),
    ).map((td) => limpio((td as HTMLElement).textContent));

  const pieDeDeudas = (): string[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('.deudas-card tr.mat-mdc-footer-row td'),
    ).map((td) => limpio((td as HTMLElement).textContent));

  /** El valor de un renglón de las tablas de flujo, buscado por su rótulo. */
  const valorDelFlujo = (rotulo: string): string | null => {
    const fila = (
      Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[]
    ).find((tr) => limpio(tr.querySelector('th')?.textContent ?? null) === rotulo);
    return fila ? limpio(fila.querySelector('td')?.textContent ?? null) : null;
  };

  const botonesPagar = (): HTMLButtonElement[] =>
    (
      Array.from(fixture.nativeElement.querySelectorAll('.deudas-card tr.mat-mdc-row button')) as HTMLButtonElement[]
    ).filter((b) => limpio(b.textContent) === 'Pagar');

  it('pide la caja del mes en curso y pinta las cifras tal como las manda el servidor', async () => {
    await armar();
    const [desde, hasta] = servicio.caja.calls.mostRecent().args as string[];
    expect(desde).toMatch(/^\d{4}-\d{2}-01$/);
    expect(hasta).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const t = texto();
    expect(t).toContain('Caja de la turbo');
    expect(t).toContain('$ 850.000');
    expect(t).toContain('Debe la turbo');
    expect(t).toContain('$ 340.000');
    expect(t).toContain('Por cobrar');
    expect(t).toContain('$ 200.000');
    expect(t).toContain('Posición neta');
    expect(t).toContain('$ 710.000');
  });

  it('el flujo se lee de arriba abajo: caja al empezar + entradas − salidas = caja al final', async () => {
    await armar();
    expect(valorDelFlujo('Caja al empezar')).toBe('$ 100.000');
    expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.100.000');
    expect(valorDelFlujo('Total salidas')).toBe('− $ 350.000');
    expect(valorDelFlujo('Caja al final')).toBe('$ 850.000');
    // Cada desglose es lo que dice el servidor, sin recalcular nada.
    expect(valorDelFlujo('Cobros de fletes')).toBe('$ 800.000');
    expect(valorDelFlujo('Pagos de deudas (quesera, administrador, choferes y fiados)')).toBe('$ 50.000');
  });

  it('dice quién puso la plata de los gastos y el total cuadra', async () => {
    await armar();
    expect(valorDelFlujo('La caja de la turbo')).toBe('$ 300.000');
    expect(valorDelFlujo('Los choferes, de su bolsillo')).toBe('$ 120.000');
    expect(valorDelFlujo('La quesera')).toBe('$ 0');
    // Un servidor de antes de lo fiado no manda «proveedor»: se lee 0 y la cuenta sigue cuadrando.
    expect(valorDelFlujo('Quedó debiendo (fiado)')).toBe('$ 0');
    expect(valorDelFlujo('Total de gastos')).toBe('$ 420.000');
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
      expect(valorDelFlujo('Los choferes, de su bolsillo')).toBe('$ 120.000');
      expect(valorDelFlujo('La quesera')).toBe('$ 0');
      expect(valorDelFlujo('Quedó debiendo (fiado)')).toBe('$ 80.000');
      expect(valorDelFlujo('Total de gastos')).toBe('$ 500.000');
      expect(texto()).toContain('y lo que quedó fiado, no sale de la caja');
    });

    it('cada proveedor es su propia deuda «(fiado)», el desglose suma exacto lo que debe la turbo', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_FIADO)));
      expect(filaDeDeuda(2).slice(0, 5)).toEqual([
        'Bomba Texaco (fiado)', '$ 0', '$ 80.000', '$ 0', '$ 80.000',
      ]);
      expect(pieDeDeudas()[4]).toBe('$ 450.000');
      // 250.000 + 120.000 + 80.000 = 450.000
      expect(texto()).toContain('A la quesera $ 250.000 · a choferes $ 120.000 · por lo fiado $ 80.000');
      expect(componente.deudas().total).toBe(450000);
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

    it('sin nada fiado no lo menciona en el desglose de la deuda', async () => {
      await armar();
      expect(texto()).not.toContain('por lo fiado');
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

  it('la tabla de deudas suma por columna y el pie es el total de deuda del servidor', async () => {
    await armar();
    expect(filaDeDeuda(0).slice(0, 5)).toEqual([
      'La quesera', '$ 300.000', '$ 0', '$ 50.000', '$ 250.000',
    ]);
    expect(filaDeDeuda(1)[0]).toBe('Yojan Pérez');
    expect(pieDeDeudas().slice(0, 5)).toEqual([
      'Total', '$ 300.000', '$ 130.000', '$ 90.000', '$ 340.000',
    ]);
    // Y el desglose del KPI suma lo mismo: quesera 250.000 + choferes 90.000.
    expect(texto()).toContain('A la quesera $ 250.000');
    expect(texto()).toContain('a choferes $ 90.000');
  });

  it('un saldo negativo se muestra tal cual, rotulado a favor de la turbo, y no ofrece «Pagar»', async () => {
    await armar();
    const pedro = filaDeDeuda(2);
    expect(pedro[0]).toBe('Pedro');
    // Con su signo: ni se esconde ni se pinta en cero.
    expect(pedro[4]).toMatch(/-\s?\$\s?30\.000/);
    expect(pedro[4]).toContain('Pagó de más · a favor de la turbo');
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
    componente.pagarDeuda();
    const config = dialogoAbierto.calls.mostRecent().args[1];
    expect(config.data.tipo).toBe('pago');
    expect(config.data.contraparte).toBeUndefined();
    expect(config.data.valor).toBeNull();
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
      s.respuestaCaja = of(cajaCon([], { serie: [] }));
    });
    expect(texto()).toContain('La turbo no le debe nada a nadie');
    expect(fixture.nativeElement.querySelector('.deudas-card table')).toBeNull();
  });

  it('un fallo de red NO se lee como caja en cero: no pinta cifras y dice que es la consulta', async () => {
    await armar((s) => {
      s.respuestaCaja = throwError(() => new Error('sin red'));
    });
    const t = texto();
    expect(t).toContain('No se pudo cargar la caja de la turbo');
    expect(t).toContain('Esto no quiere decir que la caja esté en cero');
    expect(t).not.toContain('Posición neta');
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
    expect(mensaje).toContain('cambia la caja');
    expect(servicio.eliminarMovimiento).toHaveBeenCalledOnceWith('mov-1');
    expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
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
});
