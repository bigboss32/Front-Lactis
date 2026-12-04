import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, of } from 'rxjs';

import { ViajeDetalle } from '../../core/models';
import { ViajeFinalizarDialog } from './viaje-finalizar.dialog';
import { ViajesService } from './viajes.service';

/**
 * Finalizar un viaje: la fecha de regreso es obligatoria (sin ella el servidor ponía la de su reloj,
 * que de noche ya es mañana) y el odómetro se escribe como todo lo demás: «130.000» son 130.000 km.
 */
describe('ViajeFinalizarDialog', () => {
  let fixture: ComponentFixture<ViajeFinalizarDialog>;
  let dialogo: ViajeFinalizarDialog;
  let finalizar: jasmine.Spy;

  const abrir = async (): Promise<void> => {
    finalizar = jasmine.createSpy('finalizar').and.returnValue(of({ id: 'v-1' }));
    await TestBed.configureTestingModule({
      imports: [ViajeFinalizarDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            viaje: { id: 'v-1', numero: 3, fecha_regreso: null, odometro_salida: '125300.00', odometro_regreso: null },
          },
        },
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
        { provide: ViajesService, useValue: { finalizar } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeFinalizarDialog);
    dialogo = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;

  it('sin fecha de regreso no deja finalizar (no se manda null para que el servidor ponga la suya)', async () => {
    await abrir();
    expect(dialogo.form.valid).toBeTrue(); // arranca en hoy
    dialogo.form.controls.fecha_regreso.setValue(null as unknown as Date);
    expect(dialogo.form.controls.fecha_regreso.hasError('required')).toBeTrue();

    await dialogo.finalizar();
    expect(finalizar).not.toHaveBeenCalled();
  });

  it('el odómetro lee «130.000» como ciento treinta mil km y lo manda como número', async () => {
    await abrir();
    const campo = raiz().querySelector<HTMLInputElement>('input[formcontrolname="odometro_regreso"]')!;
    campo.value = '130.000';
    campo.dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.odometro_regreso.value).toBe(130000);

    await dialogo.finalizar();
    const [id, payload] = finalizar.calls.mostRecent().args as [string, { odometro_regreso: number | null }];
    expect(id).toBe('v-1');
    expect(payload.odometro_regreso).toBe(130000);
  });

  it('la pista dice con cuántos km salió, con puntos de miles', async () => {
    await abrir();
    const pista = (raiz().querySelector('mat-hint')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(pista).toBe('Salió con 125.300 km');
  });

  it('lo que pasa al finalizar va plegado (cerrado), pero el texto sigue en el diálogo', async () => {
    await abrir();
    const plegado = raiz().querySelector('details.explicacion') as HTMLDetailsElement | null;
    expect(plegado).not.toBeNull();
    expect(plegado!.open).toBeFalse();
    expect((plegado!.querySelector('summary')?.textContent ?? '').trim()).toBe('¿Qué pasa al finalizar?');
    const texto = (plegado!.textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Los fletes y los gastos del viaje quedan bloqueados');
    expect(texto).toContain('se puede reabrir');
    expect(texto).toContain('Los abonos de cartera se pueden seguir registrando');
    // Ya no hay párrafo suelto encima de los campos.
    expect(raiz().querySelector('mat-dialog-content > p')).toBeNull();
  });
});
