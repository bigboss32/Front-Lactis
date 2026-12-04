import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { NEVER, of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CarteraFleteCliente, CarteraFleteDetalle, CarteraFleteServicio } from '../../core/models';
import { AbonoFleteFormDialog } from './abono-flete-form.dialog';
import { AbonosFleteListDialog } from './abonos-flete-list.dialog';
import { CarteraClienteDetalleDialog } from './cartera-cliente-detalle.dialog';
import { CarteraFletesPage } from './cartera-fletes.page';
import { ViajesService } from './viajes.service';

/**
 * La cartera de fletes: un flete por kilo tiene centavos (1.234,57 kg × $150 = $185.185,50). Cada
 * cifra se muestra con ellos y el Total es la suma exacta de los saldos que se ven: redondeando cada
 * renglón al peso, tres saldos de «$ 1» daban un Total de «$ 2».
 *
 * Y la pantalla limpia: un subtítulo que dice el siguiente paso, las tres cifras sin icono ni color
 * ni línea de relleno, el ocasional marcado con texto, y en el detalle del cliente lo por cobrar
 * primero, sin ceros que no dicen nada y con «Abonar» a la vista (lo demás en el menú «⋮», sin
 * perder ninguna acción). Las palabras son las del negocio: valor, cobrado y por cobrar.
 */

function cliente(nombre: string, extra: Partial<CarteraFleteCliente> = {}): CarteraFleteCliente {
  return {
    cliente_id: null,
    cliente_nombre: nombre,
    servicios_pendientes: 1,
    total_facturado: '185185.50',
    total_abonado: '185185.00',
    saldo: '0.50',
    ...extra,
  };
}

const limpio = (texto: string | null | undefined): string =>
  (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

describe('CarteraFletesPage: centavos', () => {
  let fixture: ComponentFixture<CarteraFletesPage>;

  const armar = async (cartera: CarteraFleteCliente[]): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [CarteraFletesPage, NoopAnimationsModule],
      providers: [
        { provide: ViajesService, useValue: { cartera: () => of(cartera) } },
        {
          provide: MatDialog,
          useValue: {
            open: jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(false) }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CarteraFletesPage);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const columna = (selector: string): string[] =>
    (Array.from(fixture.nativeElement.querySelectorAll(selector)) as HTMLElement[]).map((celda) =>
      limpio(celda.textContent),
    );

  it('cada saldo con sus centavos, y el Total y «Por cobrar» son su suma exacta', async () => {
    await armar([cliente('Alba'), cliente('Beto'), cliente('Carla')]);

    expect(columna('td.mat-mdc-cell.mat-column-saldo')).toEqual(['$ 0,50', '$ 0,50', '$ 0,50']);
    expect(columna('td.mat-mdc-footer-cell.mat-column-saldo')).toEqual(['$ 1,50']);
    expect(limpio(fixture.nativeElement.querySelector('.total-card .valor')?.textContent)).toBe('$ 1,50');
  });

  it('en cada renglón, facturado − abonado da el saldo que se ve', async () => {
    await armar([
      cliente('Dora', { total_facturado: '195000.00', total_abonado: '185185.50', saldo: '9814.50' }),
    ]);

    expect(columna('td.mat-mdc-cell.mat-column-total_facturado')).toEqual(['$ 195.000']);
    expect(columna('td.mat-mdc-cell.mat-column-total_abonado')).toEqual(['$ 185.185,50']);
    expect(columna('td.mat-mdc-cell.mat-column-saldo')).toEqual(['$ 9.814,50']);
  });

  it('sin centavos se ve igual que siempre, sin «,00»', async () => {
    await armar([
      cliente('Elsa', { total_facturado: '300000', total_abonado: '100000', saldo: '200000' }),
      cliente('Fabio', { total_facturado: '50000', total_abonado: '0', saldo: '50000' }),
    ]);

    expect(columna('td.mat-mdc-cell.mat-column-saldo')).toEqual(['$ 200.000', '$ 50.000']);
    expect(columna('td.mat-mdc-footer-cell.mat-column-saldo')).toEqual(['$ 250.000']);
  });
});

describe('CarteraFletesPage: a la vista solo lo que dice algo', () => {
  let fixture: ComponentFixture<CarteraFletesPage>;
  let abrirDialogo: jasmine.Spy;

  const armar = async (cartera: CarteraFleteCliente[]): Promise<void> => {
    abrirDialogo = jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(false) });
    await TestBed.configureTestingModule({
      imports: [CarteraFletesPage, NoopAnimationsModule],
      providers: [
        { provide: ViajesService, useValue: { cartera: () => of(cartera) } },
        { provide: MatDialog, useValue: { open: abrirDialogo } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CarteraFletesPage);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const ELSA = cliente('Elsa', {
    cliente_id: 'cli-elsa',
    servicios_pendientes: 2,
    total_facturado: '300000',
    total_abonado: '100000',
    saldo: '200000',
  });
  const FABIO = cliente('Fabio', {
    servicios_pendientes: 1,
    total_facturado: '50000',
    total_abonado: '0',
    saldo: '50000',
  });

  it('el subtítulo dice el siguiente paso: abrir un cliente', async () => {
    await armar([ELSA, FABIO]);
    expect(limpio(raiz().querySelector('app-page-header h1')?.textContent)).toBe('Cartera de fletes');
    expect(limpio(raiz().querySelector('app-page-header p')?.textContent)).toBe(
      'Abra un cliente para ver sus fletes por cobrar',
    );
  });

  it('sin clientes que deban no invita a abrir ninguno, y lo dice con palabras de todos los días', async () => {
    await armar([]);
    expect(raiz().querySelector('app-page-header p')).toBeNull();
    expect(limpio(raiz().querySelector('.empty-state')?.textContent)).toContain('Ningún cliente debe fletes');
    expect(raiz().querySelector('.total-card')).toBeNull();
  });

  it('las tres cifras solo con su etiqueta y su valor: sin icono, sin color por tipo y sin línea debajo', async () => {
    await armar([ELSA, FABIO]);
    const tarjetas = Array.from(raiz().querySelectorAll<HTMLElement>('.total-card'));

    expect(tarjetas.map((t) => limpio(t.querySelector('.titulo')?.textContent))).toEqual([
      'Por cobrar', 'Clientes que deben', 'Fletes por cobrar',
    ]);
    // «Por cobrar» sigue siendo la suma exacta de la columna «Por cobrar» (y del Total del pie).
    expect(tarjetas.map((t) => limpio(t.querySelector('.valor')?.textContent))).toEqual([
      '$ 250.000', '2', '3',
    ]);
    for (const tarjeta of tarjetas) {
      expect(tarjeta.querySelector('mat-icon')).toBeNull();
      expect(tarjeta.querySelector('.sub')).toBeNull();
      expect(Array.from(tarjeta.classList).filter((clase) => clase.startsWith('tono-'))).toEqual([]);
    }
  });

  it('marca con texto solo al cliente ocasional (la excepción), sin iconos en cada renglón', async () => {
    await armar([ELSA, FABIO]);
    const nombres = Array.from(raiz().querySelectorAll<HTMLElement>('td.mat-mdc-cell.mat-column-cliente'));

    expect(nombres.map((td) => limpio(td.textContent))).toEqual(['Elsa', 'Fabio Ocasional']);
    expect(nombres[1].querySelector('.nota-ocasional')).not.toBeNull();
    expect(nombres.some((td) => td.querySelector('mat-icon'))).toBeFalse();
  });

  it('«Cobrado $ 0» no se pinta en la ficha del celular, pero la columna y el Total no cambian', async () => {
    await armar([ELSA, FABIO]);
    const abonados = Array.from(
      raiz().querySelectorAll<HTMLElement>('td.mat-mdc-cell.mat-column-total_abonado'),
    );

    // En la tabla (PC) la columna de plata se queda con sus dos cifras…
    expect(abonados.map((td) => limpio(td.textContent))).toEqual(['$ 100.000', '$ 0']);
    // …y en la ficha solo se esconde el cero.
    expect(abonados.map((td) => td.classList.contains('f-vacia'))).toEqual([false, true]);
    expect(limpio(raiz().querySelector('td.mat-mdc-footer-cell.mat-column-saldo')?.textContent)).toBe(
      '$ 250.000',
    );
  });

  it('el detalle del cliente se abre con el ancho que pide (la tabla cabe) y sin «Abonar» resaltado', async () => {
    await armar([ELSA, FABIO]);
    (raiz().querySelector('tr.mat-mdc-row') as HTMLElement).click();

    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(CarteraClienteDetalleDialog);
    expect(config.data.cliente).toBe(ELSA);
    expect(config.width).toBe('900px');
    expect(config.panelClass).toBe('dialogo-detalle');
    expect(config.autoFocus).toBe('dialog');
  });

  it('las columnas dicen Fletes por cobrar, Valor, Cobrado y Por cobrar, igual en la ficha del celular', async () => {
    await armar([ELSA, FABIO]);
    const encabezados = Array.from(raiz().querySelectorAll<HTMLElement>('th.mat-mdc-header-cell')).map((th) =>
      limpio(th.textContent),
    );
    expect(encabezados).toEqual(['Cliente', 'Fletes por cobrar', 'Valor', 'Cobrado', 'Por cobrar']);
    const etiquetas = Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row:first-of-type td')).map((td) =>
      td.getAttribute('data-label'),
    );
    expect(etiquetas).toEqual(encabezados);
    // Valor − cobrado = por cobrar en cada renglón: 300.000 − 100.000 = 200.000.
    const elsa = Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row:first-of-type td')).map((td) =>
      limpio(td.textContent),
    );
    expect(elsa.slice(2)).toEqual(['$ 300.000', '$ 100.000', '$ 200.000']);
    expect(limpio(raiz().textContent)).not.toContain('Facturado');
    expect(limpio(raiz().textContent)).not.toContain('Abonado');
    expect(limpio(raiz().textContent)).not.toContain('pendiente');
  });

  it('cada fila se abre también con Enter, y dice a qué cliente lleva', async () => {
    await armar([ELSA, FABIO]);
    const filas = Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row'));

    expect(filas.map((fila) => fila.getAttribute('tabindex'))).toEqual(['0', '0']);
    expect(filas.map((fila) => fila.getAttribute('aria-label'))).toEqual([
      'Ver los fletes por cobrar de Elsa',
      'Ver los fletes por cobrar de Fabio',
    ]);

    filas[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();

    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(CarteraClienteDetalleDialog);
    expect(config.data.cliente).toBe(FABIO);
  });

  it('otra tecla sobre la fila no abre nada', async () => {
    await armar([ELSA, FABIO]);
    const fila = raiz().querySelector<HTMLElement>('tr.mat-mdc-row')!;
    fila.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(abrirDialogo).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ el detalle de un cliente

function flete(extra: Partial<CarteraFleteServicio> = {}): CarteraFleteServicio {
  return {
    id: 'srv-3',
    viaje_id: 'via-3',
    viaje_numero: 3,
    viaje_fecha: '2026-10-19',
    sentido: 'ida',
    tipo_cobro: 'por_kilo',
    descripcion: 'Carga de queso',
    kilos: '76',
    tarifa_kilo: '1200',
    valor_total: '91200',
    abonado: '50000',
    saldo: '41200',
    estado: 'parcial',
    abonos: [
      { id: 'ab-1', fecha: '2026-10-25', valor: '50000', metodo: 'efectivo', referencia: null, observaciones: null },
    ],
    lineas: [],
    ...extra,
  };
}

const PENDIENTE = flete({
  id: 'srv-7',
  viaje_id: 'via-7',
  viaje_numero: 7,
  viaje_fecha: '2026-11-16',
  kilos: '108',
  valor_total: '129600',
  abonado: '0',
  saldo: '129600',
  estado: 'pendiente',
  abonos: [],
});

/** Como el servidor: facturado = Σ valor, abonado = Σ abonado y saldo = facturado − abonado. */
function detalleDe(servicios: CarteraFleteServicio[]): CarteraFleteDetalle {
  const facturado = servicios.reduce((suma, s) => suma + Number(s.valor_total), 0);
  const abonado = servicios.reduce((suma, s) => suma + Number(s.abonado), 0);
  return {
    cliente_id: 'cli-1',
    cliente_nombre: 'Quesos del Valle',
    servicios,
    total_facturado: String(facturado),
    total_abonado: String(abonado),
    saldo: String(facturado - abonado),
  };
}

describe('CarteraClienteDetalleDialog: lo que debe primero, sin ceros ni recuadros', () => {
  let fixture: ComponentFixture<CarteraClienteDetalleDialog>;
  let cerrar: jasmine.Spy;
  let navegar: jasmine.Spy;
  let abrirDialogo: jasmine.Spy;

  const armar = async (
    detalle: CarteraFleteDetalle,
    permisos: string[] = ['transporte:crear'],
  ): Promise<void> => {
    cerrar = jasmine.createSpy('close');
    navegar = jasmine.createSpy('navigate').and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [CarteraClienteDetalleDialog, NoopAnimationsModule],
      providers: [
        { provide: ViajesService, useValue: { carteraDetalle: () => of(detalle) } },
        {
          provide: MatDialogRef,
          useValue: { close: cerrar, backdropClick: () => NEVER, keydownEvents: () => NEVER },
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { cliente: cliente('Quesos del Valle', { cliente_id: 'cli-1' }) },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: Router, useValue: { navigate: navegar } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (modulo: string, accion: string) => permisos.includes(`${modulo}:${accion}`),
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CarteraClienteDetalleDialog);
    // El diálogo importa MatDialogModule, que trae su propio MatDialog: se espía ese (el que usa).
    abrirDialogo = spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({
      afterClosed: () => of(false),
    } as ReturnType<MatDialog['open']>);
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
  const itemsDelMenu = (): HTMLButtonElement[] =>
    Array.from(overlay().querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item'));
  const abrirMenu = async (fila: number): Promise<void> => {
    const disparadores = raiz().querySelectorAll<HTMLButtonElement>('button[aria-label^="Más acciones del flete"]');
    disparadores[fila].click();
    await estabilizar();
  };

  it('primero lo por cobrar y debajo de dónde sale; valor − cobrado da lo por cobrar exacto', async () => {
    await armar(detalleDe([flete(), PENDIENTE]));
    const resumen = raiz().querySelector('.resumen') as HTMLElement;

    expect(limpio(resumen.querySelector('.etq')?.textContent)).toBe('Por cobrar');
    expect(limpio(resumen.querySelector('.saldo')?.textContent)).toBe('$ 170.800');
    expect(limpio(resumen.querySelector('.desglose')?.textContent)).toBe(
      'Valor de los fletes $ 220.800 · cobrado $ 50.000',
    );
    // 220.800 − 50.000 = 170.800, y es la suma de la columna «Por cobrar».
    const saldos = Array.from(raiz().querySelectorAll('td.mat-mdc-cell.mat-column-saldo')).map((td) =>
      limpio(td.textContent),
    );
    expect(saldos).toEqual(['$ 41.200', '$ 129.600']);
    // Sin recuadros ni rojo fijo: ni las cajitas de antes ni la clase que pintaba el saldo.
    expect(raiz().querySelector('.cifra')).toBeNull();
    expect(raiz().querySelector('.con-saldo')).toBeNull();
  });

  it('sin abonos no repite la cifra: ni «cobrado $ 0» ni un valor igual a lo por cobrar', async () => {
    await armar(detalleDe([PENDIENTE]));
    const resumen = raiz().querySelector('.resumen') as HTMLElement;

    // Etiqueta y cifra son dos elementos (Angular no deja espacio entre ellos): se comparan por separado.
    expect(Array.from(resumen.children).map((parte) => limpio(parte.textContent))).toEqual(['Por cobrar', '$ 129.600']);
    expect(resumen.querySelector('.desglose')).toBeNull();
    // La cifra grande sigue siendo la suma de la columna «Por cobrar».
    expect(
      Array.from(raiz().querySelectorAll('td.mat-mdc-cell.mat-column-saldo')).map((td) => limpio(td.textContent)),
    ).toEqual(['$ 129.600']);
    // En la ficha del celular el renglón «Cobrado $ 0» tampoco se pinta; en la tabla sí queda.
    const abonado = raiz().querySelector('td.mat-mdc-cell.mat-column-abonado') as HTMLElement;
    expect(limpio(abonado.textContent)).toBe('$ 0');
    expect(abonado.classList).toContain('f-vacia');
  });

  it('sin fletes por cobrar, una sola línea y no tres ceros', async () => {
    await armar(detalleDe([]));
    expect(raiz().querySelector('.resumen')).toBeNull();
    expect(raiz().querySelector('table')).toBeNull();
    expect(limpio(raiz().querySelector('.empty-state')?.textContent)).toContain(
      'Este cliente ya no debe fletes',
    );
  });

  it('«Abonar» va a la vista, con su nombre, y abre el mismo formulario de abono', async () => {
    await armar(detalleDe([flete()]));
    const abonar = raiz().querySelector('button.btn-abonar') as HTMLButtonElement;

    expect(limpio(abonar.textContent)).toContain('Abonar');
    expect(abonar.getAttribute('aria-label')).toBe('Abonar al flete «Carga de queso» del viaje Nº 3');
    abonar.click();
    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(AbonoFleteFormDialog);
    expect(config.data).toEqual({ servicioId: 'srv-3', titulo: 'Abono al flete "Carga de queso"', saldo: '41200' });
  });

  it('las columnas de plata dicen Valor, Cobrado y Por cobrar, igual en la ficha del celular', async () => {
    await armar(detalleDe([flete()]));
    const encabezados = Array.from(raiz().querySelectorAll<HTMLElement>('th.mat-mdc-header-cell')).map((th) =>
      limpio(th.textContent),
    );
    expect(encabezados.slice(3, 6)).toEqual(['Valor', 'Cobrado', 'Por cobrar']);
    const etiquetas = Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row td')).map((td) =>
      td.getAttribute('data-label'),
    );
    expect(etiquetas.slice(3, 6)).toEqual(['Valor', 'Cobrado', 'Por cobrar']);
    // Valor − cobrado = por cobrar: 91.200 − 50.000 = 41.200.
    const celdas = Array.from(raiz().querySelectorAll<HTMLElement>('tr.mat-mdc-row td')).map((td) =>
      limpio(td.textContent),
    );
    expect(celdas.slice(3, 6)).toEqual(['$ 91.200', '$ 50.000', '$ 41.200']);
    expect(limpio(raiz().textContent)).not.toContain('Saldo');
    expect(limpio(raiz().textContent)).not.toContain('Facturado');
    expect(limpio(raiz().textContent)).not.toContain('Abonado');
  });

  it('sin el permiso de crear no hay «Abonar», pero el menú «⋮» sigue ahí', async () => {
    await armar(detalleDe([flete()]), []);
    expect(raiz().querySelector('button.btn-abonar')).toBeNull();
    expect(raiz().querySelector('button[aria-label^="Más acciones del flete"]')).not.toBeNull();
  });

  it('el menú «⋮» trae «Ver abonos» (con cuántos hay) y abre la misma lista de abonos', async () => {
    await armar(detalleDe([flete(), PENDIENTE]));
    await abrirMenu(0);

    // El menú dice qué es al lector de pantalla, igual que su botón.
    expect(overlay().querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Más acciones del flete');
    expect(itemsDelMenu().map((b) => limpio(b.textContent))).toEqual([
      'receipt_long Ver abonos (1)',
      'open_in_new Abrir el viaje Nº 3',
    ]);
    itemsDelMenu()[0].click();
    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(AbonosFleteListDialog);
    expect(config.data.servicioId).toBe('srv-3');
    expect(config.data.abonos.length).toBe(1);
  });

  it('el menú «⋮» abre el viaje del flete: cierra el diálogo y va a su detalle', async () => {
    await armar(detalleDe([flete(), PENDIENTE]));
    await abrirMenu(1);

    const abrirViaje = itemsDelMenu().find((b) => limpio(b.textContent).includes('Abrir el viaje Nº 7'));
    expect(abrirViaje).withContext('opción «Abrir el viaje Nº 7»').toBeDefined();
    abrirViaje!.click();
    expect(cerrar).toHaveBeenCalledWith(false);
    expect(navegar).toHaveBeenCalledWith(['/transporte/viajes', 'via-7']);
  });
});
