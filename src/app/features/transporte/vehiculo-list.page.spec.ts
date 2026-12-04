import { HttpErrorResponse } from '@angular/common/http';
import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  AlertaDocumento,
  AlertasTransporte,
  Page,
  Vehiculo,
  VehiculoDocumento,
  VehiculoMantenimiento,
} from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MantenimientosService } from './mantenimientos.service';
import { VehiculoDetailDialog } from './vehiculo-detail.dialog';
import { VehiculoDocumentosService } from './vehiculo-documentos.service';
import { VehiculoFormDialog } from './vehiculo-form.dialog';
import { VehiculoListPage } from './vehiculo-list.page';
import { VehiculosService } from './vehiculos.service';

/**
 * La lista de vehículos: la tarifa se ve con sus centavos, un fallo de red no se lee como «no hay
 * vehículos», y la confirmación de eliminar dice las condiciones de verdad.
 *
 * Y la pantalla limpia: sin subtítulo, sin las columnas opcionales que solo dirían «—», editar y
 * eliminar en el menú «⋮» (con su mismo permiso y su mismo efecto) y el paginador solo cuando hay
 * más de una página. La ficha del vehículo no pinta casillas vacías y enlaza a Mantenimiento.
 */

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
  tarifa_kilo: '150.33',
  odometro_actual: '120000',
  observaciones: null,
};

/** Un segundo vehículo con todo lo opcional anotado. */
const CON_DATOS: Vehiculo = {
  ...VEHICULO,
  id: 'veh-2',
  placa: 'XYZ987',
  nombre: null,
  marca: 'Chevrolet',
  linea: 'NPR',
  anio: 2015,
  capacidad_kg: '4500',
};

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

function alertaDocumento(vehiculoId: string, estado: AlertaDocumento['estado']): AlertaDocumento {
  return {
    documento_id: `doc-${estado}`,
    vehiculo_id: vehiculoId,
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: null,
    tipo: 'soat',
    descripcion: null,
    numero: null,
    fecha_vencimiento: '2026-12-01',
    dias_restantes: estado === 'vencido' ? -2 : 10,
    estado,
  };
}

const limpio = (texto: string | null | undefined): string =>
  (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

class VehiculosFalso {
  respuesta: Observable<Page<Vehiculo>> = of(pagina([VEHICULO]));
  respuestaAlertas: AlertasTransporte = { documentos: [], mantenimientos: [] };
  list = jasmine.createSpy('list').and.callFake((): Observable<Page<Vehiculo>> => this.respuesta);
  alertas = jasmine
    .createSpy('alertas')
    .and.callFake((): Observable<AlertasTransporte> => of(this.respuestaAlertas));
  remove = jasmine.createSpy('remove').and.returnValue(of(undefined));
}

describe('VehiculoListPage', () => {
  let fixture: ComponentFixture<VehiculoListPage>;
  let vehiculos: VehiculosFalso;
  let abrirDialogo: jasmine.Spy;

  /** `permisos` null = todos (el administrador). */
  const armar = async (
    preparar?: (vehiculos: VehiculosFalso) => void,
    permisos: string[] | null = null,
  ): Promise<void> => {
    vehiculos = new VehiculosFalso();
    preparar?.(vehiculos);
    abrirDialogo = jasmine
      .createSpy('open')
      .and.returnValue({ afterClosed: () => of(false) });
    await TestBed.configureTestingModule({
      imports: [VehiculoListPage, NoopAnimationsModule],
      providers: [
        { provide: VehiculosService, useValue: vehiculos },
        { provide: MatDialog, useValue: { open: abrirDialogo } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (modulo: string, accion: string) =>
              permisos === null || permisos.includes(`${modulo}:${accion}`),
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(VehiculoListPage);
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
  const encabezados = (): string[] =>
    Array.from(raiz().querySelectorAll('th.mat-mdc-header-cell')).map((th) => limpio(th.textContent));
  const celdas = (etiqueta: string): HTMLElement[] =>
    Array.from(raiz().querySelectorAll<HTMLElement>(`td[data-label="${etiqueta}"]`));
  const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
  const itemsDelMenu = (): HTMLButtonElement[] =>
    Array.from(overlay().querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item'));
  const abrirMenu = async (placa: string): Promise<void> => {
    const disparador = raiz().querySelector<HTMLButtonElement>(
      `button[aria-label="Más acciones del vehículo ${placa}"]`,
    );
    expect(disparador).withContext(`«⋮» de ${placa}`).not.toBeNull();
    disparador!.click();
    await estabilizar();
  };

  it('la tarifa por kilo se ve con sus centavos: es la que se cobra', async () => {
    await armar();
    const celda = fixture.nativeElement.querySelector('td[data-label="Tarifa/kg"]') as HTMLElement;
    expect(limpio(celda.textContent)).toBe('$ 150,33');
  });

  it('si la consulta falla lo dice, con «Reintentar», y NO dice que no hay vehículos', async () => {
    await armar((v) => {
      v.respuesta = throwError(
        () => new HttpErrorResponse({ status: 0, error: null, statusText: 'Unknown Error' }),
      );
    });
    const aviso = fixture.nativeElement.querySelector('.error-state') as HTMLElement | null;
    expect(limpio(aviso?.textContent)).toContain('No se pudieron cargar los vehículos');
    expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();

    vehiculos.respuesta = of(pagina([VEHICULO]));
    (aviso!.querySelector('button') as HTMLButtonElement).click();
    await estabilizar();
    expect(fixture.nativeElement.querySelector('.error-state')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('tr.mat-mdc-row').length).toBe(1);
  });

  it('eliminar avisa TODO lo que lo impide, no solo los viajes', async () => {
    await armar();
    fixture.componentInstance.eliminar(VEHICULO);

    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(ConfirmDialog);
    const mensaje: string = config.data.mensaje;
    expect(mensaje).toContain('ABC123');
    for (const condicion of [
      'viajes', 'movimientos de caja', 'préstamos', 'pagos', 'aportes', 'retiros', 'cuadres con el banco',
      'gastos', 'mantenimientos', 'documentos con valor',
    ]) {
      expect(mensaje).toContain(condicion);
    }
    expect(vehiculos.remove).not.toHaveBeenCalled();
  });

  it('sin subtítulo, y sin las columnas opcionales que solo dirían «—» (marca, capacidad, documentos)', async () => {
    await armar();

    expect(limpio(raiz().querySelector('app-page-header h1')?.textContent)).toBe('Vehículos');
    expect(raiz().querySelector('app-page-header p')).toBeNull();
    expect(encabezados()).toEqual(['Placa', 'Nombre', 'Tarifa/kg', 'Odómetro', 'Estado', '']);
    for (const etiqueta of ['Marca / línea', 'Capacidad', 'Documentos']) {
      // Ni en la tabla ni en la ficha del celular (que se arma con las mismas celdas).
      expect(celdas(etiqueta).length).withContext(etiqueta).toBe(0);
    }
    // Sin la capacidad, tarifa y odómetro van en mitades de la ficha y no en tercios con uno vacío.
    expect(celdas('Tarifa/kg')[0].classList).not.toContain('f-tercio');
    expect(celdas('Odómetro')[0].classList).not.toContain('f-tercio');
  });

  it('en cuanto un vehículo tiene marca o capacidad la columna vuelve, y al que no la tiene no se le pinta en la ficha', async () => {
    await armar((v) => (v.respuesta = of(pagina([VEHICULO, CON_DATOS]))));

    expect(encabezados()).toEqual([
      'Placa', 'Nombre', 'Marca / línea', 'Capacidad', 'Tarifa/kg', 'Odómetro', 'Estado', '',
    ]);
    expect(celdas('Marca / línea').map((td) => limpio(td.textContent))).toEqual(['—', 'Chevrolet NPR (2015)']);
    expect(celdas('Marca / línea').map((td) => td.classList.contains('f-vacia'))).toEqual([true, false]);
    expect(celdas('Capacidad').map((td) => limpio(td.textContent))).toEqual(['—', '4.500 kg']);
    expect(celdas('Capacidad').map((td) => td.classList.contains('f-vacia'))).toEqual([true, false]);
    // En la ficha del que tiene capacidad las tres cifras van en tercios; en la del que no, su casilla
    // no se pinta y tarifa y odómetro van en mitades (con tercios le quedaría un hueco).
    expect(celdas('Tarifa/kg').map((td) => td.classList.contains('f-tercio'))).toEqual([false, true]);
    expect(celdas('Odómetro').map((td) => td.classList.contains('f-tercio'))).toEqual([false, true]);
  });

  it('la columna de documentos vuelve cuando alguno está vencido o por vencer', async () => {
    await armar((v) => {
      v.respuestaAlertas = {
        documentos: [alertaDocumento('veh-1', 'vencido'), alertaDocumento('veh-1', 'por_vencer')],
        mantenimientos: [],
      };
    });

    expect(encabezados()).toContain('Documentos');
    const avisos = Array.from(celdas('Documentos')[0].querySelectorAll('.badge')).map((b) =>
      limpio(b.textContent),
    );
    expect(avisos).toEqual(['1 vencido', '1 por vencer']);
  });

  it('editar y eliminar van en el menú «⋮»: cada opción hace lo mismo que su icono y tocar «⋮» no abre la ficha', async () => {
    await armar();
    // Ya no hay iconos sueltos de lápiz y caneca en la fila; el ojo («Ver ficha») sigue a la vista.
    expect(raiz().querySelector('button[aria-label="Editar el vehículo ABC123"]')).toBeNull();
    expect(raiz().querySelector('button[aria-label="Eliminar el vehículo ABC123"]')).toBeNull();
    expect(raiz().querySelector('button[aria-label="Ver la ficha de ABC123"]')).not.toBeNull();

    await abrirMenu('ABC123');
    expect(abrirDialogo).not.toHaveBeenCalled();
    // El menú dice qué es al lector de pantalla, igual que su botón.
    expect(overlay().querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Más acciones del vehículo');
    expect(itemsDelMenu().map((b) => limpio(b.textContent))).toEqual(['edit Editar', 'delete Eliminar']);

    itemsDelMenu()[0].click();
    let [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(VehiculoFormDialog);
    expect(config.data.item).toBe(VEHICULO);
    await estabilizar();

    await abrirMenu('ABC123');
    itemsDelMenu().find((b) => limpio(b.textContent).includes('Eliminar'))!.click();
    [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(ConfirmDialog);
    expect(config.data.mensaje).toContain('ABC123');
  });

  it('sin permiso de editar ni de eliminar no sale el «⋮» (un menú vacío no sirve), y la ficha sigue', async () => {
    await armar(undefined, ['transporte:consultar']);
    expect(raiz().querySelector('button[aria-label^="Más acciones"]')).toBeNull();
    expect(raiz().querySelector('button[aria-label="Ver la ficha de ABC123"]')).not.toBeNull();
  });

  it('con permiso solo de eliminar, el menú trae solo «Eliminar»', async () => {
    await armar(undefined, ['transporte:eliminar']);
    await abrirMenu('ABC123');
    expect(itemsDelMenu().map((b) => limpio(b.textContent))).toEqual(['delete Eliminar']);
  });

  it('la ficha se abre con el foco en el diálogo (no con «Nuevo viaje» resaltado)', async () => {
    await armar();
    (raiz().querySelector('button[aria-label="Ver la ficha de ABC123"]') as HTMLButtonElement).click();

    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const [componente, config] = abrirDialogo.calls.mostRecent().args;
    expect(componente).toBe(VehiculoDetailDialog);
    expect(config.data.vehiculo).toBe(VEHICULO);
    expect(config.autoFocus).toBe('dialog');
  });

  it('con todos los vehículos en una página no hay paginador: solo diría «1 – 1 de 1»', async () => {
    await armar();
    expect(raiz().querySelector('mat-paginator')).toBeNull();
  });

  it('con más vehículos de los que caben en una página, el paginador sí sale', async () => {
    await armar((v) => (v.respuesta = of({ items: [VEHICULO], total: 45, page: 1, page_size: 20, pages: 3 })));
    expect(raiz().querySelector('mat-paginator')).not.toBeNull();
  });

  it('sin vehículos hay un solo botón relleno: «Nuevo vehículo»; el del estado vacío va con borde', async () => {
    await armar((v) => (v.respuesta = of(pagina<Vehiculo>([]))));

    const rellenos = Array.from(raiz().querySelectorAll('button[mat-flat-button]'));
    expect(rellenos.map((b) => limpio(b.textContent))).toEqual(['add Nuevo vehículo']);
    const vacio = raiz().querySelector('.empty-state button') as HTMLButtonElement;
    expect(limpio(vacio.textContent)).toBe('add Agregar el primer vehículo');
    expect(vacio.hasAttribute('mat-stroked-button')).toBeTrue();
  });
});

describe('VehiculoDetailDialog: la ficha sin casillas vacías', () => {
  let fixture: ComponentFixture<VehiculoDetailDialog>;
  let cerrar: jasmine.Spy;
  let navegar: jasmine.Spy;

  const armar = async (
    vehiculo: Vehiculo,
    respuesta: Observable<Page<VehiculoDocumento>> = of(pagina<VehiculoDocumento>([])),
  ): Promise<void> => {
    cerrar = jasmine.createSpy('close');
    navegar = jasmine.createSpy('navigate').and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [VehiculoDetailDialog, NoopAnimationsModule],
      providers: [
        { provide: VehiculoDocumentosService, useValue: { filtrar: () => respuesta } },
        {
          provide: MantenimientosService,
          useValue: { filtrar: () => of(pagina<VehiculoMantenimiento>([])) },
        },
        {
          provide: MatDialogRef,
          useValue: { close: cerrar, backdropClick: () => NEVER, keydownEvents: () => NEVER },
        },
        { provide: MAT_DIALOG_DATA, useValue: { vehiculo } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: Router, useValue: { navigate: navegar } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(VehiculoDetailDialog);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const casillas = (): [string, string][] =>
    Array.from(raiz().querySelectorAll<HTMLElement>('.info-grid > div')).map((casilla) => {
      const etiqueta = limpio(casilla.querySelector('.etq')?.textContent);
      return [etiqueta, limpio(casilla.textContent).slice(etiqueta.length).trim()];
    });

  it('sin marca, año ni capacidad no pinta tres «—»: primero la tarifa y el odómetro', async () => {
    await armar(VEHICULO);
    expect(casillas()).toEqual([
      ['Tarifa por kilo', '$ 150,33'],
      ['Odómetro actual', '120.000 km'],
      ['Estado', 'activo'],
    ]);
  });

  it('con marca, línea, año y capacidad, cada dato en su casilla', async () => {
    await armar(CON_DATOS);
    expect(casillas()).toEqual([
      ['Tarifa por kilo', '$ 150,33'],
      ['Odómetro actual', '120.000 km'],
      ['Marca / línea', 'Chevrolet NPR'],
      ['Año', '2015'],
      ['Capacidad', '4.500 kg'],
      ['Estado', 'activo'],
    ]);
  });

  it('sin documentos ni mantenimientos lo dice corto y enlaza a Mantenimiento, donde se registran', async () => {
    await armar(VEHICULO);
    expect(
      Array.from(raiz().querySelectorAll('.sin-datos')).map((p) => limpio(p.textContent)),
    ).toEqual(['Sin documentos registrados', 'Sin mantenimientos registrados']);

    const enlace = raiz().querySelector('button.ir-mantenimiento') as HTMLButtonElement;
    expect(limpio(enlace.textContent)).toBe('Ir a Mantenimiento arrow_forward');
    enlace.click();
    expect(cerrar).toHaveBeenCalledWith(false);
    expect(navegar).toHaveBeenCalledWith(['/transporte/mantenimiento']);
  });

  it('si la consulta falla no dice «sin documentos»: dice que no llegó, con «Reintentar»', async () => {
    await armar(
      VEHICULO,
      throwError(() => new HttpErrorResponse({ status: 0, error: null, statusText: 'Unknown Error' })),
    );
    expect(raiz().querySelector('[role="alert"]')).not.toBeNull();
    expect(raiz().querySelector('.sin-datos')).toBeNull();
    expect(raiz().querySelector('.ir-mantenimiento')).toBeNull();
  });
});
