import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { ViaticosDelViaje } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { pesosExactos } from '../../shared/pipes';
import {
  gastoViatico,
  movimientoViatico,
  resumenCuadrado,
  resumenPuso,
  resumenVacio,
  resumenViaticos,
} from './viaticos-calculos.spec';
import { MensajeTelegramDialog } from './marca-telegram';
import { CONCEPTO_PAGO_DE_BOLSILLO, ViaticosMovimientoDialog } from './viaticos-movimiento.dialog';
import { ViaticosGastoDialog } from './viaticos-gasto.dialog';
import { ViaticosViajePage } from './viaticos-viaje.page';
import { ViaticosService } from './viaticos.service';

/**
 * «Viáticos del viaje»: lo que se ve y lo que se ofrece. Las cuentas en sí están probadas en
 * viaticos-calculos.spec.ts; aquí se cuida que la pantalla las muestre, que haya UN solo botón
 * relleno, que ningún botón se ofrezca si el servidor lo rechazaría (permisos, anulado, sin
 * conductor, motivo para no borrar a la vista) y que las listas sumen las tarjetas.
 *
 * Angular quita los espacios entre elementos: se compara parte por parte, no «Gastó $ 260.000».
 */

const p = (v: number): string => pesosExactos(v).replace(/\s+/g, ' ');
/** Espacios normales (el formato de pesos usa uno duro entre «$» y la cifra). */
const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

const TODOS = ['consultar', 'crear', 'editar', 'eliminar'];

describe('ViaticosViajePage', () => {
  let fixture: ComponentFixture<ViaticosViajePage>;
  let abrir: jasmine.Spy;
  let obtener: jasmine.Spy;
  let eliminarMovimiento: jasmine.Spy;
  let resultadoDialogo: unknown;

  const armar = async (
    resumen: ViaticosDelViaje | (() => Observable<ViaticosDelViaje>),
    permisos: string[] = TODOS,
  ): Promise<void> => {
    resultadoDialogo = undefined;
    abrir = jasmine.createSpy('open').and.callFake(() => ({ afterClosed: () => of(resultadoDialogo) }));
    obtener = jasmine
      .createSpy('obtener')
      .and.callFake(typeof resumen === 'function' ? resumen : () => of(resumen));
    eliminarMovimiento = jasmine.createSpy('eliminarMovimiento').and.returnValue(of(undefined));
    await TestBed.configureTestingModule({
      imports: [ViaticosViajePage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: ViaticosService, useValue: { obtener, eliminarMovimiento, eliminarGasto: () => of(undefined) } },
        { provide: MatDialog, useValue: { open: abrir } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (_modulo: string, accion = 'consultar') => permisos.includes(accion),
            perfil: () => null,
            esSuperadmin: () => false,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViaticosViajePage);
    fixture.componentRef.setInput('id', 'v-1');
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const texto = (): string => plano(raiz().textContent);
  const botones = (): HTMLButtonElement[] => Array.from(raiz().querySelectorAll('button'));
  const boton = (parte: string): HTMLButtonElement | undefined =>
    botones().find((b) => plano(b.textContent).includes(parte));
  /** Los rellenos que se ven en el PC (el flotante es solo del celular). */
  const rellenosPc = (): Element[] =>
    Array.from(raiz().querySelectorAll('[mat-flat-button]')).filter((b) => !b.classList.contains('solo-celular'));
  const flotante = (): HTMLButtonElement | null => raiz().querySelector('button.accion-principal');
  const tarjeta = (titulo: string): HTMLElement | undefined =>
    Array.from(raiz().querySelectorAll<HTMLElement>('.cifras-viaticos .total-card')).find(
      (c) => plano(c.querySelector('.titulo')?.textContent) === titulo,
    );
  const resultado = (): HTMLElement | null => raiz().querySelector('.resultado');

  // ------------------------------------------------------------------ encabezado
  it('el encabezado dice el Nº, el conductor, la ruta y el estado, y vuelve a «Gastos» del viaje', async () => {
    await armar(resumenViaticos());
    expect(texto()).toContain('Viáticos del viaje Nº 12');
    expect(texto()).toContain('Yojan · Bogotá → Cali · en curso, salió el 10/07/2026');
    const volver = raiz().querySelector<HTMLAnchorElement>('a.accion-volver');
    expect(plano(volver?.textContent)).toContain('Volver al viaje');
    expect(volver?.getAttribute('href')).toBe('/transporte/viajes/v-1?vista=gastos');
    expect(obtener).toHaveBeenCalledWith('v-1');
  });

  it('si no se pudo cargar lo dice y ofrece reintentar', async () => {
    await armar(() => throwError(() => new Error('sin red')));
    expect(raiz().querySelector('[role="alert"]')).not.toBeNull();
    expect(boton('Reintentar')).toBeDefined();
    expect(resultado()).toBeNull();
  });

  // --------------------------------------------------------------------- tarjetas
  it('las tarjetas: «Devolvió» no sale en $ 0 y «N entregas» solo si hay más de una', async () => {
    await armar(resumenViaticos());
    expect(plano(tarjeta('Se le entregó')?.querySelector('.valor')?.textContent)).toBe(p(300000));
    expect(plano(tarjeta('Gastó')?.querySelector('.valor')?.textContent)).toBe(p(260000));
    expect(plano(tarjeta('Gastó')?.querySelector('.sub')?.textContent)).toBe('3 gastos');
    expect(tarjeta('Devolvió')).toBeUndefined();
    expect(tarjeta('Se le entregó')?.querySelector('.sub')).toBeNull();
  });

  it('con dos entregas y una devolución salen «2 entregas» y «Devolvió»', async () => {
    await armar(
      resumenViaticos({
        entregado: '350000.00',
        devuelto: '90000.00',
        saldo: '0.00',
        por_devolver: '0.00',
        movimientos: [
          movimientoViatico(),
          movimientoViatico({ id: 'm-2', fecha: '2026-07-11', valor: '50000.00', concepto: null }),
          movimientoViatico({ id: 'm-3', tipo: 'devolucion', fecha: '2026-07-13', valor: '90000.00', concepto: null }),
        ],
      }),
    );
    expect(plano(tarjeta('Se le entregó')?.querySelector('.sub')?.textContent)).toBe('2 entregas');
    expect(plano(tarjeta('Devolvió')?.querySelector('.valor')?.textContent)).toBe(p(90000));
  });

  // -------------------------------------------------------------------- resultado
  it('en curso con plata sin gastar: «Le quedan … por gastar o devolver», según lo anotado, y devolver con borde', async () => {
    await armar(resumenViaticos());
    const r = resultado()!;
    expect(plano(r.querySelector('h2')?.textContent)).toBe(`Le quedan ${p(40000)} por gastar o devolver`);
    expect(plano(r.textContent)).toContain('Según lo anotado, Yojan todavía tiene esa plata de la turbo.');
    expect(plano(r.querySelector('.frase')?.textContent)).toBe(`Se le entregaron ${p(300000)} y gastó ${p(260000)}.`);
    const devolver = boton('Registrar devolución');
    expect(devolver?.hasAttribute('mat-stroked-button')).toBeTrue();
    expect(plano(r.textContent)).not.toMatch(/[−-]\s*\$/);
  });

  it('finalizado con plata sin gastar: «Debe devolver …», y todo sigue permitido', async () => {
    await armar(resumenViaticos({ estado: 'finalizado', fecha_regreso: '2026-07-14' }));
    expect(plano(resultado()?.querySelector('h2')?.textContent)).toBe(`Debe devolver ${p(40000)}`);
    expect(boton('Registrar devolución')).toBeDefined();
    expect(boton('Anotar gasto')).toBeDefined();
    expect(raiz().querySelector('[aria-label^="Corregir el gasto"]')).not.toBeNull();
    expect(texto()).toContain('finalizado (10/07/2026 → 14/07/2026)');
  });

  it('puso de su bolsillo: lo dice con palabras y «Pagarle $ 50.000» abre la entrega con esa cifra', async () => {
    await armar(resumenPuso());
    expect(plano(resultado()?.querySelector('h2')?.textContent)).toBe(`Yojan puso ${p(50000)} de su bolsillo`);
    const pagar = boton(`Pagarle ${p(50000)}`);
    expect(pagar).toBeDefined();
    expect(boton('Registrar devolución')).toBeUndefined();
    pagar!.click();
    expect(abrir).toHaveBeenCalledWith(ViaticosMovimientoDialog, jasmine.objectContaining({
      data: jasmine.objectContaining({ modo: 'pago' }),
    }));
    expect(CONCEPTO_PAGO_DE_BOLSILLO).toBe('Se le pagó lo que puso de su bolsillo');
  });

  it('cuadrado: «Cuadrado: no sobra ni falta plata» y sin botón en el resultado', async () => {
    await armar(resumenCuadrado());
    expect(plano(resultado()?.querySelector('h2')?.textContent)).toBe('Cuadrado: no sobra ni falta plata');
    // Que se lea que ya no queda nada pendiente (es lo que se ve después de «Pagarle»).
    expect(plano(resultado()?.textContent)).toContain('Con estos viáticos, ni Yojan le debe plata a la turbo ni la turbo a él.');
    expect(resultado()?.querySelector('button')).toBeNull();
  });

  // ------------------------------------------------------------- botones y permisos
  it('un solo botón relleno: «Anotar gasto» cuando ya hay algo anotado (y el flotante hace lo mismo)', async () => {
    await armar(resumenViaticos());
    const rellenos = rellenosPc();
    expect(rellenos.length).toBe(1);
    expect(plano(rellenos[0].textContent)).toContain('Anotar gasto');
    expect(plano(flotante()?.textContent)).toContain('Anotar gasto');
    flotante()!.click();
    expect(abrir).toHaveBeenCalledWith(ViaticosGastoDialog, jasmine.anything());
  });

  it('sin nada anotado el único relleno es «Entregar viáticos», y «Anotar gasto» va con borde', async () => {
    await armar(resumenVacio());
    expect(texto()).toContain('Todavía no se le ha entregado plata de viáticos a Yojan para este viaje.');
    const rellenos = rellenosPc();
    expect(rellenos.length).toBe(1);
    expect(plano(rellenos[0].textContent)).toContain('Entregar viáticos');
    expect(boton('Anotar gasto')?.hasAttribute('mat-stroked-button')).toBeTrue();
    expect(plano(flotante()?.textContent)).toContain('Entregar viáticos');
    expect(resultado()).toBeNull();
  });

  it('el rol Consulta no ve ningún botón de acción (ni el flotante)', async () => {
    await armar(resumenViaticos({
      movimientos: [movimientoViatico()],
      gastos: [gastoViatico({ id: 'g-1', valor: '260000.00' })],
    }), ['consultar']);
    for (const t of ['Anotar gasto', 'Entregar', 'Registrar devolución', 'Pagarle', 'Subir foto']) {
      expect(boton(t)).withContext(t).toBeUndefined();
    }
    expect(raiz().querySelectorAll('button[mat-icon-button]').length).toBe(0);
    expect(flotante()).toBeNull();
    expect(rellenosPc().length).toBe(0);
  });

  it('quien solo puede crear anota y sube fotos, pero no ve el lápiz ni la papelera, y sabe a quién pedirle', async () => {
    await armar(resumenViaticos(), ['consultar', 'crear']);
    expect(boton('Anotar gasto')).toBeDefined();
    expect(boton('Subir foto')).toBeDefined();
    expect(raiz().querySelector('[aria-label^="Corregir el gasto"]')).toBeNull();
    expect(raiz().querySelector('[aria-label^="Eliminar"]')).toBeNull();
    expect(texto()).toContain('Si se equivocó en un gasto, pídale a un administrador que lo corrija.');
  });

  it('anulado: solo lectura, con el aviso arriba', async () => {
    await armar(resumenCuadrado({ estado: 'anulado' }));
    expect(texto()).toContain('Viaje anulado: sus viáticos ya no se modifican.');
    expect(texto()).toContain('viaje anulado');
    for (const t of ['Anotar gasto', 'Entregar', 'Registrar devolución', 'Pagarle', 'Subir foto']) {
      expect(boton(t)).withContext(t).toBeUndefined();
    }
    expect(raiz().querySelectorAll('button[mat-icon-button]').length).toBe(0);
    expect(flotante()).toBeNull();
  });

  it('sin conductor y sin nada: manda a «Editar viaje» y no ofrece entregar', async () => {
    await armar(resumenVacio({ conductor_nombre: '  ' }));
    expect(texto()).toContain('Este viaje no tiene conductor. Escriba primero quién maneja en «Editar viaje»');
    expect(texto()).toContain('Sin conductor');
    expect(boton('Entregar')).toBeUndefined();
    expect(boton('Anotar gasto')).toBeUndefined();
    expect(flotante()).toBeNull();
  });

  it('la papelera de un movimiento que el servidor no deja borrar sale deshabilitada, con el motivo A LA VISTA', async () => {
    const motivo = 'No se puede eliminar esta entrega: Yojan ya devolvió $ 40.000. Elimine primero la devolución.';
    await armar(resumenCuadrado({
      movimientos: [
        movimientoViatico({ motivo_para_no_eliminar: motivo, concepto: null }),
        movimientoViatico({ id: 'm-2', tipo: 'devolucion', fecha: '2026-07-13', valor: '40000.00', concepto: null }),
      ],
    }));
    const papeleras = Array.from(raiz().querySelectorAll<HTMLButtonElement>('button[aria-label^="Eliminar la "]'));
    expect(papeleras.length).toBe(2);
    expect(papeleras[0].disabled).toBeTrue();
    expect(papeleras[1].disabled).toBeFalse();
    const visible = raiz().querySelector('.motivo-fila');
    expect(plano(visible?.textContent)).toBe(motivo);
    // Sin nota, con motivo: solo el motivo (sin una raya suelta encima, que en el celular ocupa un
    // renglón); la devolución, sin nota ni motivo, sí lleva la raya.
    const celdaConMotivo = visible?.closest('td');
    expect(plano(celdaConMotivo?.textContent)).toBe(motivo);
    const celdaSinMotivo = raiz().querySelectorAll('td.mat-column-nota')[1];
    expect(plano(celdaSinMotivo?.textContent)).toBe('—');
    expect(papeleras[0].getAttribute('aria-describedby')?.split(' ')).toContain(visible?.id ?? 'x');
    papeleras[0].click();
    expect(abrir).not.toHaveBeenCalled();
  });

  it('borrar una devolución pregunta primero y dice cómo queda la cuenta', async () => {
    await armar(resumenCuadrado());
    const papelera = raiz().querySelector<HTMLButtonElement>('button[aria-label^="Eliminar la devolución"]')!;
    resultadoDialogo = true;
    papelera.click();
    expect(abrir).toHaveBeenCalledWith(ConfirmDialog, jasmine.objectContaining({
      data: jasmine.objectContaining({ titulo: 'Eliminar devolución' }),
    }));
    const mensaje = (abrir.calls.mostRecent().args[1] as { data: { mensaje: string } }).data.mensaje;
    expect(plano(mensaje)).toContain(`Después: a Yojan le quedarían ${p(40000)} por gastar o devolver.`);
    expect(eliminarMovimiento).toHaveBeenCalledWith('v-1', 'm-2');
  });

  // ----------------------------------------------------------- listas y cuadres
  it('la lista de gastos suma exacto «Gastó» (y la de entregas «Se le entregó»), sin avisos', async () => {
    await armar(resumenCuadrado());
    const pies = Array.from(raiz().querySelectorAll('tr.mat-mdc-footer-row:not([hidden])')).map((f) =>
      Array.from(f.querySelectorAll('td')).map((td) => plano(td.textContent)),
    );
    expect(pies).toContain(['Total gastado (3)', p(260000), '']);
    expect(pies).toContain(['Entregado', p(300000), '']);
    expect(pies).toContain(['Devuelto', p(40000), '']);
    expect(texto()).not.toContain('No cuadra');
  });

  it('si la lista no da la cifra del servidor, lo dice («No cuadra»)', async () => {
    await armar(resumenViaticos({ gastado: '260000.01', saldo: '39999.99', por_devolver: '39999.99' }));
    const avisos = Array.from(raiz().querySelectorAll('.aviso-cuadre')).map((a) => plano(a.textContent));
    expect(avisos.some((a) => a.startsWith('No cuadra: los gastos de la lista suman'))).toBeTrue();
  });

  it('la foto: «Ver foto» si la tiene; «Subir foto» si no (con permiso de crear)', async () => {
    await armar(resumenViaticos({
      gastado: '260000.00',
      gastos: [
        gastoViatico({ id: 'g-1', valor: '200000.00', adjunto_url: 'viaticos/recibo.jpg' }),
        gastoViatico({ id: 'g-2', valor: '60000.00', concepto: 'Almuerzo' }),
      ],
    }));
    const ver = raiz().querySelector<HTMLAnchorElement>('a.ver-foto');
    expect(ver?.getAttribute('href')).toContain('viaticos/recibo.jpg');
    expect(boton('Subir foto')?.getAttribute('aria-label')).toBe('Subir la foto del recibo de Almuerzo');
  });

  // ------------------------------------------------------------------ Telegram
  it('lo que anotó el bot dice «· por Telegram» junto a la fecha, y «Ver mensaje» abre lo que mandó', async () => {
    await armar(resumenViaticos({
      gastado: '260000.00',
      gastos: [
        gastoViatico({
          id: 'g-1',
          valor: '200000.00',
          concepto: 'Combustible: ACPM – Puerto Boyacá',
          origen: 'telegram',
          reportado_por: 'Yojan',
          mensaje_original: '(nota de voz) tanqueé 200 mil de ACPM en Puerto Boyacá',
        }),
        gastoViatico({ id: 'g-2', valor: '60000.00', concepto: 'Almuerzo' }),
      ],
    }));
    // Solo las filas de «En qué se gastó» (la tabla de entregas y devoluciones también tiene c-fecha).
    const filas = Array.from(raiz().querySelectorAll<HTMLTableRowElement>('tr.mat-mdc-row')).filter((tr) =>
      tr.querySelector('td.c-fecha app-marca-telegram'),
    );
    expect(filas.length).toBe(2);
    const fecha = filas[0].querySelector('td.c-fecha')!;
    const marca = fecha.querySelector('.marca');
    expect(plano(marca?.textContent)).toBe('· send por Telegram');
    expect(marca?.getAttribute('aria-label')).toBe('Anotado por Telegram por Yojan');
    // El de Lactis no lleva nada (y no se agregó ninguna columna).
    expect(filas[1].querySelector('td.c-fecha .marca')).toBeNull();
    expect(boton('Ver mensaje')).toBeDefined();
    expect(botones().filter((b) => plano(b.textContent) === 'Ver mensaje').length).toBe(1);

    const ver = fecha.querySelector<HTMLButtonElement>('button.ver-mensaje')!;
    expect(ver.getAttribute('aria-label')).toBe('Ver mensaje de Yojan por Telegram');
    ver.click();
    const [componente, config] = abrir.calls.mostRecent().args;
    expect(componente).toBe(MensajeTelegramDialog);
    expect(config.data.gasto.id).toBe('g-1');
  });

  // --------------------------------------------------------------------- notas
  it('nota de los viáticos viejos (como gasto normal) solo si los hay', async () => {
    await armar(resumenVacio({ viaticos_como_gasto_normal: '20000.00' }));
    expect(texto()).toContain(`Los viáticos de este viaje (${p(20000)}) están anotados como gasto normal`);
  });

  it('sin viáticos viejos no hay nota, y la explicación va plegada', async () => {
    await armar(resumenViaticos());
    expect(raiz().querySelector('.nota-viejos')).toBeNull();
    const details = raiz().querySelector<HTMLDetailsElement>('details.explicacion');
    expect(details).not.toBeNull();
    expect(details!.open).toBeFalse();
    expect(plano(details!.querySelector('summary')?.textContent)).toBe('¿Cómo funciona?');
  });
});
