import { TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';

import { Auditoria } from '../../core/models';
import { AuditoriaDetalleDialog } from './auditoria-detalle.dialog';
import { AuditoriaPage } from './auditoria.page';
import { AuditoriaService } from './auditoria.service';

const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

const registro = (cambios: Partial<Auditoria> = {}): Auditoria => ({
  id: 'a-1',
  created_at: '2026-12-04T15:00:00Z',
  empresa_id: 'e-1',
  usuario_id: 'v-1',
  ip: null,
  modulo: 'transporte',
  accion: 'crear',
  entidad: 'vehiculo_gastos',
  entidad_id: 'g-1',
  antes: null,
  despues: { valor: 15000 },
  usuario_nombre: 'Pedro Pérez (Telegram)',
  ...cambios,
});

describe('AuditoriaPage', () => {
  const armar = async (items: Auditoria[]) => {
    const abrir = jasmine.createSpy('open');
    await TestBed.configureTestingModule({
      imports: [AuditoriaPage, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        {
          provide: AuditoriaService,
          useValue: {
            listar: () => of({ items, total: items.length, page: 1, page_size: 20, pages: 1 }),
            logins: () => of({ items: [], total: 0, page: 1, page_size: 20, pages: 1 }),
          },
        },
        { provide: MatDialog, useValue: { open: abrir } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AuditoriaPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, raiz: fixture.nativeElement as HTMLElement };
  };

  it('la columna «Quién» dice quién hizo cada operación (también un conductor desde Telegram)', async () => {
    const { raiz } = await armar([registro(), registro({ id: 'a-2', usuario_nombre: 'Alirio Gómez' }), registro({ id: 'a-3', usuario_nombre: null })]);
    const encabezados = Array.from(raiz.querySelectorAll('th')).map((th) => plano(th.textContent));
    expect(encabezados).toContain('Quién');
    const filas = Array.from(raiz.querySelectorAll<HTMLElement>('tr.mat-mdc-row')).map((f) => plano(f.textContent));
    expect(filas[0]).toContain('Pedro Pérez (Telegram)');
    expect(filas[1]).toContain('Alirio Gómez');
    // Sin nombre no se inventa uno.
    expect(filas[2]).toContain('—');
  });

  it('un servidor de antes no manda usuario_nombre: sale «—»', async () => {
    const viejo = registro();
    delete viejo.usuario_nombre;
    const { raiz } = await armar([viejo]);
    const celdas = Array.from(raiz.querySelectorAll<HTMLElement>('tr.mat-mdc-row td')).map((td) => plano(td.textContent));
    expect(celdas[1]).toBe('—');
  });
});

describe('AuditoriaDetalleDialog', () => {
  it('muestra quién lo hizo', async () => {
    await TestBed.configureTestingModule({
      imports: [AuditoriaDetalleDialog, NoopAnimationsModule],
      providers: [{ provide: MAT_DIALOG_DATA, useValue: { registro: registro() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AuditoriaDetalleDialog);
    fixture.detectChanges();
    expect(plano((fixture.nativeElement as HTMLElement).querySelector('.meta')?.textContent)).toContain(
      'Quién Pedro Pérez (Telegram)',
    );
  });
});
