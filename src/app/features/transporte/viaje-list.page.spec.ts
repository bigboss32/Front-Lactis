import { HttpErrorResponse } from '@angular/common/http';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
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
 * La lista de viajes con la plata de la turbo arriba, la columna «Cobrado» y las marcas de "el
 * chofer puso" / "la quesera puso". Lo de siempre (filtros, tabla) no se vuelve a probar aquí.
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

/** Un viaje donde el chofer puso 120.000 y la quesera 30.000 (lo demás salió de la caja). */
const CON_PLATA_AJENA = viaje(1, {
  total_cobrado: '800000',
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

  beforeEach(() => {
    confirma = true;
    tienePermisos = true;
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
        {
          provide: VehiculosService,
          useValue: {
            list: () =>
              of(
                pagina([
                  { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo' } as Vehiculo,
                  { id: 'veh-2', placa: 'XYZ987', nombre: null } as Vehiculo,
                ]),
              ),
          },
        },
        { provide: MatDialog, useValue: { open: dialogoAbierto } },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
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

  describe('la franja de la caja', () => {
    it('muestra caja, deuda y por cobrar de HOY, tal como los manda el servidor', async () => {
      await armar();
      expect(franja()).toEqual({
        'Caja de la turbo': '$ 850.000',
        'Debe la turbo': '$ 340.000',
        'Por cobrar': '$ 200.000',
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

  describe('botones de la plata', () => {
    it('«Registrar préstamo» abre el diálogo de préstamo y, si se registra, avisa y recarga la franja', async () => {
      await armar();
      const antes = caja.estado.calls.count();
      movimientoAlCerrar = { id: 'mov-1' } as MovimientoTurbo;

      componente.registrarPrestamo();
      await estabilizar();

      const [cual, config] = dialogoAbierto.calls.mostRecent().args;
      expect(cual).toBe(MovimientoFormDialog);
      expect(config.data).toEqual({ tipo: 'prestamo', vehiculoId: null });
      expect(avisar).toHaveBeenCalledWith('Movimiento registrado', 'OK', jasmine.anything());
      expect(caja.estado.calls.count()).toBe(antes + 1);
    });

    it('«Pagar deuda» abre el diálogo de pago con el vehículo filtrado', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      componente.pagarDeuda();
      const config = dialogoAbierto.calls.mostRecent().args[1];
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

    it('los dos botones están en el encabezado', async () => {
      await armar();
      expect(texto()).toContain('Registrar préstamo');
      expect(texto()).toContain('Pagar deuda');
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
    it('trae la columna «Cobrado» con lo que ya entró en efectivo', async () => {
      await armar();
      expect(limpio(celda(0, 'Cobrado').textContent)).toBe('$ 800.000');
      expect(limpio(celda(1, 'Cobrado').textContent)).toBe('$ 0');
    });

    it('un servidor viejo (sin total_cobrado) muestra «—», no 0 inventado', async () => {
      await armar();
      expect(limpio(celda(2, 'Cobrado').textContent)).toBe('—');
    });

    it('marca el viaje donde el chofer o la quesera pusieron plata, con cuánto', async () => {
      await armar();
      const gastos = limpio(celda(0, 'Gastos').textContent);
      expect(gastos).toContain('$ 400.000');
      expect(gastos).toContain('Chofer puso $ 120.000');
      expect(gastos).toContain('Quesera puso $ 30.000');
    });

    it('no marca el viaje donde todo salió de la caja, ni el de un servidor viejo', async () => {
      await armar();
      expect(limpio(celda(1, 'Gastos').textContent)).not.toContain('puso');
      expect(limpio(celda(2, 'Gastos').textContent)).not.toContain('puso');
      expect(fixture.nativeElement.querySelectorAll('.chip-puso').length).toBe(2);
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
      expect(gastos).toContain('Fiado $ 95.000');
      expect(gastos).not.toContain('puso');
      // El viaje donde todo salió de la caja sigue sin marca (y uno de un servidor viejo tampoco).
      expect(fixture.nativeElement.querySelectorAll('.chip-puso').length).toBe(1);
    });

    it('la ayuda de los chips no afirma que HOY se deba esa plata (pudo devolverse después)', async () => {
      await armar();
      const chofer = componente.ayudaChip(CON_PLATA_AJENA, 'chofer');
      const quesera = componente.ayudaChip(CON_PLATA_AJENA, 'quesera');
      for (const ayuda of [chofer, quesera]) {
        expect(ayuda).not.toContain('se la debe');
        expect(ayuda).toContain('no salió de la caja');
        expect(ayuda).toContain('«Caja y deudas»');
      }
      expect(chofer).toContain('El chofer puso esta plata de su bolsillo');
      expect(quesera).toContain('La quesera puso esta plata directamente');
      expect(componente.ayudaChip(CON_PLATA_AJENA, 'fiado')).toContain('Si ya se pagaron, se ve en «Caja y deudas»');
    });

    it('en un viaje anulado la ayuda dice que esa plata ya no cuenta en las deudas', async () => {
      await armar();
      const anulado = { ...CON_PLATA_AJENA, estado: 'anulado' };
      expect(componente.ayudaChip(anulado, 'chofer')).toBe(
        'Viaje anulado: lo que puso el chofer ya no cuenta en las deudas de la turbo',
      );
      expect(componente.ayudaChip(anulado, 'quesera')).toBe(
        'Viaje anulado: lo que puso la quesera ya no cuenta en las deudas de la turbo',
      );
      expect(componente.ayudaChip(anulado, 'fiado')).toBe(
        'Viaje anulado: lo que quedó fiado ya no cuenta en las deudas de la turbo',
      );
    });
  });
});
