import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import { EstadoCajaTurbo, Vehiculo, VehiculoGasto, ViajeDetalle } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { TransporteGastosService } from './transporte-gastos.service';
import { VehiculoGastoFormData, VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

/**
 * «¿Quién puso la plata?» dentro del formulario de un gasto: lo que se manda al servidor y, sobre
 * todo, que el botón «Guardar» NO se quede bloqueado después de cambiar de opinión.
 */

const VIAJE = {
  id: 'viaje-1',
  numero: 7,
  vehiculo_id: 'veh-1',
  conductor_nombre: 'Yojan Pérez',
} as ViajeDetalle;

const ESTADO: EstadoCajaTurbo = {
  hasta: null,
  vehiculo_id: 'veh-1',
  caja: '0',
  deudas: [],
  total_deuda: '0',
  por_cobrar: '0',
  posicion_neta: '0',
};

const GASTO_GUARDADO = { id: 'g-1' } as VehiculoGasto;

class GastosFalso {
  create = jasmine.createSpy('create').and.callFake((): Observable<VehiculoGasto> => of(GASTO_GUARDADO));
  update = jasmine.createSpy('update').and.callFake((): Observable<VehiculoGasto> => of(GASTO_GUARDADO));
}

class ViajesFalso {
  agregarGasto = jasmine
    .createSpy('agregarGasto')
    .and.callFake((): Observable<VehiculoGasto> => of(GASTO_GUARDADO));
}

const LA_TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La Turbo' } as Vehiculo;
const LA_OTRA = { id: 'veh-2', placa: 'XYZ789', nombre: 'La Otra' } as Vehiculo;

describe('VehiculoGastoFormDialog: quién puso la plata', () => {
  let fixture: ComponentFixture<VehiculoGastoFormDialog>;
  let dialogo: VehiculoGastoFormDialog;
  let gastos: GastosFalso;
  let viajes: ViajesFalso;
  /** Los vehículos activos que devuelve el servidor (de fábrica, solo la turbo). */
  let vehiculosActivos: Vehiculo[];
  let listarVehiculos: jasmine.Spy;
  let estadoCaja: jasmine.Spy;
  let fondo: Subject<MouseEvent>;
  let teclas: Subject<KeyboardEvent>;
  let cerrar: jasmine.Spy;

  /** Si la consulta de los vehículos falla (sin red). */
  let listarVehiculosFalla: boolean;

  beforeEach(() => {
    vehiculosActivos = [LA_TURBO];
    listarVehiculosFalla = false;
  });

  const abrir = async (data: VehiculoGastoFormData): Promise<void> => {
    gastos = new GastosFalso();
    viajes = new ViajesFalso();
    listarVehiculos = jasmine
      .createSpy('list')
      .and.callFake(() =>
        listarVehiculosFalla
          ? throwError(() => new Error('sin red'))
          : of({ items: vehiculosActivos, total: vehiculosActivos.length }),
      );
    estadoCaja = jasmine.createSpy('estado').and.callFake(() => of(ESTADO));
    fondo = new Subject<MouseEvent>();
    teclas = new Subject<KeyboardEvent>();
    cerrar = jasmine.createSpy('close');
    await TestBed.configureTestingModule({
      imports: [VehiculoGastoFormDialog, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => fondo.asObservable(),
            keydownEvents: () => teclas.asObservable(),
            close: cerrar,
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: TransporteGastosService, useValue: gastos },
        { provide: ViajesService, useValue: viajes },
        { provide: VehiculosService, useValue: { list: listarVehiculos } },
        { provide: CajaTurboService, useValue: { estado: estadoCaja } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(VehiculoGastoFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  /** Un gasto completo, listo para guardar. */
  const llenarGasto = async (): Promise<void> => {
    dialogo.form.patchValue({ categoria: 'combustible', valor: 50000 });
    await estabilizar();
  };

  const elegir = async (quien: 'caja' | 'conductor' | 'quesera' | 'proveedor'): Promise<void> => {
    dialogo.form.controls.pagado_por.setValue(quien);
    await estabilizar();
  };

  const botonGuardar = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

  it('por defecto lo paga la caja: se guarda sin nombre', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarGasto();
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();

    const cuerpo = gastos.create.calls.mostRecent().args[0];
    expect(cuerpo.pagado_por).toBe('caja');
    expect(cuerpo.pagado_por_nombre).toBeNull();
    expect(cuerpo.vehiculo_id).toBe('veh-1');
  });

  it('si lo pagó el chofer del viaje, sugiere su nombre y lo manda con el viaje', async () => {
    await abrir({ viaje: VIAJE });
    await llenarGasto();
    await elegir('conductor');

    expect(dialogo.form.controls.pagado_por_nombre.value).toBe('Yojan Pérez');
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();

    const [viajeId, cuerpo] = viajes.agregarGasto.calls.mostRecent().args;
    expect(viajeId).toBe('viaje-1');
    expect(cuerpo.pagado_por).toBe('conductor');
    expect(cuerpo.pagado_por_nombre).toBe('Yojan Pérez');
  });

  it('si lo pagó el chofer y se borra su nombre, no deja guardar', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarGasto();
    await elegir('conductor');
    expect(dialogo.form.controls.pagado_por_nombre.value).toBe(''); // sin viaje no hay a quién sugerir
    expect(botonGuardar().disabled).toBeTrue();

    dialogo.form.controls.pagado_por_nombre.setValue('   ');
    await estabilizar();
    expect(botonGuardar().disabled).toBeTrue();
    await dialogo.guardar();
    expect(gastos.create).not.toHaveBeenCalled();

    dialogo.form.controls.pagado_por_nombre.setValue('Carlos');
    await estabilizar();
    expect(botonGuardar().disabled).toBeFalse();
  });

  it('REGRESIÓN: si se elige al chofer y luego se cambia a la caja, «Guardar» vuelve a funcionar', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarGasto();

    await elegir('conductor');
    expect(botonGuardar().disabled).toBeTrue(); // pide el nombre

    await elegir('caja');
    expect(dialogo.form.valid).toBeTrue();
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();
    const cuerpo = gastos.create.calls.mostRecent().args[0];
    expect(cuerpo.pagado_por).toBe('caja');
    // Y el nombre que se hubiera escrito no viaja si ya no pagó el chofer.
    expect(cuerpo.pagado_por_nombre).toBeNull();
  });

  it('REGRESIÓN: lo mismo al cambiar del chofer a la quesera', async () => {
    await abrir({ viaje: VIAJE });
    await llenarGasto();
    await elegir('conductor');
    await elegir('quesera');

    expect(dialogo.form.valid).toBeTrue();
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();
    const cuerpo = viajes.agregarGasto.calls.mostRecent().args[1];
    expect(cuerpo.pagado_por).toBe('quesera');
    expect(cuerpo.pagado_por_nombre).toBeNull();
  });

  it('al editar un gasto que puso la quesera lo conserva y lo actualiza con su pagador', async () => {
    await abrir({
      vehiculoId: 'veh-1',
      item: {
        id: 'g-9',
        vehiculo_id: 'veh-1',
        fecha: '2026-03-05',
        categoria: 'peajes',
        concepto: null,
        valor: '30000',
        odometro: null,
        pagado_por: 'quesera',
        pagado_por_nombre: null,
      } as VehiculoGasto,
    });
    expect(dialogo.form.controls.pagado_por.value).toBe('quesera');
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();

    const [id, cuerpo] = gastos.update.calls.mostRecent().args;
    expect(id).toBe('g-9');
    expect(cuerpo.pagado_por).toBe('quesera');
  });

  it('quedó fiado en un viaje: NO toma al conductor, pide a quién se le debe y lo manda', async () => {
    await abrir({ viaje: VIAJE });
    await llenarGasto();
    await elegir('proveedor');

    // El chofer no es la bomba: el nombre arranca vacío y sin él no se guarda.
    expect(dialogo.form.controls.pagado_por_nombre.value).toBe('');
    expect(botonGuardar().disabled).toBeTrue();
    await dialogo.guardar();
    expect(viajes.agregarGasto).not.toHaveBeenCalled();

    dialogo.form.controls.pagado_por_nombre.setValue('  Bomba   Texaco ');
    await estabilizar();
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();
    const [viajeId, cuerpo] = viajes.agregarGasto.calls.mostRecent().args;
    expect(viajeId).toBe('viaje-1');
    expect(cuerpo.pagado_por).toBe('proveedor');
    expect(cuerpo.pagado_por_nombre).toBe('Bomba Texaco');
  });

  it('un gasto general fiado viaja con su proveedor', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarGasto();
    await elegir('proveedor');
    dialogo.form.controls.pagado_por_nombre.setValue('Taller Don José');
    await estabilizar();
    await dialogo.guardar();
    const cuerpo = gastos.create.calls.mostRecent().args[0];
    expect(cuerpo.pagado_por).toBe('proveedor');
    expect(cuerpo.pagado_por_nombre).toBe('Taller Don José');
  });

  it('REGRESIÓN: de lo fiado a la caja, «Guardar» funciona y el proveedor ya no viaja', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarGasto();
    await elegir('proveedor');
    expect(botonGuardar().disabled).toBeTrue(); // pide a quién se le debe
    dialogo.form.controls.pagado_por_nombre.setValue('Taller Don José');

    await elegir('caja');
    expect(dialogo.form.valid).toBeTrue();
    expect(botonGuardar().disabled).toBeFalse();
    await dialogo.guardar();
    const cuerpo = gastos.create.calls.mostRecent().args[0];
    expect(cuerpo.pagado_por).toBe('caja');
    expect(cuerpo.pagado_por_nombre).toBeNull();
  });

  it('al editar un gasto fiado lo conserva con su proveedor', async () => {
    await abrir({
      vehiculoId: 'veh-1',
      item: {
        id: 'g-9',
        vehiculo_id: 'veh-1',
        fecha: '2026-03-05',
        categoria: 'combustible',
        concepto: null,
        valor: '95000',
        odometro: null,
        pagado_por: 'proveedor',
        pagado_por_nombre: 'Bomba Texaco',
      } as VehiculoGasto,
    });
    expect(dialogo.form.controls.pagado_por.value).toBe('proveedor');
    expect(dialogo.form.controls.pagado_por_nombre.value).toBe('Bomba Texaco');
    expect(botonGuardar().disabled).toBeFalse();

    await dialogo.guardar();
    const [id, cuerpo] = gastos.update.calls.mostRecent().args;
    expect(id).toBe('g-9');
    expect(cuerpo.pagado_por).toBe('proveedor');
    expect(cuerpo.pagado_por_nombre).toBe('Bomba Texaco');
  });

  it('al editar un gasto del chofer sin nombre guardado, pide el nombre antes de guardar', async () => {
    await abrir({
      vehiculoId: 'veh-1',
      item: {
        id: 'g-9',
        vehiculo_id: 'veh-1',
        fecha: '2026-03-05',
        categoria: 'peajes',
        concepto: null,
        valor: '30000',
        odometro: null,
        pagado_por: 'conductor',
        pagado_por_nombre: null,
      } as VehiculoGasto,
    });
    expect(botonGuardar().disabled).toBeTrue();
  });

  describe('sin vehículo (Gastos generales con el filtro en «Todos»)', () => {
    const selectorVehiculo = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('app-select-buscable');

    it('REGRESIÓN: con uno solo activo lo elige solo, sin pintar la pregunta, y lo manda', async () => {
      await abrir({});

      expect(dialogo.pideVehiculo).toBeTrue();
      expect(listarVehiculos).toHaveBeenCalledWith({ page_size: 100, estado: 'activo' });
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');
      // Con un solo vehículo no hay nada que escoger: el campo no se pinta, el valor sigue ahí.
      expect(dialogo.mostrarVehiculo()).toBeFalse();
      expect(selectorVehiculo()).toBeNull();
      // Preseleccionar no es un cambio del usuario: cerrar sin tocar nada no pregunta nada.
      expect(dialogo.form.dirty).toBeFalse();

      await llenarGasto();
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(gastos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-1');
    });

    it('si la lista de vehículos no carga, avisa y muestra el campo (vacío) para que se vea qué falta', async () => {
      listarVehiculosFalla = true;
      await abrir({});
      await llenarGasto();

      expect(dialogo.mostrarVehiculo()).toBeTrue();
      expect(selectorVehiculo()).not.toBeNull();
      // Lo único que falta es el vehículo, y está a la vista.
      expect(dialogo.form.controls.vehiculo_id.value).toBeNull();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('con varios vehículos no adivina: «Guardar» espera a que se elija, y viaja el elegido', async () => {
      vehiculosActivos = [LA_TURBO, LA_OTRA];
      await abrir({});
      await llenarGasto();

      expect(selectorVehiculo()).not.toBeNull();
      expect(dialogo.form.controls.vehiculo_id.value).toBeNull();
      expect(botonGuardar().disabled).toBeTrue();
      await dialogo.guardar();
      expect(gastos.create).not.toHaveBeenCalled();

      dialogo.form.controls.vehiculo_id.setValue('veh-2');
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();
      // Los choferes y proveedores con deuda que se sugieren salen del vehículo elegido.
      expect(dialogo.vehiculoDelGasto()).toBe('veh-2');
      expect(estadoCaja).toHaveBeenCalledWith(null, 'veh-2');

      await dialogo.guardar();
      expect(gastos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-2');
    });

    it('si el vehículo llega (ficha del vehículo o filtro), no lo pregunta ni consulta la lista', async () => {
      await abrir({ vehiculoId: 'veh-2' });

      expect(dialogo.pideVehiculo).toBeFalse();
      expect(selectorVehiculo()).toBeNull();
      expect(listarVehiculos).not.toHaveBeenCalled();
      expect(dialogo.vehiculoDelGasto()).toBe('veh-2');
      expect(estadoCaja).toHaveBeenCalledWith(null, 'veh-2');
    });

    it('en un gasto del viaje tampoco lo pregunta: es el del viaje', async () => {
      await abrir({ viaje: VIAJE });

      expect(dialogo.pideVehiculo).toBeFalse();
      expect(selectorVehiculo()).toBeNull();
      expect(dialogo.vehiculoDelGasto()).toBe('veh-1');
      await llenarGasto();
      await dialogo.guardar();
      // Al atajo del viaje no se le repite el vehículo: lo fija el servidor.
      expect(viajes.agregarGasto.calls.mostRecent().args[1].vehiculo_id).toBeUndefined();
    });
  });

  describe('después de guardar (fase «adjunte el recibo»)', () => {
    /** Guarda un gasto con cambios del usuario y deja el diálogo en la fase del adjunto. */
    const guardarConCambios = async (): Promise<void> => {
      await abrir({ viaje: VIAJE });
      await llenarGasto();
      dialogo.form.markAsDirty(); // lo que deja el usuario al escribir
      await dialogo.guardar();
      await estabilizar();
      expect(fixture.nativeElement.textContent).toContain('Gasto guardado');
    };

    it('REGRESIÓN: tocar afuera cierra como «guardado» (la pantalla recarga), sin preguntar por cambios', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(true);
      await guardarConCambios();

      fondo.next(new MouseEvent('click'));

      expect(preguntar).not.toHaveBeenCalled();
      expect(cerrar).toHaveBeenCalledOnceWith(true);
    });

    it('REGRESIÓN: con Escape, igual', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(true);
      await guardarConCambios();

      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(preguntar).not.toHaveBeenCalled();
      expect(cerrar).toHaveBeenCalledOnceWith(true);
    });

    it('«Omitir» también cierra como «guardado»', async () => {
      await guardarConCambios();
      dialogo.finalizar();
      expect(cerrar).toHaveBeenCalledOnceWith(true);
    });

    it('antes de guardar, con cambios, sí pregunta; y si no se descartan, no cierra', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(false);
      await abrir({ viaje: VIAJE });
      await llenarGasto();
      dialogo.form.markAsDirty();

      fondo.next(new MouseEvent('click'));

      expect(preguntar).toHaveBeenCalled();
      expect(cerrar).not.toHaveBeenCalled();
    });

    it('mientras guarda, ni tocar afuera ni «Cancelar» cierran', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(true);
      await abrir({ viaje: VIAJE });
      await llenarGasto();
      dialogo.form.markAsDirty();
      dialogo.guardando.set(true);
      await estabilizar();

      fondo.next(new MouseEvent('click'));
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(preguntar).not.toHaveBeenCalled();
      expect(cerrar).not.toHaveBeenCalled();
      const cancelar = Array.from(
        fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
      ).find((boton) => boton.textContent?.trim() === 'Cancelar');
      expect(cancelar?.disabled).toBeTrue();
    });
  });

  describe('título', () => {
    const titulo = (): string =>
      ((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('desde un viaje dice de qué viaje es el gasto', async () => {
      await abrir({ viaje: VIAJE });
      expect(titulo()).toBe('Nuevo gasto del viaje Nº 7');
    });

    it('sin viaje (ficha del vehículo o Gastos generales) es un gasto general', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(titulo()).toBe('Nuevo gasto general');
    });

    it('al editar sigue diciendo «Editar gasto», con viaje o sin él', async () => {
      const item = {
        id: 'g-9',
        vehiculo_id: 'veh-1',
        fecha: '2026-03-05',
        categoria: 'peajes',
        concepto: null,
        valor: '30000',
        odometro: null,
        pagado_por: 'caja',
        pagado_por_nombre: null,
      } as VehiculoGasto;
      await abrir({ viaje: VIAJE, item });
      expect(titulo()).toBe('Editar gasto');
      TestBed.resetTestingModule();
      await abrir({ vehiculoId: 'veh-1', item });
      expect(titulo()).toBe('Editar gasto');
    });
  });

  it('sin pistas de «Opcional»: la única es la de quién puso la plata', async () => {
    await abrir({ viaje: VIAJE });
    const pistas = Array.from(fixture.nativeElement.querySelectorAll('mat-hint') as NodeListOf<HTMLElement>).map(
      (h) => (h.textContent ?? '').trim(),
    );
    expect(pistas).toEqual(['Sale de la caja de la turbo.']);
  });

  describe('odómetro', () => {
    const campoOdometro = (): HTMLInputElement =>
      fixture.nativeElement.querySelector('input[formcontrolname="odometro"]') as HTMLInputElement;

    const escribir = async (campo: HTMLInputElement, texto: string): Promise<void> => {
      campo.value = texto;
      campo.dispatchEvent(new Event('input'));
      campo.dispatchEvent(new Event('blur'));
      await estabilizar();
    };

    it('REGRESIÓN: «130.000» son ciento treinta mil km, no 130', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await llenarGasto();

      await escribir(campoOdometro(), '130.000');

      expect(dialogo.form.controls.odometro.value).toBe(130000);
      expect(campoOdometro().value).toBe('130.000');
      await dialogo.guardar();
      expect(gastos.create.calls.mostRecent().args[0].odometro).toBe(130000);
    });

    it('al editar se ve con sus puntos de miles; y vacío se manda como null', async () => {
      await abrir({
        vehiculoId: 'veh-1',
        item: {
          id: 'g-9',
          vehiculo_id: 'veh-1',
          fecha: '2026-03-05',
          categoria: 'combustible',
          concepto: null,
          valor: '95000',
          odometro: '125300',
          pagado_por: 'caja',
          pagado_por_nombre: null,
        } as VehiculoGasto,
      });
      expect(dialogo.form.controls.odometro.value).toBe(125300);
      expect(campoOdometro().value).toBe('125.300');

      await escribir(campoOdometro(), '');

      expect(dialogo.form.controls.odometro.value).toBeNull();
      await dialogo.guardar();
      expect(gastos.update.calls.mostRecent().args[1].odometro).toBeNull();
    });
  });

  describe('viáticos del conductor', () => {
    /** Un viaje de un servidor que ya lleva «Viáticos del viaje». */
    const conViaticos = (porDevolver = '0.00'): ViajeDetalle =>
      ({ ...VIAJE, viaticos_entregados: porDevolver, viaticos_por_devolver: porDevolver }) as ViajeDetalle;
    const pista = (): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector('.pista-viaticos');
    const textoPista = (): string => (pista()?.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const VIEJO = {
      id: 'g-9',
      vehiculo_id: 'veh-1',
      viaje_id: 'viaje-1',
      fecha: '2026-03-05',
      categoria: 'viaticos',
      concepto: 'Almuerzo',
      valor: '30000',
      odometro: null,
      pagado_por: 'caja',
      pagado_por_nombre: null,
    } as VehiculoGasto;

    it('en un gasto NUEVO de un viaje no ofrece «Viáticos» y dice, arriba, dónde se anotan', async () => {
      await abrir({ viaje: conViaticos() });
      expect(dialogo.categorias).not.toContain('viaticos');
      expect(dialogo.categorias).toContain('combustible');
      expect(textoPista()).toBe('¿Viáticos del conductor (almuerzo, hotel…)? Se anotan aparte, en «Viáticos del viaje».');
      // Arriba: antes del formulario (y de la categoría).
      const form = (fixture.nativeElement as HTMLElement).querySelector('form')!;
      expect(pista()!.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('si el conductor tiene viáticos sin gastar, dice cuánto, según lo anotado', async () => {
      await abrir({ viaje: conViaticos('180000.00') });
      expect(textoPista()).toBe(
        'Según lo anotado, Yojan Pérez tiene $ 180.000 de viáticos sin gastar. Si pagó este gasto con esa ' +
          'plata, anótelo en «Viáticos del viaje», no aquí: aquí se contaría dos veces.',
      );
    });

    it('«Ir a Viáticos del viaje» cierra sin guardar y lleva a la pantalla de viáticos del viaje', async () => {
      await abrir({ viaje: conViaticos() });
      const router = TestBed.inject(Router);
      const navegar = spyOn(router, 'navigate').and.resolveTo(true);
      const boton = pista()!.querySelector<HTMLButtonElement>('button')!;
      expect((boton.textContent ?? '').trim()).toBe('Ir a «Viáticos del viaje»');
      boton.click();
      expect(cerrar).toHaveBeenCalledWith();
      expect(navegar).toHaveBeenCalledWith(['/transporte/viajes', 'viaje-1', 'viaticos']);
      expect(viajes.agregarGasto).not.toHaveBeenCalled();
    });

    it('con algo escrito pregunta antes de descartarlo; si no, se queda', async () => {
      await abrir({ viaje: conViaticos() });
      const navegar = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      dialogo.form.controls.concepto.setValue('Almuerzo');
      dialogo.form.markAsDirty();
      spyOn(window, 'confirm').and.returnValue(false);
      dialogo.irAViaticos();
      expect(window.confirm).toHaveBeenCalled();
      expect(cerrar).not.toHaveBeenCalled();
      expect(navegar).not.toHaveBeenCalled();
    });

    it('un gasto general (sin viaje) sigue ofreciendo «Viáticos», sin pista', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(dialogo.categorias).toContain('viaticos');
      expect(pista()).toBeNull();
    });

    it('al editar un gasto viejo de «Viáticos» del viaje, la categoría se conserva y no sale la pista', async () => {
      await abrir({ viaje: conViaticos(), item: VIEJO });
      expect(dialogo.categorias).toContain('viaticos');
      expect(dialogo.form.controls.categoria.value).toBe('viaticos');
      expect(pista()).toBeNull();
    });

    it('con un servidor de antes de los viáticos (sin esa pantalla) todo queda como antes', async () => {
      await abrir({ viaje: VIAJE });
      expect(dialogo.categorias).toContain('viaticos');
      expect(pista()).toBeNull();
    });
  });
  describe('la cuota de la turbo', () => {
    it('es un gasto general: se ofrece sin viaje', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(dialogo.categorias).toContain('cuota_turbo');
    });

    it('en un viaje nuevo no se ofrece (el servidor la rechaza)', async () => {
      await abrir({ viaje: VIAJE });
      expect(dialogo.categorias).not.toContain('cuota_turbo');
    });

    it('al editar un gasto de un viaje tampoco', async () => {
      await abrir({ item: { id: 'g-3', vehiculo_id: 'veh-1', viaje_id: 'viaje-1', categoria: 'peajes' } as VehiculoGasto });
      expect(dialogo.categorias).not.toContain('cuota_turbo');
    });

    it('«Pagar cuota» llega lista: categoría, valor y concepto, y se guarda como gasto general', async () => {
      await abrir({ vehiculoId: 'veh-1', cuota: { valor: 1500000, concepto: 'Cuota de diciembre de 2026' } });
      expect(dialogo.form.controls.categoria.value).toBe('cuota_turbo');
      expect(dialogo.form.controls.valor.value).toBe(1500000);
      expect(dialogo.form.controls.concepto.value).toBe('Cuota de diciembre de 2026');
      await dialogo.guardar();
      expect(gastos.create).toHaveBeenCalledWith(
        jasmine.objectContaining({ vehiculo_id: 'veh-1', categoria: 'cuota_turbo', valor: 1500000 }),
      );
    });

    it('sin valor de cuota en el vehículo, el valor queda por escribir', async () => {
      await abrir({ vehiculoId: 'veh-1', cuota: { valor: null, concepto: 'Cuota de enero de 2027' } });
      expect(dialogo.form.controls.valor.value).toBe(0);
      expect(dialogo.form.invalid).toBeTrue();
    });
  });
});
