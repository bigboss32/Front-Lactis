import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of, throwError } from 'rxjs';

import { EstadoCajaTurbo, Pagador } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { MENSAJE_FALTA_PROVEEDOR, PagadorCampos, nombreDeChoferObligatorio } from './pagador-campos';
import { PagoChip } from './pago-chip';

const ESTADO: EstadoCajaTurbo = {
  hasta: null,
  vehiculo_id: 'veh-1',
  caja: '0',
  deudas: [
    { contraparte: 'quesera', nombre: null, prestado: '1', gastos_pagados: '0', pagado: '0', saldo: '1' },
    { contraparte: 'conductor', nombre: 'Yojan Pérez', prestado: '0', gastos_pagados: '5', pagado: '0', saldo: '5' },
    { contraparte: 'conductor', nombre: 'Carlos', prestado: '0', gastos_pagados: '7', pagado: '0', saldo: '7' },
    { contraparte: 'proveedor', nombre: 'Bomba Texaco', prestado: '0', gastos_pagados: '9', pagado: '9', saldo: '0' },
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
      [proveedorSugerido]="taller()"
    />
  `,
})
class Anfitrion {
  pagadoPor = new FormControl<Pagador>('caja', { nonNullable: true });
  nombre = new FormControl('', { nonNullable: true });
  readonly vehiculoId = signal<string | null>('veh-1');
  readonly conductor = signal<string | null>('Yojan Pérez');
  readonly taller = signal<string | null>(null);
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

  const campoProveedor = (): HTMLInputElement | null =>
    fixture.nativeElement.querySelector('.campo-nombre-proveedor input');

  const textoDe = (selector: string): string =>
    ((fixture.nativeElement.querySelector(selector) as HTMLElement | null)?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();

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

  it('si pagó el conductor pide su nombre, empezando por el conductor del viaje', async () => {
    await armar();
    await elegir('conductor');

    expect(campoNombre()).not.toBeNull();
    expect(host.nombre.value).toBe('Yojan Pérez');
    expect(host.nombre.valid).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('La turbo le queda debiendo este valor al conductor');
    // La cuenta se dice una vez, bajo el selector: el campo del nombre no la repite.
    expect(fixture.nativeElement.querySelectorAll('mat-hint').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.campo-nombre-chofer mat-hint')).toBeNull();
    // El campo se llama con la palabra de siempre: «conductor», nunca «chofer».
    expect(textoDe('.campo-nombre-chofer')).toContain('Nombre del conductor');
    expect(fixture.nativeElement.textContent).not.toContain('chofer');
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

  it('el nombre del conductor no puede quedar vacío ni de puros espacios', async () => {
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

  it('al editar algo que ya pagó el conductor conserva su nombre', async () => {
    await armar((h) => {
      h.pagadoPor.setValue('conductor');
      h.nombre.setValue('Carlos');
    });
    expect(host.nombre.value).toBe('Carlos');
    expect(host.nombre.valid).toBeTrue();
    expect(campoNombre()).not.toBeNull();
  });

  it('al editar algo del conductor SIN nombre guardado, no lo da por bueno', async () => {
    await armar((h) => h.pagadoPor.setValue('conductor'));
    expect(host.nombre.valid).toBeFalse();
  });

  it('sugiere al conductor del viaje y a los conductores a quienes la turbo ya les debe, sin repetir', async () => {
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

  describe('fiado: la turbo quedó debiendo', () => {
    it('se ofrece como «Fiado: la turbo quedó debiendo», después de las opciones de siempre', async () => {
      await armar();
      const campos = fixture.debugElement.query(By.directive(PagadorCampos))
        .componentInstance as PagadorCampos;
      expect(campos.opciones).toEqual([
        { valor: 'caja', etiqueta: 'Caja de la turbo' },
        { valor: 'conductor', etiqueta: 'El conductor, de su bolsillo' },
        { valor: 'quesera', etiqueta: 'La quesera' },
        { valor: 'proveedor', etiqueta: 'Fiado: la turbo quedó debiendo' },
      ]);
    });

    it('pregunta a quién se le quedó debiendo, con su ejemplo, y NO lo llena con el conductor del viaje', async () => {
      await armar();
      await elegir('proveedor');

      expect(campoNombre()).toBeNull();
      expect(campoProveedor()).not.toBeNull();
      expect(textoDe('.campo-nombre-proveedor')).toContain('¿A quién se le quedó debiendo?');
      // El ejemplo va dentro del campo (texto de ejemplo), no como un renglón más debajo.
      expect(campoProveedor()!.placeholder).toBe('Ej.: Bomba Texaco, Taller Don José');
      expect(fixture.nativeElement.querySelector('.campo-nombre-proveedor mat-hint')).toBeNull();
      expect(host.nombre.value).toBe('');
      expect(host.nombre.valid).toBeFalse();
      expect(
        fixture.nativeElement.querySelector('.campo-nombre-proveedor .mat-mdc-form-field-required-marker'),
      ).not.toBeNull();
      expect(fixture.nativeElement.textContent).toContain('No sale de la caja');
      expect(fixture.nativeElement.textContent).toContain('a quien se lo fió');
    });

    it('a quién es obligatorio: vacío o de puros espacios no pasa, y lo dice con las palabras del servidor', async () => {
      await armar();
      await elegir('proveedor');

      host.nombre.setValue('   ');
      host.nombre.markAsTouched();
      await estabilizar();
      expect(host.nombre.valid).toBeFalse();
      expect(textoDe('.campo-nombre-proveedor')).toContain(MENSAJE_FALTA_PROVEEDOR);

      host.nombre.setValue('Bomba Texaco');
      await estabilizar();
      expect(host.nombre.valid).toBeTrue();
      expect(textoDe('.campo-nombre-proveedor')).not.toContain(MENSAJE_FALTA_PROVEEDOR);
    });

    it('el nombre del conductor no pasa a lo fiado, ni el del proveedor al conductor', async () => {
      await armar();
      await elegir('conductor');
      expect(host.nombre.value).toBe('Yojan Pérez');

      await elegir('proveedor');
      expect(host.nombre.value).toBe('');
      expect(host.nombre.valid).toBeFalse();

      host.nombre.setValue('Bomba Texaco');
      await elegir('conductor');
      // Vuelve a arrancar con el conductor del viaje, no se queda con «Bomba Texaco».
      expect(host.nombre.value).toBe('Yojan Pérez');
      expect(host.nombre.valid).toBeTrue();
    });

    it('al pasar de lo fiado a la caja o a la quesera borra el nombre y deja guardar', async () => {
      await armar();
      await elegir('proveedor');
      host.nombre.setValue('Bomba Texaco');

      await elegir('caja');
      expect(campoProveedor()).toBeNull();
      expect(host.nombre.value).toBe('');
      expect(host.nombre.errors).toBeNull();

      await elegir('proveedor');
      await elegir('quesera');
      expect(host.nombre.value).toBe('');
      expect(host.nombre.valid).toBeTrue();
    });

    it('al editar algo que quedó fiado conserva a quién se le debe', async () => {
      await armar((h) => {
        h.pagadoPor.setValue('proveedor');
        h.nombre.setValue('Taller Don José');
      });
      expect(host.nombre.value).toBe('Taller Don José');
      expect(host.nombre.valid).toBeTrue();
      expect(campoProveedor()).not.toBeNull();
    });

    it('al editar algo fiado SIN nombre guardado, no lo da por bueno', async () => {
      await armar((h) => h.pagadoPor.setValue('proveedor'));
      expect(host.nombre.valid).toBeFalse();
    });

    it('sugiere el taller y a quienes ya le han fiado a la turbo; nunca al conductor', async () => {
      await armar((h, c) => {
        h.taller.set('Taller Don José');
        c.respuesta = of({
          ...ESTADO,
          deudas: [
            ...ESTADO.deudas,
            { ...ESTADO.deudas[3], nombre: 'BOMBA  texaco' }, // la misma bomba escrita distinto
            { ...ESTADO.deudas[3], nombre: 'Llantera El Paso', saldo: '50' },
          ],
        });
      });
      await elegir('proveedor');
      expect(sugerencias()).toEqual(['Taller Don José', 'Bomba Texaco', 'Llantera El Paso']);
    });

    it('si la consulta falla, lo fiado se escribe a mano igual', async () => {
      await armar((_, c) => {
        c.respuesta = throwError(() => new Error('sin red'));
      });
      await elegir('proveedor');
      expect(sugerencias()).toEqual([]);
      host.nombre.setValue('Bomba Texaco');
      expect(host.nombre.valid).toBeTrue();
    });
  });

  it('una sola pista, de un renglón, que dice qué pasa con la plata en cada opción', async () => {
    await armar();
    const campos = fixture.debugElement.query(By.directive(PagadorCampos))
      .componentInstance as PagadorCampos;
    const esperadas: Record<Pagador, string> = {
      caja: 'Sale de la caja de la turbo.',
      conductor: 'La turbo le queda debiendo este valor al conductor.',
      quesera: 'La turbo le queda debiendo este valor a la quesera.',
      proveedor: 'No sale de la caja: la turbo le queda debiendo a quien se lo fió.',
    };
    for (const quien of Object.keys(esperadas) as Pagador[]) {
      await elegir(quien);
      expect(campos.ayuda()).toBe(esperadas[quien]);
      // Cabe en un renglón bajo el selector del PC.
      expect(campos.ayuda().length).toBeLessThanOrEqual(70);
      const pistas = fixture.nativeElement.querySelectorAll('mat-hint') as NodeListOf<HTMLElement>;
      expect(pistas.length).withContext(quien).toBe(1);
      expect((pistas[0].textContent ?? '').trim()).toBe(esperadas[quien]);
    }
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

  it('dice «Conductor: nombre» si lo puso el conductor, y «La quesera» si la quesera', () => {
    expect(pintar('conductor', 'Yojan')).toBe('Conductor: Yojan');
    expect(pintar('conductor', null)).toBe('El conductor');
    expect(pintar('quesera', null)).toBe('La quesera');
  });

  it('explica al pasar el mouse que esa plata se le debe devolver', () => {
    pintar('quesera', null);
    const chip = fixture.nativeElement.querySelector('.chip-pago') as HTMLElement;
    expect(chip.getAttribute('title')).toBe('Esta plata la puso: La quesera');
  });

  it('lo fiado dice «Quedó fiado: nombre» y al pasar el mouse no dice que alguien puso la plata', () => {
    expect(pintar('proveedor', 'Bomba Texaco')).toBe('Quedó fiado: Bomba Texaco');
    const chip = fixture.nativeElement.querySelector('.chip-pago') as HTMLElement;
    const titulo = chip.getAttribute('title') ?? '';
    expect(titulo).toContain('Quedó debiendo a Bomba Texaco (fiado)');
    expect(titulo).not.toContain('la puso');
  });
});
