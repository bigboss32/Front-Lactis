import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EMPTY, Observable, of, throwError } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Cliente, ViajeDetalle } from '../../core/models';
import { ClientesService } from '../clientes/clientes.service';
import { VehiculosService } from './vehiculos.service';
import { ViajeServicioFormData, ViajeServicioFormDialog } from './viaje-servicio-form.dialog';
import { ViajesService } from './viajes.service';

/**
 * Crear clientes sin salir de «Nuevo flete de ida/regreso»: el panelito «¿No está? Crear cliente nuevo»
 * y el atajo que pasa a un cliente ocasional al directorio para poder dejarle el flete a crédito.
 */

const VIAJE = { id: 'viaje-1', vehiculo_id: 'veh-1' } as ViajeDetalle;

function cliente(id: string, nombre: string): Cliente {
  return { id, nombre } as Cliente;
}

class ClientesFalso {
  create = jasmine
    .createSpy('create')
    .and.callFake(({ nombre }: { nombre: string }): Observable<Cliente> => of(cliente('c-nuevo', nombre)));
}

describe('ViajeServicioFormDialog: crear clientes desde el servicio', () => {
  let fixture: ComponentFixture<ViajeServicioFormDialog>;
  let dialogo: ViajeServicioFormDialog;
  let clientes: ClientesFalso;
  let snack: jasmine.Spy;

  const abrir = async (
    existentes: Cliente[] = [],
    permiso = true,
    extra: { viajes?: unknown; data?: Partial<ViajeServicioFormData>; api?: unknown } = {},
  ): Promise<void> => {
    clientes = new ClientesFalso();
    snack = jasmine.createSpy('open');
    await TestBed.configureTestingModule({
      imports: [ViajeServicioFormDialog, NoopAnimationsModule],
      providers: [
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: MAT_DIALOG_DATA, useValue: { viaje: VIAJE, ...extra.data } },
        {
          provide: MatDialogRef,
          useValue: {
            disableClose: false,
            backdropClick: () => EMPTY,
            keydownEvents: () => EMPTY,
            close: jasmine.createSpy('close'),
          },
        },
        { provide: MatSnackBar, useValue: { open: snack } },
        { provide: ApiService, useValue: extra.api ?? { get: () => of({ items: existentes }) } },
        { provide: VehiculosService, useValue: { getById: () => of({ tarifa_kilo: '1200' }) } },
        { provide: ViajesService, useValue: extra.viajes ?? {} },
        { provide: ClientesService, useValue: clientes },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (modulo: string, accion: string) =>
              permiso || !(modulo === 'clientes' && accion === 'crear'),
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeServicioFormDialog);
    dialogo = fixture.componentInstance;
    await estabilizar();
  };

  const estabilizar = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const botonDe = (texto: string): HTMLButtonElement | null =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes(texto)) ?? null;

  it('«Crear cliente nuevo» abre el panelito y «Cancelar» lo cierra sin crear nada', async () => {
    await abrir();
    expect(dialogo.creandoCliente()).toBeFalse();
    botonDe('Crear cliente nuevo')!.click();
    await estabilizar();
    expect(dialogo.creandoCliente()).toBeTrue();
    expect(botonDe('Crear y elegir')).not.toBeNull();

    dialogo.nombreNuevo.setValue('Alguien');
    dialogo.cerrarNuevoCliente();
    await estabilizar();
    expect(dialogo.creandoCliente()).toBeFalse();
    expect(dialogo.nombreNuevo.value).toBe('');
    expect(clientes.create).not.toHaveBeenCalled();
  });

  it('con el panelito abierto sigue habiendo UN solo botón relleno («Guardar»); «Crear y elegir» va con borde', async () => {
    await abrir();
    botonDe('Crear cliente nuevo')!.click();
    await estabilizar();

    const raiz = fixture.nativeElement as HTMLElement;
    const rellenos = Array.from(raiz.querySelectorAll('button[mat-flat-button]'));
    expect(rellenos.map((b) => (b.textContent ?? '').trim())).toEqual(['Guardar']);
    expect(botonDe('Crear y elegir')!.hasAttribute('mat-stroked-button')).toBeTrue();
    // El panelito no repite con una pista lo que ya dice su botón.
    expect(raiz.querySelector('.nuevo-cliente mat-hint')).toBeNull();

    // Y sigue creando y eligiendo, como siempre.
    dialogo.nombreNuevo.setValue('Tomates Don Hernando');
    await estabilizar();
    botonDe('Crear y elegir')!.click();
    await estabilizar();
    expect(clientes.create).toHaveBeenCalledOnceWith({ nombre: 'Tomates Don Hernando' });
    expect(dialogo.form.controls.cliente_id.value).toBe('c-nuevo');
  });

  it('sin permiso para crear clientes no aparece el botón', async () => {
    await abrir([], false);
    expect(botonDe('Crear cliente nuevo')).toBeNull();
  });

  it('un nombre de menos de 2 letras no se puede crear', async () => {
    await abrir();
    dialogo.nombreNuevo.setValue(' a ');
    await dialogo.crearClienteNuevo();
    expect(clientes.create).not.toHaveBeenCalled();
    expect(dialogo.nombreNuevoValido()).toBeFalse();
  });

  it('crea el cliente con el nombre limpio, lo deja elegido y cierra el panelito', async () => {
    await abrir([cliente('c-1', 'Ana')]);
    dialogo.abrirNuevoCliente();
    dialogo.nombreNuevo.setValue('  Tomates   Don  Hernando ');
    await dialogo.crearClienteNuevo();
    await estabilizar();

    expect(clientes.create).toHaveBeenCalledOnceWith({ nombre: 'Tomates Don Hernando' });
    expect(dialogo.form.controls.cliente_id.value).toBe('c-nuevo');
    expect(dialogo.clientes().map((c) => c.nombre)).toEqual(['Ana', 'Tomates Don Hernando']);
    expect(dialogo.creandoCliente()).toBeFalse();
  });

  it('si ya hay un cliente con ese nombre (sin importar mayúsculas) lo elige y no lo duplica', async () => {
    await abrir([cliente('c-7', 'Doña Marta')]);
    dialogo.abrirNuevoCliente();
    dialogo.nombreNuevo.setValue('doña  marta');
    await dialogo.crearClienteNuevo();

    expect(clientes.create).not.toHaveBeenCalled();
    expect(dialogo.form.controls.cliente_id.value).toBe('c-7');
    expect(dialogo.clientes().length).toBe(1);
    expect(snack).toHaveBeenCalled();
  });

  it('carga TODOS los clientes activos, página por página (no solo los 100 más nuevos)', async () => {
    const get = jasmine
      .createSpy('get')
      .and.callFake((_ruta: string, params: Record<string, unknown>) =>
        of(
          params['page'] === 1
            ? { items: [cliente('c-2', 'Nuevo')], total: 2, page: 1, page_size: 200, pages: 2 }
            : { items: [cliente('c-1', 'Antiguo')], total: 2, page: 2, page_size: 200, pages: 2 },
        ),
      );
    await abrir([], true, { api: { get } });

    expect(dialogo.clientes().map((c) => c.nombre)).toEqual(['Nuevo', 'Antiguo']);
    expect(get.calls.allArgs().map((args) => args[1]['page'])).toEqual([1, 2]);
    expect(get.calls.argsFor(0)).toEqual([
      '/clientes',
      jasmine.objectContaining({ estado: 'activo', page_size: 200 }),
    ]);
  });

  it('antes de crear pregunta al servidor: si ya hay uno con ese nombre (aunque no esté en la lista) lo elige', async () => {
    const get = jasmine
      .createSpy('get')
      .and.callFake((_ruta: string, params: Record<string, unknown>) =>
        of({ items: params['search'] ? [cliente('c-9', 'Doña  Marta'), cliente('c-10', 'Doña Marta Ruiz')] : [] }),
      );
    await abrir([], true, { api: { get } });
    dialogo.abrirNuevoCliente();
    dialogo.nombreNuevo.setValue('doña marta');
    await dialogo.crearClienteNuevo();

    expect(get).toHaveBeenCalledWith(
      '/clientes',
      jasmine.objectContaining({ search: 'doña marta', estado: 'activo' }),
    );
    expect(clientes.create).not.toHaveBeenCalled();
    expect(dialogo.form.controls.cliente_id.value).toBe('c-9');
    expect(dialogo.clientes().map((c) => c.id)).toEqual(['c-9']);
    expect(snack).toHaveBeenCalled();
  });

  it('si el servidor solo tiene nombres parecidos (no iguales), sí lo crea', async () => {
    const get = jasmine
      .createSpy('get')
      .and.callFake((_ruta: string, params: Record<string, unknown>) =>
        of({ items: params['search'] ? [cliente('c-10', 'Doña Marta Ruiz')] : [] }),
      );
    await abrir([], true, { api: { get } });
    dialogo.abrirNuevoCliente();
    dialogo.nombreNuevo.setValue('Doña Marta');
    await dialogo.crearClienteNuevo();

    expect(clientes.create).toHaveBeenCalledOnceWith({ nombre: 'Doña Marta' });
    expect(dialogo.form.controls.cliente_id.value).toBe('c-nuevo');
  });

  it('si el servidor falla, avisa, deja el panelito abierto y no elige a nadie', async () => {
    await abrir();
    clientes.create.and.returnValue(throwError(() => new Error('sin red')));
    dialogo.abrirNuevoCliente();
    dialogo.nombreNuevo.setValue('Pedro Pérez');
    await dialogo.crearClienteNuevo();

    expect(dialogo.form.controls.cliente_id.value).toBeNull();
    expect(dialogo.creandoCliente()).toBeTrue();
    expect(dialogo.creandoEnCurso()).toBeFalse();
    expect(snack).toHaveBeenCalled();
  });

  it('ocasional a crédito: ofrece pasarlo al directorio y lo deja a crédito', async () => {
    await abrir();
    dialogo.form.patchValue({ modo_cliente: 'ocasional', cliente_nombre: 'Doña Rosa', pagado_de_contado: false });
    await estabilizar();
    expect(dialogo.avisoCredito()).toBeTrue();
    const atajo = botonDe('en el directorio y dejarlo a crédito');
    expect(atajo).not.toBeNull();

    atajo!.click();
    await estabilizar();

    expect(clientes.create).toHaveBeenCalledOnceWith({ nombre: 'Doña Rosa' });
    expect(dialogo.form.controls.modo_cliente.value).toBe('directorio');
    expect(dialogo.form.controls.cliente_id.value).toBe('c-nuevo');
    expect(dialogo.form.controls.cliente_nombre.value).toBe('');
    // Sigue a crédito: no se marcó «pagado de contado» por su cuenta.
    expect(dialogo.form.controls.pagado_de_contado.value).toBeFalse();
    expect(dialogo.avisoCredito()).toBeFalse();
  });

  it('ocasional pagado de contado: no hay aviso ni atajo', async () => {
    await abrir();
    dialogo.form.patchValue({ modo_cliente: 'ocasional', cliente_nombre: 'Doña Rosa', pagado_de_contado: true });
    await estabilizar();
    expect(dialogo.avisoCredito()).toBeFalse();
    expect(botonDe('en el directorio y dejarlo a crédito')).toBeNull();
  });

  it('ocasional en un flete nuevo: la regla la dice el aviso de «Pagado de contado», sin pista repetida', async () => {
    await abrir();
    dialogo.form.patchValue({ modo_cliente: 'ocasional', cliente_nombre: 'Doña Rosa', pagado_de_contado: false });
    await estabilizar();

    const raiz = fixture.nativeElement as HTMLElement;
    const aviso = (): string => (raiz.querySelector('.aviso')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(aviso()).toContain('Un cliente ocasional no puede quedar a crédito');
    const parrafo = (raiz.querySelector('.aviso p')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(parrafo).toBe(
      'Un cliente ocasional no puede quedar a crédito: marque «Pagado de contado». A crédito solo ' +
        'quedan los clientes del directorio.',
    );
    // Antes lo mismo se decía también como pista bajo el nombre.
    expect(raiz.querySelectorAll('mat-hint').length).toBe(0);
    expect(raiz.textContent ?? '').not.toContain('Los fletes a crédito van al directorio');

    // De contado: ni aviso ni pista, nada que corregir.
    dialogo.form.patchValue({ pagado_de_contado: true });
    await estabilizar();
    expect(aviso()).toBe('');
    expect(raiz.querySelectorAll('mat-hint').length).toBe(0);
  });

  it('sin permiso para crear clientes el aviso de crédito sigue siendo cierto (no pide registrarlo) y no hay atajo', async () => {
    await abrir([], false);
    dialogo.form.patchValue({ modo_cliente: 'ocasional', cliente_nombre: 'Doña Rosa', pagado_de_contado: false });
    await estabilizar();

    const raiz = fixture.nativeElement as HTMLElement;
    const parrafo = (raiz.querySelector('.aviso p')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(parrafo).toContain('A crédito solo quedan los clientes del directorio.');
    expect(parrafo).not.toContain('regístrelo');
    expect(botonDe('en el directorio y dejarlo a crédito')).toBeNull();
  });

  it('la casilla dice «Es queso de la quesera (no se cobra)» y al marcarla sale la nota de qué significa', async () => {
    await abrir();
    const raiz = fixture.nativeElement as HTMLElement;
    const casilla = (raiz.querySelector('mat-checkbox[formcontrolname="es_interno"]')?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(casilla).toBe('Es queso de la quesera (no se cobra)');
    expect(raiz.textContent ?? '').not.toContain('Queso propio (interno)');
    expect(raiz.querySelector('.nota-queso')).toBeNull();

    dialogo.form.patchValue({ es_interno: true });
    await estabilizar();
    const nota = (raiz.querySelector('.nota-queso')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(nota).toBe(
      'No se le cobra a nadie: cuenta en los fletes y la utilidad del viaje, pero no entra a la caja ' +
        'ni a la cartera.',
    );
    // Va justo después de la casilla, antes de lo demás del flete.
    const toggles = raiz.querySelector('.toggles')!;
    expect(toggles.nextElementSibling?.classList.contains('nota-queso')).toBeTrue();

    dialogo.form.patchValue({ es_interno: false });
    await estabilizar();
    expect(raiz.querySelector('.nota-queso')).toBeNull();
  });
});
