import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { AlertasTransporte, Page, Vehiculo, VehiculoMantenimiento } from '../../core/models';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MantenimientoFormDialog } from './mantenimiento-form.dialog';
import { MantenimientoListTab } from './mantenimiento-list.tab';
import { MantenimientosService } from './mantenimientos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * La pestaña de mantenimientos: el chip «vencido / por vencer» solo va en el mantenimiento que
 * vigilan las alertas (el último por vehículo y tipo), un fallo de red no se lee como «no hay
 * mantenimientos», y la tabla solo muestra lo que dice algo (las columnas que nadie llenó y el
 * «Vehículo» de un solo camión no salen) sin perder la acción «Nuevo mantenimiento».
 */

function mantenimiento(id: string, extra: Partial<VehiculoMantenimiento> = {}): VehiculoMantenimiento {
  return {
    id,
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2020-01-01T00:00:00Z',
    updated_at: '2020-01-01T00:00:00Z',
    vehiculo_id: 'veh-1',
    fecha: '2020-01-10',
    tipo: 'preventivo',
    descripcion: 'Cambio de aceite',
    taller: null,
    odometro: null,
    valor: '180000',
    proximo_odometro: null,
    proxima_fecha: null,
    adjunto_url: null,
    pagado_por: 'caja',
    pagado_por_nombre: null,
    ...extra,
  };
}

/** El de enero anunciaba el 10/03; ese se hizo y anunció el 10/05, que ya pasó: ese SÍ está vencido. */
const VIEJO = mantenimiento('m-viejo', { fecha: '2020-01-10', proxima_fecha: '2020-03-10' });
const VIGILADO = mantenimiento('m-vigilado', { fecha: '2020-03-10', proxima_fecha: '2020-05-10' });
/** Otro vehículo, con el próximo muy lejos. */
const AL_DIA = mantenimiento('m-al-dia', {
  vehiculo_id: 'veh-2',
  fecha: '2020-02-01',
  proxima_fecha: '2099-01-01',
});

const TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo', odometro_actual: '50000' } as Vehiculo;
const OTRO = { id: 'veh-2', placa: 'XYZ987', nombre: null, odometro_actual: '10000' } as Vehiculo;

const ALERTAS: AlertasTransporte = {
  documentos: [],
  mantenimientos: [
    {
      mantenimiento_id: 'm-vigilado',
      vehiculo_id: 'veh-1',
      vehiculo_placa: 'ABC123',
      vehiculo_nombre: 'La turbo',
      tipo: 'preventivo',
      descripcion: 'Cambio de aceite',
      fecha: '2020-03-10',
      proxima_fecha: '2020-05-10',
      proximo_odometro: null,
      dias_restantes: -100,
      km_restantes: null,
      estado: 'vencido',
    },
  ],
};

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class MantenimientosFalso {
  respuesta: Observable<Page<VehiculoMantenimiento>> = of(pagina([VIGILADO, VIEJO, AL_DIA]));
  filtrar = jasmine
    .createSpy('filtrar')
    .and.callFake((): Observable<Page<VehiculoMantenimiento>> => this.respuesta);
  remove = jasmine.createSpy('remove').and.returnValue(of(undefined));
}

class VehiculosFalso {
  respuestaAlertas: Observable<AlertasTransporte> = of(ALERTAS);
  /** Dos vehículos por defecto: las pruebas del chip de urgencia usan los dos. */
  respuestaVehiculos: Observable<Page<Vehiculo>> = of(pagina([TURBO, OTRO]));
  list = jasmine
    .createSpy('list')
    .and.callFake((): Observable<Page<Vehiculo>> => this.respuestaVehiculos);
  alertas = jasmine
    .createSpy('alertas')
    .and.callFake((): Observable<AlertasTransporte> => this.respuestaAlertas);
}

describe('MantenimientoListTab', () => {
  let fixture: ComponentFixture<MantenimientoListTab>;
  let componente: MantenimientoListTab;
  let mantenimientos: MantenimientosFalso;
  let vehiculos: VehiculosFalso;
  let dialogo: { open: jasmine.Spy };

  /** `sinPermiso`: el permiso («modulo:accion») que el usuario de la prueba NO tiene. */
  const armar = async (
    preparar?: (mantenimientos: MantenimientosFalso, vehiculos: VehiculosFalso) => void,
    opciones: { sinPermiso?: string } = {},
  ): Promise<void> => {
    mantenimientos = new MantenimientosFalso();
    vehiculos = new VehiculosFalso();
    dialogo = {
      open: jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) }),
    };
    preparar?.(mantenimientos, vehiculos);
    await TestBed.configureTestingModule({
      imports: [MantenimientoListTab, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MantenimientosService, useValue: mantenimientos },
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
    fixture = TestBed.createComponent(MantenimientoListTab);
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
  const filtros = (): string[] => todos('.page-toolbar mat-label').map((label) => limpio(label.textContent));

  /** Las celdas de una columna (por su etiqueta de ficha), en el orden de la tabla. */
  const celdas = (etiqueta: string): string[] =>
    todos(`tr.mat-mdc-row td[data-label="${etiqueta}"]`).map((td) => limpio(td.textContent));

  /**
   * La celda «Próximo» de cada fila, en el orden de la tabla: la fecha y, si lo hay, el chip,
   * separados por un espacio (en pantalla los separa el diseño, no un espacio en el texto).
   */
  const proximos = (): string[] =>
    todos('tr.mat-mdc-row td[data-label="Próximo mantenimiento"]').map((td) => {
      const partes = Array.from(td.querySelectorAll('.proximo > span, app-estado-chip')) as HTMLElement[];
      return partes.length ? partes.map((parte) => limpio(parte.textContent)).join(' ') : limpio(td.textContent);
    });

  describe('el chip de urgencia del próximo', () => {
    it('solo marca vencido el que vigilan las alertas; el viejo ya reemplazado no lleva chip', async () => {
      await armar();
      expect(proximos()).toEqual([
        '10/05/2020 vencido',
        // El de enero anunciaba el 10/03 y ese ya se hizo: se ve su próximo, pero no «vencido».
        '10/03/2020',
        '01/01/2099 vigente',
      ]);
      expect(componente.urgenciaDe(VIGILADO)).toBe('vencido');
      expect(componente.urgenciaDe(VIEJO)).toBeNull();
      expect(componente.urgenciaDe(AL_DIA)).toBe('vigente');
    });

    it('uno que el servidor marca reemplazado no dice «vigente» aunque su próximo esté lejos', async () => {
      await armar();
      expect(componente.urgenciaDe({ ...AL_DIA, reemplazado: true })).toBeNull();
      expect(componente.urgenciaDe({ ...AL_DIA, reemplazado: false })).toBe('vigente');
    });

    it('lo que dicen las alertas manda: «por vencer» del servidor sale como «por vencer»', async () => {
      await armar((_, v) => {
        v.respuestaAlertas = of({
          documentos: [],
          mantenimientos: [{ ...ALERTAS.mantenimientos[0], estado: 'por_vencer' }],
        });
      });
      expect(componente.urgenciaDe(VIGILADO)).toBe('por vencer');
    });

    it('si las alertas no cargan no se afirma que algo esté vencido', async () => {
      await armar((_, v) => {
        v.respuestaAlertas = throwError(() => new Error('sin red'));
      });
      expect(proximos()).toEqual(['10/05/2020', '10/03/2020', '01/01/2099 vigente']);
      expect(texto()).not.toContain('vencido');
    });

    it('un registro sin próximo no tiene qué vigilar: dice «—» y no lleva chip', async () => {
      const SIN = mantenimiento('m-sin', { proxima_fecha: null });
      await armar((m) => {
        m.respuesta = of(pagina([SIN, AL_DIA]));
      });
      expect(proximos()).toEqual(['—', '01/01/2099 vigente']);
      expect(componente.urgenciaDe(SIN)).toBeNull();
    });

    it('si ningún registro anuncia su próximo, la columna «Próximo» no sale', async () => {
      await armar((m) => {
        m.respuesta = of(pagina([mantenimiento('m-sin', { proxima_fecha: null })]));
      });
      expect(componente.columnas()).not.toContain('proximo');
      expect(proximos()).toEqual([]);
      expect(encabezados()).not.toContain('Próximo');
    });
  });

  describe('las columnas que no dicen nada', () => {
    it('las descriptivas que nadie llenó no salen; fecha, tipo, descripción, valor y acciones sí', async () => {
      await armar((m) => {
        m.respuesta = of(
          pagina([
            // Un taller de puros espacios tampoco dice nada.
            mantenimiento('m-1', { taller: '   ' }),
            mantenimiento('m-2', { vehiculo_id: 'veh-2', valor: '95000' }),
          ]),
        );
      });
      expect(componente.columnas()).toEqual([
        'fecha', 'vehiculo', 'tipo', 'descripcion', 'valor', 'acciones',
      ]);
      expect(encabezados()).toEqual(['Fecha', 'Vehículo', 'Tipo', 'Descripción', 'Valor']);
      // La plata no se toca: cada fila sigue con su valor.
      expect(celdas('Valor')).toEqual(['$ 180.000', '$ 95.000']);
      expect(todos('tr.mat-mdc-row td.col-acciones').length).toBe(2);
    });

    it('basta una fila con el dato para que la columna salga; las demás dicen «—»', async () => {
      await armar((m) => {
        m.respuesta = of(
          pagina([
            mantenimiento('m-1', {
              taller: 'Taller Don José',
              odometro: '48000',
              adjunto_url: 'soportes/m-1.pdf',
              proxima_fecha: '2099-01-01',
            }),
            mantenimiento('m-2'),
          ]),
        );
      });
      expect(componente.columnas()).toEqual([
        'fecha', 'vehiculo', 'tipo', 'descripcion', 'taller', 'odometro', 'valor', 'proximo', 'adjunto', 'acciones',
      ]);
      expect(celdas('Taller')).toEqual(['Taller Don José', '—']);
      expect(celdas('Odómetro')).toEqual(['48.000 km', '—']);
      expect(todos('td[data-label="Adjunto"] a[aria-label="Ver adjunto"]').length).toBe(1);
      expect(celdas('Adjunto')[1]).toBe('—');
    });

    it('«Quién puso la plata» sale solo si alguien distinto de la caja la puso, y como texto, no como chip', async () => {
      await armar((m) => {
        m.respuesta = of(
          pagina([
            mantenimiento('m-1', { pagado_por: 'quesera' }),
            mantenimiento('m-2', { pagado_por: 'proveedor', pagado_por_nombre: 'Bomba Texaco' }),
            mantenimiento('m-3'),
          ]),
        );
      });
      expect(componente.columnas()).toContain('pago');
      expect(encabezados()).toContain('Quién puso la plata');
      expect(celdas('Quién puso la plata')).toEqual(['La quesera', 'Quedó fiado: Bomba Texaco', 'Caja de la turbo']);
      // Lo de la caja también lo dice: una casilla en blanco no dice quién pagó. En la ficha del
      // celular esa casilla sigue sin pintarse (f-vacia), como antes.
      const celdaCaja = todos('tr.mat-mdc-row td[data-label="Quién puso la plata"]')[2];
      expect(celdaCaja.querySelector('.pago-caja')?.textContent?.trim()).toBe('Caja de la turbo');
      expect(celdaCaja.querySelector('.pago')).toBeNull();
      expect(celdaCaja.classList).toContain('f-vacia');
      expect(todos('td.f-vacia[data-label="Quién puso la plata"]').length).toBe(1);
      const pagos = todos('td[data-label="Quién puso la plata"] .pago');
      // La explicación sigue al pasar el mouse: lo fiado no lo «puso» nadie.
      expect(pagos[0].getAttribute('title')).toBe('Esta plata la puso: La quesera');
      expect(pagos[1].getAttribute('title')).toContain('Quedó debiendo a Bomba Texaco (fiado)');
      expect(fixture.nativeElement.querySelector('app-pago-chip')).toBeNull();
    });

    it('un mantenimiento en $ 0 no dice «Caja de la turbo»: no salió plata de ningún lado', async () => {
      await armar((m) => {
        m.respuesta = of(
          pagina([mantenimiento('m-1', { pagado_por: 'quesera' }), mantenimiento('m-2', { valor: '0' })]),
        );
      });
      const celdaCero = todos('tr.mat-mdc-row td[data-label="Quién puso la plata"]')[1];
      expect(celdaCero.querySelector('.pago-caja')).toBeNull();
      expect(celdaCero.textContent?.trim()).toBe('');
      expect(celdaCero.classList).toContain('f-vacia');
    });

    it('si todo lo pagó la caja, «Quién puso la plata» no sale', async () => {
      await armar();
      expect(componente.columnas()).not.toContain('pago');
      expect(encabezados()).not.toContain('Quién puso la plata');
      expect(fixture.nativeElement.querySelector('.pago-caja')).toBeNull();
    });
  });

  describe('con un solo vehículo', () => {
    it('no salen el filtro ni la columna «Vehículo»: repetirían la misma placa en cada fila', async () => {
      await armar((m, v) => {
        v.respuestaVehiculos = of(pagina([TURBO]));
        m.respuesta = of(pagina([VIGILADO, VIEJO]));
      });
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(encabezados()).not.toContain('Vehículo');
      expect(fixture.nativeElement.querySelector('td[data-label="Vehículo"]')).toBeNull();
      expect(filtros()).toEqual(['Buscar', 'Tipo', 'Desde', 'Hasta']);
      // En el celular el tipo toma el renglón entero y Desde/Hasta quedan juntas.
      const campoTipo = todos('.page-toolbar mat-form-field').find(
        (campo) => limpio(campo.querySelector('mat-label')?.textContent) === 'Tipo',
      );
      expect(campoTipo?.classList).toContain('ancho');
    });

    it('si alguna fila es de otro vehículo, la columna y el filtro vuelven a salir', async () => {
      await armar((m, v) => {
        v.respuestaVehiculos = of(pagina([TURBO]));
        m.respuesta = of(pagina([VIGILADO, AL_DIA]));
      });
      expect(componente.columnas()).toContain('vehiculo');
      expect(celdas('Vehículo')).toEqual(['ABC123', '—']);
      expect(filtros()).toContain('Vehículo');
    });

    it('con dos o más vehículos todo vuelve a verse', async () => {
      await armar();
      expect(componente.columnas()).toContain('vehiculo');
      expect(celdas('Vehículo')).toEqual(['ABC123', 'ABC123', 'XYZ987']);
      expect(filtros()).toEqual(['Buscar', 'Vehículo', 'Tipo', 'Desde', 'Hasta']);
    });

    it('el filtro puesto se ve aunque haya un solo vehículo, para poder quitarlo', async () => {
      await armar((m, v) => {
        v.respuestaVehiculos = of(pagina([TURBO]));
        m.respuesta = of(pagina([VIGILADO]));
      });
      expect(filtros()).not.toContain('Vehículo');

      componente.vehiculoId.setValue('veh-1');
      await estabilizar();
      expect(filtros()).toContain('Vehículo');

      componente.limpiarFiltros();
      await estabilizar();
      expect(filtros()).not.toContain('Vehículo');
    });

    it('sin ningún vehículo registrado tampoco sale el filtro: no habría qué elegir', async () => {
      await armar((m, v) => {
        v.respuestaVehiculos = of(pagina([]));
        m.respuesta = of(pagina([]));
      });
      expect(componente.mostrarVehiculo()).toBeFalse();
      expect(filtros()).toEqual(['Buscar', 'Tipo', 'Desde', 'Hasta']);
    });

    it('mientras la lista de vehículos no llega no se muestran placas', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = NEVER;
      });
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(filtros()).not.toContain('Vehículo');
      // Las filas y su plata sí se ven.
      expect(celdas('Valor').length).toBe(3);
    });

    it('si la lista de vehículos falla tampoco, y la pestaña sigue funcionando', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = throwError(() => new Error('sin red'));
      });
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(celdas('Valor').length).toBe(3);
    });
  });

  describe('la acción «Nuevo mantenimiento»', () => {
    it('va en la banda de los filtros, es el único botón relleno y abre el formulario', async () => {
      await armar();
      const boton = fixture.nativeElement.querySelector(
        '.page-toolbar > button.accion-principal',
      ) as HTMLButtonElement | null;
      expect(limpio(boton?.textContent)).toContain('Nuevo mantenimiento');
      expect(todos('[mat-flat-button]').length).toBe(1);

      boton?.click();
      expect(dialogo.open).toHaveBeenCalledWith(MantenimientoFormDialog, jasmine.anything());
      expect(dialogo.open.calls.mostRecent().args[1].data.item).toBeUndefined();
    });

    it('sin permiso de crear no sale, ni en la banda ni en el aviso de «no hay»', async () => {
      await armar(
        (m) => {
          m.respuesta = of(pagina([]));
        },
        { sinPermiso: 'transporte:crear' },
      );
      expect(fixture.nativeElement.querySelector('.accion-principal')).toBeNull();
      expect(texto()).toContain('Todavía no hay mantenimientos registrados');
      expect(texto()).not.toContain('Agregar el primer mantenimiento');
    });
  });

  describe('sin mantenimientos', () => {
    it('ni tabla ni paginador: el aviso lo dice, con un botón delineado que abre el formulario', async () => {
      await armar((m) => {
        m.respuesta = of(pagina([]));
      });
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();
      expect(texto()).toContain('Todavía no hay mantenimientos registrados');

      const agregar = fixture.nativeElement.querySelector('.empty-state button') as HTMLButtonElement;
      expect(agregar.hasAttribute('mat-stroked-button')).toBeTrue();
      // El único relleno sigue siendo «Nuevo mantenimiento».
      expect(todos('[mat-flat-button]').length).toBe(1);

      agregar.click();
      expect(dialogo.open).toHaveBeenCalledWith(MantenimientoFormDialog, jasmine.anything());
    });

    it('con todo en una página no hay paginador; con más de una, sí', async () => {
      await armar();
      // Tres mantenimientos caben en una página de 20: el paginador solo diría «1 – 3 de 3».
      expect(componente.hayVariasPaginas()).toBeFalse();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();
      expect(celdas('Valor').length).toBe(3);

      mantenimientos.respuesta = of({
        items: [VIGILADO, VIEJO, AL_DIA],
        total: 45,
        page: 1,
        page_size: 20,
        pages: 3,
      });
      componente.recargar();
      await estabilizar();
      expect(fixture.nativeElement.querySelector('mat-paginator')).not.toBeNull();
    });

    it('en una página después de la primera el paginador sigue, para poder volver', async () => {
      await armar();
      componente.page.set(2);
      await estabilizar();
      expect(componente.hayVariasPaginas()).toBeTrue();
      expect(fixture.nativeElement.querySelector('mat-paginator')).not.toBeNull();
    });

    it('una página vacía de una lista que sí tiene mantenimientos no dice que no los hay', async () => {
      await armar((m) => {
        m.respuesta = of({ items: [], total: 21, page: 2, page_size: 20, pages: 2 });
      });
      expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();
      expect(texto()).not.toContain('Todavía no hay mantenimientos');
      expect(fixture.nativeElement.querySelector('mat-paginator')).not.toBeNull();
    });
  });

  describe('si la consulta falla', () => {
    const fallo = (): Observable<Page<VehiculoMantenimiento>> =>
      throwError(
        () => new HttpErrorResponse({ status: 0, error: null, statusText: 'Unknown Error' }),
      );

    it('lo dice, con «Reintentar», y NO dice que no hay mantenimientos', async () => {
      await armar((m) => {
        m.respuesta = fallo();
      });
      const aviso = fixture.nativeElement.querySelector('.error-state') as HTMLElement | null;
      expect(aviso).not.toBeNull();
      expect(limpio(aviso?.textContent)).toContain('No se pudieron cargar los mantenimientos');
      expect(texto()).not.toContain('Todavía no hay mantenimientos registrados');
      expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
    });

    it('si falla al cambiar un filtro, no deja a la vista las filas del filtro anterior', async () => {
      await armar();
      expect(componente.filas().length).toBe(3);

      mantenimientos.respuesta = fallo();
      componente.vehiculoId.setValue('veh-2');
      await estabilizar();

      expect(componente.filas()).toEqual([]);
      expect(componente.total()).toBe(0);
      expect(fixture.nativeElement.querySelector('.error-state')).not.toBeNull();
    });

    it('«Reintentar» vuelve a consultar y quita el aviso', async () => {
      await armar((m) => {
        m.respuesta = fallo();
      });
      mantenimientos.respuesta = of(pagina([VIGILADO]));
      const reintentar = (
        Array.from(fixture.nativeElement.querySelectorAll('.error-state button')) as HTMLButtonElement[]
      )[0];
      reintentar.click();
      await estabilizar();

      expect(fixture.nativeElement.querySelector('.error-state')).toBeNull();
      expect(componente.filas().length).toBe(1);
    });
  });
});
