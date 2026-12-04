import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, Observable, of, throwError } from 'rxjs';

import { EstadoCajaTurbo, ViaticosDelViaje } from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { CajaTurboService } from './caja.service';
import { movimientoViatico, resumenPuso, resumenVacio, resumenViaticos } from './viaticos-calculos.spec';
import {
  CONCEPTO_PAGO_DE_BOLSILLO,
  ModoMovimientoViatico,
  ViaticosMovimientoDialog,
} from './viaticos-movimiento.dialog';
import { ViaticosService } from './viaticos.service';

/**
 * «Entregar viáticos», «Pagarle a Yojan lo que puso de su bolsillo» y «Registrar devolución»: los
 * tres con el mismo formulario. Lo que se cuida: cada uno abre lleno con lo que corresponde, no
 * deja pasar del tope (lo que le queda o lo que puso), la fecha no es futura, el pago se guarda
 * como ENTREGA con su nota, y lo que se dice de la caja es «según lo anotado».
 */

const p = (v: number): string => pesosExactos(v).replace(/\s+/g, ' ');
const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

function estadoCaja(caja: string): EstadoCajaTurbo {
  return {
    hasta: null,
    vehiculo_id: 'veh-1',
    caja,
    deudas: [],
    total_deuda: '0',
    por_cobrar: '0',
    posicion_neta: '0',
  };
}

describe('ViaticosMovimientoDialog', () => {
  let fixture: ComponentFixture<ViaticosMovimientoDialog>;
  let dialogo: ViaticosMovimientoDialog;
  let cerrar: jasmine.Spy;
  let avisar: jasmine.Spy;
  let entregar: jasmine.Spy;
  let devolver: jasmine.Spy;
  let estado: jasmine.Spy;

  const armar = async (
    modo: ModoMovimientoViatico,
    resumen: ViaticosDelViaje,
    caja: () => Observable<EstadoCajaTurbo> = () => of(estadoCaja('1700000.00')),
  ): Promise<void> => {
    cerrar = jasmine.createSpy('close');
    avisar = jasmine.createSpy('snack');
    entregar = jasmine.createSpy('entregar').and.returnValue(of(movimientoViatico({ id: 'm-nuevo' })));
    devolver = jasmine.createSpy('devolver').and.returnValue(of(movimientoViatico({ id: 'm-dev', tipo: 'devolucion' })));
    estado = jasmine.createSpy('estado').and.callFake(caja);
    await TestBed.configureTestingModule({
      imports: [ViaticosMovimientoDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: { modo, resumen } },
        {
          provide: MatDialogRef,
          useValue: { disableClose: false, backdropClick: () => EMPTY, keydownEvents: () => EMPTY, close: cerrar },
        },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: ViaticosService, useValue: { entregar, devolver } },
        { provide: CajaTurboService, useValue: { estado } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViaticosMovimientoDialog);
    dialogo = fixture.componentInstance;
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  const texto = (): string => plano((fixture.nativeElement as HTMLElement).textContent);
  const hoyIso = (): string => dateToIso(hoyDate())!;

  it('la primera entrega abre con el día de salida (ya pasó), sin valor y con la pista para cambiar la fecha', async () => {
    await armar('entrega', resumenVacio());
    expect(dialogo.titulo).toBe('Entregar viáticos a Yojan');
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe('2026-07-10');
    expect(dialogo.form.controls.valor.value).toBeNull();
    expect(dialogo.form.invalid).toBeTrue();
    expect(texto()).toContain('Esta plata sale de la caja de la turbo el día de la entrega.');
    expect(texto()).toContain('¿Se le entregó otro día? Cámbiela.');
  });

  it('dice cuánto hay hoy en la caja (según lo anotado) y avisa si la entrega no alcanza', async () => {
    await armar('entrega', resumenVacio(), () => of(estadoCaja('120000.00')));
    expect(estado).toHaveBeenCalledWith(null, 'veh-1');
    expect(texto()).toContain(`Según lo anotado, hoy hay ${p(120000)} en la caja de la turbo.`);
    dialogo.form.controls.valor.setValue(300000);
    fixture.detectChanges();
    expect(texto()).toContain(`Con esta entrega a la caja de la turbo le faltarían ${p(180000)}.`);
    expect(texto()).toContain('Si la plata la puso la quesera, anote primero el préstamo en «Caja y deudas».');
  });

  it('si no se pudo consultar la caja no inventa nada', async () => {
    await armar('entrega', resumenVacio(), () => throwError(() => new Error('sin red')));
    dialogo.form.controls.valor.setValue(300000);
    fixture.detectChanges();
    expect(texto()).not.toContain('en la caja de la turbo.');
    expect(texto()).not.toContain('le faltarían');
  });

  it('la entrega manda {fecha, valor, concepto} y cierra con lo guardado', async () => {
    await armar('entrega', resumenVacio());
    dialogo.form.controls.valor.setValue(300000);
    dialogo.form.controls.concepto.setValue('  En efectivo ');
    await dialogo.guardar();
    expect(entregar).toHaveBeenCalledWith('v-1', { fecha: '2026-07-10', valor: 300000, concepto: 'En efectivo' });
    expect(cerrar).toHaveBeenCalledWith(jasmine.objectContaining({ id: 'm-nuevo' }));
  });

  it('«Entregar más» abre con hoy (ya hubo una entrega)', async () => {
    await armar('entrega', resumenViaticos());
    expect(dialogo.titulo).toBe('Entregar más viáticos a Yojan');
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe(hoyIso());
  });

  it('pagarle: abre lleno con lo que puso, con la nota, no deja pasar de ahí y se guarda como ENTREGA', async () => {
    await armar('pago', resumenPuso());
    expect(dialogo.titulo).toBe('Pagarle a Yojan lo que puso de su bolsillo');
    expect(dialogo.form.controls.valor.value).toBe(50000);
    expect(dialogo.form.controls.concepto.value).toBe(CONCEPTO_PAGO_DE_BOLSILLO);
    expect(texto()).toContain(`Yojan puso ${p(50000)} de su bolsillo en los viáticos de este viaje.`);
    expect(texto()).toContain('Después: quedaría cuadrado (no sobra ni falta plata).');
    dialogo.form.controls.valor.setValue(50000.01);
    expect(dialogo.form.controls.valor.hasError('max')).toBeTrue();
    dialogo.form.controls.valor.setValue(50000);
    await dialogo.guardar();
    expect(entregar).toHaveBeenCalledWith('v-1', jasmine.objectContaining({
      valor: 50000,
      concepto: CONCEPTO_PAGO_DE_BOLSILLO,
      fecha: hoyIso(),
    }));
    expect(devolver).not.toHaveBeenCalled();
  });

  it('devolución: abre con lo que le queda, ese es el tope, y no consulta la caja', async () => {
    await armar('devolucion', resumenViaticos());
    expect(dialogo.titulo).toBe('Registrar devolución de Yojan');
    expect(dialogo.form.controls.valor.value).toBe(40000);
    expect(texto()).toContain(`Según lo anotado, a Yojan le quedan ${p(40000)} de los viáticos.`);
    expect(texto()).toContain('Después: quedaría cuadrado (no sobra ni falta plata).');
    expect(estado).not.toHaveBeenCalled();
    dialogo.form.controls.valor.setValue(40001);
    expect(dialogo.form.controls.valor.hasError('max')).toBeTrue();
    dialogo.form.controls.valor.setValue(30000);
    await dialogo.guardar();
    expect(devolver).toHaveBeenCalledWith('v-1', { fecha: hoyIso(), valor: 30000, concepto: null });
  });

  it('la fecha no puede ser futura', async () => {
    await armar('devolucion', resumenViaticos());
    expect(dateToIso(dialogo.hoy)).toBe(hoyIso());
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[formcontrolname="fecha"]');
    expect(campo).not.toBeNull();
    const manana = hoyDate();
    manana.setDate(manana.getDate() + 1);
    dialogo.form.controls.fecha.setValue(manana);
    fixture.detectChanges();
    expect(dialogo.form.controls.fecha.hasError('matDatepickerMax')).toBeTrue();
  });

  it('si el servidor rechaza, su mensaje se muestra y el diálogo sigue abierto', async () => {
    await armar('devolucion', resumenViaticos());
    devolver.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 422,
            error: { error: { code: 'business_error', detail: 'No se puede devolver $ 40.000' } },
          }),
      ),
    );
    await dialogo.guardar();
    expect(cerrar).not.toHaveBeenCalled();
    expect(avisar).toHaveBeenCalled();
    expect(String(avisar.calls.mostRecent().args[0])).toContain('No se puede devolver');
  });

  it('ninguna frase lleva signos ni cifras negativas', async () => {
    await armar('pago', resumenPuso());
    dialogo.form.controls.valor.setValue(20000);
    fixture.detectChanges();
    expect(texto()).toContain(`Después: Yojan habría puesto ${p(30000)} de su bolsillo.`);
    expect(texto()).not.toMatch(/[−-]\s*\$|\$\s*[−-]/);
  });
});
