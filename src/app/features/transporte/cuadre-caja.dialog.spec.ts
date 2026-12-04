import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, NEVER, Observable, Subject, of, throwError } from 'rxjs';

import {
  CuadreCaja,
  CuadreCajaPayload,
  EstadoCajaTurbo,
  MovimientoTurbo,
  Page,
  Vehiculo,
} from '../../core/models';
import { comoFecha, dateToIso, hoyDate } from '../../shared/date-utils';
import { pesosExactos } from '../../shared/pipes';
import { CajaTurboService } from './caja.service';
import { CuadreCajaData, CuadreCajaDialog } from './cuadre-caja.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * «Cuadrar con el banco»: que la pantalla haga la misma cuenta que el servidor (en centavos), que
 * la diga en palabras sin afirmar nada falso, que mande `caja_vista` igual a lo que mostró, y que
 * no deje guardar lo que el servidor va a rechazar (mientras consulta, si la consulta falla, si ya
 * cuadra, con fecha futura o sin vehículo).
 */

const VEHICULO: Vehiculo = {
  id: 'veh-1',
  empresa_id: 'emp-1',
  estado: 'activo',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  placa: 'ABC123',
  nombre: 'La turbo',
  marca: null,
  linea: null,
  anio: null,
  capacidad_kg: null,
  tarifa_kilo: '0',
  odometro_actual: '0',
  observaciones: null,
};
const OTRO: Vehiculo = { ...VEHICULO, id: 'veh-2', placa: 'XYZ987', nombre: null };

const HOY = dateToIso(hoyDate());

function estadoCon(caja: string | number, hasta: string | null = HOY): EstadoCajaTurbo {
  return {
    hasta,
    vehiculo_id: 'veh-1',
    caja,
    deudas: [],
    total_deuda: '0',
    por_cobrar: '0',
    posicion_neta: caja,
  };
}

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 100, pages: 1 };
}

const AJUSTE: MovimientoTurbo = {
  id: 'mov-9',
  empresa_id: 'emp-1',
  estado: 'activo',
  created_at: '2026-12-03T00:00:00Z',
  updated_at: '2026-12-03T00:00:00Z',
  vehiculo_id: 'veh-1',
  vehiculo_placa: 'ABC123',
  vehiculo_nombre: 'La turbo',
  fecha: HOY,
  tipo: 'ajuste_sale',
  contraparte: 'ninguna',
  contraparte_nombre: null,
  valor: '50000.00',
  metodo: 'ajuste',
  concepto: null,
};

const RESULTADO: CuadreCaja = {
  movimiento: AJUSTE,
  caja_antes: '500000.00',
  saldo_real: '450000.00',
  diferencia: '-50000.00',
  caja_despues: '450000.00',
};

class CajaFalsa {
  /** Lo que responde `estado()`; cada prueba lo cambia antes de abrir el diálogo. */
  respuestaEstado: Observable<EstadoCajaTurbo> = of(estadoCon('500000.00'));
  estado = jasmine
    .createSpy('estado')
    .and.callFake((): Observable<EstadoCajaTurbo> => this.respuestaEstado);
  respuestaCuadre: Observable<CuadreCaja> = of(RESULTADO);
  cuadrar = jasmine
    .createSpy('cuadrar')
    .and.callFake((): Observable<CuadreCaja> => this.respuestaCuadre);
  /** Los cuadres de días posteriores (el listado viene del más nuevo al más viejo). */
  respuestaPosteriores: Observable<Page<MovimientoTurbo>> = of(pagina<MovimientoTurbo>([]));
  movimientos = jasmine
    .createSpy('movimientos')
    .and.callFake((): Observable<Page<MovimientoTurbo>> => this.respuestaPosteriores);
}

class VehiculosFalsos {
  items: Vehiculo[] = [VEHICULO];
  list = (): Observable<Page<Vehiculo>> => of(pagina(this.items));
}

describe('CuadreCajaDialog', () => {
  let fixture: ComponentFixture<CuadreCajaDialog>;
  let dialogo: CuadreCajaDialog;
  let caja: CajaFalsa;
  let vehiculos: VehiculosFalsos;
  let cerrar: jasmine.Spy;
  let avisar: jasmine.Spy;
  /** Las teclas que llegan al diálogo (para probar Escape). */
  let teclas: Subject<KeyboardEvent>;

  const abrir = async (
    data: CuadreCajaData | null,
    preparar?: (caja: CajaFalsa, vehiculos: VehiculosFalsos) => void,
  ): Promise<void> => {
    caja = new CajaFalsa();
    vehiculos = new VehiculosFalsos();
    preparar?.(caja, vehiculos);
    cerrar = jasmine.createSpy('close');
    avisar = jasmine.createSpy('open');
    teclas = new Subject<KeyboardEvent>();
    await TestBed.configureTestingModule({
      imports: [CuadreCajaDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => teclas,
            close: cerrar,
          },
        },
        { provide: MatSnackBar, useValue: { open: avisar } },
        { provide: CajaTurboService, useValue: caja },
        { provide: VehiculosService, useValue: vehiculos },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CuadreCajaDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  /** Varias vueltas: lo que dice Lactis llega por una promesa y el effect corre en la primera. */
  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  /** Los pesos llevan un espacio duro entre «$» y la cifra; aquí se leen como un espacio común. */
  const leer = (t: string): string => t.replace(/\u00a0/g, ' ');

  const texto = (): string =>
    leer(fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');

  const botonGuardar = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

  const botonPorTexto = (parte: string): HTMLButtonElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => (b.textContent ?? '').includes(parte),
    );

  const campoBanco = (): HTMLInputElement =>
    fixture.nativeElement.querySelector('input[formcontrolname="saldo_real"]') as HTMLInputElement;

  /** El campo «Vehículo» (null si no se muestra). */
  const campoVehiculo = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('mat-select[formcontrolname="vehiculo_id"]');

  const ponerSaldo = async (valor: number | null): Promise<void> => {
    dialogo.form.controls.saldo_real.setValue(valor);
    await estabilizar();
  };

  const ponerFecha = async (fecha: Date): Promise<void> => {
    dialogo.form.controls.fecha.setValue(fecha);
    await estabilizar();
  };

  const enviado = (): CuadreCajaPayload => caja.cuadrar.calls.mostRecent().args[0] as CuadreCajaPayload;

  const manana = (): Date => {
    const hoy = hoyDate();
    return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  };

  describe('lo que dice Lactis', () => {
    it('con el vehículo del filtro pregunta la caja de ese vehículo al cierre de hoy y la muestra', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(caja.estado).toHaveBeenCalledWith(HOY, 'veh-1');
      expect(texto()).toContain(`Lactis dice que debería haber $ 500.000 al ${comoFecha(HOY)}.`);
      // Sin la cifra del banco todavía no hay nada que guardar.
      expect(dialogo.cuadre()).toBeNull();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('sin vehículo en el filtro y con un solo vehículo, lo elige solo', async () => {
      await abrir(null);
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');
      expect(caja.estado).toHaveBeenCalledWith(HOY, 'veh-1');
    });

    it('sin vehículo no pregunta nada, lo pide y no deja guardar', async () => {
      await abrir({}, (_, v) => (v.items = [VEHICULO, OTRO]));
      expect(dialogo.form.controls.vehiculo_id.value).toBeNull();
      expect(caja.estado).not.toHaveBeenCalled();
      expect(campoVehiculo()).withContext('con dos vehículos hay que poder elegir').not.toBeNull();
      expect(texto()).toContain('Elija el vehículo para ver cuánto dice Lactis.');
      await ponerSaldo(450000);
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('al cambiar el vehículo vuelve a preguntar, para ese vehículo', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (_, v) => (v.items = [VEHICULO, OTRO]));
      dialogo.form.controls.vehiculo_id.setValue('veh-2');
      await estabilizar();
      expect(caja.estado.calls.mostRecent().args).toEqual([HOY, 'veh-2']);
    });

    it('al cambiar la fecha vuelve a preguntar con esa fecha', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerFecha(new Date(2026, 10, 30));
      expect(caja.estado.calls.mostRecent().args).toEqual(['2026-11-30', 'veh-1']);
      expect(texto()).toContain('al 30/11/2026');
    });

    it('una respuesta vieja no pisa la de la última pregunta', async () => {
      const vieja = new Subject<EstadoCajaTurbo>();
      const nueva = new Subject<EstadoCajaTurbo>();
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = vieja));
      caja.respuestaEstado = nueva;
      await ponerFecha(new Date(2026, 10, 30));

      nueva.next(estadoCon('300000', '2026-11-30'));
      nueva.complete();
      await estabilizar();
      vieja.next(estadoCon('999999'));
      vieja.complete();
      await estabilizar();

      expect(texto()).toContain('Lactis dice que debería haber $ 300.000 al 30/11/2026.');
      expect(texto()).not.toContain('999.999');
    });

    it('con la caja en rojo la muestra con su signo y explica qué quiere decir', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('-100000.00'))));
      expect(texto()).toMatch(/Lactis dice que debería haber -\s?\$\s?100\.000/);
      expect(texto()).toContain('Está en rojo');
      // El rojo es solo para la cifra mala.
      expect(fixture.nativeElement.querySelector('.recuadro strong').classList).toContain('negativa');
      await ponerSaldo(0);
      expect(texto()).toContain(
        'En el banco hay $ 100.000 más de lo que dice Lactis: se sumarán $ 100.000 a la caja para que quede igual al banco.',
      );
      expect(dialogo.puedeGuardar()).toBeTrue();
    });
  });

  describe('la diferencia, en palabras', () => {
    it('falta plata en el banco: el cuadre la saca de la caja, y la caja queda en lo del banco', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(fixture.nativeElement.querySelector('.recuadro strong').classList).not.toContain('negativa');
      await ponerSaldo(450000);
      const t = texto();
      // La cifra del banco se lee en su campo, justo debajo de lo que dice Lactis: no se repite.
      expect(campoBanco().value).toBe('450.000');
      expect(t).not.toContain('En el banco hay $ 450.000');
      expect(t).toContain(
        'En el banco hay $ 50.000 menos de lo que dice Lactis: se sacarán $ 50.000 de la caja para que quede igual al banco.',
      );
      expect(t).toContain(
        `La caja quedará en $ 450.000 al ${comoFecha(HOY)}. No cambia la utilidad de los viajes ni las deudas.`,
      );
      expect(botonGuardar().disabled).toBeFalse();
      expect(botonGuardar().textContent?.trim()).toBe('Guardar cuadre');
    });

    it('sobra plata en el banco: el cuadre la mete a la caja', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(520000.5);
      const t = texto();
      expect(t).toContain(
        'En el banco hay $ 20.000,50 más de lo que dice Lactis: se sumarán $ 20.000,50 a la caja para que quede igual al banco.',
      );
      expect(t).toContain(`La caja quedará en $ 520.000,50 al ${comoFecha(HOY)}.`);
      expect(botonGuardar().disabled).toBeFalse();
    });

    it('si ya cuadra lo dice y no deja guardar (el servidor lo rechazaría)', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(500000);
      expect(texto()).toContain('Ya cuadra: no hay nada que anotar.');
      // No se anota nada: «la caja quedará en…» sobraría.
      expect(texto()).not.toContain('La caja quedará en');
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
      await dialogo.guardar();
      expect(caja.cuadrar).not.toHaveBeenCalled();
    });

    it('la cuenta es al centavo: Lactis 1.000.000,10 y banco 999.999,95 → faltan 0,15', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('1000000.10'))));
      await ponerSaldo(999999.95);
      expect(texto()).toContain(
        'En el banco hay $ 0,15 menos de lo que dice Lactis: se sacarán $ 0,15 de la caja para que quede igual al banco.',
      );
      await dialogo.guardar();
      expect(enviado().saldo_real).toBe(999999.95);
      expect(enviado().caja_vista).toBe(1000000.1);
    });

    it('un banco en cero es una cifra válida (no es «vacío»)', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(0);
      expect(texto()).toContain('En el banco hay $ 500.000 menos de lo que dice Lactis');
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('una cifra demasiado grande lo dice y no deja guardar', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(1_000_000_000_000);
      expect(texto()).toContain('Esa cifra es demasiado grande');
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('una diferencia que no cabe en un cuadre lo dice (como el servidor) y no promete anotarla', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('-1.00'))));
      await ponerSaldo(999_999_999_999.5);
      expect(texto()).toContain('es demasiado grande para anotarla en un solo cuadre');
      expect(texto()).not.toContain('de lo que dice Lactis: se');
      expect(texto()).not.toContain('La caja quedará en');
      expect(dialogo.puedeGuardar()).toBeFalse();
    });
  });

  describe('guardar', () => {
    it('manda la fecha, el vehículo, lo del banco y caja_vista = la cifra que se mostró; cierra con lo que respondió', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('1234567.89'))));
      await ponerSaldo(1200000);
      const mostrado = `Lactis dice que debería haber ${leer(pesosExactos(1234567.89))}`;
      expect(texto()).toContain(mostrado);

      botonGuardar().click();
      await estabilizar();

      expect(caja.cuadrar).toHaveBeenCalledTimes(1);
      expect(enviado()).toEqual({
        vehiculo_id: 'veh-1',
        fecha: HOY,
        saldo_real: 1200000,
        caja_vista: 1234567.89,
        concepto: null,
      });
      // Lo que se mandó es exactamente lo que se leyó en pantalla.
      expect(texto()).toContain(`Lactis dice que debería haber ${leer(pesosExactos(enviado().caja_vista))}`);
      expect(cerrar).toHaveBeenCalledOnceWith(RESULTADO);
    });

    it('la nota se manda sin espacios de sobra', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(450000);
      dialogo.form.controls.concepto.setValue('  Extracto de Bancolombia  ');
      await estabilizar();
      await dialogo.guardar();
      expect(enviado().concepto).toBe('Extracto de Bancolombia');
    });

    it('con fecha de antes, se cuadra a esa fecha', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('300000', '2026-11-30'))));
      await ponerFecha(new Date(2026, 10, 30));
      await ponerSaldo(250000);
      expect(texto()).toContain('La caja quedará en $ 250.000 al 30/11/2026.');
      await dialogo.guardar();
      expect(enviado().fecha).toBe('2026-11-30');
      expect(enviado().caja_vista).toBe(300000);
    });

    it('si el servidor lo rechaza muestra su mensaje, no cierra y vuelve a preguntar lo que dice Lactis', async () => {
      const mensaje =
        'La caja cambió mientras cuadraba: ahora Lactis dice $ 480.000 al 03/12/2026. ' +
        'Revise la diferencia y vuelva a guardar';
      await abrir({ vehiculoId: 'veh-1' }, (c) => {
        c.respuestaCuadre = throwError(
          () => new HttpErrorResponse({ status: 400, error: { error: { detail: mensaje } } }),
        );
      });
      await ponerSaldo(450000);
      const preguntas = caja.estado.calls.count();
      caja.respuestaEstado = of(estadoCon('480000.00'));

      await dialogo.guardar();
      await estabilizar();

      expect(avisar.calls.mostRecent().args[0]).toBe(mensaje);
      expect(cerrar).not.toHaveBeenCalled();
      expect(caja.estado.calls.count()).toBe(preguntas + 1);
      // La cuenta ya es la de ahora.
      expect(texto()).toContain('Lactis dice que debería haber $ 480.000');
      expect(texto()).toContain('En el banco hay $ 30.000 menos de lo que dice Lactis');
      expect(dialogo.guardando()).toBeFalse();
    });
  });

  describe('no deja guardar lo que el servidor va a rechazar', () => {
    it('mientras pregunta lo que dice Lactis', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = NEVER));
      await ponerSaldo(450000);
      expect(texto()).toContain('Consultando cuánto dice Lactis…');
      expect(texto()).not.toContain('Lactis dice que debería haber');
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('si la pregunta falla: lo dice con el texto del servidor, y «Reintentar» vuelve a preguntar', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = throwError(
          () => new HttpErrorResponse({ status: 500, error: { error: { detail: 'La base está ocupada.' } } }),
        );
      });
      await ponerSaldo(450000);
      expect(texto()).toContain('La base está ocupada.');
      // No se inventa una cifra: sin respuesta no hay «Lactis dice…».
      expect(texto()).not.toContain('Lactis dice que debería haber');
      expect(dialogo.puedeGuardar()).toBeFalse();

      caja.respuestaEstado = of(estadoCon('500000'));
      botonPorTexto('Reintentar')!.click();
      await estabilizar();
      expect(texto()).toContain('En el banco hay $ 50.000 menos de lo que dice Lactis');
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('si el servidor no manda una cifra legible no muestra «$ 0»', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaEstado = of(estadoCon('no-es-plata'))));
      expect(texto()).toContain('Lactis no devolvió la caja de ese día');
      expect(texto()).not.toContain('Lactis dice que debería haber');
      await ponerSaldo(0);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('con fecha futura: lo dice, no pregunta por esa fecha y no deja guardar', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(450000);
      expect(dialogo.puedeGuardar()).toBeTrue();

      await ponerFecha(manana());
      expect(texto()).toContain('La fecha del cuadre no puede ser futura.');
      expect(caja.estado.calls.allArgs().map((a) => a[0])).not.toContain(dateToIso(manana()));
      expect(texto()).not.toContain('Lactis dice que debería haber');
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('sin fecha no pregunta ni deja guardar', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      const preguntas = caja.estado.calls.count();
      dialogo.form.controls.fecha.setValue(null);
      await ponerSaldo(450000);
      expect(caja.estado.calls.count()).toBe(preguntas);
      expect(texto()).toContain('Ponga la fecha para ver cuánto dice Lactis.');
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('sin la cifra del banco', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(null);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('mientras guarda (un segundo toque no manda otro ajuste)', async () => {
      const respuesta = new Subject<CuadreCaja>();
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaCuadre = respuesta));
      await ponerSaldo(450000);
      void dialogo.guardar();
      await estabilizar();
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(texto()).toContain('Guardando…');
      await dialogo.guardar();
      expect(caja.cuadrar).toHaveBeenCalledTimes(1);
      respuesta.next(RESULTADO);
      respuesta.complete();
      await estabilizar();
      expect(cerrar).toHaveBeenCalledOnceWith(RESULTADO);
    });

    it('mientras guarda no se cierra: «Cancelar» apagado y Escape no hace nada (el ajuste igual quedaría)', async () => {
      const respuesta = new Subject<CuadreCaja>();
      await abrir({ vehiculoId: 'veh-1' }, (c) => (c.respuestaCuadre = respuesta));
      await ponerSaldo(450000);
      expect(botonPorTexto('Cancelar')!.disabled).toBeFalse();

      void dialogo.guardar();
      await estabilizar();
      expect(botonPorTexto('Cancelar')!.disabled).toBeTrue();
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(cerrar).not.toHaveBeenCalled();

      // Al llegar la respuesta cierra con ella: la pantalla de la caja avisa y recarga.
      respuesta.next(RESULTADO);
      respuesta.complete();
      await estabilizar();
      expect(cerrar).toHaveBeenCalledOnceWith(RESULTADO);
    });

    it('sin guardar nada, Escape sí cierra', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(cerrar).toHaveBeenCalledTimes(1);
    });

    it('si ya hay un cuadre de un día posterior: lo dice con esa fecha y no deja guardar', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => {
        c.respuestaPosteriores = of(pagina([{ ...AJUSTE, fecha: '2026-11-30' }]));
      });
      await ponerFecha(new Date(2026, 10, 10));
      await ponerSaldo(450000);
      expect(caja.movimientos).toHaveBeenCalledWith({
        vehiculo_id: 'veh-1',
        tipo: 'ajuste',
        desde: '2026-11-11',
        page_size: 1,
      });
      expect(texto()).toContain(
        `Ya hay un cuadre con el banco del ${comoFecha('2026-11-30')}. Si anota este, la caja de ese ` +
          'día dejará de cuadrar. Elimine primero ese cuadre o use una fecha igual o posterior.',
      );
      // No se ofrece un cuadre que el servidor va a rechazar.
      expect(texto()).not.toContain('En el banco hay $ 50.000 menos');
      expect(texto()).not.toContain('La caja quedará en');
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
    });

    it('busca los cuadres posteriores desde el día siguiente, también al cambiar de año', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerFecha(new Date(2025, 11, 31));
      expect(caja.movimientos).toHaveBeenCalledWith(
        jasmine.objectContaining({ vehiculo_id: 'veh-1', tipo: 'ajuste', desde: '2026-01-01' }),
      );
    });

    it('si falla la pregunta por cuadres posteriores: lo dice y no deja guardar', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (c) => {
        c.respuestaPosteriores = throwError(
          () => new HttpErrorResponse({ status: 500, error: { error: { detail: 'La base está ocupada.' } } }),
        );
      });
      await ponerSaldo(450000);
      expect(texto()).toContain('La base está ocupada.');
      expect(texto()).not.toContain('Lactis dice que debería haber');
      expect(dialogo.puedeGuardar()).toBeFalse();
    });
  });

  describe('lo que se ve (poco texto, nada de sobra)', () => {
    it('arriba, una sola línea; el «¿Cuándo usarlo?» va plegado y sigue diciendo qué hacer si aparece lo que faltaba', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      const raiz = fixture.nativeElement as HTMLElement;
      expect(leer(raiz.querySelector('.intro .explica')?.textContent ?? '').trim()).toBe(
        'Escriba cuánta plata hay en el banco; la diferencia se anota para que la caja quede igual.',
      );
      const plegado = raiz.querySelector('details.explicacion') as HTMLDetailsElement;
      expect(plegado).withContext('la explicación larga va plegada').not.toBeNull();
      expect(plegado.open).toBeFalse();
      expect(plegado.querySelector('summary')?.textContent?.trim()).toBe('¿Cuándo usarlo?');
      // Plegada no es borrada: el texto sigue en la página.
      const explicacion = leer(plegado.textContent ?? '').replace(/\s+/g, ' ');
      expect(explicacion).toContain('es mejor registrarlo');
      expect(explicacion).toContain('elimine el cuadre y registre lo que fue');
    });

    it('debajo de la cifra del banco recuerda sumar el efectivo: la caja cuenta el banco y el efectivo', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      const campo = campoBanco().closest('mat-form-field') as HTMLElement;
      const nota = campo.nextElementSibling as HTMLElement;
      expect(nota.classList).toContain('nota');
      expect(leer(nota.textContent ?? '').trim()).toBe(
        'Si la turbo también guarda efectivo, súmelo: la caja cuenta el banco y el efectivo.',
      );
      // Es un texto a la vista, no una pista que se esconda con un error del campo.
      expect(nota.tagName).toBe('P');
    });

    it('no usa la palabra «ajuste»: se dice «cuadre»', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await ponerSaldo(450000);
      expect(texto().toLowerCase()).not.toContain('ajuste');
    });

    it('la única pista es la de la fecha (la nota dice «opcional» en su nombre)', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      const pistas = Array.from(fixture.nativeElement.querySelectorAll('mat-hint')) as HTMLElement[];
      expect(pistas.map((p) => p.textContent?.trim())).toEqual(['Saldo del banco al final de ese día']);
      expect(texto()).toContain('Nota (opcional)');
    });

    it('el foco arranca en la cifra del banco, que es lo que hay que escribir', async () => {
      await abrir({ vehiculoId: 'veh-1' });
      expect(campoBanco().hasAttribute('cdkFocusInitial')).toBeTrue();
    });

    it('con un solo vehículo (la turbo) no muestra el campo «Vehículo», y el ajuste igual va a ese vehículo', async () => {
      await abrir(null);
      expect(dialogo.mostrarVehiculo()).toBeFalse();
      expect(campoVehiculo()).toBeNull();
      await ponerSaldo(450000);
      await dialogo.guardar();
      expect(enviado().vehiculo_id).toBe('veh-1');
    });

    it('con dos vehículos el campo vuelve a verse', async () => {
      await abrir({ vehiculoId: 'veh-1' }, (_, v) => (v.items = [VEHICULO, OTRO]));
      expect(dialogo.mostrarVehiculo()).toBeTrue();
      expect(campoVehiculo()).not.toBeNull();
    });

    it('si el vehículo del filtro no es el único de la lista (uno inactivo), el campo se ve: no se cuadra a ciegas', async () => {
      await abrir({ vehiculoId: 'veh-viejo' });
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-viejo');
      expect(campoVehiculo()).not.toBeNull();
    });

    it('mientras llega la lista de vehículos no pide elegir uno: dice que está consultando', async () => {
      await abrir({}, (_, v) => (v.list = () => NEVER));
      expect(campoVehiculo()).toBeNull();
      expect(texto()).toContain('Consultando cuánto dice Lactis…');
      expect(texto()).not.toContain('Elija el vehículo');
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('si no se pudo traer la lista de vehículos, lo avisa y el campo se ve (vacío) para no esconder el problema', async () => {
      await abrir({}, (_, v) => (v.list = () => throwError(() => new Error('sin red'))));
      expect(avisar).toHaveBeenCalled();
      expect(campoVehiculo()).not.toBeNull();
      expect(dialogo.puedeGuardar()).toBeFalse();
    });
  });

  it('se ve como hoja inferior en el celular (clase dlg-transporte)', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    expect((fixture.nativeElement as HTMLElement).classList).toContain('dlg-transporte');
  });
});
