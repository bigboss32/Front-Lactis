import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { Page, Vehiculo, VehiculoGasto } from '../../core/models';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { GastoGeneralListTab } from './gasto-general-list.tab';
import { TransporteGastosService } from './transporte-gastos.service';
import { VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { VehiculosService } from './vehiculos.service';

/**
 * La pestaña de gastos generales: sigue pidiendo solo los gastos sin viaje, la tabla solo muestra
 * lo que dice algo (el concepto, el odómetro y el adjunto que nadie llenó, y el «Vehículo» de un
 * solo camión, no salen; la fecha, la categoría y la plata siempre), «Quién puso la plata» es texto y no un chip
 * de color, y la acción «Nuevo gasto general» va en la banda de los filtros sin perderse.
 */

function gasto(id: string, extra: Partial<VehiculoGasto> = {}): VehiculoGasto {
  return {
    id,
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-11-02T00:00:00Z',
    updated_at: '2026-11-02T00:00:00Z',
    vehiculo_id: 'veh-1',
    viaje_id: null,
    fecha: '2026-11-02',
    categoria: 'parqueadero',
    concepto: null,
    valor: '60000',
    odometro: null,
    adjunto_url: null,
    pagado_por: 'caja',
    pagado_por_nombre: null,
    ...extra,
  };
}

const TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo' } as Vehiculo;
const OTRO = { id: 'veh-2', placa: 'XYZ987', nombre: null } as Vehiculo;

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class GastosFalso {
  respuesta: Observable<Page<VehiculoGasto>> = of(pagina([gasto('g-1')]));
  filtrar = jasmine
    .createSpy('filtrar')
    .and.callFake((): Observable<Page<VehiculoGasto>> => this.respuesta);
  remove = jasmine.createSpy('remove').and.returnValue(of(undefined));
}

class VehiculosFalso {
  /** Un solo vehículo por defecto: es lo que tiene el dueño (la turbo). */
  respuestaVehiculos: Observable<Page<Vehiculo>> = of(pagina([TURBO]));
  list = jasmine
    .createSpy('list')
    .and.callFake((): Observable<Page<Vehiculo>> => this.respuestaVehiculos);
}

describe('GastoGeneralListTab', () => {
  let fixture: ComponentFixture<GastoGeneralListTab>;
  let componente: GastoGeneralListTab;
  let gastos: GastosFalso;
  let dialogo: { open: jasmine.Spy };

  /** `sinPermiso`: el permiso («modulo:accion») que el usuario de la prueba NO tiene. */
  const armar = async (
    preparar?: (gastos: GastosFalso, vehiculos: VehiculosFalso) => void,
    opciones: { sinPermiso?: string } = {},
  ): Promise<void> => {
    gastos = new GastosFalso();
    const vehiculos = new VehiculosFalso();
    dialogo = {
      open: jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) }),
    };
    preparar?.(gastos, vehiculos);
    await TestBed.configureTestingModule({
      imports: [GastoGeneralListTab, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: TransporteGastosService, useValue: gastos },
        { provide: VehiculosService, useValue: vehiculos },
        { provide: MatDialog, useValue: dialogo },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (modulo: string, accion: string) =>
              `${modulo}:${accion}` !== opciones.sinPermiso,
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GastoGeneralListTab);
    componente = fixture.componentInstance;
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const limpio = (texto: string | null | undefined): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const texto = (): string => limpio(fixture.nativeElement.textContent);

  const todos = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector)) as HTMLElement[];

  /** Los títulos de las columnas, en orden (la de acciones no tiene título). */
  const encabezados = (): string[] =>
    todos('th.mat-mdc-header-cell')
      .map((th) => limpio(th.textContent))
      .filter((titulo) => titulo !== '');

  /** Las etiquetas de los campos de la barra de filtros, en orden. */
  const filtros = (): string[] =>
    todos('.page-toolbar mat-label').map((label) => limpio(label.textContent));

  /** Las celdas de una columna (por su etiqueta de ficha), en el orden de la tabla. */
  const celdas = (etiqueta: string): string[] =>
    todos(`tr.mat-mdc-row td[data-label="${etiqueta}"]`).map((td) => limpio(td.textContent));

  /** El campo de filtro con esa etiqueta. */
  const campo = (etiqueta: string): HTMLElement | undefined =>
    todos('.page-toolbar mat-form-field').find(
      (elemento) => limpio(elemento.querySelector('mat-label')?.textContent) === etiqueta,
    );

  it('pide solo los gastos sin viaje: los del viaje se ven en su detalle', async () => {
    await armar();
    expect(gastos.filtrar).toHaveBeenCalledWith(jasmine.objectContaining({ solo_generales: true }));
  });

  describe('las columnas que no dicen nada', () => {
    it('el concepto, el odómetro y el adjunto que nadie llenó no salen; fecha, categoría y valor sí', async () => {
      await armar((g) => {
        g.respuesta = of(
          pagina([
            // Un concepto de puros espacios tampoco dice nada.
            gasto('g-1', { concepto: '   ' }),
            gasto('g-2', { categoria: 'lavada', valor: '25000' }),
          ]),
        );
      });
      expect(componente.columnas()).toEqual(['fecha', 'categoria', 'valor', 'acciones']);
      expect(encabezados()).toEqual(['Fecha', 'Categoría', 'Valor']);
      // Todo lo pagó la caja: «Quién puso la plata» no sale, ni su «Caja de la turbo».
      expect(fixture.nativeElement.querySelector('.pago-caja')).toBeNull();
      expect(celdas('Categoría')).toEqual(['Parqueadero', 'Lavada']);
      // La plata no se toca: cada fila sigue con su valor.
      expect(celdas('Valor')).toEqual(['$ 60.000', '$ 25.000']);
      expect(todos('tr.mat-mdc-row td.col-acciones').length).toBe(2);
    });

    it('basta una fila con el dato para que la columna salga; las demás dicen «—»', async () => {
      await armar((g) => {
        g.respuesta = of(
          pagina([
            gasto('g-1', {
              concepto: 'Parqueadero de noviembre',
              odometro: '125300',
              adjunto_url: 'soportes/g-1.jpg',
            }),
            gasto('g-2'),
          ]),
        );
      });
      expect(componente.columnas()).toEqual([
        'fecha', 'categoria', 'concepto', 'valor', 'odometro', 'adjunto', 'acciones',
      ]);
      expect(celdas('Concepto')).toEqual(['Parqueadero de noviembre', '—']);
      expect(celdas('Odómetro')).toEqual(['125.300 km', '—']);
      expect(todos('td[data-label="Adjunto"] a[aria-label="Ver adjunto"]').length).toBe(1);
      expect(celdas('Adjunto')[1]).toBe('—');
    });

    it('«Quién puso la plata» sale solo si alguien distinto de la caja la puso, y como texto, no como chip', async () => {
      await armar((g) => {
        g.respuesta = of(
          pagina([
            gasto('g-1', { pagado_por: 'conductor', pagado_por_nombre: 'Yojan' }),
            gasto('g-2', { pagado_por: 'proveedor', pagado_por_nombre: 'Bomba Texaco' }),
            gasto('g-3'),
          ]),
        );
      });
      expect(componente.columnas()).toEqual(['fecha', 'categoria', 'valor', 'pago', 'acciones']);
      expect(encabezados()).toContain('Quién puso la plata');
      expect(celdas('Quién puso la plata')).toEqual(['Conductor: Yojan', 'Quedó fiado: Bomba Texaco', 'Caja de la turbo']);
      // Lo de la caja también lo dice: una casilla en blanco no dice quién pagó. En la ficha del
      // celular esa casilla sigue sin pintarse (f-vacia), como antes.
      const celdaCaja = todos('tr.mat-mdc-row td[data-label="Quién puso la plata"]')[2];
      expect(celdaCaja.querySelector('.pago-caja')?.textContent?.trim()).toBe('Caja de la turbo');
      expect(celdaCaja.querySelector('.pago')).toBeNull();
      expect(celdaCaja.classList).toContain('f-vacia');
      expect(todos('td.f-vacia[data-label="Quién puso la plata"]').length).toBe(1);
      const pagos = todos('td[data-label="Quién puso la plata"] .pago');
      // La explicación sigue al pasar el mouse: lo fiado no lo «puso» nadie.
      expect(pagos[0].getAttribute('title')).toBe('Esta plata la puso el conductor Yojan, de su bolsillo');
      expect(pagos[1].getAttribute('title')).toContain('Quedó debiendo a Bomba Texaco (fiado)');
      expect(fixture.nativeElement.querySelector('app-pago-chip')).toBeNull();
    });
  });

  describe('el vehículo', () => {
    it('con un solo vehículo no salen el filtro ni la columna: repetirían la misma placa', async () => {
      await armar();
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(fixture.nativeElement.querySelector('td[data-label="Vehículo"]')).toBeNull();
      expect(filtros()).toEqual(['Buscar', 'Categoría', 'Desde', 'Hasta']);
      // En el celular la categoría toma el renglón entero y Desde/Hasta quedan juntas.
      expect(campo('Categoría')?.classList).toContain('ancho');
    });

    it('con dos o más vehículos vuelven a salir', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = of(pagina([TURBO, OTRO]));
      });
      expect(componente.columnas()).toEqual(['fecha', 'vehiculo', 'categoria', 'valor', 'acciones']);
      expect(celdas('Vehículo')).toEqual(['ABC123']);
      expect(filtros()).toEqual(['Buscar', 'Vehículo', 'Categoría', 'Desde', 'Hasta']);
    });

    it('si alguna fila es de otro vehículo, la columna y el filtro también salen', async () => {
      await armar((g) => {
        g.respuesta = of(pagina([gasto('g-1'), gasto('g-2', { vehiculo_id: 'veh-2' })]));
      });
      expect(celdas('Vehículo')).toEqual(['ABC123', '—']);
      expect(filtros()).toContain('Vehículo');
    });

    it('el filtro puesto se ve aunque haya un solo vehículo, para poder quitarlo', async () => {
      await armar();
      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      expect(filtros()).toContain('Vehículo');

      componente.limpiarFiltros();
      await estabilizar();
      expect(filtros()).not.toContain('Vehículo');
    });

    it('mientras la lista de vehículos no llega no se muestran placas, y la tabla sí', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = NEVER;
      });
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(celdas('Valor')).toEqual(['$ 60.000']);
    });
  });

  describe('la acción «Nuevo gasto general»', () => {
    it('va en la banda de los filtros, es el único botón relleno y abre el formulario', async () => {
      await armar();
      const boton = fixture.nativeElement.querySelector(
        '.page-toolbar > button.accion-principal',
      ) as HTMLButtonElement | null;
      expect(limpio(boton?.textContent)).toContain('Nuevo gasto general');
      expect(todos('[mat-flat-button]').length).toBe(1);

      boton?.click();
      expect(dialogo.open).toHaveBeenCalledWith(VehiculoGastoFormDialog, jasmine.anything());
      expect(dialogo.open.calls.mostRecent().args[1].data.item).toBeUndefined();
    });

    it('sin permiso de crear no sale, ni en la banda ni en el aviso de «no hay»', async () => {
      await armar(
        (g) => {
          g.respuesta = of(pagina([]));
        },
        { sinPermiso: 'transporte:crear' },
      );
      expect(fixture.nativeElement.querySelector('.accion-principal')).toBeNull();
      expect(texto()).toContain('Todavía no hay gastos generales registrados');
      expect(texto()).not.toContain('Agregar el primer gasto');
    });
  });

  describe('sin gastos y el paginador', () => {
    it('ni tabla ni paginador: el aviso lo dice, con un botón delineado que abre el formulario', async () => {
      await armar((g) => {
        g.respuesta = of(pagina([]));
      });
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();
      expect(texto()).toContain('Todavía no hay gastos generales registrados');

      const agregar = fixture.nativeElement.querySelector('.empty-state button') as HTMLButtonElement;
      expect(agregar.hasAttribute('mat-stroked-button')).toBeTrue();
      // El único relleno sigue siendo «Nuevo gasto general».
      expect(todos('[mat-flat-button]').length).toBe(1);

      agregar.click();
      expect(dialogo.open).toHaveBeenCalledWith(VehiculoGastoFormDialog, jasmine.anything());
    });

    it('con todo en una página no hay paginador; con más de una, sí', async () => {
      await armar();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();

      gastos.respuesta = of({ items: [gasto('g-1')], total: 30, page: 1, page_size: 20, pages: 2 });
      componente.recargar();
      await estabilizar();
      expect(fixture.nativeElement.querySelector('mat-paginator')).not.toBeNull();
    });
  });

  describe('si la consulta falla', () => {
    it('lo dice, con «Reintentar», y NO dice que no hay gastos', async () => {
      await armar((g) => {
        g.respuesta = throwError(
          () => new HttpErrorResponse({ status: 0, error: null, statusText: 'Unknown Error' }),
        );
      });
      const aviso = fixture.nativeElement.querySelector('.error-state') as HTMLElement | null;
      expect(limpio(aviso?.textContent)).toContain('No se pudieron cargar los gastos generales');
      expect(texto()).not.toContain('Todavía no hay gastos generales registrados');
      expect(fixture.nativeElement.querySelector('table')).toBeNull();

      gastos.respuesta = of(pagina([gasto('g-1')]));
      (fixture.nativeElement.querySelector('.error-state button') as HTMLButtonElement).click();
      await estabilizar();
      expect(fixture.nativeElement.querySelector('.error-state')).toBeNull();
      expect(celdas('Valor')).toEqual(['$ 60.000']);
    });
  });
});
