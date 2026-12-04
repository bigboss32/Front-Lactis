import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, Subject, of } from 'rxjs';

import { EstadoCajaTurbo, VehiculoMantenimiento } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { MantenimientoFormData, MantenimientoFormDialog } from './mantenimiento-form.dialog';
import { MantenimientosService } from './mantenimientos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * El formulario del mantenimiento: los odómetros se leen como los escribe el dueño («130.000» son
 * ciento treinta mil km) y, ya guardado, cerrarlo por fuera no dice que se pierden cambios.
 */

const ESTADO: EstadoCajaTurbo = {
  hasta: null,
  vehiculo_id: 'veh-1',
  caja: '0',
  deudas: [],
  total_deuda: '0',
  por_cobrar: '0',
  posicion_neta: '0',
};

const GUARDADO = { id: 'm-1' } as VehiculoMantenimiento;

class MantenimientosFalso {
  create = jasmine
    .createSpy('create')
    .and.callFake((): Observable<VehiculoMantenimiento> => of(GUARDADO));
  update = jasmine
    .createSpy('update')
    .and.callFake((): Observable<VehiculoMantenimiento> => of(GUARDADO));
}

describe('MantenimientoFormDialog', () => {
  let fixture: ComponentFixture<MantenimientoFormDialog>;
  let dialogo: MantenimientoFormDialog;
  let mantenimientos: MantenimientosFalso;
  let fondo: Subject<MouseEvent>;
  let teclas: Subject<KeyboardEvent>;
  let cerrar: jasmine.Spy;

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const abrir = async (data: MantenimientoFormData): Promise<void> => {
    mantenimientos = new MantenimientosFalso();
    fondo = new Subject<MouseEvent>();
    teclas = new Subject<KeyboardEvent>();
    cerrar = jasmine.createSpy('close');
    await TestBed.configureTestingModule({
      imports: [MantenimientoFormDialog, NoopAnimationsModule],
      providers: [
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
        { provide: MantenimientosService, useValue: mantenimientos },
        {
          provide: VehiculosService,
          useValue: {
            list: () =>
              of({ items: [{ id: 'veh-1', placa: 'ABC123', nombre: 'La Turbo' }], total: 1 }),
          },
        },
        { provide: CajaTurboService, useValue: { estado: () => of(ESTADO) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MantenimientoFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  /** Un mantenimiento con todo lo obligatorio (el vehículo se preselecciona: hay uno solo). */
  const llenar = async (): Promise<void> => {
    dialogo.form.patchValue({ descripcion: 'Cambio de aceite', valor: 180000 });
    await estabilizar();
  };

  const campo = (nombre: string): HTMLInputElement =>
    fixture.nativeElement.querySelector(`input[formcontrolname="${nombre}"]`) as HTMLInputElement;

  const escribir = async (input: HTMLInputElement, texto: string): Promise<void> => {
    input.value = texto;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await estabilizar();
  };

  describe('odómetros', () => {
    it('REGRESIÓN: «Próximo por odómetro» 130.000 son ciento treinta mil km, no 130', async () => {
      await abrir({});
      await llenar();

      await escribir(campo('odometro'), '120.000');
      await escribir(campo('proximo_odometro'), '130.000');

      expect(dialogo.form.controls.odometro.value).toBe(120000);
      expect(dialogo.form.controls.proximo_odometro.value).toBe(130000);
      expect(campo('proximo_odometro').value).toBe('130.000');

      await dialogo.guardar();
      const cuerpo = mantenimientos.create.calls.mostRecent().args[0];
      expect(cuerpo.vehiculo_id).toBe('veh-1');
      expect(cuerpo.odometro).toBe(120000);
      expect(cuerpo.proximo_odometro).toBe(130000);
    });

    it('al editar se ven con sus puntos de miles; vacíos se mandan como null', async () => {
      await abrir({
        item: {
          id: 'm-9',
          vehiculo_id: 'veh-1',
          fecha: '2026-03-05',
          tipo: 'preventivo',
          descripcion: 'Cambio de aceite',
          taller: null,
          odometro: '120000',
          valor: '180000',
          proximo_odometro: '130000',
          proxima_fecha: null,
          pagado_por: 'caja',
          pagado_por_nombre: null,
        } as VehiculoMantenimiento,
      });
      expect(campo('odometro').value).toBe('120.000');
      expect(campo('proximo_odometro').value).toBe('130.000');

      await escribir(campo('proximo_odometro'), '');

      expect(dialogo.form.controls.proximo_odometro.value).toBeNull();
      await dialogo.guardar();
      const [id, cuerpo] = mantenimientos.update.calls.mostRecent().args;
      expect(id).toBe('m-9');
      expect(cuerpo.odometro).toBe(120000);
      expect(cuerpo.proximo_odometro).toBeNull();
    });
  });

  describe('después de guardar (fase «adjunte la factura»)', () => {
    it('REGRESIÓN: tocar afuera o Escape cierra como «guardado» (la lista recarga), sin preguntar por cambios', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(true);
      await abrir({});
      await llenar();
      dialogo.form.markAsDirty(); // lo que deja el usuario al escribir
      await dialogo.guardar();
      await estabilizar();
      expect(fixture.nativeElement.textContent).toContain('Mantenimiento guardado');

      fondo.next(new MouseEvent('click'));
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(preguntar).not.toHaveBeenCalled();
      expect(cerrar).toHaveBeenCalledWith(true);
      expect(cerrar.calls.allArgs().every(([resultado]) => resultado === true)).toBeTrue();
    });

    it('mientras guarda, tocar afuera no cierra y «Cancelar» está apagado', async () => {
      const preguntar = spyOn(window, 'confirm').and.returnValue(true);
      await abrir({});
      await llenar();
      dialogo.form.markAsDirty();
      dialogo.guardando.set(true);
      await estabilizar();

      fondo.next(new MouseEvent('click'));

      expect(preguntar).not.toHaveBeenCalled();
      expect(cerrar).not.toHaveBeenCalled();
      const cancelar = Array.from(
        fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
      ).find((boton) => boton.textContent?.trim() === 'Cancelar');
      expect(cancelar?.disabled).toBeTrue();
    });
  });
});
