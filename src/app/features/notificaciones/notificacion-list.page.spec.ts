import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { Notificacion } from '../../core/models';
import { NotificacionListPage } from './notificacion-list.page';
import { NotificacionesService } from './notificaciones.service';

const notificacion = (cambios: Partial<Notificacion> = {}): Notificacion =>
  ({
    id: 'n-1',
    estado: 'activo',
    empresa_id: 'e-1',
    created_at: '2026-12-04T15:00:00Z',
    updated_at: '2026-12-04T15:00:00Z',
    usuario_id: 'u-1',
    tipo: 'telegram_gasto',
    titulo: 'Su Telegram quedó vinculado',
    mensaje: 'Los avisos le llegan a @alirio.',
    referencia: null,
    leida: false,
    ...cambios,
  }) as Notificacion;

describe('NotificacionListPage', () => {
  it('los avisos del bot de Telegram salen con la etiqueta «Telegram», no con el tipo crudo', async () => {
    await TestBed.configureTestingModule({
      imports: [NotificacionListPage, NoopAnimationsModule],
      providers: [
        {
          provide: NotificacionesService,
          useValue: {
            listar: () => of({ items: [notificacion()], total: 1, page: 1, page_size: 20, pages: 1 }),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: AuthService, useValue: { hasPermission: () => false, perfil: () => null } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(NotificacionListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const chip = (fixture.nativeElement as HTMLElement).querySelector('.chip-tipo');
    expect(chip?.textContent?.trim()).toBe('Telegram');
    expect(fixture.componentInstance.etiquetaTipo('telegram_gasto')).toBe('Telegram');
  });
});
