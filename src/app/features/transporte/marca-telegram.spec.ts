import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';

import { VehiculoGasto } from '../../core/models';
import { pesosExactos } from '../../shared/pipes';
import {
  MarcaTelegram,
  MensajeTelegramDialog,
  esDeTelegram,
  etiquetaMarcaTelegram,
  mensajeOriginal,
  textoGastosPorTelegram,
} from './marca-telegram';
import { gastoViatico } from './viaticos-calculos.spec';

/**
 * La marca «· por Telegram» (diseño §6.3): sale solo en lo que anotó el bot, dice quién lo mandó
 * a los lectores de pantalla y «Ver mensaje» es un botón (en el celular no hay hover) que abre lo
 * que mandó tal cual.
 */

const plano = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

const DE_TELEGRAM: Partial<VehiculoGasto> = {
  origen: 'telegram',
  reportado_por: 'Yojan',
  mensaje_original: 'almuerzo 15 mil',
  categoria_leida: 'comida',
};

describe('marca «por Telegram»: funciones', () => {
  it('esDeTelegram: sin `origen` (servidor de antes) es de Lactis', () => {
    expect(esDeTelegram(gastoViatico())).toBeFalse();
    expect(esDeTelegram(gastoViatico({ origen: 'lactis' }))).toBeFalse();
    expect(esDeTelegram(gastoViatico({ origen: 'telegram' }))).toBeTrue();
    expect(esDeTelegram(null)).toBeFalse();
  });

  it('la etiqueta dice quién lo mandó, y sin nombre no inventa uno', () => {
    expect(etiquetaMarcaTelegram({ reportado_por: 'Yojan' })).toBe('Anotado por Telegram por Yojan');
    expect(etiquetaMarcaTelegram({ reportado_por: '  ' })).toBe('Anotado por Telegram');
    expect(etiquetaMarcaTelegram({ reportado_por: null })).toBe('Anotado por Telegram');
  });

  it('mensajeOriginal: null si no hay nada que mostrar', () => {
    expect(mensajeOriginal({ mensaje_original: ' almuerzo 15 mil ' })).toBe('almuerzo 15 mil');
    expect(mensajeOriginal({ mensaje_original: '' })).toBeNull();
    expect(mensajeOriginal({})).toBeNull();
  });

  it('textoGastosPorTelegram: cuántos de los gastos llegaron por Telegram', () => {
    const lactis = gastoViatico();
    const tg = gastoViatico(DE_TELEGRAM);
    expect(textoGastosPorTelegram([])).toBe('');
    expect(textoGastosPorTelegram([lactis, lactis])).toBe('');
    expect(textoGastosPorTelegram([tg])).toBe('por Telegram');
    expect(textoGastosPorTelegram([tg, tg])).toBe('todos por Telegram');
    expect(textoGastosPorTelegram([tg, lactis, tg])).toBe('2 por Telegram');
  });
});

@Component({
  imports: [MarcaTelegram],
  template: `<span class="fecha">10/07/2026<app-marca-telegram [gasto]="gasto()" /></span>`,
})
class Anfitrion {
  readonly gasto = signal<VehiculoGasto>(gastoViatico());
}

describe('MarcaTelegram', () => {
  let fixture: ComponentFixture<Anfitrion>;
  let abrir: jasmine.Spy;

  const armar = async (gasto: VehiculoGasto): Promise<void> => {
    abrir = jasmine.createSpy('open').and.returnValue({ afterClosed: () => of(undefined) });
    await TestBed.configureTestingModule({
      imports: [Anfitrion, NoopAnimationsModule],
      providers: [{ provide: MatDialog, useValue: { open: abrir } }],
    }).compileComponents();
    fixture = TestBed.createComponent(Anfitrion);
    fixture.componentInstance.gasto.set(gasto);
    fixture.detectChanges();
  };

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;

  it('un gasto de Lactis no lleva nada', async () => {
    await armar(gastoViatico());
    expect(plano(raiz().textContent)).toBe('10/07/2026');
    expect(raiz().querySelector('button')).toBeNull();
  });

  it('uno de Telegram: «· por Telegram» con el ícono send, aria-label con el conductor y «Ver mensaje»', async () => {
    await armar(gastoViatico(DE_TELEGRAM));
    const marca = raiz().querySelector('.marca')!;
    expect(plano(marca.textContent)).toBe('· send por Telegram');
    expect(marca.getAttribute('aria-label')).toBe('Anotado por Telegram por Yojan');
    expect(marca.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
    const boton = raiz().querySelector<HTMLButtonElement>('button.ver-mensaje')!;
    expect(plano(boton.textContent)).toBe('Ver mensaje');
    expect(boton.getAttribute('type')).toBe('button');
    // El nombre accesible empieza con el texto visible (WCAG 2.5.3): «clic en Ver mensaje» por voz funciona.
    expect(boton.getAttribute('aria-label')).toBe('Ver mensaje de Yojan por Telegram');
    expect(boton.getAttribute('aria-label')!.startsWith(plano(boton.textContent))).toBeTrue();
  });

  it('sin conductor, el nombre accesible del botón también empieza con «Ver mensaje»', async () => {
    await armar(gastoViatico({ ...DE_TELEGRAM, reportado_por: null }));
    const boton = raiz().querySelector<HTMLButtonElement>('button.ver-mensaje')!;
    expect(boton.getAttribute('aria-label')).toBe('Ver mensaje que llegó por Telegram');
  });

  it('«Ver mensaje» abre el diálogo pequeño con ese gasto', async () => {
    const gasto = gastoViatico({ ...DE_TELEGRAM, id: 'g-7' });
    await armar(gasto);
    raiz().querySelector<HTMLButtonElement>('button.ver-mensaje')!.click();
    expect(abrir).toHaveBeenCalledTimes(1);
    const [componente, config] = abrir.calls.mostRecent().args;
    expect(componente).toBe(MensajeTelegramDialog);
    expect(config.data.gasto).toBe(gasto);
  });

  it('sin mensaje guardado: la marca sí, pero no un «Ver mensaje» que abriría algo vacío', async () => {
    await armar(gastoViatico({ ...DE_TELEGRAM, mensaje_original: null }));
    expect(raiz().querySelector('.marca')).not.toBeNull();
    expect(raiz().querySelector('button')).toBeNull();
  });
});

describe('MensajeTelegramDialog', () => {
  const armar = async (gasto: VehiculoGasto): Promise<HTMLElement> => {
    await TestBed.configureTestingModule({
      imports: [MensajeTelegramDialog, NoopAnimationsModule],
      providers: [{ provide: MAT_DIALOG_DATA, useValue: { gasto } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(MensajeTelegramDialog);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('dice quién lo mandó, el mensaje tal cual (con sus renglones) y cómo está anotado', async () => {
    const raiz = await armar(
      gastoViatico({
        ...DE_TELEGRAM,
        concepto: 'Comida: almuerzo',
        valor: '15000.00',
        fecha: '2026-07-10',
        mensaje_original: 'almuerzo 15 mil\ncon el ayudante',
      }),
    );
    expect(plano(raiz.querySelector('[mat-dialog-title]')?.textContent)).toBe('Mensaje de Telegram');
    expect(plano(raiz.querySelector('.quien')?.textContent)).toBe('Lo mandó Yojan por Telegram:');
    expect(raiz.querySelector('.mensaje')?.textContent).toBe('almuerzo 15 mil\ncon el ayudante');
    expect(plano(raiz.querySelector('.anotado')?.textContent)).toBe(
      `Así está anotado: Comida: almuerzo, ${plano(pesosExactos('15000.00'))}, con fecha 10/07/2026.`,
    );
  });

  it('sin el nombre del conductor no se inventa uno', async () => {
    const raiz = await armar(gastoViatico({ ...DE_TELEGRAM, reportado_por: null }));
    expect(plano(raiz.querySelector('.quien')?.textContent)).toBe('Llegó por Telegram:');
  });
});
