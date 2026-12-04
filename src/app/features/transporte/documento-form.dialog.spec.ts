import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, Subject, of } from 'rxjs';

import { EstadoCajaTurbo, Vehiculo, VehiculoDocumento } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { DocumentoFormData, DocumentoFormDialog } from './documento-form.dialog';
import { VehiculoDocumentosService } from './vehiculo-documentos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * Un documento pagado por el chofer o por la quesera TIENE que traer su fecha de expedición: el
 * servidor cuenta el documento en la cuenta de la turbo ese día, y sin ella la deuda desaparecería.
 * Acá se comprueba que el formulario lo pide ANTES de dejar guardar (y no lo pide cuando no hace falta).
 */

const ESTADO: EstadoCajaTurbo = {
  hasta: null,
  vehiculo_id: 'veh-1',
  caja: '0',
  deudas: [],
  total_deuda: '0',
  por_cobrar: '0',
  posicion_neta: '0',
};

const GUARDADO = { id: 'd-1' } as VehiculoDocumento;

class DocumentosFalso {
  create = jasmine.createSpy('create').and.callFake((): Observable<VehiculoDocumento> => of(GUARDADO));
  update = jasmine.createSpy('update').and.callFake((): Observable<VehiculoDocumento> => of(GUARDADO));
}

const LA_TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La Turbo' } as Vehiculo;
const LA_OTRA = { id: 'veh-2', placa: 'XYZ789', nombre: 'La Otra' } as Vehiculo;

/** Un SOAT ya guardado, para los casos de «Editar documento». */
const SOAT = {
  id: 'd-9',
  vehiculo_id: 'veh-1',
  tipo: 'soat',
  numero: '123',
  descripcion: null,
  fecha_expedicion: '2026-07-05',
  fecha_vencimiento: '2027-07-05',
  valor: '100000',
  pagado_por: 'caja',
  pagado_por_nombre: null,
} as unknown as VehiculoDocumento;

describe('DocumentoFormDialog: fecha de expedición cuando paga otro', () => {
  let fixture: ComponentFixture<DocumentoFormDialog>;
  let dialogo: DocumentoFormDialog;
  let documentos: DocumentosFalso;
  let fondo: Subject<MouseEvent>;
  let teclas: Subject<KeyboardEvent>;
  let cerrar: jasmine.Spy;
  /** Los vehículos activos que devuelve el servidor (de fábrica, solo la turbo). */
  let vehiculosActivos: Vehiculo[];

  beforeEach(() => {
    vehiculosActivos = [LA_TURBO];
  });

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const abrir = async (data: DocumentoFormData): Promise<void> => {
    documentos = new DocumentosFalso();
    fondo = new Subject<MouseEvent>();
    teclas = new Subject<KeyboardEvent>();
    cerrar = jasmine.createSpy('close');
    await TestBed.configureTestingModule({
      imports: [DocumentoFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => fondo.asObservable(),
            keydownEvents: () => teclas.asObservable(),
            close: cerrar,
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: VehiculoDocumentosService, useValue: documentos },
        {
          provide: VehiculosService,
          useValue: {
            list: () => of({ items: vehiculosActivos, total: vehiculosActivos.length }),
          },
        },
        { provide: CajaTurboService, useValue: { estado: () => of(ESTADO) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DocumentoFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  /** Un SOAT con todo lo obligatorio, y SIN fecha de expedición. */
  const llenarSinExpedicion = async (valor: number): Promise<void> => {
    dialogo.form.patchValue({
      tipo: 'soat',
      fecha_vencimiento: new Date(2027, 6, 5),
      valor,
    });
    await estabilizar();
  };

  const elegir = async (quien: 'caja' | 'conductor' | 'quesera' | 'proveedor'): Promise<void> => {
    dialogo.form.controls.pagado_por.setValue(quien);
    if (quien === 'conductor') dialogo.form.controls.pagado_por_nombre.setValue('Yojan');
    if (quien === 'proveedor') dialogo.form.controls.pagado_por_nombre.setValue('Seguros El Llano');
    await estabilizar();
  };

  const botonGuardar = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

  it('pagado por la caja, la expedición sigue siendo opcional', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);

    expect(dialogo.expedicionObligatoria()).toBeFalse();
    expect(botonGuardar().disabled).toBeFalse();
  });

  for (const quien of ['quesera', 'conductor', 'proveedor'] as const) {
    it(`pagado por ${quien}, sin expedición no deja guardar, y con ella sí`, async () => {
      await abrir({ vehiculoId: 'veh-1' });
      await llenarSinExpedicion(100000);
      await elegir(quien);

      expect(dialogo.expedicionObligatoria()).toBeTrue();
      expect(dialogo.form.controls.fecha_expedicion.valid).toBeFalse();
      expect(botonGuardar().disabled).toBeTrue();
      await dialogo.guardar();
      expect(documentos.create).not.toHaveBeenCalled();

      dialogo.form.controls.fecha_expedicion.setValue(new Date(2026, 6, 5));
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(documentos.create.calls.mostRecent().args[0].fecha_expedicion).toBe('2026-07-05');
    });
  }

  it('la pista de la expedición dice para qué es: cuándo se pagó o, si quedó fiado, desde cuándo se debe', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);
    expect(dialogo.ayudaExpedicion()).toBe('Con ella, el valor entra al resumen');

    await elegir('quesera');
    expect(dialogo.ayudaExpedicion()).toBe('Obligatoria: de ahí se sabe cuándo se pagó');

    await elegir('proveedor');
    expect(dialogo.ayudaExpedicion()).toBe('Obligatoria: de ahí se sabe desde cuándo se debe');
    expect(fixture.nativeElement.textContent).toContain('de ahí se sabe desde cuándo se debe');
  });

  it('un documento fiado sin a quién se le debe no deja guardar; con el nombre, viaja', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);
    dialogo.form.controls.fecha_expedicion.setValue(new Date(2026, 6, 5));
    dialogo.form.controls.pagado_por.setValue('proveedor');
    await estabilizar();
    expect(botonGuardar().disabled).toBeTrue();

    dialogo.form.controls.pagado_por_nombre.setValue(' Seguros  El Llano ');
    await estabilizar();
    expect(botonGuardar().disabled).toBeFalse();
    await dialogo.guardar();
    const cuerpo = documentos.create.calls.mostRecent().args[0];
    expect(cuerpo.pagado_por).toBe('proveedor');
    expect(cuerpo.pagado_por_nombre).toBe('Seguros El Llano');
  });

  it('si el valor es cero no hay plata de por medio y no se exige', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(0);
    await elegir('quesera');

    expect(dialogo.expedicionObligatoria()).toBeFalse();
    expect(botonGuardar().disabled).toBeFalse();
  });

  it('REGRESIÓN: si se elige a la quesera y luego se vuelve a la caja, «Guardar» vuelve a funcionar', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);

    await elegir('quesera');
    expect(botonGuardar().disabled).toBeTrue();

    await elegir('caja');
    expect(dialogo.expedicionObligatoria()).toBeFalse();
    expect(botonGuardar().disabled).toBeFalse();
  });

  it('el número admite lo mismo que el servidor (50 caracteres): con más no deja guardar', async () => {
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);

    dialogo.form.controls.numero.setValue('9'.repeat(50));
    await estabilizar();
    expect(botonGuardar().disabled).toBeFalse();

    dialogo.form.controls.numero.setValue('9'.repeat(51));
    await estabilizar();
    expect(dialogo.form.controls.numero.hasError('maxlength')).toBeTrue();
    expect(botonGuardar().disabled).toBeTrue();
  });

  it('REGRESIÓN: ya guardado, tocar afuera o Escape cierra como «guardado» sin preguntar por cambios', async () => {
    const preguntar = spyOn(window, 'confirm').and.returnValue(true);
    await abrir({ vehiculoId: 'veh-1' });
    await llenarSinExpedicion(100000);
    dialogo.form.markAsDirty(); // lo que deja el usuario al escribir
    await dialogo.guardar();
    await estabilizar();
    expect(fixture.nativeElement.textContent).toContain('Documento guardado');

    fondo.next(new MouseEvent('click'));
    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(preguntar).not.toHaveBeenCalled();
    expect(cerrar).toHaveBeenCalledWith(true);
    expect(cerrar.calls.allArgs().every(([resultado]) => resultado === true)).toBeTrue();
  });

  // ------------------------------------------------------------------ el vehículo
  describe('el vehículo', () => {
    const selectorVehiculo = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('app-select-buscable');

    it('con un solo vehículo no pregunta cuál: queda elegido, el campo no se pinta y viaja igual', async () => {
      await abrir({});
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');
      expect(dialogo.mostrarVehiculo()).toBeFalse();
      expect(selectorVehiculo()).toBeNull();

      await llenarSinExpedicion(100000);
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(documentos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-1');
    });

    it('con dos vehículos sí lo pregunta, y sin elegir no deja guardar', async () => {
      vehiculosActivos = [LA_TURBO, LA_OTRA];
      await abrir({});
      await llenarSinExpedicion(100000);

      expect(selectorVehiculo()).not.toBeNull();
      expect(dialogo.form.controls.vehiculo_id.value).toBeNull();
      expect(botonGuardar().disabled).toBeTrue();

      dialogo.form.controls.vehiculo_id.setValue('veh-2');
      await estabilizar();
      expect(botonGuardar().disabled).toBeFalse();
      await dialogo.guardar();
      expect(documentos.create.calls.mostRecent().args[0].vehiculo_id).toBe('veh-2');
    });

    it('al editar el documento de un vehículo que ya no está activo, el campo se muestra', async () => {
      await abrir({ item: { ...SOAT, vehiculo_id: 'veh-viejo' } as VehiculoDocumento });
      expect(selectorVehiculo()).not.toBeNull();
      expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-viejo');
    });

    it('al editar uno de la turbo (el único vehículo) tampoco lo pregunta, y lo manda igual', async () => {
      await abrir({ item: SOAT });
      expect(selectorVehiculo()).toBeNull();
      await dialogo.guardar();
      const [id, cuerpo] = documentos.update.calls.mostRecent().args;
      expect(id).toBe('d-9');
      expect(cuerpo.vehiculo_id).toBe('veh-1');
    });
  });

  // ------------------------------------------------------------------ menos texto a la vista
  describe('las pistas', () => {
    const pistas = (): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll('mat-hint') as NodeListOf<HTMLElement>).map((h) =>
        (h.textContent ?? '').trim(),
      );

    it('al registrar uno nuevo solo quedan la de la expedición y la de quién puso la plata', async () => {
      await abrir({});
      expect(pistas()).toEqual(['Con ella, el valor entra al resumen', 'Sale de la caja de la turbo.']);
      // El número dice qué es dentro del campo, no con un renglón «Opcional; …» debajo.
      const numero = fixture.nativeElement.querySelector('input[formcontrolname="numero"]') as HTMLInputElement;
      expect(numero.placeholder).toBe('Nº de la póliza o del recibo');
      expect(fixture.nativeElement.textContent).not.toContain('Opcional');
    });

    it('al editar, la fecha de vencimiento recuerda que para renovar se registra uno nuevo', async () => {
      await abrir({ item: SOAT });
      expect(pistas()).toContain('Para renovar, registre uno nuevo');
    });

    it('si la expedición se vuelve obligatoria lo dice con las palabras del servidor', async () => {
      await abrir({});
      await llenarSinExpedicion(100000);
      await elegir('quesera');
      expect(pistas()).toContain('Obligatoria: de ahí se sabe cuándo se pagó');
    });

    it('cómo cuenta el valor va plegado (cerrado), y el texto sigue en el diálogo', async () => {
      await abrir({});
      const plegado = fixture.nativeElement.querySelector('details.explicacion') as HTMLDetailsElement | null;
      expect(plegado).not.toBeNull();
      expect(plegado!.open).toBeFalse();
      expect((plegado!.querySelector('summary')?.textContent ?? '').trim()).toBe('¿Cómo cuenta el valor?');
      const texto = (plegado!.textContent ?? '').replace(/\s+/g, ' ');
      expect(texto).toContain('Como documento, no como gasto del vehículo');
      expect(texto).toContain('Sin esa fecha no entra al resumen ni sale de la caja');
    });
  });
});
