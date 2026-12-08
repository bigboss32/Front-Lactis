import { OverlayContainer } from '@angular/cdk/overlay';
import { HttpErrorResponse } from '@angular/common/http';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AbstractControl } from '@angular/forms';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { EstadoCajaTurbo, MovimientoTurbo, Page, Vehiculo, Viaje } from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { CajaTurboService } from './caja.service';
import { MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';
import { ViajeListPage } from './viaje-list.page';
import { ViajesService } from './viajes.service';

/**
 * La lista de viajes con la plata de la turbo arriba, lo que falta cobrar de cada viaje, las notas
 * de "el conductor puso" / "la quesera puso" y lo que se esconde cuando no dice nada (el vehículo con
 * un solo camión, el conductor que nadie anotó). Lo de siempre (filtros, tabla) no se vuelve a
 * probar aquí.
 */

const ESTADO: EstadoCajaTurbo = {
  hasta: '2026-03-31',
  vehiculo_id: null,
  caja: '850000',
  deudas: [],
  total_deuda: '340000',
  por_cobrar: '200000',
  posicion_neta: '710000',
};

function viaje(numero: number, extra: Partial<Viaje> = {}): Viaje {
  return {
    id: `v-${numero}`,
    empresa_id: 'e-1',
    estado: 'finalizado',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    numero,
    vehiculo_id: 'veh-1',
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: 'La turbo',
    fecha_salida: '2026-03-10',
    fecha_regreso: null,
    origen: 'Nápoles',
    destino: 'Cali',
    conductor_nombre: 'Yojan Pérez',
    pago_conductor: '100000',
    odometro_salida: null,
    odometro_regreso: null,
    observaciones: null,
    total_ingresos: '900000',
    ingresos_terceros: '900000',
    ingresos_internos: '0',
    total_gastos_viaje: '400000',
    utilidad: '500000',
    saldo_cartera: '0',
    ...extra,
  };
}

/**
 * Un viaje donde el conductor puso 120.000 y la quesera 30.000 (lo demás salió de la caja). De sus
 * 900.000 de fletes se cobraron 800.000: le faltan 100.000 por cobrar.
 */
const CON_PLATA_AJENA = viaje(1, {
  total_cobrado: '800000',
  saldo_cartera: '100000',
  gastos_pagados_caja: '150000',
  puesto_por_conductor: '120000',
  puesto_por_quesera: '30000',
  caja_del_viaje: '550000',
});
/** Un viaje donde todo salió de la caja: no debe llevar ninguna marca. */
const TODO_CAJA = viaje(2, {
  total_cobrado: '0',
  gastos_pagados_caja: '300000',
  puesto_por_conductor: '0',
  puesto_por_quesera: '0',
  caja_del_viaje: '-300000',
});
/** Un servidor viejo no manda los campos nuevos: la pantalla no se rompe ni inventa nada. */
const SERVIDOR_VIEJO = viaje(3);

/** El camión de siempre, y un segundo vehículo para las pruebas con varios. */
const TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo' } as Vehiculo;
const OTRO = { id: 'veh-2', placa: 'XYZ987', nombre: null } as Vehiculo;

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class ViajesFalso {
  respuesta: Observable<Page<Viaje>> = of(pagina([CON_PLATA_AJENA, TODO_CAJA, SERVIDOR_VIEJO]));
  list = jasmine.createSpy('list').and.callFake((): Observable<Page<Viaje>> => this.respuesta);
  eliminar = jasmine.createSpy('eliminar').and.callFake((): Observable<void> => of(undefined));
}

class CajaFalsa {
  respuesta: Observable<EstadoCajaTurbo> = of(ESTADO);
  estado = jasmine.createSpy('estado').and.callFake((): Observable<EstadoCajaTurbo> => this.respuesta);
}

@Component({ template: '' })
class Vacia {}

describe('ViajeListPage: la plata de la turbo', () => {
  let fixture: ComponentFixture<ViajeListPage>;
  let componente: ViajeListPage;
  let caja: CajaFalsa;
  let dialogoAbierto: jasmine.Spy;
  let avisar: jasmine.Spy;
  let movimientoAlCerrar: MovimientoTurbo | undefined;
  let viajes: ViajesFalso;
  /** Lo que responde el diálogo de confirmar: true = el usuario confirma. */
  let confirma = true;
  let tienePermisos = true;
  /** La lista de vehículos activos (por omisión, dos: la columna y el filtro «Vehículo» a la vista). */
  let vehiculosActivos: () => Observable<Page<Vehiculo>>;
  /** Filtros que quedaron puestos de otra visita: los restaura EstadoFiltrosService al entrar. */
  let filtrosGuardados: Record<string, unknown>;

  beforeEach(() => {
    confirma = true;
    tienePermisos = true;
    vehiculosActivos = () => of(pagina([TURBO, OTRO]));
    filtrosGuardados = {};
  });

  const armar = async (preparar?: (caja: CajaFalsa, viajes: ViajesFalso) => void): Promise<void> => {
    caja = new CajaFalsa();
    viajes = new ViajesFalso();
    preparar?.(caja, viajes);
    movimientoAlCerrar = undefined;
    // El diálogo de confirmar (texto, `accion`) responde `confirma`; el del movimiento, el movimiento
    dialogoAbierto = jasmine.createSpy('open').and.callFake((componente: unknown) => ({
      afterClosed: () => of(componente === ConfirmDialog ? confirma : movimientoAlCerrar),
    }));
    avisar = jasmine.createSpy('open');
    await TestBed.configureTestingModule({
      imports: [ViajeListPage, NoopAnimationsModule],
      providers: [
        provideRouter([{ path: 'transporte/caja', component: Vacia }]),
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: ViajesService, useValue: viajes },
        { provide: CajaTurboService, useValue: caja },
        { provide: VehiculosService, useValue: { list: () => vehiculosActivos() } },
        { provide: MatDialog, useValue: { open: dialogoAbierto } },
        { provide: MatSnackBar, useValue: { open: avisar } },
        {
          provide: EstadoFiltrosService,
          useValue: {
            // Como el de verdad: restaura sin avisar (la pantalla hace su primera carga aparte).
            vincular: (_clave: string, controles: Record<string, AbstractControl>) => {
              for (const [nombre, valor] of Object.entries(filtrosGuardados)) {
                controles[nombre]?.setValue(valor, { emitEvent: false });
              }
            },
          },
        },
        {
          provide: AuthService,
          useValue: { hasPermission: () => tienePermisos, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeListPage);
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

  const limpio = (texto: string | null | undefined): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const texto = (): string => limpio(fixture.nativeElement.textContent);

  const franja = (): Record<string, string> => {
    const items = Array.from(fixture.nativeElement.querySelectorAll('.franja-item')) as HTMLElement[];
    return Object.fromEntries(
      items.map((i) => [
        limpio(i.querySelector('.titulo')?.textContent),
        limpio(i.querySelector('.valor')?.textContent),
      ]),
    );
  };

  /** Las celdas de la fila del viaje número `n`, por columna. */
  const celda = (fila: number, etiqueta: string): HTMLElement => {
    const tr = fixture.nativeElement.querySelectorAll('.alto-limitado tr.mat-mdc-row')[fila] as HTMLElement;
    return tr.querySelector(`td[data-label="${etiqueta}"]`) as HTMLElement;
  };

  /** Los títulos de las columnas, en orden (la de las acciones no tiene título). */
  const encabezados = (): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll('.alto-limitado th')) as HTMLElement[]).map((th) =>
      limpio(th.textContent),
    );

  /** Los nombres de los filtros de la barra. */
  const filtros = (): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll('.page-toolbar mat-label')) as HTMLElement[]).map((l) =>
      limpio(l.textContent),
    );

  describe('la franja de la caja', () => {
    it('muestra caja, deuda y por cobrar de HOY, tal como los manda el servidor', async () => {
      await armar();
      expect(franja()).toEqual({
        'Caja de la turbo': '$ 850.000',
        'Debe la turbo': '$ 340.000',
        'Por cobrar hoy': '$ 200.000',
      });
      const [hasta, vehiculo] = caja.estado.calls.mostRecent().args;
      expect(hasta).toBe(dateToIso(hoyDate()));
      expect(vehiculo).toBeNull();
    });

    it('enlaza a «Caja y deudas»', async () => {
      await armar();
      const enlace = fixture.nativeElement.querySelector('a.franja-enlace') as HTMLAnchorElement;
      expect(enlace.getAttribute('href')).toBe('/transporte/caja');
      expect(limpio(enlace.textContent)).toContain('Ver caja y deudas');
    });

    it('va sobria: sin iconos ni colores por tipo de dato en las tres cifras', async () => {
      await armar();
      const items = Array.from(fixture.nativeElement.querySelectorAll('.franja-item')) as HTMLElement[];
      expect(items.length).toBe(3);
      for (const item of items) {
        expect(item.querySelector('mat-icon')).toBeNull();
        expect(item.className).not.toContain('tono-');
      }
    });

    it('«Por cobrar hoy» conserva su ayuda: no cuenta los fletes de viajes que todavía no salen', async () => {
      await armar();
      const porCobrar = fixture.debugElement.queryAll(By.css('.franja-item'))[2];
      expect(porCobrar.injector.get(MatTooltip).message).toBe(
        'Lo que se debe al día de hoy. No cuenta los fletes de viajes con salida después de hoy; la cartera sí los muestra.',
      );
    });

    it('una caja negativa se pinta en rojo, no como una cifra más', async () => {
      await armar((c) => {
        c.respuesta = of({ ...ESTADO, caja: '-12000' });
      });
      const valor = fixture.nativeElement.querySelector('.franja-item .valor') as HTMLElement;
      expect(valor.classList).toContain('negativa');
      expect(limpio(valor.textContent)).toMatch(/-\s?\$\s?12\.000/);
    });

    it('si falla NO dice que la caja está en cero: lo dice como falla de la consulta y la lista sigue', async () => {
      await armar((c) => {
        c.respuesta = throwError(() => new Error('sin red'));
      });
      expect(fixture.nativeElement.querySelector('.franja-item')).toBeNull();
      const aviso = fixture.nativeElement.querySelector('.franja-aviso') as HTMLElement;
      expect(aviso.getAttribute('role')).toBe('alert');
      expect(texto()).toContain('No se pudo consultar la caja de la turbo');
      expect(texto()).toContain('Esto no quiere decir que esté en cero');
      // Los viajes se ven igual.
      expect(fixture.nativeElement.querySelectorAll('.alto-limitado tr.mat-mdc-row').length).toBe(3);
    });

    it('«Reintentar» vuelve a consultar y deja la franja', async () => {
      await armar((c) => {
        c.respuesta = throwError(() => new Error('sin red'));
      });
      caja.respuesta = of(ESTADO);
      const reintentar = (
        Array.from(fixture.nativeElement.querySelectorAll('.franja-aviso button')) as HTMLButtonElement[]
      )[0];
      reintentar.click();
      await estabilizar();
      expect(franja()['Caja de la turbo']).toBe('$ 850.000');
      expect(fixture.nativeElement.querySelector('.franja-aviso')).toBeNull();
    });

    it('al elegir un vehículo consulta la caja de ESE vehículo', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-2');
      await estabilizar();
      expect(caja.estado.calls.mostRecent().args[1]).toBe('veh-2');
    });

    it('una respuesta vieja no pisa la del último vehículo elegido', async () => {
      await armar();
      const lenta = new Subject<EstadoCajaTurbo>();
      const rapida = new Subject<EstadoCajaTurbo>();

      caja.respuesta = lenta;
      const primera = componente.cargarCaja();
      caja.respuesta = rapida;
      const segunda = componente.cargarCaja();

      rapida.next({ ...ESTADO, caja: '111111' });
      rapida.complete();
      await segunda;
      lenta.next({ ...ESTADO, caja: '999999' });
      lenta.complete();
      await primera;

      expect(componente.estadoCaja()?.caja).toBe('111111');
    });
  });

  describe('el encabezado y el menú «Más acciones»', () => {
    const encabezado = (): HTMLElement => fixture.nativeElement.querySelector('app-page-header') as HTMLElement;
    const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
    const disparador = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector('button[aria-label="Más acciones"]');
    const abrirMenu = async (): Promise<void> => {
      expect(disparador()).withContext('el botón «⋮»').not.toBeNull();
      disparador()!.click();
      await estabilizar();
    };
    const itemMenu = (t: string): HTMLButtonElement | undefined =>
      (Array.from(overlay().querySelectorAll('.mat-mdc-menu-item')) as HTMLButtonElement[]).find((b) =>
        limpio(b.textContent).includes(t),
      );

    it('solo el título, sin subtítulo, y «Nuevo viaje» como único botón relleno', async () => {
      await armar();
      expect(limpio(encabezado().querySelector('h1')?.textContent)).toBe('Viajes');
      expect(encabezado().querySelector('p')).toBeNull();
      const rellenos = Array.from(encabezado().querySelectorAll('[mat-flat-button]')) as HTMLElement[];
      expect(rellenos.length).toBe(1);
      expect(limpio(rellenos[0].textContent)).toContain('Nuevo viaje');
      // Préstamo y pago ya no son botones del encabezado: están en el «⋮».
      expect(limpio(encabezado().textContent)).not.toContain('Registrar préstamo');
      expect(limpio(encabezado().textContent)).not.toContain('Pagar deuda');
      expect(disparador()).not.toBeNull();
    });

    it('el «⋮» trae «Registrar préstamo» y «Pagar deuda»', async () => {
      await armar();
      await abrirMenu();
      const items = (Array.from(overlay().querySelectorAll('.mat-mdc-menu-item')) as HTMLElement[]).map((b) =>
        limpio(b.textContent),
      );
      expect(items.length).toBe(2);
      expect(items[0]).toContain('Registrar préstamo');
      expect(items[1]).toContain('Pagar deuda');
      // El menú también se anuncia con su nombre a un lector de pantalla, no solo el botón.
      expect(overlay().querySelector('.mat-mdc-menu-panel')?.getAttribute('aria-label')).toBe('Más acciones');
    });

    it('«Registrar préstamo» desde el menú abre el diálogo de préstamo y, si se registra, avisa y recarga la franja', async () => {
      await armar();
      const antes = caja.estado.calls.count();
      movimientoAlCerrar = { id: 'mov-1' } as MovimientoTurbo;

      await abrirMenu();
      itemMenu('Registrar préstamo')!.click();
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(MovimientoFormDialog);
      expect(config.data).toEqual({ tipo: 'prestamo', vehiculoId: null });
      expect(avisar).toHaveBeenCalledWith('Movimiento registrado', 'OK', jasmine.anything());
      expect(caja.estado.calls.count()).toBe(antes + 1);
    });

    it('«Pagar deuda» desde el menú abre el diálogo de pago con el vehículo filtrado', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      await abrirMenu();
      itemMenu('Pagar deuda')!.click();
      await estabilizar();
      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(MovimientoFormDialog);
      expect(config.data).toEqual({ tipo: 'pago', vehiculoId: 'veh-1' });
    });

    it('si se cierra sin registrar nada no avisa ni recarga', async () => {
      await armar();
      const antes = caja.estado.calls.count();
      componente.registrarPrestamo();
      await estabilizar();
      expect(avisar).not.toHaveBeenCalled();
      expect(caja.estado.calls.count()).toBe(antes);
    });

    it('sin permiso de crear no hay «⋮» ni «Nuevo viaje»', async () => {
      tienePermisos = false;
      await armar();
      expect(disparador()).toBeNull();
      expect(limpio(encabezado().textContent)).not.toContain('Nuevo viaje');
    });
  });

  describe('eliminar un viaje', () => {
    const botones = (): HTMLButtonElement[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll('.alto-limitado td.col-acciones button'),
      ) as HTMLButtonElement[];

    const datosDelDialogo = (): { titulo: string; mensaje: string; accion: string; peligro: boolean } =>
      dialogoAbierto.calls.mostRecent().args[1].data;

    it('cada fila trae su botón «Eliminar», rotulado con el número del viaje', async () => {
      await armar();
      expect(botones().length).toBe(3);
      expect(botones().map((b) => b.getAttribute('aria-label'))).toEqual([
        'Eliminar el viaje 1', 'Eliminar el viaje 2', 'Eliminar el viaje 3',
      ]);
    });

    it('sin permiso de eliminar no hay botón', async () => {
      tienePermisos = false;
      await armar();
      expect(botones().length).toBe(0);
    });

    it('tocar el botón no abre el detalle del viaje', async () => {
      await armar();
      const router = TestBed.inject(Router);
      const navegar = spyOn(router, 'navigate').and.resolveTo(true);
      botones()[1].click();
      await estabilizar();
      expect(navegar).not.toHaveBeenCalled();
    });

    it('un viaje sin plata cobrada se elimina sin hablar de abonos, y la lista y la caja se recargan', async () => {
      await armar();
      const listadas = viajes.list.calls.count();
      const cajas = caja.estado.calls.count();
      botones()[1].click(); // viaje 2: cobrado 0
      await estabilizar();

      const dialogo = datosDelDialogo();
      expect(dialogo.titulo).toBe('Eliminar viaje');
      expect(dialogo.mensaje).toContain('el viaje Nº 2 (Nápoles → Cali, 10/03/2026)');
      expect(dialogo.mensaje).not.toContain('abonos');
      expect(dialogo.peligro).toBeTrue();
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-2', false);
      expect(avisar).toHaveBeenCalledWith('Viaje eliminado', 'OK', { duration: 3000 });
      expect(viajes.list.calls.count()).toBe(listadas + 1);
      expect(caja.estado.calls.count()).toBe(cajas + 1);
    });

    it('un viaje con plata cobrada dice cuánto es y pide borrarlo CON sus abonos', async () => {
      await armar();
      botones()[0].click(); // viaje 1: cobrado 800.000
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('Tiene $ 800.000 cobrados en abonos: también se borran.');
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-1', true);
    });

    it('dice cuánto baja de VERDAD la caja: lo cobrado menos lo que el viaje sacó de ella, no lo cobrado', async () => {
      // Viaje 1: cobró 800.000 pero la caja pagó al conductor y gastos; su caja del viaje es 550.000.
      // Borrarlo saca todo eso de la caja, así que baja 550.000 (antes decía que bajaba los 800.000).
      await armar();
      botones()[0].click();
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('La caja de la turbo baja $ 550.000');
      expect(mensaje).not.toContain('esa cifra');
      expect(mensaje).not.toContain('baja $ 800.000');
    });

    it('si el viaje sacó de la caja más de lo que cobró, dice que la caja SUBE, con centavos exactos', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(7, { total_cobrado: '100000.50', caja_del_viaje: '-199999.50' })]));
      });
      botones()[0].click();
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('Tiene $ 100.000,50 cobrados en abonos');
      expect(mensaje).toContain('La caja de la turbo sube $ 199.999,50');
      expect(mensaje).not.toContain('baja');
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-7', true);
    });

    it('un viaje sin cobros también dice cuánto vuelve a la caja (lo que el viaje sacó de ella)', async () => {
      await armar();
      botones()[1].click(); // viaje 2: cobrado 0, caja del viaje −300.000
      await estabilizar();
      expect(limpio(datosDelDialogo().mensaje)).toContain('La caja de la turbo sube $ 300.000');
    });

    it('un viaje creado por error (sin cobros ni plata de la caja) dice que no movió plata', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(9, { total_cobrado: '0', caja_del_viaje: '0' })]));
      });
      botones()[0].click();
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('No movió plata de la caja: la caja de la turbo no cambia.');
      expect(mensaje).not.toContain('lo cobrado es lo mismo');
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-9', false);
    });

    it('un viaje que todavía no sale no da cifra: la caja de hoy no lo cuenta', async () => {
      await armar((_, v) => {
        v.respuesta = of(
          pagina([viaje(10, { fecha_salida: '2099-01-15', total_cobrado: '0', caja_del_viaje: '-300000' })]),
        );
      });
      botones()[0].click();
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('Sale el 15/01/2099: la caja de hoy todavía no lo cuenta, así que no cambia.');
      expect(mensaje).not.toMatch(/sube|baja/);
    });

    it('un viaje anulado no mueve la caja, y así lo dice', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(8, { estado: 'anulado', total_cobrado: '0', caja_del_viaje: '-400000' })]));
      });
      botones()[0].click();
      await estabilizar();

      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('Está anulado: ya no cuenta en la caja de la turbo, así que la caja no cambia.');
      expect(mensaje).not.toContain('sube');
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-8', false);
    });

    it('un servidor viejo (sin total_cobrado) no manda el borrado con abonos ni inventa cuánto se mueve la caja', async () => {
      await armar();
      botones()[2].click(); // viaje 3: sin el campo
      await estabilizar();
      expect(viajes.eliminar).toHaveBeenCalledOnceWith('v-3', false);
      const mensaje = limpio(datosDelDialogo().mensaje);
      expect(mensaje).toContain('El viaje deja de contar en la caja, la cartera y los resúmenes.');
      expect(mensaje).not.toMatch(/baja|sube/);
    });

    it('si se cancela no se elimina nada ni se recarga', async () => {
      await armar();
      confirma = false;
      const listadas = viajes.list.calls.count();
      botones()[0].click();
      await estabilizar();
      expect(viajes.eliminar).not.toHaveBeenCalled();
      expect(avisar).not.toHaveBeenCalled();
      expect(viajes.list.calls.count()).toBe(listadas);
    });

    it('si el servidor se opone muestra su motivo tal cual y no dice que eliminó', async () => {
      await armar();
      viajes.eliminar.and.returnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: { error: { detail: 'No se puede hacer este cambio: Yojan ya cobró' } },
            }),
        ),
      );
      const listadas = viajes.list.calls.count();
      botones()[0].click();
      await estabilizar();
      expect(avisar).toHaveBeenCalledTimes(1);
      expect(avisar.calls.mostRecent().args[0]).toBe('No se puede hacer este cambio: Yojan ya cobró');
      expect(viajes.list.calls.count()).toBe(listadas);
    });
  });

  describe('la tabla de viajes', () => {
    it('trae Nº, salida, ruta, vehículo, conductor, las tres cifras y el estado; ya no la columna «Cobrado»', async () => {
      await armar(); // dos vehículos: «Vehículo» a la vista
      expect(encabezados()).toEqual([
        'Nº', 'Salida', 'Ruta', 'Vehículo', 'Conductor', 'Fletes', 'Gastos', 'Utilidad', 'Estado', '',
      ]);
      expect(fixture.nativeElement.querySelector('td[data-label="Cobrado"]')).toBeNull();
    });

    it('los títulos de las cifras van a la derecha, encima de sus cifras (la flecha de ordenar a su izquierda)', async () => {
      await armar();
      const ths = Array.from(fixture.nativeElement.querySelectorAll('.alto-limitado th')) as HTMLElement[];
      const alaDerecha = ths
        .filter((th) => th.querySelector('.mat-sort-header-container.mat-sort-header-position-before'))
        .map((th) => limpio(th.textContent));
      expect(alaDerecha).toEqual(['Fletes', 'Gastos', 'Utilidad']);
    });

    it('las notas se parten solo antes de la cifra: «por cobrar» y «conductor puso» no se separan', async () => {
      await armar();
      const porCobrar = fixture.nativeElement.querySelector('.nota-por-cobrar') as HTMLElement;
      expect(porCobrar.textContent).toContain('por\u00a0cobrar');
      const puso = (Array.from(fixture.nativeElement.querySelectorAll('.nota-puso')) as HTMLElement[]).map(
        (n) => n.textContent ?? '',
      );
      expect(puso[0]).toContain('conductor\u00a0puso');
      expect(puso[1]).toContain('quesera\u00a0puso');
    });

    it('bajo Fletes dice lo que FALTA cobrar del viaje, solo si falta algo', async () => {
      await armar();
      expect(limpio(celda(0, 'Fletes').textContent)).toBe('$ 900.000 por cobrar $ 100.000');
      // Sin nada por cobrar, solo la cifra: un «por cobrar $ 0» no diría nada.
      expect(limpio(celda(1, 'Fletes').textContent)).toBe('$ 900.000');
      expect(limpio(celda(2, 'Fletes').textContent)).toBe('$ 900.000');
      expect(fixture.nativeElement.querySelectorAll('.nota-por-cobrar').length).toBe(1);
    });

    it('lo por cobrar es el saldo de los fletes, no «fletes − cobrado»: el queso de la quesera no se cobra', async () => {
      await armar((_, v) => {
        v.respuesta = of(
          pagina([
            viaje(5, {
              total_ingresos: '900000',
              ingresos_terceros: '700000',
              ingresos_internos: '200000',
              total_cobrado: '500000',
              saldo_cartera: '200000',
            }),
          ]),
        );
      });
      const ingresos = limpio(celda(0, 'Fletes').textContent);
      expect(ingresos).toBe('$ 900.000 por cobrar $ 200.000');
      expect(ingresos).not.toContain('$ 400.000');
    });

    it('un viaje anulado no tiene nada por cobrar, y unos centavos pendientes se dicen exactos', async () => {
      await armar((_, v) => {
        v.respuesta = of(
          pagina([
            viaje(6, {
              estado: 'anulado',
              total_ingresos: '0',
              ingresos_terceros: '0',
              total_cobrado: '0',
              saldo_cartera: '0',
            }),
            viaje(7, { total_cobrado: '899999.60', saldo_cartera: '0.40' }),
          ]),
        );
      });
      expect(limpio(celda(0, 'Fletes').textContent)).toBe('$ 0');
      // Redondeado diría «por cobrar $ 0», que se lee como «no falta nada».
      expect(limpio(celda(1, 'Fletes').textContent)).toBe('$ 900.000 por cobrar $ 0,40');
    });

    it('dice dónde el conductor o la quesera pusieron plata, con cuánto, como nota bajo los gastos', async () => {
      await armar();
      const gastos = limpio(celda(0, 'Gastos').textContent);
      expect(gastos).toContain('$ 400.000');
      expect(gastos).toContain('conductor puso $ 120.000');
      expect(gastos).toContain('quesera puso $ 30.000');
    });

    it('no marca el viaje donde todo salió de la caja, ni el de un servidor viejo', async () => {
      await armar();
      expect(limpio(celda(1, 'Gastos').textContent)).not.toContain('puso');
      expect(limpio(celda(2, 'Gastos').textContent)).not.toContain('puso');
      expect(fixture.nativeElement.querySelectorAll('.nota-puso').length).toBe(2);
    });

    it('quién puso la plata es una nota sin fondo, no un chip de color (el color queda para los estados), y conserva su ayuda', async () => {
      await armar();
      expect(fixture.nativeElement.querySelector('.chip-puso')).toBeNull();
      const notas = fixture.debugElement.queryAll(By.css('.nota-puso'));
      for (const nota of notas) {
        expect(getComputedStyle(nota.nativeElement as HTMLElement).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      }
      expect(notas.map((n) => n.injector.get(MatTooltip).message)).toEqual([
        componente.ayudaQuienPuso(CON_PLATA_AJENA, 'chofer'),
        componente.ayudaQuienPuso(CON_PLATA_AJENA, 'quesera'),
      ]);
    });

    it('marca lo que quedó fiado en el viaje, con cuánto, sin decir que alguien lo puso', async () => {
      await armar((_, v) => {
        v.respuesta = of(
          pagina([
            viaje(4, {
              total_gastos_viaje: '495000',
              total_cobrado: '800000',
              gastos_pagados_caja: '300000',
              puesto_por_conductor: '0',
              puesto_por_quesera: '0',
              puesto_por_proveedor: '95000',
              caja_del_viaje: '400000',
            }),
            TODO_CAJA,
          ]),
        );
      });
      const gastos = limpio(celda(0, 'Gastos').textContent);
      expect(gastos).toContain('$ 495.000');
      expect(gastos).toContain('fiado $ 95.000');
      expect(gastos).not.toContain('puso');
      // El viaje donde todo salió de la caja sigue sin marca (y uno de un servidor viejo tampoco).
      expect(fixture.nativeElement.querySelectorAll('.nota-puso').length).toBe(1);
    });

    it('la ayuda de las notas no afirma que HOY se deba esa plata (pudo devolverse después)', async () => {
      await armar();
      const chofer = componente.ayudaQuienPuso(CON_PLATA_AJENA, 'chofer');
      const quesera = componente.ayudaQuienPuso(CON_PLATA_AJENA, 'quesera');
      for (const ayuda of [chofer, quesera]) {
        expect(ayuda).not.toContain('se la debe');
        expect(ayuda).toContain('no salió de la caja');
        expect(ayuda).toContain('«Caja y deudas»');
      }
      expect(chofer).toContain('El conductor puso esta plata de su bolsillo');
      expect(quesera).toContain('La quesera puso esta plata directamente');
      expect(componente.ayudaQuienPuso(CON_PLATA_AJENA, 'fiado')).toContain('Si ya se pagaron, se ve en «Caja y deudas»');
    });

    it('en un viaje anulado la ayuda dice que esa plata ya no cuenta en las deudas', async () => {
      await armar();
      const anulado = { ...CON_PLATA_AJENA, estado: 'anulado' };
      expect(componente.ayudaQuienPuso(anulado, 'chofer')).toBe(
        'Viaje anulado: lo que puso el conductor ya no cuenta en las deudas de la turbo',
      );
      expect(componente.ayudaQuienPuso(anulado, 'quesera')).toBe(
        'Viaje anulado: lo que puso la quesera ya no cuenta en las deudas de la turbo',
      );
      expect(componente.ayudaQuienPuso(anulado, 'fiado')).toBe(
        'Viaje anulado: lo que quedó fiado ya no cuenta en las deudas de la turbo',
      );
    });

    it('la utilidad negativa va en rojo', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(1, { utilidad: '-46000' }), viaje(2)]));
      });
      expect(celda(0, 'Utilidad').classList).toContain('negativa');
      expect(celda(1, 'Utilidad').classList).not.toContain('negativa');
    });

    it('la utilidad que dejó plata va en verde; en cero no se pinta', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([
          viaje(1, { utilidad: '120000' }),
          viaje(2, { utilidad: '0' }),
          viaje(3, { utilidad: '-5000' }),
        ]));
      });
      expect(celda(0, 'Utilidad').classList).toContain('positiva');
      expect(celda(1, 'Utilidad').classList).not.toContain('positiva');
      expect(celda(1, 'Utilidad').classList).not.toContain('negativa');
      expect(celda(2, 'Utilidad').classList).not.toContain('positiva');
    });

    it('el Nº va en su pastilla y la ruta se lee igual que antes', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(7, { origen: 'Nápoles', destino: 'Bogotá' })]));
      });
      expect(limpio(celda(0, 'Nº').querySelector('.num-viaje')?.textContent)).toBe('7');
      expect(limpio(celda(0, 'Ruta').textContent)).toContain('Nápoles → Bogotá');
    });

    it('sin conductor anotado en ningún viaje a la vista, la columna «Conductor» no sale (solo diría «—»)', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(1, { conductor_nombre: null }), viaje(2, { conductor_nombre: null })]));
      });
      expect(encabezados()).not.toContain('Conductor');
      expect(fixture.nativeElement.querySelector('td[data-label="Conductor"]')).toBeNull();
      // Las cifras siguen todas.
      expect(encabezados()).toContain('Fletes');
      expect(encabezados()).toContain('Utilidad');
    });

    it('con un solo viaje con conductor la columna sale, y los demás dicen «—»', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina([viaje(1, { conductor_nombre: null }), viaje(2)]));
      });
      expect(encabezados()).toContain('Conductor');
      expect(limpio(celda(0, 'Conductor').textContent)).toBe('—');
      expect(limpio(celda(1, 'Conductor').textContent)).toBe('Yojan Pérez');
    });

    it('la ficha del celular lleva el Nº en el título y el conductor junto a la fecha', async () => {
      await armar();
      // Con su espacio: un lector de pantalla no debe leer «Nº 1Nápoles».
      expect(celda(0, 'Ruta').textContent).toContain('Nº 1 Nápoles');
      expect(limpio(celda(0, 'Ruta').textContent)).toBe('Nº 1 Nápoles → Cali');
      // Con dos vehículos la placa también va en el renglón pequeño.
      expect(limpio(celda(0, 'Salida').textContent)).toBe('10/03/2026 · ABC123 · Yojan Pérez');
      // En la tablet parada el conductor va en su propio renglón bajo la fecha, sin el «·».
      const conductor = celda(0, 'Salida').querySelector('.conductor-salida') as HTMLElement;
      expect(limpio(conductor.textContent)).toBe('· Yojan Pérez');
      expect(limpio(conductor.querySelector('.separador')?.textContent)).toBe('·');
    });
  });

  describe('sin viajes', () => {
    const vacio = (): string =>
      limpio((fixture.nativeElement.querySelector('.empty-state p') as HTMLElement | null)?.textContent);

    it('sin filtros, a quien puede crear le dice cómo registrar el primero', async () => {
      await armar((_, v) => {
        v.respuesta = of(pagina<Viaje>([]));
      });
      expect(vacio()).toBe('Todavía no hay viajes. Registre el primero con «Nuevo viaje».');
    });

    it('sin permiso transporte:crear dice solo «Todavía no hay viajes.»: no manda a un botón que no tiene', async () => {
      tienePermisos = false;
      await armar((_, v) => {
        v.respuesta = of(pagina<Viaje>([]));
      });
      expect(vacio()).toBe('Todavía no hay viajes.');
    });
  });

  describe('los filtros como botones', () => {
    /** Los botones de un grupo («Estado» o «Salida»): texto y si está marcado. */
    const opciones = (rotulo: string): [string, boolean][] => {
      const grupos = Array.from(fixture.nativeElement.querySelectorAll('.grupo-opciones')) as HTMLElement[];
      const grupo = grupos.find((g) => limpio(g.querySelector('.rotulo')?.textContent) === rotulo)!;
      return (Array.from(grupo.querySelectorAll('button.opcion')) as HTMLButtonElement[]).map((b) => [
        limpio(b.textContent).replace(/^(check|date_range) /, ''),
        b.classList.contains('activa'),
      ]);
    };
    const tocar = async (rotulo: string, texto: string): Promise<void> => {
      const grupos = Array.from(fixture.nativeElement.querySelectorAll('.grupo-opciones')) as HTMLElement[];
      const grupo = grupos.find((g) => limpio(g.querySelector('.rotulo')?.textContent) === rotulo)!;
      const boton = (Array.from(grupo.querySelectorAll('button.opcion')) as HTMLButtonElement[]).find((b) =>
        limpio(b.textContent).endsWith(texto),
      )!;
      boton.click();
      await estabilizar();
    };
    const resumen = (): string | null => {
      const linea = fixture.nativeElement.querySelector('.texto-resumen') as HTMLElement | null;
      return linea ? limpio(linea.textContent) : null;
    };

    it('sin filtros: «Todos» y «Todas las fechas» marcados, sin Desde/Hasta ni línea de resumen', async () => {
      await armar();
      expect(opciones('Estado')).toEqual([
        ['Todos', true], ['En curso', false], ['Finalizados', false], ['Anulados', false],
      ]);
      expect(opciones('Salida')).toEqual([
        ['Todas las fechas', true], ['Hoy', false], ['Esta quincena', false], ['Este mes', false],
        ['Mes pasado', false], ['Otras fechas', false],
      ]);
      expect(fixture.nativeElement.querySelector('.fechas-a-mano')).toBeNull();
      expect(resumen()).toBeNull();
    });

    it('tocar «En curso» filtra por ese estado, lo marca y lo dice en palabras', async () => {
      await armar();
      const antes = viajes.list.calls.count();
      await tocar('Estado', 'En curso');
      expect(viajes.list.calls.count()).toBe(antes + 1);
      expect(viajes.list.calls.mostRecent().args[0].estado).toBe('en_curso');
      expect(opciones('Estado')[1]).toEqual(['En curso', true]);
      expect(opciones('Estado')[0]).toEqual(['Todos', false]);
      expect(resumen()).toBe('Viendo viajes en curso');
    });

    it('«Este mes» pone del 1 a hoy y recarga UNA sola vez', async () => {
      await armar();
      const antes = viajes.list.calls.count();
      await tocar('Salida', 'Este mes');
      const hoy = hoyDate();
      expect(viajes.list.calls.count()).toBe(antes + 1);
      const args = viajes.list.calls.mostRecent().args[0];
      expect(args.desde).toBe(dateToIso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)));
      expect(args.hasta).toBe(dateToIso(hoy));
      expect(opciones('Salida')[3]).toEqual(['Este mes', true]);
      // En la primera quincena «Esta quincena» es lo mismo (del 1 a hoy): se marca también.
      expect(opciones('Salida')[2][1]).toBe(hoy.getDate() <= 15);
      expect(resumen()).toBe('Viendo viajes de este mes');
      // Las fechas cuentan como un solo filtro en el botón «Filtros» del celular.
      expect(componente.contarFiltros()).toBe(1);
    });

    it('«Otras fechas» abre Desde/Hasta; unas fechas que no son un botón se marcan ahí y se dicen', async () => {
      filtrosGuardados = { desde: new Date(2026, 2, 5), hasta: new Date(2026, 2, 20) };
      await armar();
      expect(opciones('Salida')[5]).toEqual(['Otras fechas', true]);
      expect(opciones('Salida')[0]).toEqual(['Todas las fechas', false]);
      expect(filtros()).toContain('Desde');
      expect(resumen()).toBe('Viendo viajes que salieron del 05/03/2026 al 20/03/2026');
    });

    it('«Otras fechas» sin fechas puestas solo abre las casillas, no filtra', async () => {
      await armar();
      const antes = viajes.list.calls.count();
      await tocar('Salida', 'Otras fechas');
      expect(filtros()).toContain('Desde');
      expect(filtros()).toContain('Hasta');
      expect(viajes.list.calls.count()).toBe(antes);
      // Volver a «Todas las fechas» las cierra.
      await tocar('Salida', 'Todas las fechas');
      expect(fixture.nativeElement.querySelector('.fechas-a-mano')).toBeNull();
    });

    it('«Quitar filtros» de la línea de resumen deja todo como al principio', async () => {
      filtrosGuardados = { estado: 'finalizado', desde: new Date(2026, 2, 5), hasta: null };
      await armar();
      expect(resumen()).toBe('Viendo viajes finalizados · que salieron desde el 05/03/2026');
      (fixture.nativeElement.querySelector('.resumen-filtros .btn-limpiar') as HTMLButtonElement).click();
      await estabilizar();
      expect(resumen()).toBeNull();
      expect(opciones('Estado')[0]).toEqual(['Todos', true]);
      expect(opciones('Salida')[0]).toEqual(['Todas las fechas', true]);
      const args = viajes.list.calls.mostRecent().args[0];
      expect([args.estado, args.desde, args.hasta]).toEqual([null, null, null]);
    });
  });

  describe('un solo vehículo', () => {
    it('con un solo vehículo y todos los viajes de él, no hay columna ni filtro «Vehículo»', async () => {
      vehiculosActivos = () => of(pagina([TURBO]));
      await armar();
      expect(encabezados()).not.toContain('Vehículo');
      expect(fixture.nativeElement.querySelector('td[data-label="Vehículo"]')).toBeNull();
      expect(filtros()).not.toContain('Vehículo');
      // El buscador sigue (estado y fechas son botones), y en la ficha del celular la placa tampoco se repite.
      expect(filtros()).toEqual(['Buscar']);
      expect(limpio(celda(0, 'Salida').textContent)).toBe('10/03/2026 · Yojan Pérez');
    });

    it('con dos o más vehículos la columna y el filtro vuelven a verse', async () => {
      await armar();
      expect(encabezados()).toContain('Vehículo');
      expect(limpio(celda(0, 'Vehículo').textContent)).toBe('ABC123');
      expect(filtros()).toContain('Vehículo');
    });

    it('con un solo vehículo activo pero un viaje de otro (uno ya inactivo), la columna y el filtro se ven', async () => {
      vehiculosActivos = () => of(pagina([TURBO]));
      await armar((_, v) => {
        v.respuesta = of(
          pagina([viaje(1), viaje(2, { vehiculo_id: 'veh-viejo', vehiculo_placa: 'OLD999' })]),
        );
      });
      expect(encabezados()).toContain('Vehículo');
      expect(limpio(celda(1, 'Vehículo').textContent)).toBe('OLD999');
      expect(filtros()).toContain('Vehículo');
    });

    it('un filtro de vehículo que quedó puesto de otra visita se ve aunque haya un solo vehículo', async () => {
      vehiculosActivos = () => of(pagina([TURBO]));
      filtrosGuardados = { vehiculoId: 'veh-1' };
      await armar();
      // Escondido no se podría quitar, y cambia lo que se ve: la caja de arriba es la de ese vehículo.
      expect(filtros()).toContain('Vehículo');
      expect(caja.estado.calls.mostRecent().args[1]).toBe('veh-1');
      // La columna sí se va: todos los viajes a la vista son del mismo camión.
      expect(encabezados()).not.toContain('Vehículo');
    });

    it('si la lista de vehículos no llega, se muestra todo: no se sabe si hay uno o varios', async () => {
      vehiculosActivos = () => throwError(() => new Error('sin red'));
      await armar();
      expect(encabezados()).toContain('Vehículo');
      expect(filtros()).toContain('Vehículo');
    });
  });

  describe('viáticos', () => {
    const VIAT = {
      viaticos_entregados: '0.00',
      viaticos_gastados: '0.00',
      viaticos_devueltos: '0.00',
      viaticos_saldo: '0.00',
      viaticos_por_devolver: '0.00',
      viaticos_puesto_de_mas: '0.00',
    };
    /** Finalizado con $ 40.000 sin gastar, según lo anotado. */
    const SOBRAN = viaje(5, { ...VIAT, viaticos_entregados: '300000.00', viaticos_gastados: '260000.00', viaticos_saldo: '40000.00', viaticos_por_devolver: '40000.00' });
    /** En curso con plata sin gastar: es lo normal, no lleva nota. */
    const EN_CURSO = viaje(6, { ...SOBRAN, id: 'v-6', numero: 6, estado: 'en_curso' });
    /** Gastó $ 50.000 más de lo entregado: la turbo se los debe. */
    const PUSO = viaje(7, { ...VIAT, viaticos_entregados: '300000.00', viaticos_gastados: '350000.00', viaticos_saldo: '-50000.00', viaticos_puesto_de_mas: '50000.00' });
    /** Anulado con la entrega devuelta: no se puede borrar (esa plata pasó por la caja). */
    const ANULADO = viaje(8, { ...VIAT, estado: 'anulado', viaticos_entregados: '300000.00', viaticos_devueltos: '300000.00' });

    const armarConViaticos = (): Promise<void> =>
      armar((_, v) => {
        v.respuesta = of(pagina([SOBRAN, EN_CURSO, PUSO, ANULADO, TODO_CAJA]));
      });
    const notas = (fila: number): string[] =>
      (Array.from(celda(fila, 'Gastos').querySelectorAll('.nota-viaticos')) as HTMLElement[]).map((n) => limpio(n.textContent));

    it('en un viaje finalizado dice lo que el conductor tiene sin gastar; en curso no (es lo normal)', async () => {
      await armarConViaticos();
      expect(notas(0)).toEqual(['viáticos sin gastar $ 40.000']);
      expect(notas(1)).toEqual([]);
    });

    it('dice lo que se le debe al conductor por viáticos, con su ayuda «según lo anotado»', async () => {
      await armarConViaticos();
      expect(notas(2)).toEqual(['viáticos: se le deben $ 50.000']);
      const tooltip = fixture.debugElement
        .queryAll(By.css('.nota-viaticos'))
        .map((n) => n.injector.get(MatTooltip).message);
      expect(tooltip).toEqual([componente.ayudaViaticos(SOBRAN, 'sin_gastar'), componente.ayudaViaticos(PUSO, 'puso')]);
      expect(tooltip[1]).toContain('Según lo anotado, Yojan Pérez');
    });

    it('sin viáticos, o con un servidor de antes, no hay notas de viáticos', async () => {
      await armarConViaticos();
      expect(notas(3)).toEqual([]);
      expect(notas(4)).toEqual([]);
    });

    it('eliminar un viaje con viáticos no pide confirmar ni llama al servidor: dice por qué y ofrece verlos', async () => {
      await armarConViaticos();
      const router = TestBed.inject(Router);
      const navegar = spyOn(router, 'navigate').and.resolveTo(true);
      const boton = fixture.nativeElement.querySelector('button[aria-label="Eliminar el viaje 5"]') as HTMLButtonElement;
      boton.click();
      await estabilizar();
      const datos = dialogoAbierto.calls.mostRecent().args[1].data;
      expect(datos.titulo).toBe('No se puede eliminar');
      expect(datos.mensaje).toContain('tiene viáticos anotados (entregas, gastos o devoluciones)');
      expect(datos.accion).toBe('Ver viáticos del viaje');
      expect(datos.peligro).toBeFalse();
      expect(viajes.eliminar).not.toHaveBeenCalled();
      expect(navegar).toHaveBeenCalledWith(['/transporte/viajes', 'v-5', 'viaticos']);
    });

    it('un viaje anulado con viáticos dice que esa plata sí pasó por la caja', async () => {
      confirma = false;
      await armarConViaticos();
      const boton = fixture.nativeElement.querySelector('button[aria-label="Eliminar el viaje 8"]') as HTMLButtonElement;
      boton.click();
      await estabilizar();
      const mensaje = limpio(dialogoAbierto.calls.mostRecent().args[1].data.mensaje);
      expect(mensaje).toContain('a Yojan Pérez se le entregaron $ 300.000 de viáticos y los devolvió');
      expect(viajes.eliminar).not.toHaveBeenCalled();
    });
  });
});
