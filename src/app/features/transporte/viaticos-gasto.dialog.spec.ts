import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, Subject, of, throwError } from 'rxjs';

import { VehiculoGasto, ViaticosDelViaje } from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { gastoViatico, resumenViaticos } from './viaticos-calculos.spec';
import { CONCEPTOS_RAPIDOS, ViaticosGastoData, ViaticosGastoDialog } from './viaticos-gasto.dialog';
import { ViaticosService } from './viaticos.service';

/**
 * «Anotar gasto de viáticos» y «Corregir gasto de viáticos». Lo que se cuida: las fichas llenan el
 * concepto exacto, se manda {fecha, concepto, valor}, «Guardar y anotar otro» deja el diálogo
 * abierto con la misma fecha y dice cómo va la cuenta, la foto va DESPUÉS de guardar (si falla, el
 * gasto queda), y corregir usa PUT.
 */

const p = (v: number): string => pesosExactos(v).replace(/\s+/g, ' ');
const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

describe('ViaticosGastoDialog', () => {
  let fixture: ComponentFixture<ViaticosGastoDialog>;
  let dialogo: ViaticosGastoDialog;
  let cerrar: jasmine.Spy;
  let avisar: jasmine.Spy;
  let anotarGasto: jasmine.Spy;
  let corregirGasto: jasmine.Spy;
  let subirFoto: jasmine.Spy;
  let alGuardar: jasmine.Spy;
  let teclas: Subject<KeyboardEvent>;

  const armar = async (resumen: ViaticosDelViaje = resumenViaticos(), item?: VehiculoGasto): Promise<void> => {
    cerrar = jasmine.createSpy('close');
    avisar = jasmine.createSpy('snack');
    alGuardar = jasmine.createSpy('alGuardar');
    teclas = new Subject<KeyboardEvent>();
    anotarGasto = jasmine.createSpy('anotarGasto').and.returnValue(of(gastoViatico({ id: 'g-nuevo' })));
    corregirGasto = jasmine.createSpy('corregirGasto').and.returnValue(of(gastoViatico({ id: 'g-1' })));
    subirFoto = jasmine.createSpy('subirFoto').and.returnValue(of(gastoViatico({ id: 'g-nuevo' })));
    const data: ViaticosGastoData = { resumen, item, alGuardar };
    await TestBed.configureTestingModule({
      imports: [ViaticosGastoDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: { disableClose: false, backdropClick: () => EMPTY, keydownEvents: () => teclas, close: cerrar },
        },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: ViaticosService, useValue: { anotarGasto, corregirGasto, subirFoto } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViaticosGastoDialog);
    dialogo = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const texto = (): string => plano(raiz().textContent);
  const hoyIso = (): string => dateToIso(hoyDate())!;
  const llenar = (concepto: string, valor: number, fecha?: string): void => {
    dialogo.form.controls.concepto.setValue(concepto);
    dialogo.form.controls.valor.setValue(valor);
    if (fecha) dialogo.ponerFecha(fecha);
    fixture.detectChanges();
  };

  it('las fichas llenan «¿En qué se gastó?» con el texto exacto, y el concepto es obligatorio', async () => {
    await armar();
    expect(dialogo.form.controls.concepto.hasError('required')).toBeTrue();
    const fichas = Array.from(raiz().querySelectorAll<HTMLButtonElement>('[aria-label^="En qué se gastó"] .ficha-rapida'));
    expect(fichas.map((f) => plano(f.textContent))).toEqual(CONCEPTOS_RAPIDOS);
    fichas[1].click();
    fixture.detectChanges();
    expect(dialogo.form.controls.concepto.value).toBe('Almuerzo');
    expect(fichas[1].getAttribute('aria-pressed')).toBe('true');
    dialogo.form.controls.concepto.setValue('   ');
    expect(dialogo.form.controls.concepto.valid).toBeFalse();
  });

  it('la fecha abre en hoy, no puede ser futura, y hay fichas con los días del viaje', async () => {
    await armar(resumenViaticos({ fecha_salida: dateToIso(new Date(hoyDate().getTime() - 3 * 86400000))! }));
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe(hoyIso());
    expect(dateToIso(dialogo.hoy)).toBe(hoyIso());
    const dias = Array.from(raiz().querySelectorAll('[aria-label="Fechas rápidas"] .ficha-rapida')).map((f) => plano(f.textContent));
    expect(dias[0]).toBe('Hoy');
    expect(dias[1]).toBe('Ayer');
    expect(dias.length).toBe(4);
  });

  it('con el viaje finalizado, un gasto nuevo abre con el día de regreso', async () => {
    const dia = (n: number): string => dateToIso(new Date(hoyDate().getTime() - n * 86400000))!;
    await armar(resumenViaticos({ estado: 'finalizado', fecha_salida: dia(5), fecha_regreso: dia(2) }));
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe(dia(2));
  });

  it('«Guardar» manda {fecha, concepto, valor} y cierra con 1', async () => {
    await armar();
    llenar('  Almuerzo ', 25000, '2026-07-11');
    await dialogo.guardar(false);
    expect(anotarGasto).toHaveBeenCalledWith('v-1', { fecha: '2026-07-11', concepto: 'Almuerzo', valor: 25000 });
    expect(subirFoto).not.toHaveBeenCalled();
    expect(alGuardar).toHaveBeenCalledTimes(1);
    expect(cerrar).toHaveBeenCalledWith(1);
  });

  it('«Guardar y anotar otro» deja el diálogo abierto, limpio, con la misma fecha, y dice cómo va', async () => {
    await armar();
    llenar('Almuerzo', 25000, '2026-07-11');
    await dialogo.guardar(true);
    fixture.detectChanges();
    expect(cerrar).not.toHaveBeenCalled();
    expect(dialogo.form.controls.concepto.value).toBe('');
    expect(dialogo.form.controls.valor.value).toBeNull();
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe('2026-07-11');
    expect(dialogo.form.dirty).toBeFalse();
    // $ 40.000 que le quedaban − $ 25.000 de este almuerzo.
    expect(texto()).toContain(
      `Anotado: Almuerzo ${p(25000)} (van 1). Según lo anotado, a Yojan le quedan ${p(15000)} por gastar o devolver.`,
    );
    expect(plano(raiz().querySelector('.acciones-gasto button')?.textContent)).toBe('Listo');

    llenar('Comida', 20000);
    await dialogo.guardar(true);
    fixture.detectChanges();
    expect(texto()).toContain(`(van 2). Yojan puso ${p(5000)} de su bolsillo.`);
    expect(alGuardar).toHaveBeenCalledTimes(2);

    // Escape sin nada nuevo escrito cierra diciendo cuántos quedaron anotados.
    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(cerrar).toHaveBeenCalledWith(2);
  });

  it('la vista previa dice cómo quedaría la cuenta, sin signos', async () => {
    await armar();
    llenar('Hotel', 30000);
    expect(texto()).toContain(`Con este gasto, a Yojan le quedarían ${p(10000)} por gastar o devolver.`);
    llenar('Hotel', 40000);
    expect(texto()).toContain('Con este gasto, quedaría cuadrado (no sobra ni falta plata).');
    llenar('Hotel', 90000);
    expect(texto()).toContain(`Con este gasto, Yojan habría puesto ${p(50000)} de su bolsillo.`);
    expect(texto()).not.toMatch(/[−-]\s*\$|\$\s*[−-]/);
  });

  it('la foto se sube DESPUÉS de guardar; si falla, el gasto queda anotado y se avisa', async () => {
    await armar();
    subirFoto.and.returnValue(throwError(() => new Error('muy grande')));
    llenar('Hotel', 120000);
    const archivo = new File(['x'], 'recibo.jpg', { type: 'image/jpeg' });
    dialogo.archivo.set(archivo);
    await dialogo.guardar(false);
    expect(anotarGasto).toHaveBeenCalled();
    expect(subirFoto).toHaveBeenCalledWith('v-1', 'g-nuevo', archivo);
    expect(String(avisar.calls.mostRecent().args[0])).toContain('El gasto quedó anotado, pero la foto no se pudo subir');
    expect(cerrar).toHaveBeenCalledWith(1);
  });

  it('corregir: abre lleno, usa PUT con el id del gasto y no ofrece «Guardar y anotar otro»', async () => {
    const g = gastoViatico({ id: 'g-2', fecha: '2026-07-11', concepto: 'Almuerzos', valor: '80000.00' });
    await armar(resumenViaticos(), g);
    expect(texto()).toContain('Corregir gasto de viáticos');
    expect(dialogo.form.controls.concepto.value).toBe('Almuerzos');
    expect(dialogo.form.controls.valor.value).toBe(80000);
    expect(texto()).not.toContain('Guardar y anotar otro');
    expect(texto()).toContain('¿No se pagó con los viáticos? Elimínelo aquí y anótelo como gasto normal del viaje.');
    // Con el mismo valor, la cuenta queda como está: le quedan $ 40.000.
    expect(texto()).toContain(`Con el gasto corregido, a Yojan le quedarían ${p(40000)} por gastar o devolver.`);
    dialogo.form.controls.valor.setValue(70000);
    await dialogo.guardar(false);
    expect(corregirGasto).toHaveBeenCalledWith('v-1', 'g-2', { fecha: '2026-07-11', concepto: 'Almuerzos', valor: 70000 });
    expect(anotarGasto).not.toHaveBeenCalled();
    expect(cerrar).toHaveBeenCalledWith(1);
  });

  it('si el servidor rechaza, no cierra ni cuenta el gasto', async () => {
    await armar();
    anotarGasto.and.returnValue(throwError(() => new Error('no')));
    llenar('Hotel', 120000);
    await dialogo.guardar(true);
    expect(cerrar).not.toHaveBeenCalled();
    expect(dialogo.anotados()).toBe(0);
    expect(alGuardar).not.toHaveBeenCalled();
    expect(avisar).toHaveBeenCalled();
  });
});
