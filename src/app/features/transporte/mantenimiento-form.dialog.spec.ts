import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, Subject, of, throwError } from 'rxjs';

import { EstadoCajaTurbo, Vehiculo, VehiculoMantenimiento } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { MantenimientoFormData, MantenimientoFormDialog } from './mantenimiento-form.dialog';
import { MantenimientosService } from './mantenimientos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * El formulario del mantenimiento: los odómetros se leen como los escribe el dueño («130.000» son
 * ciento treinta mil km) y, ya guardado, cerrarlo por fuera no dice que se pierden cambios. Con un
 * solo vehículo no se pregunta cuál, y no hay pistas de «Opcional».
 */

const LA_TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La Turbo' } as Vehiculo;
const LA_OTRA = { id: 'veh-2', placa: 'XYZ789', nombre: 'La Otra' } as Vehiculo;

/** Un cambio de aceite ya guardado, para los casos de «Editar mantenimiento». */
const CAMBIO_DE_ACEITE = {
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
} as VehiculoMantenimiento;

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
  /** Lo que responde la lista de vehículos activos (de fábrica, solo la turbo). */
  let listaVehiculos: () => Observable<{ items: Vehiculo[]; total: number }>;

  beforeEach(() => {
    listaVehiculos = () => of({ items: [LA_TURBO], total: 1 });
  });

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
        { provide: VehiculosService, useValue: { list: () => listaVehiculos() } },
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

  describe('el vehículo', () => {
    const selectorVehiculo = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('app-select-buscable');

    it('con un solo vehículo no pregunta cuál: queda elegido, el campo no se pinta y viaja igual', async () => {
      await abrir({});
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');
      expect(dialogo.mostrarVehiculo()).toBeFalse();
      expect(selectorVehiculo()).toBeNull();
      // Preseleccionar no es un cambio del usuario: cerrar sin tocar nada no pregunta nada.
      expect(dialogo.form.dirty).toBeFalse();

      await llenar();
      await dialogo.guardar();
      expect(mantenimientos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-1');
    });

    it('con dos vehículos sí lo pregunta, y sin elegir no deja guardar', async () => {
      listaVehiculos = () => of({ items: [LA_TURBO, LA_OTRA], total: 2 });
      await abrir({});
      await llenar();

      expect(dialogo.mostrarVehiculo()).toBeTrue();
      expect(selectorVehiculo()).not.toBeNull();
      expect(dialogo.form.controls.vehiculo_id.value).toBeNull();
      await dialogo.guardar();
      expect(mantenimientos.create).not.toHaveBeenCalled();

      dialogo.form.controls.vehiculo_id.setValue('veh-2');
      await estabilizar();
      await dialogo.guardar();
      expect(mantenimientos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-2');
    });

    it('al editar el de un vehículo que ya no está activo, el campo se muestra', async () => {
      await abrir({ item: { ...CAMBIO_DE_ACEITE, vehiculo_id: 'veh-viejo' } });
      expect(selectorVehiculo()).not.toBeNull();
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-viejo');
    });

    it('al editar uno de la turbo (el único vehículo) tampoco lo pregunta, y lo manda igual', async () => {
      await abrir({ item: CAMBIO_DE_ACEITE });
      expect(selectorVehiculo()).toBeNull();
      await dialogo.guardar();
      const [id, cuerpo] = mantenimientos.update.calls.mostRecent().args;
      expect(id).toBe('m-9');
      expect(cuerpo.vehiculo_id).toBe('veh-1');
    });

    it('si la lista de vehículos no carga, el campo se muestra (no se esconde lo que falta)', async () => {
      listaVehiculos = () => throwError(() => new Error('sin red'));
      await abrir({});
      expect(dialogo.mostrarVehiculo()).toBeTrue();
      expect(selectorVehiculo()).not.toBeNull();
    });
  });

  describe('menos texto a la vista', () => {
    it('sin pistas de «Opcional»: la única es la de quién puso la plata', async () => {
      await abrir({});
      const pistas = Array.from(
        fixture.nativeElement.querySelectorAll('mat-hint') as NodeListOf<HTMLElement>,
      ).map((h) => (h.textContent ?? '').trim());
      expect(pistas).toEqual(['Sale de la caja de la turbo.']);
      // El ejemplo de la descripción va dentro del campo.
      expect(campo('descripcion').placeholder).toBe('Ej.: cambio de aceite');
    });

    it('el próximo mantenimiento va aparte, con su título, y dice una sola vez que es opcional', async () => {
      await abrir({});
      const titulo = (fixture.nativeElement.querySelector('h3.seccion')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      expect(titulo).toBe('Próximo mantenimiento (opcional: avisa cuando se acerque)');
      const texto = (fixture.nativeElement.textContent ?? '') as string;
      expect(texto.match(/opcional/gi)?.length).toBe(1);
      // Sus dos campos siguen ahí y viajan como siempre.
      expect(campo('proximo_odometro')).not.toBeNull();
      expect(campo('proxima_fecha')).not.toBeNull();
    });
  });
});
