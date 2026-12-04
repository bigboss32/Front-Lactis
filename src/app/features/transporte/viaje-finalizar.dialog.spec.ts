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

  const abrir = async (extra: Partial<ViajeDetalle> = {}): Promise<void> => {
    finalizar = jasmine.createSpy('finalizar').and.returnValue(of({ id: 'v-1' }));
    await TestBed.configureTestingModule({
      imports: [ViajeFinalizarDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            viaje: {
              id: 'v-1',
              numero: 3,
              fecha_regreso: null,
              odometro_salida: '125300.00',
              odometro_regreso: null,
              pago_conductor: '0.00',
              ...extra,
            },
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

  it('lo que pasa al finalizar se lee a la vista, sin plegar, debajo de los campos', async () => {
    await abrir();
    expect(raiz().querySelector('details')).toBeNull();
    const avisos = Array.from(raiz().querySelectorAll('p.aviso-finalizar')).map((p) =>
      (p.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(avisos[0]).toBe(
      'Después de finalizar, los fletes y los gastos quedan bloqueados; para corregirlos hay que ' +
        'reabrir el viaje. Los abonos se pueden seguir anotando.',
    );
    // Va después del formulario, no encima de los campos.
    const form = raiz().querySelector('form#form-finalizar')!;
    const primero = raiz().querySelector('p.aviso-finalizar')!;
    expect(form.compareDocumentPosition(primero) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sin pago al conductor (0) avisa que no está anotado, pero deja finalizar', async () => {
    await abrir({ pago_conductor: '0.00' });
    expect(dialogo.sinPagoConductor).toBeTrue();
    const texto = (raiz().textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Este viaje no tiene pago al conductor anotado.');
    const avisos = raiz().querySelectorAll('p.aviso-finalizar');
    expect(avisos.length).toBe(2);
    // Dice el siguiente paso: «Editar» y «Finalizar viaje» piden el mismo permiso (transporte:editar).
    expect((avisos[1].textContent ?? '').replace(/\s+/g, ' ').trim()).toBe(
      'Este viaje no tiene pago al conductor anotado. Si se le pagó, cancele y anótelo con «Editar».',
    );

    // Es solo un aviso: el botón sigue habilitado y finalizar llama al servidor.
    const boton = raiz().querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(boton.disabled).toBeFalse();
    await dialogo.finalizar();
    expect(finalizar).toHaveBeenCalled();
  });

  it('con pago al conductor mayor que 0 no sale el aviso del pago', async () => {
    await abrir({ pago_conductor: '150000.00' });
    expect(dialogo.sinPagoConductor).toBeFalse();
    const texto = (raiz().textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).not.toContain('no tiene pago al conductor');
    expect(raiz().querySelectorAll('p.aviso-finalizar').length).toBe(1);
  });
});
