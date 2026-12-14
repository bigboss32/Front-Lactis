import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, of, throwError } from 'rxjs';

import { EstadoCajaTurbo } from '../../core/models';
import { dateToIso, hoyDate } from '../../shared/date-utils';
import { AdelantoConductorData, AdelantoConductorDialog } from './adelanto-conductor.dialog';
import {
  mensajePagoMenorQueAdelantado,
  motivoViajeConAdelantos,
  pagoDelConductor,
  textoPagoEnPartes,
} from './adelantos-conductor';
import { CajaTurboService } from './caja.service';
import { ViajesService } from './viajes.service';

/**
 * «Adelantos al conductor»: una parte del pago del conductor de un viaje que se le da antes. Lo que
 * se cuida: las partes suman el pago, la pantalla hace las mismas preguntas que el servidor (con
 * sus textos) y el diálogo no deja pasar de lo que falta ni una fecha futura.
 */

const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

describe('adelantos-conductor (cálculos)', () => {
  it('parte el pago en lo adelantado y el resto, y con un servidor viejo todo es resto', () => {
    expect(
      pagoDelConductor({ pago_conductor: '300000.00', adelantado_conductor: '150000.00', pago_conductor_restante: '150000.00' }),
    ).toEqual({ pagoCts: 30_000_000, adelantadoCts: 15_000_000, restanteCts: 15_000_000 });
    expect(pagoDelConductor({ pago_conductor: '300000.00' })).toEqual({
      pagoCts: 30_000_000,
      adelantadoCts: 0,
      restanteCts: 30_000_000,
    });
  });

  it('no deja anular ni eliminar con adelantos, con el texto del servidor', () => {
    const v = { conductor_nombre: ' Yojan ', adelantado_conductor: '150000.00' };
    expect(plano(motivoViajeConAdelantos(v, 'anular'))).toBe(
      plano(
        'No se puede anular: a Yojan se le adelantaron $ 150.000 de su pago en este viaje, y es plata que ' +
          'salió de la caja. Si el viaje se hizo, finalícelo en vez de anularlo. Si el adelanto no va, ' +
          'elimínelo primero (en «Pago al conductor» del viaje).',
      ),
    );
    expect(motivoViajeConAdelantos(v, 'eliminar')).toContain('No se puede eliminar: a Yojan');
    expect(motivoViajeConAdelantos(v, 'eliminar')).not.toContain('finalícelo');
    expect(motivoViajeConAdelantos({ conductor_nombre: 'Yojan', adelantado_conductor: '0.00' }, 'anular')).toBeNull();
    expect(motivoViajeConAdelantos({ conductor_nombre: null }, 'anular')).toBeNull();
  });

  it('dice el pago en partes solo si hay adelantos', () => {
    const p = { pagoCts: 30_000_000, adelantadoCts: 10_000_000, restanteCts: 20_000_000 };
    expect(plano(textoPagoEnPartes(p, '2026-07-10', '2026-12-14'))).toBe(
      plano('Adelantado $ 100.000 · el resto, $ 200.000, se cuenta pagado el día de salida.'),
    );
    expect(textoPagoEnPartes(p, '2026-12-20', '2026-12-14')).toContain('se cuenta el día de salida');
    expect(plano(textoPagoEnPartes({ ...p, adelantadoCts: 30_000_000, restanteCts: 0 }, '2026-07-10', '2026-12-14'))).toBe(
      plano('Ya se le adelantó todo el pago ($ 300.000).'),
    );
    expect(textoPagoEnPartes({ ...p, adelantadoCts: 0, restanteCts: 30_000_000 }, '2026-07-10', '2026-12-14')).toBeNull();
    expect(mensajePagoMenorQueAdelantado(null, 15_000_000)).toContain('A el conductor ya se le adelantaron');
  });
});

describe('AdelantoConductorDialog', () => {
  let fixture: ComponentFixture<AdelantoConductorDialog>;
  let dialogo: AdelantoConductorDialog;
  let cerrar: jasmine.Spy;
  let avisar: jasmine.Spy;
  let adelantar: jasmine.Spy;

  const estadoCaja = (caja: string): EstadoCajaTurbo => ({
    hasta: null,
    vehiculo_id: 'veh-1',
    caja,
    deudas: [],
    total_deuda: '0',
    por_cobrar: '0',
    posicion_neta: '0',
  });

  const viaje = (extra: Partial<AdelantoConductorData['viaje']> = {}): AdelantoConductorData['viaje'] => ({
    id: 'via-1',
    vehiculo_id: 'veh-1',
    conductor_nombre: 'Yojan',
    pago_conductor: '300000.00',
    adelantado_conductor: '100000.00',
    pago_conductor_restante: '200000.00',
    ...extra,
  });

  const armar = async (v = viaje(), caja = '1000000.00'): Promise<void> => {
    cerrar = jasmine.createSpy('close');
    avisar = jasmine.createSpy('snack');
    adelantar = jasmine.createSpy('adelantar').and.returnValue(of({ id: 'ad-1' }));
    await TestBed.configureTestingModule({
      imports: [AdelantoConductorDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: { viaje: v } },
        {
          provide: MatDialogRef,
          useValue: { disableClose: false, backdropClick: () => EMPTY, keydownEvents: () => EMPTY, close: cerrar },
        },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: ViajesService, useValue: { adelantarAlConductor: adelantar } },
        { provide: CajaTurboService, useValue: { estado: () => of(estadoCaja(caja)) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdelantoConductorDialog);
    dialogo = fixture.componentInstance;
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  const texto = (): string => plano((fixture.nativeElement as HTMLElement).textContent);

  it('abre con hoy, sin valor, y dice el pago, lo adelantado y lo que falta', async () => {
    await armar();
    expect(dateToIso(dialogo.form.controls.fecha.value)).toBe(dateToIso(hoyDate())!);
    expect(dialogo.form.controls.valor.value).toBeNull();
    expect(texto()).toContain('Adelanto a Yojan');
    expect(texto()).toContain(plano('El pago de Yojan en este viaje es $ 300.000. Ya se le adelantaron $ 100.000: falta $ 200.000.'));
    expect(texto()).toContain('La utilidad del viaje no cambia.');
    expect(texto()).toContain(plano('hoy hay $ 1.000.000 en la caja'));
  });

  it('no deja pasar de lo que falta del pago (la misma pregunta del servidor)', async () => {
    await armar();
    dialogo.form.controls.valor.setValue(200_000.01);
    expect(dialogo.form.controls.valor.hasError('max')).toBeTrue();
    dialogo.form.controls.valor.setValue(200_000);
    expect(dialogo.form.valid).toBeTrue();
    fixture.detectChanges();
    expect(texto()).toContain(plano('Después: se le habrá adelantado todo el pago ($ 300.000).'));
    dialogo.form.controls.valor.setValue(50_000);
    fixture.detectChanges();
    expect(texto()).toContain(plano('Después: adelantado $ 150.000 · falta $ 150.000.'));
  });

  it('avisa si la caja no alcanza', async () => {
    await armar(viaje(), '30000.00');
    dialogo.form.controls.valor.setValue(50_000);
    fixture.detectChanges();
    expect(texto()).toContain(plano('a la caja de la turbo le faltarían $ 20.000'));
  });

  it('guarda con la fecha en ISO y la nota limpia, y cierra con lo guardado', async () => {
    await armar();
    dialogo.form.controls.valor.setValue(50_000);
    dialogo.form.controls.concepto.setValue('  por Nequi ');
    await dialogo.guardar();
    expect(adelantar).toHaveBeenCalledWith('via-1', {
      fecha: dateToIso(hoyDate())!,
      valor: 50_000,
      concepto: 'por Nequi',
    });
    expect(cerrar).toHaveBeenCalledWith({ id: 'ad-1' });
  });

  it('si el servidor rechaza, muestra su mensaje tal cual y no cierra', async () => {
    await armar();
    const mensaje = 'No se puede adelantar $50.000: el pago del conductor en este viaje es $40.000.';
    adelantar.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 422, error: { error: { detail: mensaje } } })),
    );
    dialogo.form.controls.valor.setValue(50_000);
    await dialogo.guardar();
    expect(avisar.calls.mostRecent().args[0]).toBe(mensaje);
    expect(cerrar).not.toHaveBeenCalled();
    expect(dialogo.guardando()).toBeFalse();
  });
});
