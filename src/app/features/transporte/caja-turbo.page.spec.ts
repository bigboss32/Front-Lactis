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
  CuadreCaja,
  DeudaTurbo,
  MovimientoTurbo,
  Page,
  PuntoCajaTurbo,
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
  let alCerrar: {
    movimiento: MovimientoTurbo | undefined;
    confirmar: boolean;
    cuadre: CuadreCaja | undefined;
  };
  /** ¿El usuario tiene transporte:crear? (Los demás permisos, siempre.) Se cambia ANTES de `armar`. */
  let puedeCrear: boolean;
  beforeEach(() => (puedeCrear = true));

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
          useValue: { list: () => of({ items: [], total: 0, page: 1, page_size: 100, pages: 1 }) },
        },
        { provide: MatDialog, useValue: { open: dialogoAbierto } },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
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
      expect(mensaje).toContain(`Se borrará el ${tipo} de $ 120.000 del 02/03/2026 (La quesera).`);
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

    /** Los valores de todos los renglones con ese rótulo (las entradas primero, luego las salidas). */
    const valoresDelFlujo = (rotulo: string): string[] =>
      (Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[])
        .filter((tr) => limpio(tr.querySelector('th')?.textContent ?? null) === rotulo)
        .map((tr) => limpio(tr.querySelector('td')?.textContent ?? null));

    /** Los valores de los renglones de un grupo («Entradas» o «Salidas») hasta su total, en centavos. */
    const centavosDelGrupo = (grupo: string): number => {
      const filas = Array.from(fixture.nativeElement.querySelectorAll('table.flujo tr')) as HTMLElement[];
      const desde = filas.findIndex((tr) => limpio(tr.textContent) === grupo);
      let suma = 0;
      for (const tr of filas.slice(desde + 1)) {
        if (tr.classList.contains('subtotal')) break;
        const valor = limpio(tr.querySelector('td')?.textContent ?? null)
          .replace(/[^\d,-]/g, '')
          .replace(',', '.');
        suma += Math.round(Number(valor) * 100);
      }
      return suma;
    };

    it('un servidor de antes del cuadre (sin «ajustes»): el flujo es el de siempre y cuadra', async () => {
      await armar();
      expect(valoresDelFlujo('Ajustes para cuadrar con el banco')).toEqual([]);
      expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.100.000');
      expect(valorDelFlujo('Total salidas')).toBe('− $ 350.000');
      expect(centavosDelGrupo('Entradas')).toBe(110000000);
      expect(centavosDelGrupo('Salidas')).toBe(35000000);
      expect(texto()).not.toContain('No cuadra');
      expect(texto()).not.toContain('Los ajustes para cuadrar con el banco solo mueven la caja');
    });

    it('con ajustes: un renglón en entradas y otro en salidas, y cada lado suma exacto su total', async () => {
      await armar((s) => (s.respuestaCaja = of(CON_AJUSTES)));
      expect(valoresDelFlujo('Ajustes para cuadrar con el banco')).toEqual(['$ 20.000,50', '$ 70.000']);
      expect(valorDelFlujo('Total entradas')).toBe('+ $ 1.120.000,50');
      expect(valorDelFlujo('Total salidas')).toBe('− $ 420.000');
      expect(centavosDelGrupo('Entradas')).toBe(112000050);
      expect(centavosDelGrupo('Salidas')).toBe(42000000);
      // 100.000 + 1.120.000,50 − 420.000 = 800.000,50
      expect(valorDelFlujo('Caja al final')).toBe('$ 800.000,50');
      expect(texto()).not.toContain('No cuadra');
      expect(texto()).toContain(
        'Los ajustes para cuadrar con el banco solo mueven la caja: no cuentan en la utilidad de los viajes ni en lo que debe la turbo.',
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
      expect(valoresDelFlujo('Ajustes para cuadrar con el banco')).toEqual([]);
      expect(texto()).not.toContain('Los ajustes para cuadrar con el banco solo mueven la caja');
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
    });

    it('el supuesto de la pantalla dice que, si el banco dice otra cosa, se puede cuadrar', async () => {
      await armar();
      expect(texto()).toContain(
        'La caja es lo que debería haber según lo registrado. Si en el banco hay otra cifra, falta registrar algo',
      );
      expect(texto()).toContain('se puede «Cuadrar con el banco»');
    });

    it('a quien solo consulta no le aconseja registrar ni cuadrar: no tiene esos botones', async () => {
      puedeCrear = false;
      await armar();
      const t = texto();
      expect(fixture.nativeElement.querySelector('button.boton-cuadrar')).toBeNull();
      expect(fixture.nativeElement.querySelector('button[aria-label="Otros movimientos"]')).toBeNull();
      expect(t).toContain(
        'La caja es lo que debería haber según lo registrado. Si en el banco hay otra cifra, falta ' +
          'registrar algo: avísele a quien registra los movimientos de la turbo.',
      );
      expect(t).not.toContain('Cuadrar con el banco');
      expect(t).not.toContain('(un gasto, un préstamo, un retiro)');
    });

    it('«Cuadrar con el banco» abre el diálogo con el vehículo del filtro; al guardar avisa y recarga', async () => {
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

      (fixture.nativeElement.querySelector('button.boton-cuadrar') as HTMLButtonElement).click();
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(CuadreCajaDialog);
      expect(config.data).toEqual({ vehiculoId: 'veh-1' });
      expect(limpio(avisar.calls.mostRecent().args[0])).toBe(
        `Ajuste anotado: la caja de ABC123 quedó en $ 450.000 al ${comoFecha(dateToIso(hoyDate()))}.`,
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
        'Ajuste anotado con fecha 02/03/2026: se amplió el período para que lo vea.',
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
        'Ajuste anotado con fecha 02/03/2026: se amplió el período, pero los filtros de la lista lo esconden.',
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

    it('el menú «Otros movimientos» también trae «Cuadrar con el banco» (en el celular es la única entrada)', async () => {
      await armar();
      (fixture.nativeElement.querySelector('button[aria-label="Otros movimientos"]') as HTMLButtonElement).click();
      await estabilizar();
      const item = document.querySelector('.item-cuadrar') as HTMLButtonElement | null;
      expect(item).not.toBeNull();
      expect(limpio(item!.textContent)).toContain('Cuadrar con el banco');
      item!.click();
      await estabilizar();
      expect(dialogoAbierto.calls.mostRecent().args[0]).toBe(CuadreCajaDialog);
    });

    it('la lista dice qué fue cada ajuste, si entra o sale de la caja, y «—» en con quién', async () => {
      await armar((s) => (s.respuestaMovimientos = of(pagina([AJUSTE_ENTRA, AJUSTE_SALE]))));
      const filas = (
        Array.from(fixture.nativeElement.querySelectorAll('.alto-limitado tr.mat-mdc-row')) as HTMLElement[]
      ).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => limpio(td.textContent)));

      expect(filas[0][1]).toBe('Ajuste: sobraba en el banco Entra a la caja');
      expect(filas[0][2]).toBe('—');
      expect(filas[0][4]).toBe('$ 20.000,50');
      expect(filas[1][1]).toBe('Ajuste: faltaba en el banco Sale de la caja');
      expect(filas[1][2]).toBe('—');
      expect(filas[1][4]).toBe('$ 70.000');
      // Nunca «La quesera»: un ajuste no es de nadie.
      expect(filas.flat().join(' ')).not.toContain('La quesera');
    });

    it('«Qué fue» tiene «Ajustes con el banco», que pide los dos ajustes juntos', async () => {
      await armar();
      componente.tipo.setValue('ajuste');
      await estabilizar();
      expect(servicio.movimientos.calls.mostRecent().args[0].tipo).toBe('ajuste');
      const elegido = fixture.nativeElement.querySelector('#filtros-movimientos .mat-mdc-select-value-text');
      expect(limpio((elegido as HTMLElement).textContent)).toBe('Ajustes con el banco');
      expect(componente.contarFiltros()).toBe(1);
    });

    it('borrar un ajuste dice que la caja vuelve a quedar como antes y no habla de deudas que no toca', async () => {
      await armar();
      const consultasAntes = servicio.caja.calls.count();
      componente.eliminar(AJUSTE_ENTRA);
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(ConfirmDialog);
      expect(config.data.titulo).toBe('Eliminar ajuste');
      const mensaje = limpio(config.data.mensaje);
      expect(mensaje).toContain('$ 20.000,50');
      expect(mensaje).toContain('02/03/2026');
      expect(mensaje).toContain('La caja vuelve a quedar como antes del ajuste');
      expect(mensaje).not.toContain('La quesera');
      expect(servicio.eliminarMovimiento).toHaveBeenCalledOnceWith('mov-entra');
      expect(servicio.caja.calls.count()).toBe(consultasAntes + 1);
    });
  });
});
