import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of, throwError } from 'rxjs';

import { EstadoCajaTurbo, Pagador } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { PagadorCampos, nombreDeChoferObligatorio } from './pagador-campos';
import { PagoChip } from './pago-chip';

const ESTADO: EstadoCajaTurbo = {
  hasta: null,
  vehiculo_id: 'veh-1',
  caja: '0',
  deudas: [
    { contraparte: 'quesera', nombre: null, prestado: '1', gastos_pagados: '0', pagado: '0', saldo: '1' },
    { contraparte: 'conductor', nombre: 'Yojan Pérez', prestado: '0', gastos_pagados: '5', pagado: '0', saldo: '5' },
    { contraparte: 'conductor', nombre: 'Carlos', prestado: '0', gastos_pagados: '7', pagado: '0', saldo: '7' },
  ],
  total_deuda: '13',
  por_cobrar: '0',
  posicion_neta: '0',
};

class CajaFalsa {
  respuesta: Observable<EstadoCajaTurbo> = of(ESTADO);
  estado = jasmine.createSpy('estado').and.callFake((): Observable<EstadoCajaTurbo> => this.respuesta);
}

/** Un formulario cualquiera que usa «¿Quién puso la plata?»: dueño de los dos controles. */
@Component({
  imports: [PagadorCampos],
  template: `
    <app-pagador-campos
      [pagadoPor]="pagadoPor"
      [nombre]="nombre"
      [vehiculoId]="vehiculoId()"
      [conductorDelViaje]="conductor()"
    />
  `,
})
class Anfitrion {
  pagadoPor = new FormControl<Pagador>('caja', { nonNullable: true });
  nombre = new FormControl('', { nonNullable: true });
  readonly vehiculoId = signal<string | null>('veh-1');
  readonly conductor = signal<string | null>('Yojan Pérez');
}

describe('PagadorCampos', () => {
  let fixture: ComponentFixture<Anfitrion>;
  let host: Anfitrion;
  let caja: CajaFalsa;

  const armar = async (
    preparar?: (host: Anfitrion, caja: CajaFalsa) => void,
  ): Promise<void> => {
    caja = new CajaFalsa();
    await TestBed.configureTestingModule({
      imports: [Anfitrion, NoopAnimationsModule],
      providers: [{ provide: CajaTurboService, useValue: caja }],
    }).compileComponents();
    fixture = TestBed.createComponent(Anfitrion);
    host = fixture.componentInstance;
    preparar?.(host, caja);
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const campoNombre = (): HTMLInputElement | null =>
    fixture.nativeElement.querySelector('.campo-nombre-chofer input');

  const sugerencias = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('datalist option')).map(
      (o) => (o as HTMLOptionElement).value,
    );

  const elegir = async (quien: Pagador): Promise<void> => {
    host.pagadoPor.setValue(quien);
    await estabilizar();
  };

  it('por defecto paga la caja: sin nombre que pedir y el formulario sigue válido', async () => {
    await armar();
    expect(campoNombre()).toBeNull();
    expect(host.nombre.valid).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Sale de la caja de la turbo');
  });

  it('si pagó el chofer pide su nombre, empezando por el conductor del viaje', async () => {
    await armar();
    await elegir('conductor');

    expect(campoNombre()).not.toBeNull();
    expect(host.nombre.value).toBe('Yojan Pérez');
    expect(host.nombre.valid).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('A este chofer se le debe devolver la plata');
    // Sigue marcado como obligatorio (asterisco), aunque ya no sea por un atributo `required`.
    expect(
      fixture.nativeElement.querySelector('.campo-nombre-chofer .mat-mdc-form-field-required-marker'),
    ).not.toBeNull();
  });

  it('REGRESIÓN: después de quitar el campo del nombre el control no queda inválido por el input que se fue', async () => {
    await armar();
    await elegir('conductor');
    expect(campoNombre()).not.toBeNull();

    await elegir('caja');
    expect(campoNombre()).toBeNull();
    // Antes quedaba con el error `required` del atributo del input destruido, y el formulario
    // del gasto no dejaba guardar uno pagado por la caja.
    expect(host.nombre.errors).toBeNull();
    expect(host.nombre.valid).toBeTrue();
  });

  it('el nombre del chofer no puede quedar vacío ni de puros espacios', async () => {
    await armar();
    await elegir('conductor');

    host.nombre.setValue('   ');
    expect(host.nombre.hasError('required')).toBeTrue();
    expect(host.nombre.valid).toBeFalse();

    host.nombre.setValue('Carlos');
    expect(host.nombre.valid).toBeTrue();
  });

  it('sin conductor del viaje el nombre arranca vacío e inválido hasta escribirlo', async () => {
    await armar((h) => h.conductor.set(null));
    await elegir('conductor');
    expect(host.nombre.value).toBe('');
    expect(host.nombre.valid).toBeFalse();
  });

  it('al pasar a la quesera (o a la caja) borra el nombre y deja de ser obligatorio', async () => {
    await armar();
    await elegir('conductor');
    expect(host.nombre.value).toBe('Yojan Pérez');

    await elegir('quesera');
    expect(host.nombre.value).toBe('');
    expect(host.nombre.valid).toBeTrue();
    expect(campoNombre()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('queda debiendo este valor a la quesera');

    await elegir('conductor');
    await elegir('caja');
    expect(host.nombre.value).toBe('');
    expect(host.nombre.valid).toBeTrue();
  });

  it('al editar algo que ya pagó el chofer conserva su nombre', async () => {
    await armar((h) => {
      h.pagadoPor.setValue('conductor');
      h.nombre.setValue('Carlos');
    });
    expect(host.nombre.value).toBe('Carlos');
    expect(host.nombre.valid).toBeTrue();
    expect(campoNombre()).not.toBeNull();
  });

  it('al editar algo del chofer SIN nombre guardado, no lo da por bueno', async () => {
    await armar((h) => h.pagadoPor.setValue('conductor'));
    expect(host.nombre.valid).toBeFalse();
  });

  it('sugiere al conductor del viaje y a los choferes a quienes la turbo ya les debe, sin repetir', async () => {
    await armar((_, c) => {
      c.respuesta = of({
        ...ESTADO,
        deudas: [
          ...ESTADO.deudas,
          { ...ESTADO.deudas[1], nombre: 'YOJAN  pérez' }, // el mismo chofer escrito distinto
        ],
      });
    });
    await elegir('conductor');
    expect(sugerencias()).toEqual(['Yojan Pérez', 'Carlos']);
    expect(caja.estado).toHaveBeenCalledWith(null, 'veh-1');
  });

  it('si la consulta de sugerencias falla no pasa nada: el conductor del viaje sigue sugerido', async () => {
    await armar((_, c) => {
      c.respuesta = throwError(() => new Error('sin red'));
    });
    await elegir('conductor');
    expect(sugerencias()).toEqual(['Yojan Pérez']);
    expect(host.nombre.valid).toBeTrue();
  });

  it('sin vehículo no consulta nada', async () => {
    await armar((h) => h.vehiculoId.set(null));
    expect(caja.estado).not.toHaveBeenCalled();
  });

  it('nombreDeChoferObligatorio: vacío y espacios fallan; un nombre pasa', () => {
    expect(nombreDeChoferObligatorio(new FormControl(''))).toEqual({ required: true });
    expect(nombreDeChoferObligatorio(new FormControl('  '))).toEqual({ required: true });
    expect(nombreDeChoferObligatorio(new FormControl(null))).toEqual({ required: true });
    expect(nombreDeChoferObligatorio(new FormControl('Yojan'))).toBeNull();
  });
});

describe('PagoChip', () => {
  let fixture: ComponentFixture<PagoChip>;

  const pintar = (pagadoPor: string | null, nombre: string | null): string | null => {
    fixture = TestBed.createComponent(PagoChip);
    fixture.componentRef.setInput('pagadoPor', pagadoPor);
    fixture.componentRef.setInput('nombre', nombre);
    fixture.detectChanges();
    const chip = fixture.nativeElement.querySelector('.chip-pago') as HTMLElement | null;
    return chip ? (chip.textContent ?? '').trim() : null;
  };

  it('no pinta nada si pagó la caja (lo normal)', () => {
    expect(pintar('caja', null)).toBeNull();
    expect(pintar(null, null)).toBeNull();
    expect(pintar('algo-raro', null)).toBeNull();
  });

  it('dice «Chofer: nombre» si lo puso el chofer, y «La quesera» si la quesera', () => {
    expect(pintar('conductor', 'Yojan')).toBe('Chofer: Yojan');
    expect(pintar('conductor', null)).toBe('El chofer');
    expect(pintar('quesera', null)).toBe('La quesera');
  });

  it('explica al pasar el mouse que esa plata se le debe devolver', () => {
    pintar('quesera', null);
    const chip = fixture.nativeElement.querySelector('.chip-pago') as HTMLElement;
    expect(chip.getAttribute('title')).toBe('Esta plata la puso: La quesera');
  });
});
