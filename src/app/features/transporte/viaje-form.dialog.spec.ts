import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, Observable, of, throwError } from 'rxjs';

import { Page, SugerenciaConductorTransporte, SugerenciasConductoresTransporte, Vehiculo, Viaje } from '../../core/models';
import { TelegramService } from './telegram.service';
import { VehiculosService } from './vehiculos.service';
import { ViajeFormData, ViajeFormDialog } from './viaje-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * El odómetro de salida se escribe como todo lo demás («130.000» son 130.000 km, no 130) y las
 * observaciones no pasan del tope del servidor (500). Con un solo vehículo no se pregunta cuál.
 */
const LA_TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo', odometro_actual: '130000.00' } as Vehiculo;
const LA_OTRA = { id: 'veh-2', placa: 'XYZ789', nombre: 'La otra', odometro_actual: '5000.00' } as Vehiculo;

const pagina = (items: Vehiculo[]): Observable<Page<Vehiculo>> =>
  of({ items, total: items.length, page: 1, page_size: 100, pages: 1 });

/** Las sugerencias del «Conductor» (GET /transporte/conductores/sugerencias). */
const sugerencias = (conductores: SugerenciaConductorTransporte[]): Observable<SugerenciasConductoresTransporte> =>
  of({ conductores });
const PEDRO_VINCULADO: SugerenciaConductorTransporte = { nombre: 'Pedro Pérez', vinculado: true, tiene_viajes: true };
const YOJAN_SIN_TELEGRAM: SugerenciaConductorTransporte = { nombre: 'Yojan', vinculado: false, tiene_viajes: true };

describe('ViajeFormDialog', () => {
  let fixture: ComponentFixture<ViajeFormDialog>;
  let dialogo: ViajeFormDialog;
  let crear: jasmine.Spy;
  let actualizar: jasmine.Spy;

  const abrir = async (
    vehiculos: Observable<Page<Vehiculo>> = pagina([LA_TURBO]),
    data: ViajeFormData | null = null,
    conductores: Observable<SugerenciasConductoresTransporte> = sugerencias([]),
  ): Promise<void> => {
    crear = jasmine.createSpy('create').and.returnValue(of({ id: 'v-9' }));
    actualizar = jasmine.createSpy('update').and.returnValue(of({ id: 'v-1' }));
    await TestBed.configureTestingModule({
      imports: [ViajeFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: data },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => EMPTY,
            close: jasmine.createSpy('close'),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: VehiculosService, useValue: { list: () => vehiculos } },
        { provide: ViajesService, useValue: { create: crear, update: actualizar } },
        { provide: TelegramService, useValue: { sugerenciasConductores: () => conductores } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeFormDialog);
    dialogo = fixture.componentInstance;
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const campoOdometro = (): HTMLInputElement =>
    raiz().querySelector<HTMLInputElement>('input[formcontrolname="odometro_salida"]')!;

  const selectorVehiculo = (): HTMLElement | null => raiz().querySelector('app-select-buscable');

  it('sugiere el odómetro del vehículo con puntos de miles', async () => {
    await abrir();
    expect(dialogo.form.controls.odometro_salida.value).toBe(130000);
    expect(campoOdometro().value).toBe('130.000');
  });

  it('«130.500» escrito son 130.500 km y así se mandan', async () => {
    await abrir();
    campoOdometro().value = '130.500';
    campoOdometro().dispatchEvent(new Event('input'));
    expect(dialogo.form.controls.odometro_salida.value).toBe(130500);

    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    await dialogo.guardar();
    const payload = crear.calls.mostRecent().args[0] as { odometro_salida: number | null };
    expect(payload.odometro_salida).toBe(130500);
  });

  it('las observaciones no pasan de 500 letras, el tope del servidor', async () => {
    await abrir();
    const area = raiz().querySelector('textarea');
    expect(area?.getAttribute('maxlength')).toBe('500');
  });

  // ------------------------------------------------------------------ el vehículo
  it('con un solo vehículo no pregunta cuál: queda elegido, el campo no se pinta y viaja igual', async () => {
    await abrir();

    expect(dialogo.mostrarVehiculo()).toBeFalse();
    expect(selectorVehiculo()).toBeNull();
    expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-1');

    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    await dialogo.guardar();
    expect(crear.calls.mostRecent().args[0].vehiculo_id).toBe('veh-1');
  });

  it('con dos vehículos sí lo pregunta, y sin elegir no deja guardar', async () => {
    await abrir(pagina([LA_TURBO, LA_OTRA]));

    expect(dialogo.mostrarVehiculo()).toBeTrue();
    expect(selectorVehiculo()).not.toBeNull();
    expect(dialogo.form.controls.vehiculo_id.value).toBeNull();

    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    expect(dialogo.form.valid).toBeFalse();
    await dialogo.guardar();
    expect(crear).not.toHaveBeenCalled();

    dialogo.form.controls.vehiculo_id.setValue('veh-2');
    await dialogo.guardar();
    expect(crear.calls.mostRecent().args[0].vehiculo_id).toBe('veh-2');
  });

  it('al editar un viaje de un vehículo que ya no está activo, el campo se muestra', async () => {
    const viaje = {
      id: 'v-1',
      vehiculo_id: 'veh-viejo',
      fecha_salida: '2026-11-23',
      origen: 'Nápoles',
      destino: 'Bogotá',
      conductor_nombre: null,
      pago_conductor: '0',
      odometro_salida: null,
      observaciones: null,
    } as unknown as Viaje;
    await abrir(pagina([LA_TURBO]), { item: viaje });

    expect(selectorVehiculo()).not.toBeNull();
    expect(dialogo.form.controls.vehiculo_id.value).toBe('veh-viejo');
  });

  it('al editar un viaje de la turbo (el único vehículo) tampoco lo pregunta, y lo manda igual', async () => {
    const viaje = {
      id: 'v-1',
      vehiculo_id: 'veh-1',
      fecha_salida: '2026-11-23',
      origen: 'Nápoles',
      destino: 'Bogotá',
      conductor_nombre: 'Yojan',
      pago_conductor: '200000',
      odometro_salida: '54780',
      observaciones: null,
    } as unknown as Viaje;
    await abrir(pagina([LA_TURBO]), { item: viaje });

    expect(selectorVehiculo()).toBeNull();
    await dialogo.guardar();
    const [id, payload] = actualizar.calls.mostRecent().args;
    expect(id).toBe('v-1');
    expect(payload.vehiculo_id).toBe('veh-1');
  });

  it('si la lista de vehículos no carga, el campo se muestra (no se esconde lo que falta)', async () => {
    await abrir(throwError(() => new Error('sin red')));
    expect(selectorVehiculo()).not.toBeNull();
  });

  it('dos pistas: el nombre del conductor siempre igual y el pago al conductor (no anotarlo otra vez como gasto)', async () => {
    await abrir();
    const pistas = Array.from(raiz().querySelectorAll('mat-hint')).map((h) => (h.textContent ?? '').trim());
    expect(pistas).toEqual([
      'Escríbalo siempre igual: lo que se le debe se junta por el nombre.',
      'Sale de la caja y cuenta como gasto del viaje.',
    ]);
  });

  it('si el vehículo le queda debiendo el pago desde una fecha, la pista lo dice según la fecha de salida', async () => {
    const DEBE = { ...LA_TURBO, pago_conductor_se_debe_desde: '2026-12-01' } as Vehiculo;
    await abrir(pagina([DEBE]));
    const pistaPago = (): string =>
      (Array.from(raiz().querySelectorAll('mat-hint')).pop()?.textContent ?? '').trim();
    dialogo.form.controls.fecha_salida.setValue(new Date(2026, 11, 3));
    fixture.detectChanges();
    expect(pistaPago()).toBe('Se le queda debiendo (se paga en «Caja y deudas») y cuenta como gasto del viaje.');
    // Un viaje que salió antes de esa fecha sí lo pagó de la caja.
    dialogo.form.controls.fecha_salida.setValue(new Date(2026, 10, 28));
    fixture.detectChanges();
    expect(pistaPago()).toBe('Sale de la caja y cuenta como gasto del viaje.');
  });

  it('el campo del pago se llama «Pago al conductor» y la pista del nombre va en el campo Conductor', async () => {
    await abrir();
    const etiquetas = Array.from(raiz().querySelectorAll('mat-label')).map((l) => (l.textContent ?? '').trim());
    expect(etiquetas).toContain('Pago al conductor');
    expect(etiquetas).not.toContain('Pago del conductor');
    const campoConductor = raiz()
      .querySelector('input[formcontrolname="conductor_nombre"]')!
      .closest('mat-form-field')!;
    expect((campoConductor.querySelector('mat-label')?.textContent ?? '').trim()).toBe('Conductor');
    expect((campoConductor.querySelector('mat-hint')?.textContent ?? '').trim()).toBe(
      'Escríbalo siempre igual: lo que se le debe se junta por el nombre.',
    );
  });

  // ------------------------------------------------------------ viáticos
  const viajeConConductor = (extra: Partial<Viaje> = {}): Viaje =>
    ({
      id: 'v-1',
      vehiculo_id: 'veh-1',
      fecha_salida: '2026-11-23',
      origen: 'Nápoles',
      destino: 'Bogotá',
      conductor_nombre: 'Yojan Pérez',
      pago_conductor: '200000',
      odometro_salida: null,
      observaciones: null,
      ...extra,
    }) as unknown as Viaje;

  it('con viáticos anotados no deja quitar el conductor (el servidor lo rechaza) y dice por qué', async () => {
    await abrir(pagina([LA_TURBO]), {
      item: viajeConConductor({ viaticos_entregados: '300000.00', viaticos_gastados: '0.00', viaticos_devueltos: '0.00' }),
    });
    const control = dialogo.form.controls.conductor_nombre;
    expect(control.valid).toBeTrue();
    control.setValue('   ');
    control.markAsTouched();
    fixture.detectChanges();
    expect(control.hasError('conViaticos')).toBeTrue();
    expect(dialogo.form.valid).toBeFalse();
    expect((raiz().querySelector('mat-error')?.textContent ?? '').trim()).toBe(
      'No se puede quitar el conductor: este viaje tiene viáticos anotados a su nombre.',
    );
    await dialogo.guardar();
    expect(actualizar).not.toHaveBeenCalled();

    // Cambiarlo por otro sí se puede (lo de los viáticos pasa a su nombre).
    control.setValue('Don Luis');
    expect(dialogo.form.valid).toBeTrue();
  });

  it('sin viáticos (o con un servidor de antes) el conductor se puede dejar vacío, como siempre', async () => {
    await abrir(pagina([LA_TURBO]), {
      item: viajeConConductor({ viaticos_entregados: '0.00', viaticos_gastados: '0.00', viaticos_devueltos: '0.00' }),
    });
    dialogo.form.controls.conductor_nombre.setValue('');
    expect(dialogo.form.valid).toBeTrue();
    TestBed.resetTestingModule();
    await abrir(pagina([LA_TURBO]), { item: viajeConConductor() });
    dialogo.form.controls.conductor_nombre.setValue('');
    expect(dialogo.form.valid).toBeTrue();
  });

  // ------------------------------------------------- conductor y Telegram (U0)
  const escribirConductor = (nombre: string): void => {
    const input = raiz().querySelector<HTMLInputElement>('input[formcontrolname="conductor_nombre"]')!;
    input.value = nombre;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const pistaConductor = (): string =>
    (
      raiz().querySelector('input[formcontrolname="conductor_nombre"]')!.closest('mat-form-field')!.querySelector('mat-hint')
        ?.textContent ?? ''
    ).trim();

  it('«Conductor» autocompleta con los nombres de los viajes y de los vinculados, y acepta uno nuevo', async () => {
    await abrir(pagina([LA_TURBO]), null, sugerencias([PEDRO_VINCULADO, YOJAN_SIN_TELEGRAM]));
    const input = raiz().querySelector<HTMLInputElement>('input[formcontrolname="conductor_nombre"]')!;
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(dialogo.conductoresFiltrados().map((s) => s.nombre)).toEqual(['Pedro Pérez', 'Yojan']);

    escribirConductor('  PEDRO ');
    expect(dialogo.conductoresFiltrados().map((s) => s.nombre)).toEqual(['Pedro Pérez']);

    // Un nombre que no está en la lista se guarda igual: el campo no se vuelve obligatorio.
    escribirConductor('Don Luis');
    expect(dialogo.conductoresFiltrados()).toEqual([]);
    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    await dialogo.guardar();
    expect(crear.calls.mostRecent().args[0].conductor_nombre).toBe('Don Luis');
  });

  it('si lo escrito no es el nombre de ningún vinculado, avisa con el más parecido (y deja guardar)', async () => {
    await abrir(pagina([LA_TURBO]), null, sugerencias([PEDRO_VINCULADO, YOJAN_SIN_TELEGRAM]));
    // «Peres» con s: no es el mismo nombre para el bot (sí lo sería «Perez» sin tilde).
    escribirConductor('Pedro Peres');
    expect(pistaConductor()).toBe(
      'Ojo: ningún conductor vinculado a Telegram se llama así. Si es Pedro Pérez, escríbalo igual para que el bot le anote los gastos.',
    );
    dialogo.form.patchValue({ origen: 'Nápoles', destino: 'Cali' });
    expect(dialogo.form.valid).toBeTrue();
    await dialogo.guardar();
    expect(crear).toHaveBeenCalled();
  });

  it('no avisa si el bot sí encuentra al conductor (mismo nombre, o «Don Pedro» con un solo Pedro vinculado)', async () => {
    await abrir(pagina([LA_TURBO]), null, sugerencias([PEDRO_VINCULADO, YOJAN_SIN_TELEGRAM]));
    const normal = 'Escríbalo siempre igual: lo que se le debe se junta por el nombre.';
    escribirConductor('pedro  pérez');
    expect(pistaConductor()).toBe(normal);
    escribirConductor('Don Pedro');
    expect(pistaConductor()).toBe(normal);
    escribirConductor('');
    expect(pistaConductor()).toBe(normal);
  });

  it('«Pedro Perez» sin tilde no avisa: el bot compara sin tildes y sí encuentra a «Pedro Pérez»', async () => {
    await abrir(pagina([LA_TURBO]), null, sugerencias([PEDRO_VINCULADO, YOJAN_SIN_TELEGRAM]));
    escribirConductor('Pedro Perez');
    expect(dialogo.avisoTelegram()).toBeNull();
    expect(pistaConductor()).toBe('Escríbalo siempre igual: lo que se le debe se junta por el nombre.');
    escribirConductor('PEDRO PEREZ');
    expect(dialogo.avisoTelegram()).toBeNull();
    escribirConductor('Doña Pedro Perez');
    expect(dialogo.avisoTelegram()).toBeNull();
  });

  it('sin vinculados, o si las sugerencias no cargan, no avisa nada y se escribe a mano', async () => {
    await abrir(pagina([LA_TURBO]), null, sugerencias([YOJAN_SIN_TELEGRAM]));
    escribirConductor('Cualquiera');
    expect(dialogo.avisoTelegram()).toBeNull();
    TestBed.resetTestingModule();
    await abrir(pagina([LA_TURBO]), null, throwError(() => new Error('sin red')));
    escribirConductor('Cualquiera');
    expect(dialogo.avisoTelegram()).toBeNull();
    expect(dialogo.conductoresFiltrados()).toEqual([]);
  });
});
