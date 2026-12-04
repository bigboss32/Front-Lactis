import { HttpErrorResponse } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';

import {
  AnalisisTransporte,
  CajaTurbo,
  ClienteAnalisis,
  ResumenTransporte,
  ViajeAnalisis,
} from '../../core/models';
import { AppChart } from '../../shared/chart';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { CajaTurboService } from './caja.service';
import { TransporteResumenPage } from './resumen.page';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

/**
 * El tablero de transporte: lo de siempre tiene que seguir igual, y lo nuevo (caja de la turbo,
 * indicadores, gráficas por viaje/ruta/cliente) no puede tumbarlo ni mentir cuando algo falla.
 */

function resumen(extra: Partial<ResumenTransporte> = {}): ResumenTransporte {
  return {
    desde: '2026-03-01',
    hasta: '2026-03-31',
    vehiculo_id: null,
    viajes_realizados: 4,
    kilos_transportados: '4000',
    kilometros: '800',
    ingresos_terceros: '1000000',
    ingresos_internos: '200000',
    total_ingresos: '1200000',
    total_pago_conductores: '100000',
    gastos_por_categoria: { combustible: '200000', peajes: '100000', multa: '0' },
    total_gastos: '300000',
    total_mantenimientos: '50000',
    total_documentos: '50000',
    utilidad_operativa: '800000',
    utilidad_neta: '700000',
    por_cobrar: '200000',
    serie_mensual: [{ mes: '2026-03', ingresos: '1200000', gastos: '500000', utilidad: '700000' }],
    ...extra,
  };
}

const CAJA: CajaTurbo = {
  desde: '2026-03-01',
  hasta: '2026-03-31',
  vehiculo_id: null,
  granularidad: 'dia',
  caja_inicial: '100000',
  entradas: { cobros_fletes: '800000', prestamos: '300000', aportes: '0', total: '1100000' },
  salidas: {
    gastos: '200000',
    pago_conductores: '100000',
    mantenimientos: '0',
    documentos: '0',
    pagos_deudas: '50000',
    retiros: '0',
    total: '350000',
  },
  variacion: '750000',
  caja_final: '850000',
  egresos_por_pagador: { caja: '300000', conductor: '120000', quesera: '0', total: '420000' },
  estado: {
    hasta: '2026-03-31',
    vehiculo_id: null,
    caja: '850000',
    deudas: [
      { contraparte: 'quesera', nombre: null, prestado: '300000', gastos_pagados: '0', pagado: '50000', saldo: '250000' },
    ],
    total_deuda: '250000',
    por_cobrar: '200000',
    posicion_neta: '800000',
  },
  serie: [
    {
      periodo: '2026-03-01',
      entradas: '1100000',
      salidas: '350000',
      saldo: '850000',
      deuda: '250000',
      egresos_por_rubro: { combustible: '200000' },
    },
  ],
};

function viaje(numero: number, extra: Partial<ViajeAnalisis> = {}): ViajeAnalisis {
  return {
    viaje_id: `v${numero}`,
    numero,
    fecha_salida: `2026-03-${String((numero % 28) + 1).padStart(2, '0')}`,
    origen: 'Nápoles',
    destino: 'Cali',
    conductor_nombre: null,
    vehiculo_placa: 'ABC123',
    estado: 'finalizado',
    kilos: '1000',
    kilometros: '100',
    ingresos_terceros: '300000',
    ingresos_internos: '0',
    total_ingresos: '300000',
    total_gastos_viaje: '100000',
    utilidad: '200000',
    total_cobrado: '0',
    saldo_cartera: '0',
    caja_del_viaje: '0',
    ...extra,
  };
}

const CLIENTE: ClienteAnalisis = {
  cliente_id: 'c1',
  cliente_nombre: 'Lácteos del Valle',
  es_interno: false,
  servicios: 2,
  kilos: '3000',
  facturado: '1000000',
  abonado: '400000',
  saldo: '600000',
};
const QUESO_PROPIO: ClienteAnalisis = {
  cliente_id: null,
  cliente_nombre: 'Queso propio',
  es_interno: true,
  servicios: 1,
  kilos: '1000',
  facturado: '200000',
  abonado: '0',
  saldo: '0',
};

function analisis(
  viajes: ViajeAnalisis[],
  clientes: ClienteAnalisis[] = [CLIENTE, QUESO_PROPIO],
): AnalisisTransporte {
  return { desde: '2026-03-01', hasta: '2026-03-31', vehiculo_id: null, viajes, clientes };
}

class ViajesFalso {
  respuesta: Observable<ResumenTransporte> = of(resumen());
  resumen = jasmine.createSpy('resumen').and.callFake((): Observable<ResumenTransporte> => this.respuesta);
}

class CajaFalsa {
  respuestaCaja: Observable<CajaTurbo> = of(CAJA);
  respuestaAnalisis: Observable<AnalisisTransporte> = of(
    analisis([viaje(1), viaje(2, { kilometros: null }), viaje(3, { kilometros: null })]),
  );
  caja = jasmine.createSpy('caja').and.callFake((): Observable<CajaTurbo> => this.respuestaCaja);
  analisis = jasmine
    .createSpy('analisis')
    .and.callFake((): Observable<AnalisisTransporte> => this.respuestaAnalisis);
}

@Component({ selector: 'app-chart', template: '' })
class GraficaFalsa {
  readonly type = input.required<string>();
  readonly data = input.required<unknown>();
  readonly options = input<unknown>({});
}

describe('TransporteResumenPage', () => {
  let fixture: ComponentFixture<TransporteResumenPage>;
  let componente: TransporteResumenPage;
  let viajes: ViajesFalso;
  let caja: CajaFalsa;

  const armar = async (
    preparar?: (viajes: ViajesFalso, caja: CajaFalsa) => void,
  ): Promise<void> => {
    viajes = new ViajesFalso();
    caja = new CajaFalsa();
    preparar?.(viajes, caja);
    TestBed.overrideComponent(TransporteResumenPage, {
      remove: { imports: [AppChart] },
      add: { imports: [GraficaFalsa] },
    });
    await TestBed.configureTestingModule({
      imports: [TransporteResumenPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        provideNativeDateAdapter(),
        { provide: MAT_DATE_LOCALE, useValue: 'es-CO' },
        { provide: ViajesService, useValue: viajes },
        { provide: CajaTurboService, useValue: caja },
        {
          provide: VehiculosService,
          useValue: { list: () => of({ items: [], total: 0, page: 1, page_size: 100, pages: 1 }) },
        },
        { provide: EstadoFiltrosService, useValue: { vincular: () => {} } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TransporteResumenPage);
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

  const limpio = (texto: string | null): string =>
    (texto ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  const texto = (): string => limpio(fixture.nativeElement.textContent);

  /** El valor grande de una tarjeta, buscada por su título. */
  const tarjeta = (titulo: string): string | null => {
    const card = (Array.from(fixture.nativeElement.querySelectorAll('.total-card')) as HTMLElement[]).find(
      (c) => limpio(c.querySelector('.titulo')?.textContent ?? null) === titulo,
    );
    return card ? limpio(card.querySelector('.valor')?.textContent ?? null) : null;
  };

  const subTarjeta = (titulo: string): string => {
    const card = (Array.from(fixture.nativeElement.querySelectorAll('.total-card')) as HTMLElement[]).find(
      (c) => limpio(c.querySelector('.titulo')?.textContent ?? null) === titulo,
    );
    return limpio(card?.querySelector('.sub')?.textContent ?? null);
  };

  const botonReintentar = (): HTMLButtonElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find((b) =>
      limpio(b.textContent).includes('Reintentar'),
    );

  describe('lo de siempre', () => {
    it('conserva las tarjetas del período con las cifras del servidor', async () => {
      await armar();
      expect(tarjeta('Viajes realizados')).toBe('4');
      expect(tarjeta('Ingresos de terceros')).toBe('$ 1.000.000');
      expect(tarjeta('Queso propio (interno)')).toBe('$ 200.000');
      expect(tarjeta('Utilidad neta')).toBe('$ 700.000');
      expect(tarjeta('Por cobrar hoy')).toBe('$ 200.000');
    });

    it('«Por cobrar hoy» lleva sus centavos, como la cartera a la que enlaza', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ por_cobrar: '260000.50' }));
      });
      expect(tarjeta('Por cobrar hoy')).toBe('$ 260.000,50');
    });

    it('los gastos del período suman vehículo + conductores + mantenimientos + documentos', async () => {
      await armar();
      expect(tarjeta('Gastos del período')).toBe('$ 500.000');
      expect(subTarjeta('Gastos del período')).toContain('Vehículo $ 300.000');
      expect(subTarjeta('Gastos del período')).toContain('Conductores $ 100.000');
    });

    it('si el resumen no carga, no pinta cifras (ni las de la caja) y dice que es la consulta', async () => {
      await armar((v) => {
        v.respuesta = throwError(
          () =>
            new HttpErrorResponse({
              status: 500,
              error: { error: { detail: 'El resumen no está disponible.' } },
            }),
        );
      });
      expect(componente.errorCarga()).toBe('El resumen no está disponible.');
      expect(tarjeta('Utilidad neta')).toBeNull();
      expect(tarjeta('Caja de la turbo')).toBeNull();
      expect(texto()).toContain('El resumen no está disponible.');
    });

    it('sin rango de fechas no consulta y no deja cifras de un rango anterior', async () => {
      await armar();
      expect(tarjeta('Utilidad neta')).not.toBeNull();
      const antes = viajes.resumen.calls.count();

      componente.hasta.setValue(null);
      await estabilizar();

      expect(viajes.resumen.calls.count()).toBe(antes);
      expect(componente.resumen()).toBeNull();
      expect(componente.caja()).toBeNull();
      expect(componente.analisis()).toBeNull();
      expect(texto()).toContain('Seleccione el rango de fechas');
    });

    it('una respuesta vieja del resumen no pisa la de la última consulta', async () => {
      const lenta = new Subject<ResumenTransporte>();
      const rapida = new Subject<ResumenTransporte>();
      await armar();

      viajes.respuesta = lenta;
      const primera = componente.cargar();
      viajes.respuesta = rapida;
      const segunda = componente.cargar();

      rapida.next(resumen({ viajes_realizados: 11 }));
      rapida.complete();
      await segunda;
      expect(componente.resumen()?.viajes_realizados).toBe(11);

      lenta.next(resumen({ viajes_realizados: 99 }));
      lenta.complete();
      await primera;
      expect(componente.resumen()?.viajes_realizados).toBe(11);
      expect(componente.cargando()).toBeFalse();
    });
  });

  describe('la caja de la turbo', () => {
    it('muestra caja, deuda y posición neta con centavos y enlaza al detalle', async () => {
      await armar();
      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      expect(tarjeta('Debe la turbo')).toBe('$ 250.000');
      // La cifra es un saldo (lo que se debe menos lo ya pagado), no el total prestado o fiado.
      expect(subTarjeta('Debe la turbo')).toBe('Lo que aún debe de lo que le prestaron, le pusieron o le fiaron');
      expect(tarjeta('Posición neta')).toBe('$ 800.000');
      const enlace = fixture.nativeElement.querySelector('a[href="/transporte/caja"]');
      expect(enlace).not.toBeNull();
    });

    it('muestra el por cobrar AL CORTE, que es el que suma la posición neta, aunque el de hoy sea otro', async () => {
      // El rango terminó el 31/03 y después se facturó a crédito: la cartera de hoy (200.000) ya no
      // es la que entra en la posición neta. Sin esta tarjeta, Caja + «Por cobrar hoy» − Debe no
      // daba la Posición neta que se ve.
      await armar((_, c) => {
        c.respuestaCaja = of({
          ...CAJA,
          estado: { ...CAJA.estado, por_cobrar: '260000.50', posicion_neta: '860000.50' },
        });
      });
      expect(tarjeta('Por cobrar hoy')).toBe('$ 200.000');
      expect(tarjeta('Por cobrar al 31/03/2026')).toBe('$ 260.000,50');
      expect(subTarjeta('Posición neta')).toBe('Caja + por cobrar al 31/03/2026 − lo que debe la turbo');
      // Las tres cifras a la vista suman la grande: 850.000 + 260.000,50 − 250.000 = 860.000,50.
      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      expect(tarjeta('Debe la turbo')).toBe('$ 250.000');
      expect(tarjeta('Posición neta')).toBe('$ 860.000,50');
    });

    it('si la caja falla avisa SOLO en su sección: el resto del tablero sigue y no dice "en cero"', async () => {
      await armar((_, c) => {
        c.respuestaCaja = throwError(() => new Error('sin red'));
      });
      expect(tarjeta('Utilidad neta')).toBe('$ 700.000');
      expect(tarjeta('Caja de la turbo')).toBeNull();
      expect(texto()).toContain('No se pudo consultar la caja de la turbo');
      expect(texto()).toContain('Esto no quiere decir que esté en cero');
      // Las gráficas del análisis no dependen de la caja.
      expect(tarjeta('Margen')).not.toBeNull();
    });

    it('«Reintentar» consulta otra vez solo la caja', async () => {
      await armar((_, c) => {
        c.respuestaCaja = throwError(() => new Error('sin red'));
      });
      const resumenAntes = viajes.resumen.calls.count();
      caja.respuestaCaja = of(CAJA);

      botonReintentar()!.click();
      await estabilizar();

      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      expect(componente.errorCaja()).toBeNull();
      expect(viajes.resumen.calls.count()).toBe(resumenAntes);
    });

    it('un saldo de caja negativo se pinta en rojo, no se esconde', async () => {
      await armar((_, c) => {
        c.respuestaCaja = of({ ...CAJA, estado: { ...CAJA.estado, caja: '-45000' } });
      });
      expect(tarjeta('Caja de la turbo')).toMatch(/-\s?\$\s?45\.000/);
      const valor = (
        Array.from(fixture.nativeElement.querySelectorAll('.total-card')) as HTMLElement[]
      ).find((c) => limpio(c.querySelector('.titulo')?.textContent ?? null) === 'Caja de la turbo')!
        .querySelector('.valor') as HTMLElement;
      expect(valor.classList).toContain('negativa');
    });
  });

  describe('indicadores', () => {
    it('calcula margen, por km, por kilo y utilidad promedio por viaje', async () => {
      await armar();
      expect(tarjeta('Margen')).toContain('58,3');
      expect(tarjeta('Ingreso por km')).toBe('$ 1.500');
      expect(tarjeta('Costo por km')).toBe('$ 625');
      expect(tarjeta('Ingreso por kilo')).toBe('$ 300');
      expect(tarjeta('Costo por kilo')).toBe('$ 125');
      expect(tarjeta('Utilidad promedio por viaje')).toBe('$ 175.000');
    });

    it('sin kilómetros, kilos ni viajes pinta «—» y lo explica: nunca NaN ni Infinity', async () => {
      await armar((v) => {
        v.respuesta = of(
          resumen({
            viajes_realizados: 0,
            kilos_transportados: '0',
            kilometros: '0',
            total_ingresos: '0',
            ingresos_terceros: '0',
            ingresos_internos: '0',
            utilidad_neta: '0',
            total_gastos: '0',
            total_pago_conductores: '0',
            total_mantenimientos: '0',
            total_documentos: '0',
          }),
        );
      });
      for (const titulo of [
        'Margen',
        'Ingreso por km',
        'Costo por km',
        'Ingreso por kilo',
        'Costo por kilo',
        'Utilidad promedio por viaje',
      ]) {
        expect(tarjeta(titulo)).withContext(titulo).toBe('—');
      }
      expect(subTarjeta('Ingreso por km')).toContain('sin kilómetros registrados');
      expect(subTarjeta('Ingreso por kilo')).toContain('sin kilos en el período');
      expect(subTarjeta('Margen')).toContain('sin ingresos en el período');
      expect(texto()).not.toContain('NaN');
      expect(texto()).not.toContain('Infinity');
    });

    it('avisa que lo «por km» sale más alto cuando hay viajes sin odómetro', async () => {
      await armar();
      expect(texto()).toContain('2 de 3 viajes no tienen los dos odómetros');
      expect(texto()).toContain('salen más altos de lo real');
    });

    it('si todos los viajes tienen odómetro no avisa nada', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([viaje(1), viaje(2)]));
      });
      expect(texto()).not.toContain('no tienen los dos odómetros');
    });
  });

  describe('por viaje, ruta y cliente', () => {
    it('con más de 40 viajes dice cuántos se muestran y cuántos quedaron en la lista', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis(Array.from({ length: 55 }, (_, i) => viaje(i + 1))));
      });
      expect(texto()).toContain('Se muestran los últimos 40 de 55');
      expect(texto()).toContain('los 15 anteriores están en la lista de viajes');
    });

    it('sin viajes lo dice en vez de pintar una gráfica vacía', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([], []));
      });
      expect(texto()).toContain('No salió ningún viaje en el período');
    });

    it('la tabla de clientes suma por columna y rotula el queso propio como referencia', async () => {
      await armar();
      const pie = Array.from(
        fixture.nativeElement.querySelectorAll('.clientes-card tr.mat-mdc-footer-row td'),
      ).map((td) => limpio((td as HTMLElement).textContent));
      expect(pie).toEqual([
        'Total incluye el queso propio, solo como referencia',
        '3',
        '4.000 kg',
        '$ 1.200.000',
        '$ 400.000',
        '$ 600.000',
      ]);

      const filas = Array.from(
        fixture.nativeElement.querySelectorAll('.clientes-card tr.mat-mdc-row'),
      ).map((tr) => limpio((tr as HTMLElement).textContent));
      expect(filas[0]).toContain('Lácteos del Valle');
      expect(filas[0]).toContain('$ 600.000');
      // El queso propio no se cobra: ni «ya pagó» ni «aún debe», solo su valor de referencia.
      expect(filas[1]).toContain('Queso propio (valor de referencia)');
      expect(filas[1]).toContain('$ 200.000');
      expect(filas[1].match(/—/g)?.length).toBe(2);
    });

    it('los kilos de cada cliente van con sus dos decimales, y los renglones suman el total', async () => {
      // Con un decimal cada renglón se redondeaba por su lado: «1.234,6» + «1.234,6» contra un
      // total de «2.469,1».
      await armar((_, c) => {
        c.respuestaAnalisis = of(
          analisis(
            [viaje(1)],
            [
              { ...CLIENTE, kilos: '1234.57' },
              { ...CLIENTE, cliente_id: 'c2', cliente_nombre: 'Quesos La Sierra', kilos: '1234.57' },
            ],
          ),
        );
      });
      const kilos = (selector: string): string[] =>
        Array.from(fixture.nativeElement.querySelectorAll(`.clientes-card ${selector}.mat-column-kilos`)).map(
          (td) => limpio((td as HTMLElement).textContent),
        );
      expect(kilos('td.mat-mdc-cell')).toEqual(['1.234,57 kg', '1.234,57 kg']);
      expect(kilos('td.mat-mdc-footer-cell')).toEqual(['2.469,14 kg']);
    });

    it('sin queso propio el total no lleva la aclaración', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([viaje(1)], [CLIENTE]));
      });
      const pie = limpio(
        fixture.nativeElement.querySelector('.clientes-card tr.mat-mdc-footer-row td')?.textContent,
      );
      expect(pie).toBe('Total');
    });

    it('si el análisis falla avisa en su sección, sin tumbar lo demás, y se puede reintentar', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = throwError(() => new Error('sin red'));
      });
      expect(tarjeta('Utilidad neta')).toBe('$ 700.000');
      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      expect(texto()).toContain('No se pudo consultar el detalle por viaje, ruta y cliente');
      expect(texto()).toContain('Esto no quiere decir que no haya viajes');
      expect(fixture.nativeElement.querySelector('.clientes-card')).toBeNull();

      caja.respuestaAnalisis = of(analisis([viaje(1)]));
      const cajaAntes = caja.caja.calls.count();
      botonReintentar()!.click();
      await estabilizar();

      expect(componente.errorAnalisis()).toBeNull();
      expect(fixture.nativeElement.querySelector('.clientes-card')).not.toBeNull();
      expect(caja.caja.calls.count()).toBe(cajaAntes);
    });
  });
});
