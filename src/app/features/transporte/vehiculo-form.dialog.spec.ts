import { provideNativeDateAdapter } from '@angular/material/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, Subject, of } from 'rxjs';

import { Vehiculo } from '../../core/models';
import { VehiculoFormDialog } from './vehiculo-form.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * El formulario del vehículo no puede mandar lo que el servidor siempre rechaza (nombre de más de
 * 80, capacidad en cero, observaciones de más de 500), ni pisar el odómetro con el de la lista ya
 * cargada: lo suben solos los viajes que se finalizan, y al editar la tarifa no se puede devolver.
 */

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
  capacidad_kg: '5000',
  tarifa_kilo: '150',
  odometro_actual: '120000',
  observaciones: null,
};

class VehiculosFalso {
  create = jasmine.createSpy('create').and.callFake((): Observable<Vehiculo> => of(VEHICULO));
  update = jasmine.createSpy('update').and.callFake((): Observable<Vehiculo> => of(VEHICULO));
}

describe('VehiculoFormDialog', () => {
  let fixture: ComponentFixture<VehiculoFormDialog>;
  let dialogo: VehiculoFormDialog;
  let vehiculos: VehiculosFalso;
  let cerrar: jasmine.Spy;

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const abrir = async (data: { item?: Vehiculo } | null): Promise<void> => {
    vehiculos = new VehiculosFalso();
    cerrar = jasmine.createSpy('close');
    await TestBed.configureTestingModule({
      imports: [VehiculoFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => new Subject<MouseEvent>().asObservable(),
            keydownEvents: () => new Subject<KeyboardEvent>().asObservable(),
            close: cerrar,
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: VehiculosService, useValue: vehiculos },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(VehiculoFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  const campo = (control: string): HTMLInputElement =>
    fixture.nativeElement.querySelector(`input[formcontrolname="${control}"]`) as HTMLInputElement;

  /** Escribe en el campo como lo hace el usuario (pasa por la directiva de miles, si la hay). */
  const escribir = async (control: string, texto: string): Promise<void> => {
    const input = campo(control);
    input.value = texto;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await estabilizar();
  };

  const botonGuardar = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

  describe('el pago del conductor', () => {
    const SE_DEBE: Vehiculo = { ...VEHICULO, pago_conductor_se_debe_desde: '2026-12-01' };

    it('por omisión sale de la caja y no pide fecha; al crear no se manda', async () => {
      await abrir(null);
      expect(dialogo.form.controls.pago_conductor.value).toBe('al_salir');
      expect(campo('se_debe_desde')).toBeNull();
      dialogo.form.controls.placa.setValue('XYZ987');
      await estabilizar();
      await dialogo.guardar();
      expect('pago_conductor_se_debe_desde' in vehiculos.create.calls.mostRecent().args[0]).toBeFalse();
    });

    it('«se le queda debiendo» pide la fecha: sin ella no deja guardar; con ella la manda', async () => {
      await abrir({ item: VEHICULO });
      dialogo.form.controls.pago_conductor.setValue('se_debe');
      dialogo.form.controls.pago_conductor.markAsDirty();
      await estabilizar();
      expect(campo('se_debe_desde')).not.toBeNull();
      expect(dialogo.form.invalid).toBeTrue();
      expect(botonGuardar().disabled).toBeTrue();

      dialogo.form.controls.se_debe_desde.setValue(new Date(2026, 11, 1));
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(vehiculos.update.calls.mostRecent().args[1].pago_conductor_se_debe_desde).toBe('2026-12-01');
    });

    it('al editar uno que ya se le debe, trae la fecha; si no se toca, no se manda', async () => {
      await abrir({ item: SE_DEBE });
      expect(dialogo.form.controls.pago_conductor.value).toBe('se_debe');
      expect(campo('se_debe_desde')).not.toBeNull();
      dialogo.form.controls.tarifa_kilo.setValue(1300);
      dialogo.form.controls.tarifa_kilo.markAsDirty();
      await dialogo.guardar();
      expect('pago_conductor_se_debe_desde' in vehiculos.update.calls.mostRecent().args[1]).toBeFalse();
    });

    it('volver a «sale de la caja» manda null (deja de deberse)', async () => {
      await abrir({ item: SE_DEBE });
      dialogo.form.controls.pago_conductor.setValue('al_salir');
      dialogo.form.controls.pago_conductor.markAsDirty();
      await estabilizar();
      expect(campo('se_debe_desde')).toBeNull();
      expect(dialogo.form.valid).toBeTrue();
      await dialogo.guardar();
      expect(vehiculos.update.calls.mostRecent().args[1].pago_conductor_se_debe_desde).toBeNull();
    });
  });

  describe('el odómetro al editar', () => {
    it('editar solo la tarifa NO manda el odómetro: no se devuelve el que subió un viaje', async () => {
      await abrir({ item: VEHICULO });
      dialogo.form.controls.tarifa_kilo.setValue(1300);
      dialogo.form.controls.tarifa_kilo.markAsDirty();

      await dialogo.guardar();

      expect(vehiculos.update).toHaveBeenCalledTimes(1);
      const [id, cuerpo] = vehiculos.update.calls.mostRecent().args;
      expect(id).toBe('veh-1');
      expect(cuerpo.tarifa_kilo).toBe(1300);
      expect('odometro_actual' in cuerpo).toBeFalse();
      expect(cerrar).toHaveBeenCalledWith(true);
    });

    it('si el usuario lo corrige aquí, sí se manda (es la corrección manual)', async () => {
      await abrir({ item: VEHICULO });
      await escribir('odometro_actual', '119.500');

      await dialogo.guardar();

      expect(vehiculos.update.calls.mostRecent().args[1].odometro_actual).toBe(119500);
    });

    it('al crear siempre se manda, aunque no se toque', async () => {
      await abrir(null);
      dialogo.form.controls.placa.setValue('XYZ987');
      await estabilizar();

      await dialogo.guardar();

      expect(vehiculos.create.calls.mostRecent().args[0].odometro_actual).toBe(0);
    });

    it('«130.000» son ciento treinta mil km, como en la plata (no 130 con decimales)', async () => {
      await abrir(null);
      dialogo.form.controls.placa.setValue('XYZ987');
      await escribir('odometro_actual', '130.000');

      expect(dialogo.form.controls.odometro_actual.value).toBe(130000);
      expect(campo('odometro_actual').value).toBe('130.000');
      await dialogo.guardar();
      expect(vehiculos.create.calls.mostRecent().args[0].odometro_actual).toBe(130000);
    });

    it('vaciarlo no deja guardar: no se manda un cero callado', async () => {
      await abrir({ item: VEHICULO });
      await escribir('odometro_actual', '');

      expect(dialogo.form.controls.odometro_actual.value).toBeNull();
      expect(botonGuardar().disabled).toBeTrue();
      await dialogo.guardar();
      expect(vehiculos.update).not.toHaveBeenCalled();
    });
  });

  describe('lo mismo que acepta el servidor', () => {
    it('capacidad en cero no deja guardar; vacía viaja como «sin capacidad»', async () => {
      await abrir({ item: VEHICULO });

      dialogo.form.controls.capacidad_kg.setValue(0);
      await estabilizar();
      expect(dialogo.form.controls.capacidad_kg.hasError('min')).toBeTrue();
      expect(botonGuardar().disabled).toBeTrue();

      dialogo.form.controls.capacidad_kg.setValue(null);
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(vehiculos.update.calls.mostRecent().args[1].capacidad_kg).toBeNull();
    });

    it('el nombre admite 80 caracteres y las observaciones 500: con más no deja guardar', async () => {
      await abrir({ item: VEHICULO });

      dialogo.form.controls.nombre.setValue('n'.repeat(80));
      dialogo.form.controls.observaciones.setValue('o'.repeat(500));
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();

      dialogo.form.controls.nombre.setValue('n'.repeat(81));
      await estabilizar();
      expect(dialogo.form.controls.nombre.hasError('maxlength')).toBeTrue();
      expect(botonGuardar().disabled).toBeTrue();

      dialogo.form.controls.nombre.setValue('La turbo');
      dialogo.form.controls.observaciones.setValue('o'.repeat(501));
      await estabilizar();
      expect(dialogo.form.controls.observaciones.hasError('maxlength')).toBeTrue();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('la capacidad en cero lo dice al salir del campo (y solo entonces): mayor que cero, o vacía', async () => {
      await abrir({ item: VEHICULO });
      const aviso = (): string =>
        (fixture.nativeElement.querySelector('mat-error')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      expect(aviso()).toBe('');

      await escribir('capacidad_kg', '0');

      expect(dialogo.form.controls.capacidad_kg.touched).toBeTrue();
      expect(aviso()).toBe('Mayor que cero, o vacía si no se sabe');
      expect(botonGuardar().disabled).toBeTrue();
    });
  });

  describe('menos texto a la vista', () => {
    it('sin pistas debajo de los campos; el nombre lleva su ejemplo dentro', async () => {
      await abrir(null);
      expect(fixture.nativeElement.querySelectorAll('mat-hint').length).toBe(0);
      expect(campo('nombre').placeholder).toBe('Ej.: la turbo');
    });

    it('arriba lo de todos los días: placa, nombre, tarifa y odómetro; después la ficha', async () => {
      await abrir(null);
      const orden = Array.from(
        fixture.nativeElement.querySelectorAll('[formcontrolname]') as NodeListOf<HTMLElement>,
      ).map((e) => e.getAttribute('formcontrolname'));
      expect(orden).toEqual([
        'placa',
        'nombre',
        'tarifa_kilo',
        'odometro_actual',
        'marca',
        'linea',
        'anio',
        'capacidad_kg',
        'pago_conductor',
        'cuota',
        'observaciones',
      ]);
    });

    it('para qué sirven la tarifa y el odómetro va plegado (cerrado), y el texto sigue en el diálogo', async () => {
      await abrir(null);
      const plegado = fixture.nativeElement.querySelector('details.explicacion') as HTMLDetailsElement | null;
      expect(plegado).not.toBeNull();
      expect(plegado!.open).toBeFalse();
      expect((plegado!.querySelector('summary')?.textContent ?? '').trim()).toBe(
        '¿Para qué sirven la tarifa, el odómetro, la cuota y el pago del conductor?',
      );
      const texto = (plegado!.textContent ?? '').replace(/\s+/g, ' ');
      expect(texto).toContain('La tarifa por kilo se sugiere en los fletes');
      expect(texto).toContain('Admite centavos con coma');
      expect(texto).toContain('El odómetro se actualiza solo');
      expect(texto).toContain('Aquí se corrige a mano');
    });
  });
});
