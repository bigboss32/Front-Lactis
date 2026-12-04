import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { AlertasTransporte, Page, Vehiculo } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { VehiculoListPage } from './vehiculo-list.page';
import { VehiculosService } from './vehiculos.service';

/**
 * La lista de vehículos: la tarifa se ve con sus centavos, un fallo de red no se lee como «no hay
 * vehículos», y la confirmación de eliminar dice las condiciones de verdad.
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

function pagina<T>(items: T[]): Page<T> {
  return { items, total: items.length, page: 1, page_size: 20, pages: 1 };
}

class VehiculosFalso {
  respuesta: Observable<Page<Vehiculo>> = of(pagina([VEHICULO]));
  list = jasmine.createSpy('list').and.callFake((): Observable<Page<Vehiculo>> => this.respuesta);
  alertas = jasmine
    .createSpy('alertas')
    .and.returnValue(of({ documentos: [], mantenimientos: [] } as AlertasTransporte));
  remove = jasmine.createSpy('remove').and.returnValue(of(undefined));
}

describe('VehiculoListPage', () => {
  let fixture: ComponentFixture<VehiculoListPage>;
  let vehiculos: VehiculosFalso;
  let abrirDialogo: jasmine.Spy;

  const armar = async (preparar?: (vehiculos: VehiculosFalso) => void): Promise<void> => {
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
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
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

  const limpio = (texto: string | null | undefined): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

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
      'viajes', 'movimientos de caja', 'préstamos', 'pagos', 'aportes', 'retiros', 'ajustes',
      'gastos', 'mantenimientos', 'documentos con valor',
    ]) {
      expect(mensaje).toContain(condicion);
    }
    expect(vehiculos.remove).not.toHaveBeenCalled();
  });
});
