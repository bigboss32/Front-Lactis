import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';

import { CarteraFleteCliente } from '../../core/models';
import { CarteraFletesPage } from './cartera-fletes.page';
import { ViajesService } from './viajes.service';

/**
 * La cartera de fletes: un flete por kilo tiene centavos (1.234,57 kg × $150 = $185.185,50). Cada
 * cifra se muestra con ellos y el Total es la suma exacta de los saldos que se ven: redondeando cada
 * renglón al peso, tres saldos de «$ 1» daban un Total de «$ 2».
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

describe('CarteraFletesPage: centavos', () => {
  let fixture: ComponentFixture<CarteraFletesPage>;

  const armar = async (cartera: CarteraFleteCliente[]): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [CarteraFletesPage, NoopAnimationsModule],
      providers: [
        { provide: ViajesService, useValue: { cartera: () => of(cartera) } },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CarteraFletesPage);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const limpio = (texto: string | null | undefined): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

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
