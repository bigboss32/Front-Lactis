import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, NEVER, Observable, Subject, of, throwError } from 'rxjs';

import {
  DeudaTurbo,
  EstadoCajaTurbo,
  MovimientoTurbo,
  MovimientoTurboPayload,
  Page,
  Vehiculo,
} from '../../core/models';
import { dateToIso } from '../../shared/date-utils';
import { CajaTurboService } from './caja.service';
import { MovimientoFormData, MovimientoFormDialog } from './movimiento-form.dialog';
import { VehiculosService } from './vehiculos.service';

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

const DEBE_QUESERA: DeudaTurbo = {
  contraparte: 'quesera',
  nombre: null,
  prestado: '300000',
  gastos_pagados: '0',
  pagado: '50000',
  saldo: '250000',
};
const DEBE_YOJAN: DeudaTurbo = {
  contraparte: 'conductor',
  nombre: 'Yojan Pérez',
  prestado: '0',
  gastos_pagados: '120000',
  pagado: '0',
  saldo: '120000',
};
/** Lo fiado en la bomba: la turbo le debe a ese proveedor, por su nombre. */
const DEBE_BOMBA: DeudaTurbo = {
  contraparte: 'proveedor',
  nombre: 'Bomba Texaco',
  prestado: '0',
  gastos_pagados: '80000',
  pagado: '0',
  saldo: '80000',
};
/** Ya está al día con Carlos (saldo 0) y le pagó de más a Pedro: a ninguno de los dos se le paga. */
const AL_DIA: DeudaTurbo = { ...DEBE_YOJAN, nombre: 'Carlos', gastos_pagados: '0', saldo: '0' };
const DE_MAS: DeudaTurbo = { ...DEBE_YOJAN, nombre: 'Pedro', saldo: '-30000' };
/**
 * Lo que Yojan puso de su bolsillo en los viáticos del viaje Nº 8: la turbo se lo debe, pero no se le
 * paga con un pago suelto (el servidor lo rechaza), sino con una entrega en «Viáticos del viaje».
 */
const DEBE_VIATICOS_8: DeudaTurbo = {
  contraparte: 'viaticos',
  nombre: 'Yojan Pérez',
  prestado: '0.00',
  gastos_pagados: '50000.00',
  pagado: '0.00',
  saldo: '50000.00',
  viaje_id: 'viaje-8',
  viaje_numero: 8,
};

function estadoCon(...deudas: DeudaTurbo[]): EstadoCajaTurbo {
  return {
    hasta: null,
    vehiculo_id: 'veh-1',
    caja: '500000',
    deudas,
    total_deuda: '0',
    por_cobrar: '0',
    posicion_neta: '0',
  };
}

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 100, pages: 1 };
}

const MOVIMIENTO_CREADO = { id: 'mov-1' } as MovimientoTurbo;

class CajaFalsa {
  /** Lo que responde `estado()`; cada prueba lo cambia antes de abrir el diálogo. */
  respuestaEstado: Observable<EstadoCajaTurbo> = of(estadoCon(DEBE_QUESERA, DEBE_YOJAN));
  estado = jasmine
    .createSpy('estado')
    .and.callFake((): Observable<EstadoCajaTurbo> => this.respuestaEstado);
  respuestaRegistro: Observable<MovimientoTurbo> = of(MOVIMIENTO_CREADO);
  registrarMovimiento = jasmine
    .createSpy('registrarMovimiento')
    .and.callFake((): Observable<MovimientoTurbo> => this.respuestaRegistro);
}

const OTRO: Vehiculo = { ...VEHICULO, id: 'veh-2', placa: 'XYZ987', nombre: null };

class VehiculosFalsos {
  /** Los vehículos activos; cada prueba los cambia antes de abrir el diálogo. */
  items: Vehiculo[] = [VEHICULO];
  list = (): Observable<Page<Vehiculo>> => of(pagina(this.items));
}

describe('MovimientoFormDialog', () => {
  let fixture: ComponentFixture<MovimientoFormDialog>;
  let dialogo: MovimientoFormDialog;
  let caja: CajaFalsa;
  let cerrar: jasmine.Spy;
  let avisar: jasmine.Spy;
  /** Las teclas que llegan al diálogo (para probar Escape). */
  let teclas: Subject<KeyboardEvent>;

  const abrir = async (
    data: MovimientoFormData | null,
    preparar?: (caja: CajaFalsa, vehiculos: VehiculosFalsos) => void,
  ): Promise<void> => {
    caja = new CajaFalsa();
    const vehiculos = new VehiculosFalsos();
    preparar?.(caja, vehiculos);
    cerrar = jasmine.createSpy('close');
    avisar = jasmine.createSpy('open');
    teclas = new Subject<KeyboardEvent>();
    await TestBed.configureTestingModule({
      imports: [MovimientoFormDialog, NoopAnimationsModule],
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
    fixture = TestBed.createComponent(MovimientoFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  /** Varias vueltas: el estado llega por una promesa y el effect del vehículo corre en la primera. */
  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const texto = (): string =>
    (fixture.nativeElement.textContent as string).replace(/ /g, ' ').replace(/\s+/g, ' ');

  const botonGuardar = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

  const botonPorTexto = (parte: string): HTMLButtonElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
      (b) => (b.textContent ?? '').includes(parte),
    );

  const ponerValor = async (valor: number | null): Promise<void> => {
    dialogo.form.controls.valor.setValue(valor);
    await estabilizar();
  };

  /** El campo «Vehículo» (null si no se muestra). */
  const campoVehiculo = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('mat-select[formcontrolname="vehiculo_id"]');

  /** Las pistas que se ven debajo del campo que tiene ese `formcontrolname`. */
  const pistasDe = (control: string): string[] => {
    const campo = (fixture.nativeElement as HTMLElement)
      .querySelector(`[formcontrolname="${control}"]`)
      ?.closest('mat-form-field');
    return (Array.from(campo?.querySelectorAll('mat-hint') ?? []) as HTMLElement[]).map((p) =>
      (p.textContent ?? '').replace(/ /g, ' ').trim(),
    );
  };

  describe('pagar una deuda', () => {
    it('un pago por encima de la deuda no se puede guardar y dice cuánto se debe', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });
      expect(dialogo.deudaActual()).toBe(250000);

      await ponerValor(300000);

      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
      expect(dialogo.mensajeProblema()).toContain('La turbo solo le debe');
      expect(texto()).toContain('La turbo solo le debe');
      expect(texto()).toContain('250.000');
      expect(texto()).toContain('aporte o retiro');
    });

    it('un centavo por encima de la deuda tampoco pasa', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });
      await ponerValor(250000.01);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('un pago igual o menor a la deuda sí se puede guardar, y el aviso desaparece', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });

      await ponerValor(300000);
      expect(dialogo.puedeGuardar()).toBeFalse();

      await ponerValor(250000);
      expect(dialogo.puedeGuardar()).toBeTrue();
      expect(botonGuardar().disabled).toBeFalse();
      expect(dialogo.mensajeProblema()).toBeNull();

      await ponerValor(100000);
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('«Pagar todo» pone en el valor lo que se debe y deja guardar', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'conductor', contraparteNombre: 'Yojan Pérez' });
      expect(dialogo.puedeGuardar()).toBeFalse(); // todavía sin valor

      const boton = botonPorTexto('Pagar todo');
      expect(boton).withContext('el botón «Pagar todo» debe verse con una deuda elegida').toBeDefined();
      boton!.click();
      await estabilizar();

      expect(dialogo.form.controls.valor.value).toBe(120000);
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('lo propuesto no pasa de lo debido: se recorta a la deuda real', async () => {
      await abrir({
        tipo: 'pago',
        vehiculoId: 'veh-1',
        contraparte: 'quesera',
        valor: 999999,
      });
      expect(dialogo.form.controls.valor.value).toBe(250000);
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('con una sola deuda pendiente la elige sin que nadie la pida', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = of(estadoCon(DEBE_QUESERA, AL_DIA, DE_MAS));
      });
      expect(dialogo.pendientes().length).toBe(1);
      expect(dialogo.deudaElegida()?.contraparte).toBe('quesera');
    });

    it('con dos deudas no elige ninguna: hay que decir a quién se le paga', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' });
      expect(dialogo.pendientes().length).toBe(2);
      expect(dialogo.deudaElegida()).toBeNull();
      await ponerValor(1000);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('nadie con saldo cero o a favor de la turbo aparece para pagarle', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = of(estadoCon(AL_DIA, DE_MAS));
      });
      expect(dialogo.pendientes()).toEqual([]);
      expect(texto()).toContain('no le debe nada a nadie');
      await ponerValor(1000);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    describe('lo que se le debe a un conductor por los viáticos de un viaje', () => {
      it('no se ofrece en «¿A quién le paga la turbo?» y se dice dónde se le paga', async () => {
        await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_VIATICOS_8));
        });
        expect(dialogo.pendientes().map((d) => d.contraparte)).toEqual(['quesera']);
        // Con una sola deuda que sí se paga aquí, la elige: la de viáticos no cuenta.
        expect(dialogo.deudaElegida()?.contraparte).toBe('quesera');
        expect(texto()).toContain('se le paga desde «Viáticos del viaje», no aquí.');
        expect(dialogo.textoViaticosPendientes()).toBe(
          'Lo que la turbo le debe a Yojan Pérez por los viáticos del viaje Nº 8 se le paga desde «Viáticos del viaje», no aquí.',
        );
      });

      it('si solo se le debe eso, NO dice que la turbo no le debe nada a nadie', async () => {
        await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_VIATICOS_8, AL_DIA));
        });
        expect(dialogo.pendientes()).toEqual([]);
        expect(texto()).not.toContain('no le debe nada a nadie');
        expect(texto()).toContain('Aquí no hay deudas que pagar.');
        expect(texto()).toContain('se le paga desde «Viáticos del viaje», no aquí.');
        await ponerValor(1000);
        expect(dialogo.puedeGuardar()).toBeFalse();
      });

      it('con varios viajes lo dice en plural', async () => {
        await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
          c.respuestaEstado = of(
            estadoCon(DEBE_VIATICOS_8, { ...DEBE_VIATICOS_8, viaje_id: 'viaje-9', viaje_numero: 9 }),
          );
        });
        expect(dialogo.textoViaticosPendientes()).toBe(
          'Lo que la turbo les debe a los conductores por los viáticos de sus viajes se les paga desde «Viáticos del viaje», no aquí.',
        );
      });

      it('sin deuda de viáticos (o ya cubierta) no dice nada de viáticos', async () => {
        await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, { ...DEBE_VIATICOS_8, pagado: '50000.00', saldo: '0.00' }));
        });
        expect(dialogo.textoViaticosPendientes()).toBeNull();
        expect(texto()).not.toContain('Viáticos del viaje');
      });
    });

    it('si se pide pagarle a quien no se le debe, lo dice y no deja guardar', async () => {
      await abrir(
        { tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'conductor', contraparteNombre: 'Carlos', valor: 5000 },
        (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, AL_DIA));
        },
      );
      expect(dialogo.avisoSinDeuda()).toContain('no le debe nada a Carlos');
      expect(dialogo.deudaElegida()).toBeNull();
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('al buscar al chofer no importan las mayúsculas ni los espacios de sobra', async () => {
      await abrir({
        tipo: 'pago',
        vehiculoId: 'veh-1',
        contraparte: 'conductor',
        contraparteNombre: '  YOJAN   pérez ',
      });
      expect(dialogo.deudaElegida()?.nombre).toBe('Yojan Pérez');
      expect(dialogo.deudaActual()).toBe(120000);
    });

    it('mientras consulta lo que se debe NO deja guardar (no se paga a ciegas)', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera', valor: 1000 }, (c) => {
        c.respuestaEstado = NEVER;
      });
      expect(dialogo.cargandoEstado()).toBeTrue();
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
      expect(texto()).toContain('Consultando lo que debe la turbo');
    });

    it('si la consulta falla lo dice, no deja guardar y se puede reintentar', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera', valor: 1000 }, (c) => {
        c.respuestaEstado = throwError(() => new Error('sin red'));
      });
      expect(dialogo.errorEstado()).toContain('No se pudo consultar lo que debe la turbo');
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(texto()).toContain('No se pudo consultar lo que debe la turbo');

      caja.respuestaEstado = of(estadoCon(DEBE_QUESERA));
      botonPorTexto('Reintentar')!.click();
      await estabilizar();

      expect(dialogo.errorEstado()).toBeNull();
      expect(dialogo.deudaElegida()?.contraparte).toBe('quesera');
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('el mensaje del servidor se muestra tal cual cuando viene en el error', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = throwError(
          () =>
            new HttpErrorResponse({
              status: 500,
              error: { error: { detail: 'El servidor de caja está en mantenimiento.' } },
            }),
        );
      });
      expect(dialogo.errorEstado()).toBe('El servidor de caja está en mantenimiento.');
    });

    it('pregunta la deuda real: sin corte de fecha y del vehículo elegido', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' });
      expect(caja.estado).toHaveBeenCalledWith(null, 'veh-1');
    });
  });

  describe('pagarle a un proveedor lo fiado', () => {
    it('el proveedor sale entre las deudas, con su nombre y «(fiado)», aparte de la quesera', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_BOMBA, { ...DEBE_BOMBA, nombre: 'Taller', saldo: '0' }));
      });
      // El taller ya está pagado: no se ofrece.
      expect(dialogo.pendientes().map((d) => dialogo.nombreDe(d))).toEqual([
        'La quesera',
        'Bomba Texaco (fiado)',
      ]);
      // Cada uno es su propia deuda: elegir la bomba no es elegir a la quesera.
      dialogo.form.controls.deuda.setValue(dialogo.llave(DEBE_BOMBA));
      await estabilizar();
      expect(dialogo.deudaActual()).toBe(80000);
      dialogo.form.controls.deuda.setValue(dialogo.llave(DEBE_QUESERA));
      await estabilizar();
      expect(dialogo.deudaActual()).toBe(250000);
    });

    it('no deja pagarle más de lo que se le debe, y lo dice con su nombre', async () => {
      await abrir(
        { tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'proveedor', contraparteNombre: 'bomba  texaco' },
        (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_BOMBA));
        },
      );
      expect(dialogo.deudaElegida()).toEqual(DEBE_BOMBA);
      await ponerValor(80000.01);
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(texto()).toContain('La turbo solo le debe $ 80.000 a Bomba Texaco (fiado)');

      await ponerValor(80000);
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('el pago viaja como proveedor con el nombre que tiene la deuda', async () => {
      await abrir(
        { tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'proveedor', contraparteNombre: 'bomba texaco', valor: 999999 },
        (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_BOMBA));
        },
      );
      // Lo propuesto se recorta a lo que de verdad se le debe.
      expect(dialogo.form.controls.valor.value).toBe(80000);
      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('pago');
      expect(payload.contraparte).toBe('proveedor');
      expect(payload.contraparte_nombre).toBe('Bomba Texaco');
      expect(payload.valor).toBe(80000);
    });

    it('si ya se le pagó todo al proveedor, lo dice y no deja guardar', async () => {
      await abrir(
        { tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'proveedor', contraparteNombre: 'Bomba Texaco', valor: 5000 },
        (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_QUESERA, { ...DEBE_BOMBA, pagado: '80000', saldo: '0' }));
        },
      );
      expect(dialogo.avisoSinDeuda()).toContain('no le debe nada a Bomba Texaco (fiado)');
      expect(dialogo.deudaElegida()).toBeNull();
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('a un proveedor no se le pide un préstamo: si se cambia a préstamo, arranca en la quesera y sin su nombre', async () => {
      await abrir(
        { tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'proveedor', contraparteNombre: 'Bomba Texaco' },
        (c) => {
          c.respuestaEstado = of(estadoCon(DEBE_BOMBA));
        },
      );
      dialogo.form.controls.tipo.setValue('prestamo');
      await ponerValor(10000);
      expect(dialogo.form.controls.contraparte.value).toBe('quesera');
      expect(dialogo.form.controls.contraparte_nombre.value).toBe('');
      // Si eligen un chofer, la bomba no aparece como nombre sugerido.
      dialogo.form.controls.contraparte.setValue('conductor');
      expect(dialogo.nombresConocidos()).not.toContain('Bomba Texaco');
      dialogo.form.controls.contraparte.setValue('quesera');

      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('prestamo');
      expect(payload.contraparte).toBe('quesera');
      expect(payload.contraparte_nombre).toBeNull();
    });
  });

  describe('lo que se manda al servidor', () => {
    it('el pago a un chofer lleva su nombre tal como lo tiene la deuda y cierra con el movimiento', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'conductor', contraparteNombre: 'yojan pérez' });
      await ponerValor(120000);

      await dialogo.guardar();

      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload).toEqual({
        vehiculo_id: 'veh-1',
        fecha: dateToIso(dialogo.form.controls.fecha.value) as string,
        tipo: 'pago',
        contraparte: 'conductor',
        contraparte_nombre: 'Yojan Pérez',
        valor: 120000,
        metodo: 'efectivo',
        concepto: null,
      });
      expect(cerrar).toHaveBeenCalledOnceWith(MOVIMIENTO_CREADO);
    });

    it('el pago a la quesera no lleva nombre', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera', valor: 50000 });
      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.contraparte).toBe('quesera');
      expect(payload.contraparte_nombre).toBeNull();
      expect(payload.valor).toBe(50000);
    });

    it('un préstamo de un chofer exige su nombre y lo manda sin espacios de sobra', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' });
      await ponerValor(80000);
      expect(dialogo.puedeGuardar()).toBeTrue(); // a la quesera, por defecto

      dialogo.form.controls.contraparte.setValue('conductor');
      await estabilizar();
      expect(dialogo.puedeGuardar()).toBeFalse(); // conductor sin nombre
      // Se dice «conductor», como en el resto del módulo.
      expect(texto()).toContain('Nombre del conductor');
      expect(
        texto().replace(/\s+/g, ' '),
      ).not.toContain('chofer');
      const prestamista = fixture.nativeElement.querySelector(
        '[formcontrolname="contraparte"] .mat-mdc-select-value-text',
      ) as HTMLElement;
      expect(prestamista.textContent?.trim()).toBe('Un conductor');

      dialogo.form.controls.contraparte_nombre.setValue('  Yojan   Pérez ');
      await estabilizar();
      expect(dialogo.puedeGuardar()).toBeTrue();

      dialogo.form.controls.concepto.setValue('  Arreglo de la llanta ');
      await dialogo.guardar();

      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('prestamo');
      expect(payload.contraparte).toBe('conductor');
      expect(payload.contraparte_nombre).toBe('Yojan Pérez');
      expect(payload.concepto).toBe('Arreglo de la llanta');
    });

    it('un préstamo del administrador se guarda sin nombre y sin pedirlo', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' });
      await ponerValor(150000);
      dialogo.form.controls.contraparte.setValue('admin');
      // Un nombre que quedó escrito de antes (de elegir un chofer) no viaja
      dialogo.form.controls.contraparte_nombre.setValue('Yojan');
      await estabilizar();
      expect(dialogo.puedeGuardar()).toBeTrue();
      expect(texto()).toContain('El administrador');
      expect(texto()).not.toContain('Nombre del conductor');

      await dialogo.guardar();

      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('prestamo');
      expect(payload.contraparte).toBe('admin');
      expect(payload.contraparte_nombre).toBeNull();
      expect(payload.valor).toBe(150000);
    });

    it('el pago al administrador viaja como admin, con su deuda y sin nombre', async () => {
      const DEBE_ADMIN: DeudaTurbo = {
        ...DEBE_QUESERA, contraparte: 'admin', prestado: '200000', pagado: '0', saldo: '200000',
      };
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'admin', valor: 80000 }, (c) => {
        c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_ADMIN));
      });
      expect(dialogo.deudaActual()).toBe(200000);
      expect(dialogo.puedeGuardar()).toBeTrue();
      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.contraparte).toBe('admin');
      expect(payload.contraparte_nombre).toBeNull();
      expect(payload.valor).toBe(80000);
    });

    it('un aporte es siempre de la quesera: aunque antes se eligiera un chofer, no viaja su nombre', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' });
      dialogo.form.controls.contraparte.setValue('conductor');
      dialogo.form.controls.contraparte_nombre.setValue('Yojan');
      dialogo.form.controls.tipo.setValue('aporte');
      await ponerValor(200000);

      expect(dialogo.puedeGuardar()).toBeTrue();
      await dialogo.guardar();

      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('aporte');
      expect(payload.contraparte).toBe('quesera');
      expect(payload.contraparte_nombre).toBeNull();
    });

    it('un retiro no exige elegir deuda: la turbo puede no deberle nada a nadie', async () => {
      await abrir({ tipo: 'retiro', vehiculoId: 'veh-1' }, (c) => {
        c.respuestaEstado = of(estadoCon());
      });
      await ponerValor(100000);
      expect(dialogo.puedeGuardar()).toBeTrue();
      await dialogo.guardar();
      expect(caja.registrarMovimiento).toHaveBeenCalledTimes(1);
    });

    it('si el servidor rechaza el movimiento avisa, no cierra y deja volver a intentar', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera', valor: 1000 }, (c) => {
        c.respuestaRegistro = throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { error: { detail: 'La turbo solo le debe $ 0 a La quesera.' } },
            }),
        );
      });

      await dialogo.guardar();

      expect(avisar).toHaveBeenCalledTimes(1);
      expect(avisar.calls.mostRecent().args[0]).toBe('La turbo solo le debe $ 0 a La quesera.');
      expect(cerrar).not.toHaveBeenCalled();
      expect(dialogo.guardando()).toBeFalse();
      expect(dialogo.puedeGuardar()).toBeTrue();
    });

    it('no guarda sin vehículo, sin valor o con el valor en cero', async () => {
      await abrir({ tipo: 'aporte' }, () => undefined);
      // Con un solo vehículo se preselecciona; se quita para probar la regla.
      dialogo.form.controls.vehiculo_id.setValue(null);
      await ponerValor(1000);
      expect(dialogo.puedeGuardar()).toBeFalse();

      dialogo.form.controls.vehiculo_id.setValue('veh-1');
      await ponerValor(0);
      expect(dialogo.puedeGuardar()).toBeFalse();

      await ponerValor(null);
      expect(dialogo.puedeGuardar()).toBeFalse();

      await ponerValor(1000);
      expect(dialogo.puedeGuardar()).toBeTrue();
      expect(caja.registrarMovimiento).not.toHaveBeenCalled();
    });

    it('mientras guarda no se cierra: «Cancelar» apagado y Escape no hace nada (el registro igual quedaría)', async () => {
      const respuesta = new Subject<MovimientoTurbo>();
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' }, (c) => (c.respuestaRegistro = respuesta));
      await ponerValor(500000);
      expect(botonPorTexto('Cancelar')!.disabled).toBeFalse();

      void dialogo.guardar();
      await estabilizar();
      expect(botonPorTexto('Cancelar')!.disabled).toBeTrue();
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(cerrar).not.toHaveBeenCalled();

      // Al llegar la respuesta cierra con el movimiento: la pantalla de la caja avisa y recarga.
      respuesta.next(MOVIMIENTO_CREADO);
      respuesta.complete();
      await estabilizar();
      expect(cerrar).toHaveBeenCalledOnceWith(MOVIMIENTO_CREADO);
      expect(caja.registrarMovimiento).toHaveBeenCalledTimes(1);
    });
  });

  describe('al abrir', () => {
    it('arranca en «Le presté plata a la turbo» y titula según lo que se registra', async () => {
      await abrir(null);
      expect(dialogo.tipoActual()).toBe('prestamo');
      expect(dialogo.titulo()).toBe('Registrar préstamo');
      expect(texto()).toContain('Le presté plata a la turbo');
      expect(texto()).toContain('La turbo paga lo que debe');
      expect(texto()).toContain('Puse plata que no se devuelve');
      expect(texto()).toContain('Saqué plata de la caja');
      expect(texto()).not.toContain('utilidades');
    });

    it('con un solo vehículo lo deja elegido (el caso real: la turbo)', async () => {
      await abrir(null);
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');
    });

    it('sin tocar nada no queda sucio: cerrar no pide confirmar', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });
      expect(dialogo.form.dirty).toBeFalse();
      teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(cerrar).toHaveBeenCalledTimes(1);
    });
  });

  describe('lo que se ve (poco texto, nada de sobra)', () => {
    it('la pregunta «¿Qué pasó con la plata?» se ve y nombra el grupo de opciones', async () => {
      await abrir(null);
      const pregunta = fixture.nativeElement.querySelector('#pregunta-tipo') as HTMLElement;
      expect(pregunta).not.toBeNull();
      expect(pregunta.textContent?.trim()).toBe('¿Qué pasó con la plata?');
      const grupo = fixture.nativeElement.querySelector('mat-radio-group') as HTMLElement;
      expect(grupo.getAttribute('aria-labelledby')).toBe('pregunta-tipo');
      expect(grupo.hasAttribute('aria-label')).toBeFalse();
    });

    it('cada opción empieza con el nombre con que sale en la lista de movimientos', async () => {
      await abrir(null);
      const frases = (Array.from(fixture.nativeElement.querySelectorAll('.frase')) as HTMLElement[]).map(
        (f) => (f.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
      expect(frases).toEqual([
        'Préstamo: Le presté plata a la turbo',
        'Pago de deuda: La turbo paga lo que debe',
        'Aporte: Puse plata que no se devuelve',
        'Retiro: Saqué plata de la caja',
        'Préstamo de la turbo: La turbo le prestó plata a alguien',
        'Devolución de préstamo: Le devolvieron plata que la turbo prestó',
      ]);
      // El nombre va resaltado; la frase, en letra normal.
      expect(
        (Array.from(fixture.nativeElement.querySelectorAll('.frase strong')) as HTMLElement[]).map((s) => s.textContent),
      ).toEqual(['Préstamo:', 'Pago de deuda:', 'Aporte:', 'Retiro:', 'Préstamo de la turbo:', 'Devolución de préstamo:']);
    });

    it('la deuda elegida dice a quién y cuánto se le debe («— se le debe $X»)', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });
      const elegida = fixture.nativeElement.querySelector(
        '[formcontrolname="deuda"] .mat-mdc-select-value-text',
      ) as HTMLElement;
      expect((elegida.textContent ?? '').replace(/\s+/g, ' ').trim()).toBe('La quesera — se le debe $ 250.000');
    });

    it('cada opción lleva su ayuda corta, que sigue diciendo qué pasa con la caja y con la deuda', async () => {
      await abrir(null);
      const ayudas = (Array.from(fixture.nativeElement.querySelectorAll('.ayuda-tipo')) as HTMLElement[]).map(
        (a) => a.textContent?.trim(),
      );
      expect(ayudas).toEqual([
        'Entra a la caja y la turbo queda debiéndola.',
        'Sale de la caja y baja la deuda.',
        'Entra a la caja y no queda como deuda.',
        'Sale de la caja; no es el pago de una deuda.',
        'Sale de la caja y esa persona le queda debiendo a la turbo.',
        'Entra a la caja y baja lo que esa persona le debe.',
      ]);
    });

    it('con un solo vehículo (la turbo) no muestra el campo «Vehículo», y el movimiento igual va a ese vehículo', async () => {
      await abrir(null);
      expect(dialogo.mostrarVehiculo()).toBeFalse();
      expect(campoVehiculo()).toBeNull();
      await ponerValor(80000);
      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.vehiculo_id).toBe('veh-1');
    });

    it('con dos vehículos el campo vuelve a verse y hay que elegir', async () => {
      await abrir(null, (_, v) => (v.items = [VEHICULO, OTRO]));
      expect(dialogo.mostrarVehiculo()).toBeTrue();
      expect(campoVehiculo()).not.toBeNull();
      await ponerValor(80000);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('si el vehículo que viene de la pantalla no es el único de la lista (uno inactivo), el campo se ve', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-viejo' });
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-viejo');
      expect(campoVehiculo()).not.toBeNull();
    });

    it('mientras llega la lista de vehículos el campo no aparece (para no aparecer y desaparecer)', async () => {
      await abrir(null, (_, v) => (v.list = () => NEVER));
      expect(campoVehiculo()).toBeNull();
      expect(dialogo.puedeGuardar()).toBeFalse();
    });

    it('primero quién y cuánto; la fecha y el método, que casi siempre quedan como vienen, después', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' });
      const orden = (Array.from(fixture.nativeElement.querySelectorAll('[formcontrolname]')) as HTMLElement[]).map(
        (e) => e.getAttribute('formcontrolname'),
      );
      expect(orden).toEqual(['tipo', 'contraparte', 'valor', 'fecha', 'metodo', 'concepto']);
    });

    it('el concepto no lleva pista: su nombre ya dice que es opcional', async () => {
      await abrir({ tipo: 'prestamo', vehiculoId: 'veh-1' });
      expect(pistasDe('concepto')).toEqual([]);
      expect(texto()).toContain('Concepto (opcional)');
    });

    it('en un pago lo que se debe va debajo del valor (donde evita pagar de más), no también bajo «¿A quién le paga?»', async () => {
      await abrir({ tipo: 'pago', vehiculoId: 'veh-1', contraparte: 'quesera' });
      expect(pistasDe('deuda')).toEqual([]);
      expect(pistasDe('valor')).toEqual(['La turbo le debe $ 250.000']);
    });
  });

  describe('la turbo le presta a alguien y se lo devuelven', () => {
    /** Pedro Pérez le debe 50.000 a la turbo (le prestó 80.000 y devolvió 30.000). */
    const DEBE_PEDRO: DeudaTurbo = {
      contraparte: 'persona',
      nombre: 'Pedro Pérez',
      prestado: '0',
      gastos_pagados: '0',
      pagado: '0',
      le_presto: '80000',
      devolvio: '30000',
      saldo: '-50000',
    };

    it('préstamo a otra persona: pide su nombre y lo manda como «persona»', async () => {
      await abrir({ tipo: 'prestamo_dado', vehiculoId: 'veh-1' });
      expect(texto()).toContain('¿A quién le presta la turbo?');
      // Por omisión, a un conductor.
      expect(dialogo.form.controls.contraparte.value).toBe('conductor');
      dialogo.form.controls.contraparte.setValue('persona');
      await ponerValor(80000);
      expect(dialogo.puedeGuardar()).toBeFalse();
      dialogo.form.controls.contraparte_nombre.setValue('  Pedro   Pérez ');
      await estabilizar();
      expect(dialogo.puedeGuardar()).toBeTrue();

      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('prestamo_dado');
      expect(payload.contraparte).toBe('persona');
      expect(payload.contraparte_nombre).toBe('Pedro Pérez');
      expect(payload.valor).toBe(80000);
    });

    it('préstamo a un conductor a quien la turbo le debe: dice que se le descuenta y cómo queda', async () => {
      await abrir({ tipo: 'prestamo_dado', vehiculoId: 'veh-1' });
      dialogo.form.controls.contraparte_nombre.setValue('Yojan Pérez');
      await ponerValor(100000);
      // Se le deben 120.000: queda debiéndole 20.000.
      expect(texto()).toMatch(
        /La turbo le debe \$\s?120\.000 a Yojan Pérez: el préstamo se le descuenta de eso, y le quedará debiendo \$\s?20\.000\./,
      );
      await ponerValor(200000);
      expect(texto()).toMatch(/y Yojan Pérez le quedará debiendo \$\s?80\.000 a la turbo\./);
      // A quien no se le debe nada: sale de la caja y queda debiendo.
      dialogo.form.controls.contraparte_nombre.setValue('Carlos');
      await estabilizar();
      expect(texto()).toContain('Sale de la caja y Carlos le queda debiendo a la turbo.');
    });

    it('devolución: se elige entre quienes le deben, con su hint, «Devolvió todo» y el tope', async () => {
      await abrir(
        { tipo: 'devolucion', vehiculoId: 'veh-1', contraparte: 'persona', contraparteNombre: 'Pedro Pérez' },
        (c) => (c.respuestaEstado = of(estadoCon(DEBE_QUESERA, DEBE_YOJAN, DEBE_PEDRO))),
      );
      // Solo Pedro le debe a la turbo: viene elegido.
      expect(dialogo.leDeben().map((d) => d.nombre)).toEqual(['Pedro Pérez']);
      expect(dialogo.deudaElegida()?.nombre).toBe('Pedro Pérez');
      expect(pistasDe('valor').join(' ')).toMatch(/Le debe \$\s?50\.000 a la turbo/);

      await ponerValor(60000);
      expect(dialogo.puedeGuardar()).toBeFalse();
      expect(texto()).toMatch(/Pedro Pérez solo le debe \$\s?50\.000 a la turbo: no puede devolver más\./);

      botonPorTexto('Devolvió todo')!.click();
      await estabilizar();
      expect(dialogo.form.controls.valor.value).toBe(50000);
      expect(dialogo.puedeGuardar()).toBeTrue();

      await dialogo.guardar();
      const payload = caja.registrarMovimiento.calls.mostRecent().args[0] as MovimientoTurboPayload;
      expect(payload.tipo).toBe('devolucion');
      expect(payload.contraparte).toBe('persona');
      expect(payload.contraparte_nombre).toBe('Pedro Pérez');
      expect(payload.valor).toBe(50000);
    });

    it('devolución sin nadie que le deba a la turbo: lo dice y no deja guardar', async () => {
      await abrir({ tipo: 'devolucion', vehiculoId: 'veh-1' });
      expect(texto()).toContain('Nadie le debe a la turbo en este vehículo: no hay nada que devolver.');
      await ponerValor(10000);
      expect(dialogo.puedeGuardar()).toBeFalse();
    });
  });
});
