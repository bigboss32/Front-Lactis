import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { AlertasTransporte, Page, Vehiculo, VehiculoMantenimiento } from '../../core/models';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MantenimientoListTab } from './mantenimiento-list.tab';
import { MantenimientosService } from './mantenimientos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * La pestaña de mantenimientos: el chip «vencido / por vencer» solo va en el mantenimiento que
 * vigilan las alertas (el último por vehículo y tipo), y un fallo de red no se lee como «no hay
 * mantenimientos».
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
  list = jasmine.createSpy('list').and.returnValue(
    of(
      pagina([
        { id: 'veh-1', placa: 'ABC123', nombre: 'La turbo', odometro_actual: '50000' } as Vehiculo,
        { id: 'veh-2', placa: 'XYZ987', nombre: null, odometro_actual: '10000' } as Vehiculo,
      ]),
    ),
  );
  alertas = jasmine
    .createSpy('alertas')
    .and.callFake((): Observable<AlertasTransporte> => this.respuestaAlertas);
}

describe('MantenimientoListTab', () => {
  let fixture: ComponentFixture<MantenimientoListTab>;
  let componente: MantenimientoListTab;
  let mantenimientos: MantenimientosFalso;
  let vehiculos: VehiculosFalso;

  const armar = async (
    preparar?: (mantenimientos: MantenimientosFalso, vehiculos: VehiculosFalso) => void,
  ): Promise<void> => {
    mantenimientos = new MantenimientosFalso();
    vehiculos = new VehiculosFalso();
    preparar?.(mantenimientos, vehiculos);
    await TestBed.configureTestingModule({
      imports: [MantenimientoListTab, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MantenimientosService, useValue: mantenimientos },
        { provide: VehiculosService, useValue: vehiculos },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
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

  /**
   * La celda «Próximo» de cada fila, en el orden de la tabla: la fecha y, si lo hay, el chip,
   * separados por un espacio (en pantalla los separa el diseño, no un espacio en el texto).
   */
  const proximos = (): string[] =>
    (
      Array.from(
        fixture.nativeElement.querySelectorAll('tr.mat-mdc-row td[data-label="Próximo mantenimiento"]'),
      ) as HTMLElement[]
    ).map((td) => {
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

    it('un registro sin próximo no tiene qué vigilar', async () => {
      await armar((m) => {
        m.respuesta = of(pagina([mantenimiento('m-sin', { proxima_fecha: null })]));
      });
      expect(proximos()).toEqual(['—']);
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
