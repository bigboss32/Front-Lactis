import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  AlertaDocumento,
  AlertasTransporte,
  Page,
  Vehiculo,
  VehiculoDocumento,
} from '../../core/models';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { DocumentoFormDialog } from './documento-form.dialog';
import { DocumentoListTab } from './documento-list.tab';
import { VehiculoDocumentosService } from './vehiculo-documentos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * La pestaña de documentos: la tabla solo muestra lo que dice algo (la descripción y el adjunto
 * que nadie llenó, y el «Vehículo» de un solo camión, no salen; las fechas, la vigencia y la plata
 * siempre), «Quién puso la plata» es texto y no un chip de color, el aviso de vencimientos no repite la placa del
 * único camión, y la acción «Nuevo documento» va en la banda de los filtros sin perderse.
 */

function documento(id: string, extra: Partial<VehiculoDocumento> = {}): VehiculoDocumento {
  return {
    id,
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-10-23T00:00:00Z',
    updated_at: '2026-10-23T00:00:00Z',
    vehiculo_id: 'veh-1',
    tipo: 'soat',
    descripcion: null,
    numero: null,
    fecha_expedicion: '2026-10-23',
    // Muy lejos: la vigencia no depende del día en que corra la prueba.
    fecha_vencimiento: '2099-10-23',
    valor: '480000',
    adjunto_url: null,
    pagado_por: 'caja',
    pagado_por_nombre: null,
    ...extra,
  };
}

function alerta(extra: Partial<AlertaDocumento> = {}): AlertaDocumento {
  return {
    documento_id: 'd-1',
    vehiculo_id: 'veh-1',
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: 'La turbo',
    tipo: 'soat',
    descripcion: null,
    numero: null,
    fecha_vencimiento: '2026-11-30',
    dias_restantes: -3,
    estado: 'vencido',
    ...extra,
  };
}

const TURBO = { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo' } as Vehiculo;
const OTRO = { id: 'veh-2', placa: 'XYZ987', nombre: null } as Vehiculo;

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class DocumentosFalso {
  respuesta: Observable<Page<VehiculoDocumento>> = of(pagina([documento('d-1')]));
  filtrar = jasmine
    .createSpy('filtrar')
    .and.callFake((): Observable<Page<VehiculoDocumento>> => this.respuesta);
  remove = jasmine.createSpy('remove').and.returnValue(of(undefined));
}

class VehiculosFalso {
  /** Un solo vehículo por defecto: es lo que tiene el dueño (la turbo). */
  respuestaVehiculos: Observable<Page<Vehiculo>> = of(pagina([TURBO]));
  respuestaAlertas: Observable<AlertasTransporte> = of({ documentos: [], mantenimientos: [] });
  list = jasmine
    .createSpy('list')
    .and.callFake((): Observable<Page<Vehiculo>> => this.respuestaVehiculos);
  alertas = jasmine
    .createSpy('alertas')
    .and.callFake((): Observable<AlertasTransporte> => this.respuestaAlertas);
}

describe('DocumentoListTab', () => {
  let fixture: ComponentFixture<DocumentoListTab>;
  let componente: DocumentoListTab;
  let documentos: DocumentosFalso;
  let dialogo: { open: jasmine.Spy };

  /** `sinPermiso`: el permiso («modulo:accion») que el usuario de la prueba NO tiene. */
  const armar = async (
    preparar?: (documentos: DocumentosFalso, vehiculos: VehiculosFalso) => void,
    opciones: { sinPermiso?: string } = {},
  ): Promise<void> => {
    documentos = new DocumentosFalso();
    const vehiculos = new VehiculosFalso();
    dialogo = {
      open: jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) }),
    };
    preparar?.(documentos, vehiculos);
    await TestBed.configureTestingModule({
      imports: [DocumentoListTab, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: VehiculoDocumentosService, useValue: documentos },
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
    fixture = TestBed.createComponent(DocumentoListTab);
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

  describe('las columnas que no dicen nada', () => {
    it('la descripción y el adjunto que nadie llenó no salen; tipo, fechas, vigencia, valor y acciones sí', async () => {
      await armar((d) => {
        d.respuesta = of(
          pagina([
            // Una descripción de puros espacios tampoco dice nada.
            documento('d-1', { descripcion: '   ' }),
            documento('d-2', {
              tipo: 'tecnomecanica',
              fecha_expedicion: null,
              fecha_vencimiento: '2099-03-01',
              valor: '250000',
            }),
          ]),
        );
      });
      expect(componente.columnas()).toEqual([
        'tipo', 'expedicion', 'vencimiento', 'vigencia', 'valor', 'acciones',
      ]);
      expect(encabezados()).toEqual(['Tipo', 'Expedición', 'Vence', 'Vigencia', 'Valor']);
      expect(celdas('Tipo')).toEqual(['SOAT', 'Tecnomecánica']);
      // La expedición es una fecha: su columna se queda aunque una fila no la tenga.
      expect(celdas('Expedición')).toEqual(['23/10/2026', '—']);
      expect(celdas('Vence')).toEqual(['23/10/2099', '01/03/2099']);
      expect(todos('td[data-label="Vigencia"] app-estado-chip').length).toBe(2);
      // La plata no se toca: cada fila sigue con su valor.
      expect(celdas('Valor')).toEqual(['$ 480.000', '$ 250.000']);
      expect(todos('tr.mat-mdc-row td.col-acciones').length).toBe(2);
    });

    it('basta una fila con el dato para que la columna salga; las demás dicen «—»', async () => {
      await armar((d) => {
        d.respuesta = of(
          pagina([
            documento('d-1', {
              tipo: 'seguro',
              numero: 'P-123',
              descripcion: 'Póliza todo riesgo',
              adjunto_url: 'soportes/d-1.pdf',
            }),
            documento('d-2'),
          ]),
        );
      });
      expect(componente.columnas()).toEqual([
        'tipo', 'descripcion', 'expedicion', 'vencimiento', 'vigencia', 'valor', 'adjunto',
        'acciones',
      ]);
      expect(celdas('Tipo')).toEqual(['Seguro · P-123', 'SOAT']);
      expect(celdas('Descripción')).toEqual(['Póliza todo riesgo', '—']);
      expect(todos('td[data-label="Adjunto"] a[aria-label="Ver adjunto"]').length).toBe(1);
      expect(celdas('Adjunto')[1]).toBe('—');
    });

    it('«Quién puso la plata» sale solo si alguien distinto de la caja la puso, y como texto, no como chip', async () => {
      await armar((d) => {
        d.respuesta = of(
          pagina([
            documento('d-1', { pagado_por: 'quesera' }),
            documento('d-2', { pagado_por: 'proveedor', pagado_por_nombre: 'Taller Don José' }),
            documento('d-3'),
          ]),
        );
      });
      expect(componente.columnas()).toContain('pago');
      expect(encabezados()).toContain('Quién puso la plata');
      expect(celdas('Quién puso la plata')).toEqual(['La quesera', 'Quedó fiado: Taller Don José', 'Caja de la turbo']);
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
      expect(pagos[1].getAttribute('title')).toContain('Quedó debiendo a Taller Don José (fiado)');
      expect(fixture.nativeElement.querySelector('app-pago-chip')).toBeNull();
      expect(fixture.nativeElement.querySelector('td[data-label="Quién puso la plata"] app-estado-chip')).toBeNull();
    });

    it('un documento en $ 0 no dice «Caja de la turbo»: no salió plata de ningún lado', async () => {
      await armar((d) => {
        d.respuesta = of(pagina([documento('d-1', { pagado_por: 'quesera' }), documento('d-2', { valor: '0' })]));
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

  describe('el vehículo', () => {
    it('con un solo vehículo no salen el filtro ni la columna: repetirían la misma placa', async () => {
      await armar();
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(fixture.nativeElement.querySelector('td[data-label="Vehículo"]')).toBeNull();
      expect(filtros()).toEqual(['Buscar', 'Tipo', 'Vence desde', 'Vence hasta']);
      // En el celular el tipo toma el renglón entero y las dos fechas quedan juntas.
      expect(campo('Tipo')?.classList).toContain('ancho');
    });

    it('con dos o más vehículos vuelven a salir', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = of(pagina([TURBO, OTRO]));
      });
      expect(componente.columnas()[0]).toBe('vehiculo');
      expect(celdas('Vehículo')).toEqual(['ABC123']);
      expect(filtros()).toEqual(['Buscar', 'Vehículo', 'Tipo', 'Vence desde', 'Vence hasta']);
      expect(campo('Tipo')?.classList).not.toContain('ancho');
    });

    it('si alguna fila es de otro vehículo, la columna y el filtro también salen', async () => {
      await armar((d) => {
        d.respuesta = of(pagina([documento('d-1'), documento('d-2', { vehiculo_id: 'veh-2' })]));
      });
      expect(componente.columnas()).toContain('vehiculo');
      expect(celdas('Vehículo')).toEqual(['ABC123', '—']);
      expect(filtros()).toContain('Vehículo');
    });

    it('el filtro puesto se ve aunque haya un solo vehículo, para poder quitarlo', async () => {
      await armar();
      expect(filtros()).not.toContain('Vehículo');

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
      expect(filtros()).not.toContain('Vehículo');
      expect(celdas('Valor')).toEqual(['$ 480.000']);
    });

    it('si la lista de vehículos falla tampoco, y la pestaña sigue funcionando', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = throwError(() => new Error('sin red'));
      });
      expect(componente.columnas()).not.toContain('vehiculo');
      expect(celdas('Valor')).toEqual(['$ 480.000']);
    });
  });

  describe('el aviso de vencimientos', () => {
    const dosAlertas = (): AlertasTransporte => ({
      documentos: [
        alerta(),
        alerta({
          documento_id: 'd-2',
          tipo: 'tecnomecanica',
          dias_restantes: 12,
          estado: 'por_vencer',
        }),
      ],
      mantenimientos: [],
    });

    const avisos = (): HTMLElement[] => todos('.banner-alertas li');

    it('con un solo vehículo no repite la placa: dice qué documento y cuándo', async () => {
      await armar((_, v) => {
        v.respuestaAlertas = of(dosAlertas());
      });
      const banner = fixture.nativeElement.querySelector('.banner-alertas') as HTMLElement | null;
      expect(banner?.getAttribute('role')).toBe('alert');
      expect(limpio(banner?.textContent)).toContain('Documentos vencidos o por vencer:');
      expect(avisos().map((aviso) => limpio(aviso.textContent))).toEqual([
        'SOAT — venció hace 3 días',
        'Tecnomecánica — vence en 12 días',
      ]);
      // El ya vencido resalta; el que está por vencer no.
      expect(avisos()[0].classList).toContain('vencido');
      expect(avisos()[1].classList).not.toContain('vencido');
    });

    it('con dos vehículos dice de cuál es cada documento', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = of(pagina([TURBO, OTRO]));
        v.respuestaAlertas = of(dosAlertas());
      });
      expect(limpio(avisos()[0].textContent)).toBe('SOAT ABC123 — venció hace 3 días');
    });

    it('si no se sabe cuántos vehículos hay, deja la placa que trae el aviso', async () => {
      await armar((_, v) => {
        v.respuestaVehiculos = NEVER;
        v.respuestaAlertas = of(dosAlertas());
      });
      expect(limpio(avisos()[0].textContent)).toBe('SOAT ABC123 — venció hace 3 días');
    });

    it('sin vencimientos no hay aviso', async () => {
      await armar();
      expect(fixture.nativeElement.querySelector('.banner-alertas')).toBeNull();
    });
  });

  describe('la acción «Nuevo documento»', () => {
    it('va en la banda de los filtros, es el único botón relleno y abre el formulario', async () => {
      await armar();
      const boton = fixture.nativeElement.querySelector(
        '.page-toolbar > button.accion-principal',
      ) as HTMLButtonElement | null;
      expect(limpio(boton?.textContent)).toContain('Nuevo documento');
      expect(todos('[mat-flat-button]').length).toBe(1);

      boton?.click();
      expect(dialogo.open).toHaveBeenCalledWith(DocumentoFormDialog, jasmine.anything());
      expect(dialogo.open.calls.mostRecent().args[1].data.item).toBeUndefined();
    });

    it('sin permiso de crear no sale, ni en la banda ni en el aviso de «no hay»', async () => {
      await armar(
        (d) => {
          d.respuesta = of(pagina([]));
        },
        { sinPermiso: 'transporte:crear' },
      );
      expect(fixture.nativeElement.querySelector('.accion-principal')).toBeNull();
      expect(texto()).toContain('Todavía no hay documentos registrados');
      expect(texto()).not.toContain('Agregar el primer documento');
    });
  });

  describe('sin documentos y el paginador', () => {
    it('ni tabla ni paginador: el aviso lo dice, con un botón delineado que abre el formulario', async () => {
      await armar((d) => {
        d.respuesta = of(pagina([]));
      });
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();
      expect(texto()).toContain('Todavía no hay documentos registrados');

      const agregar = fixture.nativeElement.querySelector('.empty-state button') as HTMLButtonElement;
      expect(agregar.hasAttribute('mat-stroked-button')).toBeTrue();
      // El único relleno sigue siendo «Nuevo documento».
      expect(todos('[mat-flat-button]').length).toBe(1);

      agregar.click();
      expect(dialogo.open).toHaveBeenCalledWith(DocumentoFormDialog, jasmine.anything());
    });

    it('con todo en una página no hay paginador; con más de una, sí', async () => {
      await armar();
      expect(fixture.nativeElement.querySelector('mat-paginator')).toBeNull();

      documentos.respuesta = of({
        items: [documento('d-1')],
        total: 25,
        page: 1,
        page_size: 20,
        pages: 2,
      });
      componente.recargar();
      await estabilizar();
      expect(fixture.nativeElement.querySelector('mat-paginator')).not.toBeNull();
    });
  });

  describe('si la consulta falla', () => {
    it('lo dice, con «Reintentar», y NO dice que no hay documentos', async () => {
      await armar((d) => {
        d.respuesta = throwError(
          () => new HttpErrorResponse({ status: 0, error: null, statusText: 'Unknown Error' }),
        );
      });
      const aviso = fixture.nativeElement.querySelector('.error-state') as HTMLElement | null;
      expect(limpio(aviso?.textContent)).toContain('No se pudieron cargar los documentos');
      expect(texto()).not.toContain('Todavía no hay documentos registrados');
      expect(fixture.nativeElement.querySelector('table')).toBeNull();

      documentos.respuesta = of(pagina([documento('d-1')]));
      (fixture.nativeElement.querySelector('.error-state button') as HTMLButtonElement).click();
      await estabilizar();
      expect(fixture.nativeElement.querySelector('.error-state')).toBeNull();
      expect(celdas('Valor')).toEqual(['$ 480.000']);
    });
  });
});
