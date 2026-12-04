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

  /** Abre la lista con esos abonos; `puedeEliminar` es el permiso transporte:eliminar. */
  const abrir = async (abonos: AbonoFlete[] = [ABONO], puedeEliminar = true): Promise<void> => {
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
        { provide: MAT_DIALOG_DATA, useValue: { titulo: 'Abonos', servicioId: 's-1', abonos } },
        { provide: MatDialogRef, useValue: ref },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: ViajesService, useValue: { eliminarAbono: () => of({ abonos: [] }) } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => puedeEliminar, perfil: () => null, esSuperadmin: () => false },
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

/** Lo que se ve en la lista: lo que dice cada abono, sin columnas vacías y con la cifra exacta. */
describe('AbonosFleteListDialog: lo que se ve', () => {
  let fixture: ComponentFixture<AbonosFleteListDialog>;
  let abrirConfirmacion: jasmine.Spy;

  const CON_TODO: AbonoFlete = {
    id: 'ab-2',
    fecha: '2026-11-23',
    valor: '185185.50',
    metodo: 'transferencia',
    referencia: '98765',
    observaciones: 'Pago de contado',
  };

  const abrir = async (abonos: AbonoFlete[], puedeEliminar = true): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [AbonosFleteListDialog, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { titulo: 'Abonos', servicioId: 's-1', abonos } },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            close: jasmine.createSpy('close'),
            backdropClick: () => new Subject<MouseEvent>(),
            keydownEvents: () => new Subject<KeyboardEvent>(),
          },
        },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        { provide: ViajesService, useValue: { eliminarAbono: () => of({ abonos: [] }) } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => puedeEliminar, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AbonosFleteListDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    // La confirmación de eliminar no se abre de verdad: se mira qué diría.
    abrirConfirmacion = spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({
      afterClosed: () => of(false),
    } as ReturnType<MatDialog['open']>);
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  /** Texto de la lista con los espacios normalizados (los pesos llevan un espacio duro). */
  const texto = (): string => (raiz().textContent ?? '').replace(/\s+/g, ' ');
  const encabezados = (): string[] =>
    Array.from(raiz().querySelectorAll('th')).map((th) => (th.textContent ?? '').trim());
  const botonesEliminar = (): HTMLButtonElement[] =>
    Array.from(raiz().querySelectorAll<HTMLButtonElement>('button[aria-label="Eliminar este abono"]'));

  it('si ningún abono tiene observaciones, la columna «Observaciones» no se muestra (sería una fila de «—»)', async () => {
    await abrir([ABONO]);
    expect(fixture.componentInstance.columnas()).toEqual(['fecha', 'valor', 'metodo', 'acciones']);
    expect(encabezados()).not.toContain('Observaciones');
    expect(texto()).not.toContain('—');
  });

  it('unas observaciones de solo espacios tampoco cuentan', async () => {
    await abrir([{ ...ABONO, observaciones: '   ' }]);
    expect(encabezados()).not.toContain('Observaciones');
  });

  it('si algún abono tiene observaciones, la columna vuelve (y el que no tiene dice «—»)', async () => {
    await abrir([CON_TODO, ABONO]);
    expect(fixture.componentInstance.columnas()).toEqual(['fecha', 'valor', 'metodo', 'observaciones', 'acciones']);
    expect(encabezados()).toContain('Observaciones');
    expect(texto()).toContain('Pago de contado');
    expect(texto()).toContain('—');
  });

  it('la referencia se ve debajo del método, solo si la anotaron', async () => {
    await abrir([CON_TODO, ABONO]);
    expect(texto()).toContain('Transferencia Ref. 98765');
    expect(raiz().querySelectorAll('.referencia').length).toBe(1);
  });

  it('el valor va con sus centavos: el saldo de un flete por kilo los trae', async () => {
    await abrir([CON_TODO]);
    expect(texto()).toContain('$ 185.185,50');
  });

  it('eliminar sigue a la mano en cada abono (con su permiso) y la confirmación dice la misma cifra, con centavos', async () => {
    await abrir([CON_TODO, ABONO]);
    const botones = botonesEliminar();
    expect(botones.length).toBe(2);
    botones[0].click();
    expect(abrirConfirmacion).toHaveBeenCalledTimes(1);
    const datos = abrirConfirmacion.calls.mostRecent().args[1].data as { mensaje: string };
    expect(datos.mensaje.replace(/\s+/g, ' ')).toContain('¿Eliminar el abono de $ 185.185,50?');
    // «Saldo» es solo lo que se le debe a una persona (la tabla de la caja): aquí es lo por cobrar.
    expect(datos.mensaje).toContain('Se recalculará lo que falta por cobrar del flete.');
    expect(datos.mensaje).not.toContain('saldo');
  });

  it('sin el permiso transporte:eliminar no hay botón de eliminar (el servidor lo rechazaría)', async () => {
    await abrir([CON_TODO], false);
    expect(botonesEliminar().length).toBe(0);
  });

  it('al abrir, el foco va al título: ni al botón de eliminar del primer abono ni a «Cerrar»', async () => {
    await abrir([CON_TODO]);
    const titulo = raiz().querySelector('h2')!;
    expect(titulo.hasAttribute('cdkFocusInitial')).toBeTrue();
    // Se le puede dar el foco, pero Tab no se detiene en él.
    expect(titulo.getAttribute('tabindex')).toBe('-1');
    expect(raiz().querySelectorAll('button[cdkFocusInitial]').length).toBe(0);
    expect(botonesEliminar().length).toBe(1);
  });

  it('sin abonos lo dice', async () => {
    await abrir([]);
    expect(texto()).toContain('No hay abonos registrados');
  });

  it('se ve como hoja inferior en el celular (clase dlg-transporte)', async () => {
    await abrir([ABONO]);
    expect(raiz().classList).toContain('dlg-transporte');
  });
});
