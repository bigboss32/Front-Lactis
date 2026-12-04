import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ViajeDetalle, ViajeServicio } from '../../core/models';
import { ClientesService } from '../clientes/clientes.service';
import { ConfirmData, ConfirmDialog } from '../../shared/confirm-dialog';
import { pesosExactos } from '../../shared/pipes';
import { VehiculosService } from './vehiculos.service';
import { ViajeServicioFormData, ViajeServicioFormDialog } from './viaje-servicio-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * Varios productos en un mismo flete («200 cajas de tomate a $5.000 + 30 kg de queso a $1.200»):
 * el formulario de productos, lo que se manda al servidor y que el queso propio y los fletes de
 * antes sigan con el formulario de siempre.
 */

const VIAJE = { id: 'viaje-1', vehiculo_id: 'veh-1' } as ViajeDetalle;

function viajesFalso() {
  return {
    agregarServicio: jasmine.createSpy('agregarServicio').and.callFake(() => of({})),
    actualizarServicio: jasmine.createSpy('actualizarServicio').and.callFake(() => of({})),
  };
}

/** Un flete de antes: un solo renglón por kilo, sin productos. */
function fleteDeAntes(): ViajeServicio {
  return {
    id: 's-1',
    sentido: 'ida',
    tipo_cobro: 'por_kilo',
    es_interno: false,
    cliente_id: null,
    cliente_nombre: 'Doña Rosa',
    descripcion: 'Queso',
    kilos: '116',
    tarifa_kilo: '1200',
    valor_total: '139200',
    abonado: '0',
    saldo: '139200',
    observaciones: null,
    abonos: [],
    lineas: [],
  } as unknown as ViajeServicio;
}

describe('ViajeServicioFormDialog: productos del flete', () => {
  let fixture: ComponentFixture<ViajeServicioFormDialog>;
  let dialogo: ViajeServicioFormDialog;

  const abrir = async (
    viajes: ReturnType<typeof viajesFalso>,
    data: Partial<ViajeServicioFormData> = {},
  ): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [ViajeServicioFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: { viaje: VIAJE, ...data } },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => EMPTY,
            close: jasmine.createSpy('close'),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: ApiService, useValue: { get: () => of({ items: [] }) } },
        { provide: VehiculosService, useValue: { getById: () => of({ tarifa_kilo: '1200' }) } },
        { provide: ViajesService, useValue: viajes },
        { provide: ClientesService, useValue: {} },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeServicioFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  /** Un flete nuevo, de contado y con cliente ocasional: solo falta llenar los productos. */
  const abrirNuevo = async (): Promise<ReturnType<typeof viajesFalso>> => {
    const viajes = viajesFalso();
    await abrir(viajes);
    dialogo.form.patchValue({
      modo_cliente: 'ocasional',
      cliente_nombre: 'Doña Rosa',
      pagado_de_contado: true,
    });
    await estabilizar();
    return viajes;
  };

  const producto = (i: number) => dialogo.lineas.at(i);

  it('un flete nuevo abre con un producto en blanco y sin poder guardar', async () => {
    await abrirNuevo();
    expect(dialogo.esClasico()).toBeFalse();
    expect(dialogo.lineas.length).toBe(1);
    expect(dialogo.puedeGuardar()).toBeFalse();
  });

  it('con nombre, cantidad y precio ya se puede guardar, y el total es la suma', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: 200, precio: 5000 });
    dialogo.agregarProducto();
    producto(1).patchValue({ descripcion: 'Queso', unidad: 'kg', cantidad: 30, precio: 1200 });
    await estabilizar();

    expect(dialogo.valoresProductos()).toEqual([1_000_000, 36_000]);
    expect(dialogo.totalProductos()).toBe(1_036_000);
    expect(dialogo.puedeGuardar()).toBeTrue();
  });

  it('un producto sin cantidad o sin precio bloquea el guardado; «valor fijo» no pide cantidad', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: null, precio: 5000 });
    await estabilizar();
    expect(dialogo.puedeGuardar()).toBeFalse();

    producto(0).patchValue({ cantidad: 200, precio: null });
    await estabilizar();
    expect(dialogo.puedeGuardar()).toBeFalse();

    producto(0).patchValue({ unidad: 'fijo', cantidad: null, precio: 350_000 });
    await estabilizar();
    expect(dialogo.puedeGuardar()).toBeTrue();
    expect(dialogo.totalProductos()).toBe(350_000);
  });

  it('al guardar manda las líneas (cantidad 1 en «fijo») y el resumen como descripción', async () => {
    const viajes = await abrirNuevo();
    producto(0).patchValue({ descripcion: ' Cajas de  tomate ', unidad: 'caja', cantidad: 200, precio: 5000 });
    dialogo.agregarProducto();
    producto(1).patchValue({ descripcion: 'Flete del cargue', unidad: 'fijo', cantidad: null, precio: 80_000 });
    await estabilizar();

    await dialogo.guardar();

    expect(viajes.agregarServicio).toHaveBeenCalledTimes(1);
    const [viajeId, payload] = viajes.agregarServicio.calls.mostRecent().args as unknown as [string, Record<string, unknown>];
    expect(viajeId).toBe('viaje-1');
    expect(payload['lineas']).toEqual([
      { descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: 200, precio_unitario: 5000 },
      { descripcion: 'Flete del cargue', unidad: 'fijo', cantidad: 1, precio_unitario: 80_000 },
    ]);
    expect(payload['descripcion']).toBe('Cajas de tomate + Flete del cargue');
    expect(payload['tipo_cobro']).toBe('precio_fijo');
    expect(payload['pagado_de_contado']).toBeTrue();
    expect(payload['es_interno']).toBeFalse();
    // El valor lo calcula el servidor: no se manda.
    expect(payload['valor_total']).toBeUndefined();
  });

  it('un solo producto en kilos se manda como «por_kilo»', async () => {
    const viajes = await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Queso', unidad: 'kg', cantidad: 116, precio: 1200 });
    await estabilizar();
    await dialogo.guardar();
    const payload = viajes.agregarServicio.calls.mostRecent().args[1] as unknown as Record<string, unknown>;
    expect(payload['tipo_cobro']).toBe('por_kilo');
    expect((payload['lineas'] as unknown[]).length).toBe(1);
  });

  it('la tarifa del vehículo (por kilo) no se queda como precio al cambiar a cajas, pero un precio escrito sí', async () => {
    await abrirNuevo();
    expect(producto(0).controls.precio.value).toBe(1200); // sugerida por ser kilos

    producto(0).controls.unidad.setValue('caja');
    dialogo.alCambiarUnidad(producto(0));
    expect(producto(0).controls.precio.value).toBeNull();

    // De vuelta a kilos se sugiere otra vez; si alguien la escribió, se respeta al cambiar de unidad.
    producto(0).controls.unidad.setValue('kg');
    dialogo.alCambiarUnidad(producto(0));
    expect(producto(0).controls.precio.value).toBe(1200);
    producto(0).controls.precio.setValue(1200);
    producto(0).controls.precio.markAsDirty();
    producto(0).controls.unidad.setValue('bulto');
    dialogo.alCambiarUnidad(producto(0));
    expect(producto(0).controls.precio.value).toBe(1200);
  });

  // ------------------------------------------- cómo se ve: recuadros, subtotales y el total
  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  /** Texto sin los espacios de más (la plata lleva un espacio duro entre «$» y la cifra). */
  const limpio = (texto: string | null | undefined): string => (texto ?? '').replace(/\s+/g, ' ').trim();

  it('con un solo producto no hay recuadro ni subtotal (sería el total repetido); el total sí se ve', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Queso', unidad: 'kg', cantidad: 30, precio: 1200 });
    await estabilizar();

    expect(dialogo.variosProductos()).toBeFalse();
    expect(raiz().querySelector('.productos.varios')).toBeNull();
    expect(raiz().querySelectorAll('.producto-pie').length).toBe(0);
    expect(raiz().querySelector('button[aria-label="Quitar este producto"]')).toBeNull();
    // Etiqueta y cifra son dos elementos, una a cada lado del renglón (Angular no deja espacio entre ellos).
    const total = raiz().querySelector('.total-flete');
    expect(limpio(total?.querySelector('span')?.textContent)).toBe('Total del flete');
    expect(limpio(total?.querySelector('strong')?.textContent)).toBe(limpio(pesosExactos(36_000)));
  });

  it('con varios, cada uno con su recuadro y su subtotal, y el total es la suma EXACTA de lo que se ve', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: 200, precio: 5000 });
    dialogo.agregarProducto();
    producto(1).patchValue({ descripcion: 'Cajas de huevos', unidad: 'caja', cantidad: 12, precio: 33_333.33 });
    await estabilizar();

    expect(dialogo.variosProductos()).toBeTrue();
    expect(raiz().querySelector('.productos.varios')).not.toBeNull();
    const subtotales = Array.from(raiz().querySelectorAll('.producto-pie .subtotal strong')).map((s) =>
      limpio(s.textContent),
    );
    expect(subtotales).toEqual([limpio(pesosExactos(1_000_000)), limpio(pesosExactos(399_999.96))]);
    // $1.000.000 + $399.999,96 = $1.399.999,96, al centavo.
    expect(dialogo.totalProductos()).toBe(1_399_999.96);
    expect(limpio(raiz().querySelector('.total-flete strong')?.textContent)).toBe(
      limpio(pesosExactos(1_399_999.96)),
    );
    expect(raiz().querySelectorAll('button[aria-label="Quitar este producto"]').length).toBe(2);

    // Al quitar uno vuelve a verse como un solo producto, y el total sigue la cuenta.
    dialogo.quitarProducto(1);
    await estabilizar();
    expect(raiz().querySelector('.productos.varios')).toBeNull();
    expect(raiz().querySelectorAll('.producto-pie').length).toBe(0);
    expect(limpio(raiz().querySelector('.total-flete strong')?.textContent)).toBe(
      limpio(pesosExactos(1_000_000)),
    );
  });

  it('el botón de quitar de cada recuadro quita ESE producto', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: 200, precio: 5000 });
    dialogo.agregarProducto();
    producto(1).patchValue({ descripcion: 'Bultos', unidad: 'fijo', cantidad: null, precio: 200_000 });
    await estabilizar();

    const quitar = raiz().querySelectorAll<HTMLButtonElement>('button[aria-label="Quitar este producto"]');
    quitar[0].click();
    await estabilizar();

    expect(dialogo.lineas.length).toBe(1);
    expect(producto(0).getRawValue().descripcion).toBe('Bultos');
    expect(dialogo.totalProductos()).toBe(200_000);
  });

  it('no se puede quitar el único producto, pero sí uno de varios', async () => {
    await abrirNuevo();
    dialogo.quitarProducto(0);
    expect(dialogo.lineas.length).toBe(1);
    dialogo.agregarProducto();
    dialogo.agregarProducto();
    expect(dialogo.lineas.length).toBe(3);
    dialogo.quitarProducto(1);
    expect(dialogo.lineas.length).toBe(2);
  });

  it('el queso de la quesera (es_interno) sigue con el formulario de siempre y manda kilos y tarifa', async () => {
    const viajes = viajesFalso();
    await abrir(viajes);
    dialogo.form.patchValue({ es_interno: true });
    await estabilizar();
    expect(dialogo.esClasico()).toBeTrue();
    dialogo.form.patchValue({ descripcion: 'Queso propio', kilos: 100, tarifa_kilo: 1200 });
    await estabilizar();
    expect(dialogo.puedeGuardar()).toBeTrue();

    await dialogo.guardar();
    const payload = viajes.agregarServicio.calls.mostRecent().args[1] as unknown as Record<string, unknown>;
    expect(payload['es_interno']).toBeTrue();
    expect(payload['kilos']).toBe(100);
    expect(payload['lineas']).toBeUndefined();
  });

  it('editar un flete de antes conserva el formulario clásico y manda lo de siempre', async () => {
    const viajes = viajesFalso();
    await abrir(viajes, { servicio: fleteDeAntes() });

    expect(dialogo.esClasico()).toBeTrue();
    expect(dialogo.puedeGuardar()).toBeTrue();
    await dialogo.guardar();
    const payload = viajes.actualizarServicio.calls.mostRecent().args[2] as unknown as Record<string, unknown>;
    expect(payload['lineas']).toBeUndefined();
    expect(payload['kilos']).toBe(116);
    expect(payload['tarifa_kilo']).toBe(1200);
  });

  it('«Pasar a varios productos» convierte el flete de antes en un producto con el mismo valor', async () => {
    await abrir(viajesFalso(), { servicio: fleteDeAntes() });
    dialogo.pasarAProductos();
    await estabilizar();

    expect(dialogo.esClasico()).toBeFalse();
    expect(dialogo.lineas.length).toBe(1);
    expect(producto(0).getRawValue()).toEqual({
      descripcion: 'Queso',
      unidad: 'kg',
      cantidad: 116,
      precio: 1200,
    });
    expect(dialogo.totalProductos()).toBe(139_200);
  });

  // ------------------------------------- «Pasar a varios productos» con kilos anotados a precio fijo
  /** Un flete de antes a precio fijo, con los kilos anotados en «Kilos» (opcional a precio fijo). */
  const fijoConKilos = (valor: string, kilos: string): ViajeServicio =>
    ({
      ...fleteDeAntes(),
      tipo_cobro: 'precio_fijo',
      kilos,
      tarifa_kilo: null,
      valor_total: valor,
      saldo: valor,
    }) as unknown as ViajeServicio;

  /** Espía el MatDialog QUE USA EL COMPONENTE (importa MatDialogModule: un doble en `providers` no se usaría). */
  const espiarConfirmacion = (respuesta: boolean): jasmine.Spy =>
    spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({
      afterClosed: () => of(respuesta),
    } as ReturnType<MatDialog['open']>);

  it('precio fijo con kilos que reparten exacto el valor: queda un producto en kilos, mismo valor y mismos kilos', async () => {
    const viajes = viajesFalso();
    await abrir(viajes, { servicio: fijoConKilos('500000', '800') });
    const abrirDialogo = espiarConfirmacion(true);

    dialogo.pasarAProductos();
    await estabilizar();

    expect(abrirDialogo).not.toHaveBeenCalled();
    expect(producto(0).getRawValue()).toEqual({ descripcion: 'Queso', unidad: 'kg', cantidad: 800, precio: 625 });
    expect(dialogo.totalProductos()).toBe(500_000);

    await dialogo.guardar();
    const payload = viajes.actualizarServicio.calls.mostRecent().args[2] as unknown as Record<string, unknown>;
    // El servidor cuenta los kilos de las líneas en kilos: los 800 kg siguen contando.
    expect(payload['lineas']).toEqual([{ descripcion: 'Queso', unidad: 'kg', cantidad: 800, precio_unitario: 625 }]);
  });

  it('si el valor no se reparte exacto en los kilos, pregunta diciendo que esos kilos dejan de contarse', async () => {
    await abrir(viajesFalso(), { servicio: fijoConKilos('100000', '3') }); // 100.000 / 3 no da centavos exactos
    const abrirDialogo = espiarConfirmacion(false);

    dialogo.pasarAProductos();
    await estabilizar();

    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const [componente, config] = abrirDialogo.calls.mostRecent().args as [unknown, { data: ConfirmData }];
    expect(componente).toBe(ConfirmDialog);
    const mensaje = config.data.mensaje.replace(/\s+/g, ' ');
    expect(mensaje).toContain('Este flete a precio fijo ($ 100.000) tiene 3 kg anotados');
    expect(mensaje).toContain('esos 3 kg dejan de contarse en los kilos transportados del resumen');
    expect(mensaje).toContain('El valor del flete no cambia');
    // Se canceló: sigue el flete de antes, sin productos.
    expect(dialogo.esClasico()).toBeTrue();
    expect(dialogo.lineas.length).toBe(0);
  });

  it('si confirma pasarlo sin los kilos, queda un valor fijo con el mismo valor', async () => {
    await abrir(viajesFalso(), { servicio: fijoConKilos('100000', '3') });
    espiarConfirmacion(true);

    dialogo.pasarAProductos();
    await estabilizar();

    expect(dialogo.esClasico()).toBeFalse();
    expect(producto(0).getRawValue()).toEqual({ descripcion: 'Queso', unidad: 'fijo', cantidad: null, precio: 100_000 });
    expect(dialogo.totalProductos()).toBe(100_000);
  });

  it('precio fijo sin kilos anotados pasa directo a un valor fijo, sin preguntar', async () => {
    await abrir(viajesFalso(), { servicio: { ...fijoConKilos('350000', '0'), kilos: null } as unknown as ViajeServicio });
    const abrirDialogo = espiarConfirmacion(true);

    dialogo.pasarAProductos();
    await estabilizar();

    expect(abrirDialogo).not.toHaveBeenCalled();
    expect(producto(0).getRawValue()).toEqual({ descripcion: 'Queso', unidad: 'fijo', cantidad: null, precio: 350_000 });
  });

  // ------------------------------------------------- el valor por kilo y los campos de cantidades
  it('por kilo el valor se calcula como el servidor (mitades al par): 1.250,5 kg × $35,25 = $44.080,12', async () => {
    await abrir(viajesFalso(), { servicio: fleteDeAntes() });
    dialogo.form.patchValue({ kilos: 1250.5, tarifa_kilo: 35.25 });
    await estabilizar();
    // Con Math.round sobre la coma flotante salía 44.080,13, un centavo más de lo que se guarda.
    expect(dialogo.form.controls.valor_total.value).toBe(44_080.12);
  });

  it('los kilos leen «1.500» como mil quinientos (el punto es de los miles), no 1,5', async () => {
    await abrir(viajesFalso(), { servicio: fleteDeAntes() });
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'input[formcontrolname="kilos"]',
    )!;
    campo.value = '1.500';
    campo.dispatchEvent(new Event('input'));
    await estabilizar();

    expect(dialogo.form.controls.kilos.value).toBe(1500);
    expect(dialogo.form.controls.valor_total.value).toBe(1_800_000); // 1.500 kg × $1.200
  });

  it('el formulario clásico solo pone la pista que explica el valor bloqueado', async () => {
    await abrir(viajesFalso(), { servicio: fleteDeAntes() });
    const pistas = (): string[] =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('mat-hint')).map((h) =>
        (h.textContent ?? '').trim(),
      );
    // Por kilo: el valor se calcula y no se deja escribir; eso sí se dice. La del cliente ocasional
    // (evita dejarlo a crédito) también sigue.
    expect(pistas()).toEqual([
      'Los fletes a crédito van al directorio; el ocasional paga de contado',
      'Calculado: kilos × tarifa',
    ]);

    // A precio fijo el valor se escribe: nada que explicar (ni «Opcional a precio fijo»).
    dialogo.form.controls.tipo_cobro.setValue('precio_fijo');
    await estabilizar();
    expect(pistas()).toEqual(['Los fletes a crédito van al directorio; el ocasional paga de contado']);
  });

  it('la cantidad de un producto lee «1.500» como mil quinientas, y admite decimales con coma', async () => {
    await abrirNuevo();
    producto(0).patchValue({ descripcion: 'Cajas de tomate', unidad: 'caja', precio: 5000 });
    await estabilizar();
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '.producto-fila input',
    )!;
    campo.value = '1.500';
    campo.dispatchEvent(new Event('input'));
    await estabilizar();
    expect(producto(0).controls.cantidad.value).toBe(1500);
    expect(dialogo.valoresProductos()[0]).toBe(7_500_000);

    campo.value = '12,5';
    campo.dispatchEvent(new Event('input'));
    expect(producto(0).controls.cantidad.value).toBe(12.5);
  });

  it('un flete que ya tiene productos abre con ellos, en su unidad, y no se puede volver interno', async () => {
    const conProductos = {
      ...fleteDeAntes(),
      id: 's-2',
      tipo_cobro: 'precio_fijo',
      descripcion: 'Cajas de tomate + Cargue',
      kilos: null,
      tarifa_kilo: null,
      valor_total: '1080000',
      saldo: '1080000',
      lineas: [
        { id: 'l1', orden: 1, descripcion: 'Cajas de tomate', unidad: 'caja', cantidad: '200.00', precio_unitario: '5000.00', valor: '1000000.00' },
        { id: 'l2', orden: 2, descripcion: 'Cargue', unidad: 'fijo', cantidad: '1.00', precio_unitario: '80000.00', valor: '80000.00' },
      ],
    } as unknown as ViajeServicio;
    await abrir(viajesFalso(), { servicio: conProductos });

    expect(dialogo.esClasico()).toBeFalse();
    expect(dialogo.lineas.length).toBe(2);
    expect(producto(0).getRawValue().unidad).toBe('caja');
    expect(producto(1).getRawValue()).toEqual({
      descripcion: 'Cargue',
      unidad: 'fijo',
      cantidad: null,
      precio: 80_000,
    });
    expect(dialogo.totalProductos()).toBe(1_080_000);
    expect(dialogo.form.controls.es_interno.disabled).toBeTrue();
  });

  // ---------------------------------------------- el sentido con que se pidió el flete
  const tituloDelDialogo = (): string =>
    ((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('un flete nuevo arranca en el sentido pedido y el título lo dice', async () => {
    await abrir(viajesFalso(), { sentidoInicial: 'regreso' });
    expect(dialogo.form.controls.sentido.value).toBe('regreso');
    expect(tituloDelDialogo()).toBe('Nuevo flete de regreso');
  });

  it('al editar manda el sentido del flete, no el pedido', async () => {
    await abrir(viajesFalso(), { servicio: fleteDeAntes(), sentidoInicial: 'regreso' });
    expect(dialogo.form.controls.sentido.value).toBe('ida');
    expect(tituloDelDialogo()).toBe('Editar flete de ida');
  });

  it('el título sigue al selector Ida/Regreso', async () => {
    await abrir(viajesFalso());
    expect(tituloDelDialogo()).toBe('Nuevo flete de ida');
    dialogo.form.controls.sentido.setValue('regreso');
    await estabilizar();
    expect(tituloDelDialogo()).toBe('Nuevo flete de regreso');
  });

  it('al guardar cierra con el flete que devolvió el servidor', async () => {
    const viajes = await abrirNuevo();
    const guardado = { id: 's-9', sentido: 'regreso' };
    viajes.agregarServicio.and.returnValue(of(guardado));
    producto(0).patchValue({ descripcion: 'Queso', unidad: 'kg', cantidad: 10, precio: 1200 });
    await estabilizar();

    await dialogo.guardar();

    const ref = TestBed.inject(MatDialogRef) as unknown as { close: jasmine.Spy };
    expect(ref.close).toHaveBeenCalledWith(guardado);
  });
});
