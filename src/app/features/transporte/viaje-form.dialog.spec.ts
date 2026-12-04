import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, of } from 'rxjs';

import { Vehiculo } from '../../core/models';
import { VehiculosService } from './vehiculos.service';
import { ViajeFormDialog } from './viaje-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * El odómetro de salida se escribe como todo lo demás («130.000» son 130.000 km, no 130) y las
 * observaciones no pasan del tope del servidor (500).
 */
describe('ViajeFormDialog: odómetro y observaciones', () => {
  let fixture: ComponentFixture<ViajeFormDialog>;
  let dialogo: ViajeFormDialog;
  let crear: jasmine.Spy;

  const abrir = async (): Promise<void> => {
    crear = jasmine.createSpy('create').and.returnValue(of({ id: 'v-9' }));
    await TestBed.configureTestingModule({
      imports: [ViajeFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: null },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => EMPTY,
            close: jasmine.createSpy('close'),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        {
          provide: VehiculosService,
          useValue: {
            list: () =>
              of({
                items: [{ id: 'veh-1', placa: 'ABC123', nombre: 'La turbo', odometro_actual: '130000.00' } as Vehiculo],
                total: 1,
                page: 1,
                page_size: 100,
                pages: 1,
              }),
          },
        },
        { provide: ViajesService, useValue: { create: crear, update: crear } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeFormDialog);
    dialogo = fixture.componentInstance;
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  const campoOdometro = (): HTMLInputElement =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[formcontrolname="odometro_salida"]')!;

  it('sugiere el odómetro del vehículo con puntos de miles', async () => {
    await abrir();
    expect(dialogo.form.controls.odometro_salida.value).toBe(130000);
    expect(campoOdometro().value).toBe('130.000');
  });

  it('«130.500» escrito son 130.500 km y así se mandan', async () => {
    await abrir();
    campoOdometro().value = '130.500';
    campoOdometro().dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.odometro_salida.value).toBe(130500);

    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    await dialogo.guardar();
    const payload = crear.calls.mostRecent().args[0] as { odometro_salida: number | null };
    expect(payload.odometro_salida).toBe(130500);
  });

  it('las observaciones no pasan de 500 letras, el tope del servidor', async () => {
    await abrir();
    const area = (fixture.nativeElement as HTMLElement).querySelector('textarea');
    expect(area?.getAttribute('maxlength')).toBe('500');
  });
});
