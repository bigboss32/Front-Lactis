import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Subject, of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { AbonoFlete } from '../../core/models';
import { AbonosFleteListDialog } from './abonos-flete-list.dialog';
import { ViajesService } from './viajes.service';

/**
 * La lista de abonos de un flete SIEMPRE le dice a quien la abrió si se borró algo, también cuando
 * se cierra con Escape o con un clic afuera: si no, la pantalla de origen sigue mostrando el abono
 * borrado (y ofrece borrarlo otra vez, cosa que el servidor siempre rechaza).
 */

const ABONO: AbonoFlete = {
  id: 'ab-1',
  fecha: '2026-03-10',
  valor: '1000000',
  metodo: 'efectivo',
  referencia: null,
  observaciones: null,
};

describe('AbonosFleteListDialog: al cerrarse dice si hubo cambios', () => {
  let fixture: ComponentFixture<AbonosFleteListDialog>;
  let fondo: Subject<MouseEvent>;
  let teclas: Subject<KeyboardEvent>;
  let ref: {
    disableClose: boolean;
    close: jasmine.Spy;
    backdropClick: () => Subject<MouseEvent>;
    keydownEvents: () => Subject<KeyboardEvent>;
  };

  const abrir = async (): Promise<void> => {
    fondo = new Subject<MouseEvent>();
    teclas = new Subject<KeyboardEvent>();
    ref = {
      disableClose: false,
      close: jasmine.createSpy('close'),
      backdropClick: () => fondo,
      keydownEvents: () => teclas,
    };
    await TestBed.configureTestingModule({
      imports: [AbonosFleteListDialog, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { titulo: 'Abonos', servicioId: 's-1', abonos: [ABONO] } },
        { provide: MatDialogRef, useValue: ref },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: ViajesService, useValue: { eliminarAbono: () => of({ abonos: [] }) } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AbonosFleteListDialog);
    fixture.detectChanges();
    await fixture.whenStable();
  };

  /** Borra el abono confirmando el diálogo (se espía el MatDialog que usa el componente). */
  const borrarAbono = async (): Promise<void> => {
    spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({
      afterClosed: () => of(true),
    } as ReturnType<MatDialog['open']>);
    fixture.componentInstance.eliminarAbono(ABONO);
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('toma el cierre a su cargo (Escape y el clic afuera no cierran solos)', async () => {
    await abrir();
    expect(ref.disableClose).toBeTrue();
  });

  it('con Escape, después de borrar un abono, cierra diciendo que hubo cambios', async () => {
    await abrir();
    await borrarAbono();
    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(ref.close).toHaveBeenCalledOnceWith(true);
  });

  it('con un clic afuera, después de borrar un abono, también', async () => {
    await abrir();
    await borrarAbono();
    fondo.next(new MouseEvent('click'));
    expect(ref.close).toHaveBeenCalledOnceWith(true);
  });

  it('mientras se borra un abono no se cierra; cuando termina, Escape cierra diciendo que hubo cambios', async () => {
    await abrir();
    const respuesta = new Subject<{ abonos: AbonoFlete[] }>();
    spyOn(TestBed.inject(ViajesService), 'eliminarAbono').and.returnValue(
      respuesta.asObservable() as ReturnType<ViajesService['eliminarAbono']>,
    );
    await borrarAbono();
    expect(fixture.componentInstance.eliminando()).toBeTrue();

    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    fondo.next(new MouseEvent('click'));
    fixture.componentInstance.cerrar();
    expect(ref.close).not.toHaveBeenCalled();

    respuesta.next({ abonos: [] });
    respuesta.complete();
    await fixture.whenStable();
    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(ref.close).toHaveBeenCalledOnceWith(true);
  });

  it('sin borrar nada cierra diciendo que no hubo cambios; otra tecla no lo cierra', async () => {
    await abrir();
    teclas.next(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(ref.close).not.toHaveBeenCalled();
    teclas.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(ref.close).toHaveBeenCalledOnceWith(false);
  });
});
