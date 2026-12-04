import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, of } from 'rxjs';

import { AbonoFleteFormDialog } from './abono-flete-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * Abonar a un flete cuyo saldo trae centavos (100,5 kg a $242,76 dan centavos): el campo y la pista
 * dicen el saldo EXACTO, y lo que se escribe con centavos se puede registrar. La fecha no puede ser
 * futura: un abono es plata que ya entró.
 */
describe('AbonoFleteFormDialog: saldo con centavos y fecha', () => {
  let fixture: ComponentFixture<AbonoFleteFormDialog>;
  let dialogo: AbonoFleteFormDialog;

  const abrir = async (saldo: string): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [AbonoFleteFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: { servicioId: 's-1', titulo: 'Abonar', saldo } },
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
        { provide: ViajesService, useValue: { registrarAbono: jasmine.createSpy('registrarAbono').and.returnValue(of({})) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AbonoFleteFormDialog);
    dialogo = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const normal = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
  const campoValor = (): HTMLInputElement => raiz().querySelector<HTMLInputElement>('input[formcontrolname="valor"]')!;

  it('el campo y la pista muestran lo que falta por cobrar exacto, con sus centavos', async () => {
    await abrir('185185.50');
    expect(campoValor().value).toBe('185.185,50');
    expect(normal(raiz().querySelector('mat-hint')?.textContent)).toBe(
      'Falta por cobrar $ 185.185,50. Si abonó menos, cambie el valor.',
    );
    expect(dialogo.form.controls.valor.value).toBe(185185.5);
    expect(dialogo.form.valid).toBeTrue();
  });

  it('lo escrito con centavos vale exacto y cabe en el saldo; un peso de más no', async () => {
    await abrir('185185.50');
    campoValor().value = '185.185,50';
    campoValor().dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.valor.value).toBe(185185.5);
    expect(dialogo.form.valid).toBeTrue();

    campoValor().value = '185.186';
    campoValor().dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.valor.value).toBe(185186);
    expect(dialogo.form.controls.valor.hasError('max')).toBeTrue();

    // El aviso habla de lo que falta por cobrar, con la cifra exacta.
    dialogo.form.controls.valor.markAsTouched();
    fixture.detectChanges();
    expect(normal(raiz().querySelector('mat-error')?.textContent)).toBe(
      'No puede pasar de lo que falta por cobrar ($ 185.185,50)',
    );
  });

  it('un saldo de centavos (0,50) se puede pagar escribiéndolo', async () => {
    await abrir('0.50');
    campoValor().value = '0,5';
    campoValor().dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.valor.value).toBe(0.5);
    expect(dialogo.form.valid).toBeTrue();
  });

  it('no deja una fecha futura', async () => {
    await abrir('100000');
    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    dialogo.form.controls.fecha.setValue(manana);
    fixture.detectChanges();
    expect(dialogo.form.controls.fecha.hasError('matDatepickerMax')).toBeTrue();
    expect(dialogo.form.invalid).toBeTrue();

    dialogo.form.controls.fecha.setValue(new Date());
    expect(dialogo.form.valid).toBeTrue();
  });

  it('las observaciones no pasan de 300 letras, el tope del servidor', async () => {
    await abrir('100000');
    expect(raiz().querySelector('textarea')?.getAttribute('maxlength')).toBe('300');
  });

  it('la única pista es la de lo que falta por cobrar (evita pagar de más); lo opcional lo dice el nombre del campo', async () => {
    await abrir('100000');
    const pistas = Array.from(raiz().querySelectorAll('mat-hint')).map((p) => normal(p.textContent));
    expect(pistas).toEqual(['Falta por cobrar $ 100.000. Si abonó menos, cambie el valor.']);
    const etiquetas = Array.from(raiz().querySelectorAll('mat-label')).map((e) => normal(e.textContent));
    expect(etiquetas).toContain('Referencia (opcional)');
    expect(etiquetas).toContain('Observaciones (opcional)');
    // Qué va en la referencia lo dice el campo al tocarlo.
    expect(raiz().querySelector('input[formcontrolname="referencia"]')?.getAttribute('placeholder')).toBe(
      'Nº de la transferencia',
    );
  });
});
