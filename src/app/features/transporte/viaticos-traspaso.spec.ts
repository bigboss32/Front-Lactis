import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { ViajeParaTraspaso, ViaticosDelViaje } from '../../core/models';
import { pesosExactos } from '../../shared/pipes';
import { CajaTurboService } from './caja.service';
import {
  accionesViaticos,
  cuadresViaticos,
  etiquetaMovimiento,
  fraseViaticos,
  mensajeEliminarMovimiento,
  resultadoViaticos,
} from './viaticos-calculos';
import { movimientoViatico, resumenVacio, resumenViaticos } from './viaticos-calculos.spec';
import { ModoMovimientoViatico, ViaticosMovimientoDialog } from './viaticos-movimiento.dialog';
import { ViaticosService } from './viaticos.service';
import { ViaticosViajePage } from './viaticos-viaje.page';

/**
 * Lo que sobra de los viáticos pasa al siguiente viaje: desde el viaje viejo («Pasar al viaje Nº
 * 13») o desde el nuevo («Traer a este viaje»). Solo se ofrece si el servidor dice a dónde, y
 * ningún texto dice que esa plata se devolvió ni que salió de la caja.
 */
const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
const p = (v: number): string => plano(pesosExactos(v));
const TODO = (): boolean => true;

const OTRO: ViajeParaTraspaso = {
  viaje_id: 'v-2', numero: 13, origen: 'Bogotá', destino: 'Neiva', fecha_salida: '2026-07-15',
  por_devolver: '0.00', fecha_sugerida: '2026-07-15',
};
const sobra = (): ViaticosDelViaje => resumenViaticos({ siguiente: OTRO, anterior: null });
const nuevo = (): ViaticosDelViaje =>
  resumenVacio({ viaje_id: 'v-2', numero: 13, siguiente: null, anterior: { ...OTRO, viaje_id: 'v-1', numero: 12, por_devolver: '40000.00' } });
const pasado = (): ViaticosDelViaje =>
  resumenViaticos({
    devuelto: '40000.00', pasado: '40000.00', saldo: '0.00', por_devolver: '0.00', siguiente: OTRO, anterior: null,
    movimientos: [
      movimientoViatico(),
      movimientoViatico({
        id: 'm-2', tipo: 'devolucion', fecha: '2026-07-15', valor: '40000.00', concepto: null,
        traspaso_id: 't-1', traspaso_viaje_id: 'v-2', traspaso_viaje_numero: 13,
      }),
    ],
  });

describe('Viáticos que pasan a otro viaje: cuentas y textos', () => {
  it('«Pasar» solo si le queda plata y el siguiente viaje ya existe; «Traer» solo si quedó del anterior', () => {
    expect(accionesViaticos(sobra(), TODO).pasar).toBeTrue();
    expect(accionesViaticos({ ...sobra(), siguiente: null }, TODO).pasar).toBeFalse();
    expect(accionesViaticos(pasado(), TODO).pasar).toBeFalse();
    expect(accionesViaticos({ ...sobra(), estado: 'anulado' }, TODO).pasar).toBeFalse();
    expect(accionesViaticos(sobra(), (a) => a !== 'crear').pasar).toBeFalse();
    expect(accionesViaticos(nuevo(), TODO).traer).toBeTrue();
    expect(accionesViaticos(sobra(), TODO).traer).toBeFalse();
    // Un servidor de antes no manda ninguno de los dos
    expect(accionesViaticos(resumenViaticos(), TODO).pasar).toBeFalse();
    expect(resultadoViaticos(resumenViaticos()).textos.length).toBe(1);
  });

  it('si el siguiente viaje no existe, dice que se podrá pasar cuando lo cree', () => {
    expect(resultadoViaticos({ ...sobra(), siguiente: null }).textos[1]).toContain('cuando cree ese viaje');
    expect(resultadoViaticos(sobra()).textos[1]).toContain('viaje Nº 13');
  });

  it('lo que pasó a otro viaje no se dice «devolvió», y las cuentas siguen cuadrando', () => {
    const r = pasado();
    expect(plano(fraseViaticos(r))).toBe(
      `Se le entregaron ${p(300000)}, gastó ${p(260000)} y pasó ${p(40000)} a otro viaje.`,
    );
    expect(resultadoViaticos(r).textos[0]).toContain('es lo que gastó más lo que pasó a otro viaje.');
    const c = cuadresViaticos(r);
    expect([c.entregas, c.devoluciones, c.gastos, c.saldo]).toEqual([true, true, true, true]);
    const traia = resumenViaticos({ recibido: '100000.00' });
    expect(plano(fraseViaticos(traia))).toBe(
      `Traía ${p(100000)} de otro viaje, se le entregaron ${p(200000)} más y gastó ${p(260000)}.`,
    );
  });

  it('la lista y la confirmación nombran el otro viaje, y dicen que la caja no cambia', () => {
    const m = pasado().movimientos[1];
    expect(etiquetaMovimiento(m)).toBe('Pasó al viaje Nº 13');
    expect(etiquetaMovimiento({ ...m, tipo: 'entrega', traspaso_viaje_numero: 12 })).toBe('Venía del viaje Nº 12');
    const texto = plano(mensajeEliminarMovimiento(pasado(), m));
    expect(texto).toContain(`¿Deshacer el paso de ${p(40000)} al viaje Nº 13?`);
    expect(texto).toContain('La caja no cambia.');
    expect(texto).toContain(`le quedarían ${p(40000)}`);
  });
});

describe('Viáticos que pasan a otro viaje: diálogo', () => {
  let traspasar: jasmine.Spy;
  let estado: jasmine.Spy;
  let fixture: ComponentFixture<ViaticosMovimientoDialog>;

  const abrir = async (modo: ModoMovimientoViatico, resumen: ViaticosDelViaje): Promise<void> => {
    traspasar = jasmine.createSpy('traspasar').and.returnValue(of(movimientoViatico()));
    estado = jasmine.createSpy('estado').and.returnValue(of({ caja: '0' }));
    await TestBed.configureTestingModule({
      imports: [ViaticosMovimientoDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: ViaticosService, useValue: { traspasar } },
        { provide: CajaTurboService, useValue: { estado } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: MatDialogRef, useValue: { close: jasmine.createSpy('close'), backdropClick: () => NEVER, keydownEvents: () => NEVER, disableClose: false } },
        { provide: MAT_DIALOG_DATA, useValue: { modo, resumen } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViaticosMovimientoDialog);
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const texto = (): string => plano((fixture.nativeElement as HTMLElement).textContent);

  it('«Pasar»: abre con todo lo que sobra y la fecha que el servidor acepta, y lo manda al otro viaje', async () => {
    await abrir('pasar', sobra());
    expect(texto()).toContain('Pasar lo que sobró al viaje Nº 13');
    expect(texto()).toContain('La caja de la turbo no cambia.');
    expect(estado).not.toHaveBeenCalled();
    await fixture.componentInstance.guardar();
    expect(traspasar).toHaveBeenCalledOnceWith('v-1', {
      destino_viaje_id: 'v-2', fecha: '2026-07-15', valor: 40000, concepto: null,
    });
  });

  it('«Traer»: sale del viaje anterior y llega a este, sin pasar de lo que quedó', async () => {
    await abrir('traer', nuevo());
    expect(texto()).toContain('Traer lo que sobró del viaje Nº 12');
    await fixture.componentInstance.guardar();
    expect(traspasar).toHaveBeenCalledOnceWith('v-1', jasmine.objectContaining({ destino_viaje_id: 'v-2', valor: 40000 }));
    fixture.componentInstance.form.controls.valor.setValue(40001);
    expect(fixture.componentInstance.form.controls.valor.hasError('max')).toBeTrue();
  });
});

describe('Viáticos que pasan a otro viaje: pantalla', () => {
  let abrir: jasmine.Spy;
  let fixture: ComponentFixture<ViaticosViajePage>;

  const armar = async (resumen: ViaticosDelViaje): Promise<HTMLElement> => {
    abrir = jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) });
    await TestBed.configureTestingModule({
      imports: [ViaticosViajePage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: ViaticosService, useValue: { obtener: () => of(resumen) } },
        { provide: MatDialog, useValue: { open: abrir } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: AuthService, useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViaticosViajePage);
    fixture.componentRef.setInput('id', resumen.viaje_id);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    return fixture.nativeElement as HTMLElement;
  };
  const boton = (raiz: HTMLElement, parte: string): HTMLButtonElement | undefined =>
    Array.from(raiz.querySelectorAll('button')).find((b) => plano(b.textContent).includes(parte));

  it('el viaje viejo ofrece devolver o pasar', async () => {
    const raiz = await armar(sobra());
    expect(boton(raiz, 'Registrar devolución')).toBeDefined();
    boton(raiz, 'Pasar al viaje Nº 13')!.click();
    expect(abrir.calls.mostRecent().args[1].data.modo).toBe('pasar');
  });

  it('el viaje nuevo, sin nada anotado, ofrece traer lo que quedó del anterior', async () => {
    const raiz = await armar(nuevo());
    expect(plano(raiz.querySelector('.aviso-traer')?.textContent)).toContain(p(40000));
    boton(raiz, 'Traer a este viaje')!.click();
    expect(abrir.calls.mostRecent().args[1].data.modo).toBe('traer');
  });

  it('después de pasarla: tarjeta «Pasó a otro viaje», sin «Devolvió», con enlace al otro viaje', async () => {
    const raiz = await armar(pasado());
    const titulos = Array.from(raiz.querySelectorAll('.cifras-viaticos .titulo')).map((t) => plano(t.textContent));
    expect(titulos).toEqual(['Se le entregó', 'Gastó', 'Pasó a otro viaje']);
    expect(raiz.querySelector('.c-tipo a')?.getAttribute('href')).toBe('/transporte/viajes/v-2/viaticos');
    expect(plano(raiz.textContent)).toContain('Pasado a otro viaje');
    expect(plano(raiz.textContent)).not.toContain('No cuadra');
  });
});
