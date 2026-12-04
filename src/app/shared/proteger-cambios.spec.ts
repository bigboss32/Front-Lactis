import { FormControl, FormGroup } from '@angular/forms';
import { MatDialogRef } from '@angular/material/dialog';
import { Subject } from 'rxjs';

import { protegerCambios } from './proteger-cambios';

/**
 * La protección del cierre accidental de un diálogo (clic afuera o Escape):
 * - con cambios sin guardar, pregunta antes de descartarlos;
 * - mientras guarda, no cierra (cerrar no detiene el envío y la pantalla no se enteraría);
 * - ya guardado (diálogos de dos fases), cierra con el resultado y sin preguntar nada.
 */
describe('protegerCambios', () => {
  let fondo: Subject<MouseEvent>;
  let teclas: Subject<KeyboardEvent>;
  let ref: { disableClose: boolean; close: jasmine.Spy; backdropClick: () => Subject<MouseEvent>; keydownEvents: () => Subject<KeyboardEvent> };
  let form: FormGroup;

  beforeEach(() => {
    fondo = new Subject<MouseEvent>();
    teclas = new Subject<KeyboardEvent>();
    ref = {
      disableClose: false,
      close: jasmine.createSpy('close'),
      backdropClick: () => fondo,
      keydownEvents: () => teclas,
    };
    form = new FormGroup({ valor: new FormControl('') });
  });

  const proteger = (opciones?: Parameters<typeof protegerCambios>[2]): void =>
    protegerCambios(ref as unknown as MatDialogRef<unknown>, () => form, opciones);
  const escape = (): void => teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));

  it('toma el cierre a su cargo y, sin cambios, cierra sin preguntar', () => {
    const pregunta = spyOn(window, 'confirm');
    proteger();
    expect(ref.disableClose).toBeTrue();
    fondo.next(new MouseEvent('click'));
    expect(pregunta).not.toHaveBeenCalled();
    expect(ref.close).toHaveBeenCalledOnceWith();
  });

  it('con cambios pregunta y solo cierra si se aceptan descartar', () => {
    const pregunta = spyOn(window, 'confirm').and.returnValues(false, true);
    proteger();
    form.markAsDirty();
    escape();
    expect(ref.close).not.toHaveBeenCalled();
    escape();
    expect(pregunta).toHaveBeenCalledTimes(2);
    expect(ref.close).toHaveBeenCalledOnceWith();
  });

  it('mientras está ocupado (guardando) ni Escape ni el clic afuera cierran', () => {
    const pregunta = spyOn(window, 'confirm');
    let guardando = true;
    proteger({ ocupado: () => guardando });
    form.markAsDirty();
    escape();
    fondo.next(new MouseEvent('click'));
    expect(pregunta).not.toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();

    guardando = false;
    pregunta.and.returnValue(true);
    escape();
    expect(ref.close).toHaveBeenCalledOnceWith();
  });

  it('ya guardado cierra con el resultado sin hablar de «cambios sin guardar»', () => {
    const pregunta = spyOn(window, 'confirm');
    let guardado: unknown = undefined;
    proteger({ resultadoGuardado: () => guardado });
    form.markAsDirty();
    guardado = { id: 'g-1' };
    escape();
    expect(pregunta).not.toHaveBeenCalled();
    expect(ref.close).toHaveBeenCalledOnceWith({ id: 'g-1' });
  });

  it('otra tecla no cierra', () => {
    proteger();
    teclas.next(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(ref.close).not.toHaveBeenCalled();
  });
});
