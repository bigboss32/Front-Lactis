import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, Observable, of } from 'rxjs';

import { EstadoCajaTurbo, VehiculoGasto, ViajeDetalle } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { TransporteGastosService } from './transporte-gastos.service';
import { VehiculoGastoFormData, VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * «¿Quién puso la plata?» dentro del formulario de un gasto: lo que se manda al servidor y, sobre
 * todo, que el botón «Guardar» NO se quede bloqueado después de cambiar de opinión.
 */

const VIAJE = {
  id: 'viaje-1',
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

describe('VehiculoGastoFormDialog: quién puso la plata', () => {
  let fixture: ComponentFixture<VehiculoGastoFormDialog>;
  let dialogo: VehiculoGastoFormDialog;
  let gastos: GastosFalso;
  let viajes: ViajesFalso;

  const abrir = async (data: VehiculoGastoFormData): Promise<void> => {
    gastos = new GastosFalso();
    viajes = new ViajesFalso();
    await TestBed.configureTestingModule({
      imports: [VehiculoGastoFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => EMPTY,
            close: jasmine.createSpy('close'),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: TransporteGastosService, useValue: gastos },
        { provide: ViajesService, useValue: viajes },
        { provide: CajaTurboService, useValue: { estado: () => of(ESTADO) } },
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
});
