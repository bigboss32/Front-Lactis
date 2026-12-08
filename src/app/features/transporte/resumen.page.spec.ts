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
  Vehiculo,
  ViajeAnalisis,
} from '../../core/models';
import { AppChart } from '../../shared/chart';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { nombreDelCliente } from './caja-calculos';
import { CajaTurboService } from './caja.service';
import { TransporteResumenPage } from './resumen.page';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

/**
 * El tablero de transporte: lo de siempre tiene que seguir igual, y lo nuevo (caja de la turbo,
 * indicadores, gráficas por viaje/ruta/cliente) no puede tumbarlo ni mentir cuando algo falla.
 *
 * Desde la limpieza de la pantalla, además: lo que se ve tiene que seguir sumando exacto la cifra
 * grande aunque se escondan los $ 0, una misma cifra no sale dos veces, y lo que se esconde (el
 * filtro de un solo vehículo, las gráficas que ya están en Caja y deudas) vuelve cuando hace falta.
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

/** Un período sin nada: ni viajes, ni kilos, ni plata. */
const PERIODO_VACIO: Partial<ResumenTransporte> = {
  viajes_realizados: 0,
  kilos_transportados: '0',
  kilometros: '0',
  total_ingresos: '0',
  ingresos_terceros: '0',
  ingresos_internos: '0',
  utilidad_operativa: '0',
  utilidad_neta: '0',
  gastos_por_categoria: {},
  total_gastos: '0',
  total_pago_conductores: '0',
  total_mantenimientos: '0',
  total_documentos: '0',
  serie_mensual: [{ mes: '2026-03', ingresos: '0', gastos: '0', utilidad: '0' }],
};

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

function vehiculo(id: string, placa: string): Vehiculo {
  return {
    id,
    estado: 'activo',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    empresa_id: 'e1',
    placa,
    nombre: null,
    marca: null,
    linea: null,
    anio: null,
    capacidad_kg: null,
    tarifa_kilo: '50',
    odometro_actual: '0',
    observaciones: null,
  };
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

/** Los vehículos activos que trae la pantalla para el filtro (por defecto, ninguno). */
class VehiculosFalso {
  items: Vehiculo[] = [];
  list = jasmine
    .createSpy('list')
    .and.callFake(() => of({ items: this.items, total: this.items.length, page: 1, page_size: 100, pages: 1 }));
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
  let vehiculos: VehiculosFalso;

  const armar = async (
    preparar?: (viajes: ViajesFalso, caja: CajaFalsa, vehiculos: VehiculosFalso) => void,
  ): Promise<void> => {
    viajes = new ViajesFalso();
    caja = new CajaFalsa();
    vehiculos = new VehiculosFalso();
    preparar?.(viajes, caja, vehiculos);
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
        { provide: VehiculosService, useValue: vehiculos },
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

  const tarjetas = (): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.total-card')) as HTMLElement[];

  /** La tarjeta de una cifra, buscada por su título. */
  const tarjetaDe = (titulo: string): HTMLElement | undefined =>
    tarjetas().find((c) => limpio(c.querySelector('.titulo')?.textContent ?? null) === titulo);

  /** El valor grande de una tarjeta, buscada por su título. */
  const tarjeta = (titulo: string): string | null => {
    const card = tarjetaDe(titulo);
    return card ? limpio(card.querySelector('.valor')?.textContent ?? null) : null;
  };

  /** La línea de apoyo de una tarjeta ('' si no tiene). */
  const subTarjeta = (titulo: string): string =>
    limpio(tarjetaDe(titulo)?.querySelector('.sub')?.textContent ?? null);

  /** Todas las líneas de apoyo de una tarjeta, en orden. */
  const subsDe = (titulo: string): string[] =>
    Array.from(tarjetaDe(titulo)?.querySelectorAll('.sub') ?? []).map((p) => limpio(p.textContent));

  /** Los títulos de todas las tarjetas de cifras que se ven. */
  const titulos = (): string[] => tarjetas().map((c) => limpio(c.querySelector('.titulo')?.textContent ?? null));

  /** Un renglón de la lista de indicadores, buscado por su nombre: su valor y, si es «—», el motivo. */
  const indicador = (nombre: string): { valor: string; motivo: string | null; negativo: boolean } | null => {
    const fila = (
      Array.from(fixture.nativeElement.querySelectorAll('.lista-indicadores .indicador')) as HTMLElement[]
    ).find((f) => limpio(f.querySelector('dt')?.textContent ?? null) === nombre);
    if (!fila) return null;
    const valor = fila.querySelector('.valor-indicador') as HTMLElement;
    const motivo = fila.querySelector('.motivo');
    return {
      valor: limpio(valor.textContent),
      motivo: motivo ? limpio(motivo.textContent) : null,
      negativo: valor.classList.contains('negativa'),
    };
  };

  /** La tarjeta de una gráfica, buscada por su título. */
  const grafica = (titulo: string): HTMLElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('.chart-card')) as HTMLElement[]).find(
      (c) => limpio(c.querySelector('h3')?.textContent ?? null) === titulo,
    );

  /** La tarjeta «¿En qué se fue la plata?». */
  const seccionGastos = (): HTMLElement | null => fixture.nativeElement.querySelector('.tablero-gastos');

  /**
   * Cada renglón de la tabla de rubros: [nombre (y « · nota» si la tiene), valor, parte del total].
   * El nombre y la nota se leen por separado: Angular quita el espacio entre elementos.
   */
  const rubros = (): string[][] =>
    (Array.from(seccionGastos()?.querySelectorAll('.tabla-rubros tbody tr') ?? []) as HTMLElement[]).map((tr) => {
      const [, valor, pct] = Array.from(tr.querySelectorAll('td')).map((td) => limpio(td.textContent));
      const nombre = limpio(tr.querySelector('.nombre-rubro')?.textContent ?? null);
      const nota = tr.querySelector('.nota-rubro');
      return [nota ? `${nombre} · ${limpio(nota.textContent)}` : nombre, valor, pct];
    });

  const filtroVehiculo = (): Element | null => fixture.nativeElement.querySelector('.page-toolbar mat-select');

  const botonReintentar = (): HTMLButtonElement | undefined =>
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find((b) =>
      limpio(b.textContent).includes('Reintentar'),
    );

  describe('lo de siempre', () => {
    it('el encabezado va sin subtítulo: el título basta', async () => {
      await armar();
      expect(limpio(fixture.nativeElement.querySelector('app-page-header h1')?.textContent)).toBe(
        'Resumen de transporte',
      );
      expect(fixture.nativeElement.querySelector('app-page-header p')).toBeNull();
    });

    it('conserva las tarjetas del período con las cifras del servidor', async () => {
      await armar();
      expect(tarjeta('Viajes del período')).toBe('4');
      expect(tarjeta('Fletes de clientes')).toBe('$ 1.000.000');
      expect(tarjeta('Queso de la quesera')).toBe('$ 200.000');
      expect(tarjeta('Utilidad del período')).toBe('$ 700.000');
    });

    it('los viajes dicen los kilos y los kilómetros, sin las partes en cero', async () => {
      await armar();
      expect(subTarjeta('Viajes del período')).toBe('4.000 kg transportados · 800 km recorridos');
    });

    it('un «0 km recorridos» no se escribe, y sin kilos ni kilómetros no queda línea', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ kilometros: '0' }));
      });
      expect(subTarjeta('Viajes del período')).toBe('4.000 kg transportados');

      viajes.respuesta = of(resumen({ kilometros: '0', kilos_transportados: '0' }));
      await componente.cargar();
      await estabilizar();
      expect(tarjeta('Viajes del período')).toBe('4');
      expect(tarjetaDe('Viajes del período')!.querySelector('.sub')).toBeNull();
    });

    it('los gastos del período suman gastos del vehículo + pago a conductores + mantenimientos + documentos', async () => {
      await armar();
      expect(tarjeta('Gastos del período')).toBe('$ 500.000');
      expect(subTarjeta('Gastos del período')).toBe(
        'Gastos del vehículo $ 300.000 · Pago a conductores $ 100.000 · Mantenimientos $ 50.000 · Documentos $ 50.000',
      );
    });

    it('el desglose de los gastos no nombra los rubros en $ 0, y el total no cambia', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ total_mantenimientos: '0', total_documentos: '0' }));
      });
      // Lo que se lee abajo (300.000 + 100.000) suma exacto la cifra grande.
      expect(tarjeta('Gastos del período')).toBe('$ 400.000');
      expect(subTarjeta('Gastos del período')).toBe('Gastos del vehículo $ 300.000 · Pago a conductores $ 100.000');
      expect(subTarjeta('Gastos del período')).not.toContain('Mantenimientos');
      expect(subTarjeta('Gastos del período')).not.toContain('Documentos');
    });

    it('el desglose suma exacto la cifra grande también con centavos', async () => {
      await armar((v) => {
        v.respuesta = of(
          resumen({
            total_gastos: '300000.25',
            total_pago_conductores: '100000.50',
            total_mantenimientos: '0.10',
            total_documentos: '0',
          }),
        );
      });
      // 300.000,25 + 100.000,50 + 0,10 = 400.000,85 (sumado en centavos, sin errores de coma flotante).
      expect(tarjeta('Gastos del período')).toBe('$ 400.000,85');
      expect(subTarjeta('Gastos del período')).toBe(
        'Gastos del vehículo $ 300.000,25 · Pago a conductores $ 100.000,50 · Mantenimientos $ 0,10',
      );
    });

    it('sin gastos en el período no pinta un desglose de ceros', async () => {
      await armar((v) => {
        v.respuesta = of(resumen(PERIODO_VACIO));
      });
      expect(tarjeta('Gastos del período')).toBe('$ 0');
      expect(tarjetaDe('Gastos del período')!.querySelector('.sub')).toBeNull();
    });

    it('la cuenta de la utilidad va plegada y conserva la utilidad sin mantenimientos ni documentos', async () => {
      await armar();
      const explicacion = fixture.nativeElement.querySelector('details.explicacion') as HTMLDetailsElement;
      expect(limpio(explicacion.querySelector('summary')?.textContent ?? null)).toBe('¿Cómo se calcula?');
      expect(explicacion.open).toBeFalse();
      expect(limpio(explicacion.textContent)).toContain(
        'Sin contar mantenimientos ni documentos, la utilidad sería $ 800.000.',
      );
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
      expect(tarjeta('Utilidad del período')).toBeNull();
      expect(tarjeta('Caja de la turbo')).toBeNull();
      expect(texto()).toContain('El resumen no está disponible.');
    });

    it('sin rango de fechas no consulta y no deja cifras de un rango anterior', async () => {
      await armar();
      expect(tarjeta('Utilidad del período')).not.toBeNull();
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

  describe('el filtro de vehículo', () => {
    it('sin vehículos que elegir no se pinta', async () => {
      await armar();
      expect(filtroVehiculo()).toBeNull();
    });

    it('con un solo vehículo, y todos los viajes suyos, no se pinta: no hay nada que elegir', async () => {
      await armar((_, __, ve) => {
        ve.items = [vehiculo('v1', 'ABC123')];
      });
      expect(filtroVehiculo()).toBeNull();
      expect(limpio(fixture.nativeElement.querySelector('.page-toolbar').textContent)).not.toContain('Vehículo');
      // Las fechas siguen ahí.
      expect(fixture.nativeElement.querySelectorAll('.page-toolbar input').length).toBe(2);
    });

    it('con dos vehículos vuelve a verse', async () => {
      await armar((_, __, ve) => {
        ve.items = [vehiculo('v1', 'ABC123'), vehiculo('v2', 'XYZ789')];
      });
      expect(filtroVehiculo()).not.toBeNull();
    });

    it('con un solo vehículo activo pero viajes de otro en el rango, vuelve a verse', async () => {
      await armar((_, c, ve) => {
        ve.items = [vehiculo('v1', 'ABC123')];
        c.respuestaAnalisis = of(analisis([viaje(1), viaje(2, { vehiculo_placa: 'OLD001' })]));
      });
      expect(filtroVehiculo()).not.toBeNull();
    });

    it('si quedó un vehículo elegido se ve aunque haya uno solo: un filtro puesto no se esconde', async () => {
      await armar((_, __, ve) => {
        ve.items = [vehiculo('v1', 'ABC123')];
      });
      expect(filtroVehiculo()).toBeNull();

      componente.vehiculoId.setValue('v1');
      await estabilizar();

      expect(viajes.resumen).toHaveBeenCalledWith(jasmine.any(String), jasmine.any(String), 'v1');
      expect(filtroVehiculo()).not.toBeNull();
    });
  });

  describe('la caja de la turbo', () => {
    it('muestra caja, deuda y «si cobra y paga todo» con centavos, y enlaza a Caja y deudas desde el título', async () => {
      await armar();
      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      // La cifra es un saldo (lo que se debe menos lo ya pagado: 300.000 − 50.000), no lo prestado.
      expect(tarjeta('Debe la turbo')).toBe('$ 250.000');
      expect(tarjeta('Si cobra y paga todo, quedaría')).toBe('$ 800.000');

      const encabezado = fixture.nativeElement.querySelector('.seccion-header') as HTMLElement;
      expect(limpio(encabezado.querySelector('h2')?.textContent ?? null)).toBe('La caja de la turbo al 31/03/2026');
      const enlace = encabezado.querySelector('a[href="/transporte/caja"]');
      expect(limpio(enlace?.textContent ?? null)).toContain('Ver caja y deudas');
      // El enlace ya no es una tarjeta más entre las cifras.
      expect(titulos()).not.toContain('Caja y deudas');
    });

    it('si el por cobrar de hoy y el del corte coinciden va UNA sola tarjeta, que abre la cartera', async () => {
      await armar();
      expect(tarjeta('Por cobrar')).toBe('$ 200.000');
      expect(titulos().filter((t) => t.startsWith('Por cobrar'))).toEqual(['Por cobrar']);
      expect(tarjetaDe('Por cobrar')!.closest('a')?.getAttribute('href')).toBe('/transporte/cartera');
      // Que se puede abrir lo dice con texto: en el celular el tooltip no se ve.
      expect(subsDe('Por cobrar')).toEqual(['Ver la cartera →']);
      // Las tres cifras a la vista suman la grande: 850.000 + 200.000 − 250.000 = 800.000.
      expect(subTarjeta('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar − lo que debe');
    });

    it('si no coinciden van las dos, cada una con su fecha, y «si cobra y paga todo» dice cuál suma', async () => {
      // El rango terminó el 31/03 y después se cobró algo: la cartera de hoy (200.000) ya no es la
      // que entra en «Si cobra y paga todo, quedaría». Sin la del corte, Caja + «Por cobrar hoy» −
      // Debe no daba la cifra que se ve.
      await armar((_, c) => {
        c.respuestaCaja = of({
          ...CAJA,
          estado: { ...CAJA.estado, por_cobrar: '260000.50', posicion_neta: '860000.50' },
        });
      });
      expect(tarjeta('Por cobrar hoy')).toBe('$ 200.000');
      expect(tarjeta('Por cobrar al 31/03/2026')).toBe('$ 260.000,50');
      expect(tarjeta('Por cobrar')).toBeNull();
      expect(subTarjeta('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar al 31/03/2026 − lo que debe');
      // Las tres cifras de la cuenta suman la grande: 850.000 + 260.000,50 − 250.000 = 860.000,50.
      expect(tarjeta('Caja de la turbo')).toBe('$ 850.000');
      expect(tarjeta('Debe la turbo')).toBe('$ 250.000');
      expect(tarjeta('Si cobra y paga todo, quedaría')).toBe('$ 860.000,50');
      // La de hoy es la que abre la cartera (es la misma cifra que se ve allá); la del corte no.
      expect(tarjetaDe('Por cobrar hoy')!.closest('a')?.getAttribute('href')).toBe('/transporte/cartera');
      expect(tarjetaDe('Por cobrar al 31/03/2026')!.closest('a')).toBeNull();
      // Con el corte en el pasado la diferencia también es lo cobrado después: solo se dice qué es.
      expect(subTarjeta('Por cobrar hoy')).toBe('Toda la cartera de fletes');
      // Solo la tarjeta que abre la cartera dice «Ver la cartera →»; la del corte no es un enlace.
      expect(subsDe('Por cobrar hoy')).toEqual(['Toda la cartera de fletes', 'Ver la cartera →']);
      expect(subsDe('Por cobrar al 31/03/2026')).toEqual([]);
    });

    it('«Por cobrar hoy» lleva sus centavos, como la cartera a la que enlaza', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ por_cobrar: '260000.50' }));
      });
      expect(tarjeta('Por cobrar hoy')).toBe('$ 260.000,50');
      expect(tarjeta('Por cobrar al 31/03/2026')).toBe('$ 200.000');
    });

    it('con el corte en hoy o después, si la de hoy es mayor dice que incluye viajes que aún no salen', async () => {
      await armar((v, c) => {
        v.respuesta = of(resumen({ hasta: '2999-12-31', por_cobrar: '300000' }));
        c.respuestaCaja = of({ ...CAJA, hasta: '2999-12-31', estado: { ...CAJA.estado, hasta: '2999-12-31' } });
      });
      expect(tarjeta('Por cobrar al 31/12/2999')).toBe('$ 200.000');
      expect(tarjeta('Por cobrar hoy')).toBe('$ 300.000');
      expect(subTarjeta('Por cobrar hoy')).toBe('Incluye viajes que aún no salen');
    });

    it('si la de hoy es MENOR no se lo achaca a viajes por salir (eso solo la haría mayor)', async () => {
      await armar((v, c) => {
        v.respuesta = of(resumen({ hasta: '2999-12-31', por_cobrar: '150000' }));
        c.respuestaCaja = of({ ...CAJA, hasta: '2999-12-31', estado: { ...CAJA.estado, hasta: '2999-12-31' } });
      });
      expect(tarjeta('Por cobrar hoy')).toBe('$ 150.000');
      expect(subTarjeta('Por cobrar hoy')).toBe('Toda la cartera de fletes');
    });

    it('si la caja falla avisa SOLO en su sección: el resto del tablero sigue y no dice "en cero"', async () => {
      await armar((_, c) => {
        c.respuestaCaja = throwError(() => new Error('sin red'));
      });
      expect(tarjeta('Utilidad del período')).toBe('$ 700.000');
      expect(tarjeta('Caja de la turbo')).toBeNull();
      expect(texto()).toContain('No se pudo consultar la caja de la turbo');
      expect(texto()).toContain('Esto no quiere decir que esté en cero');
      // La cartera de hoy no depende de la caja: sigue a la vista, sin afirmar nada del corte.
      expect(tarjeta('Por cobrar hoy')).toBe('$ 200.000');
      expect(subTarjeta('Por cobrar hoy')).toBe('Toda la cartera de fletes');
      // Los indicadores no dependen de la caja.
      expect(indicador('Utilidad sobre los fletes')).not.toBeNull();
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
      // Con la caja de vuelta, las dos cifras coinciden: una sola tarjeta.
      expect(titulos().filter((t) => t.startsWith('Por cobrar'))).toEqual(['Por cobrar']);
    });

    it('un saldo de caja negativo se pinta en rojo, no se esconde', async () => {
      await armar((_, c) => {
        // −45.000 + 200.000 − 250.000 = −95.000: la cuenta sigue dando.
        c.respuestaCaja = of({ ...CAJA, estado: { ...CAJA.estado, caja: '-45000', posicion_neta: '-95000' } });
      });
      expect(tarjeta('Caja de la turbo')).toMatch(/-\s?\$\s?45\.000/);
      const valor = tarjetaDe('Caja de la turbo')!.querySelector('.valor') as HTMLElement;
      expect(valor.classList).toContain('negativa');
      expect(texto()).not.toContain('No cuadra');
    });

    describe('viáticos sin gastar', () => {
      /**
       * Yojan tiene 40.000 de viáticos del viaje Nº 9 sin gastar: salieron de la caja pero siguen
       * siendo de la turbo. 850.000 + 200.000 + 40.000 − 250.000 = 840.000.
       */
      const CON_VIATICOS: CajaTurbo = {
        ...CAJA,
        estado: {
          ...CAJA.estado,
          viaticos_en_poder: '40000.00',
          viaticos_por_viaje: [
            { viaje_id: 'viaje-9', viaje_numero: 9, conductor: 'Yojan Pérez', por_devolver: '40000.00' },
          ],
          posicion_neta: '840000',
        },
      };
      const aCentavos = (cifra: string | null): number =>
        Math.round(Number((cifra ?? '').replace(/[^\d,-]/g, '').replace(',', '.')) * 100);

      it('va en la cuenta de «Si cobra y paga todo», que lo dice y suma exacto la cifra', async () => {
        await armar((_, c) => (c.respuestaCaja = of(CON_VIATICOS)));
        expect(titulos().slice(-4)).toEqual([
          'Por cobrar',
          'Viáticos sin gastar',
          'Debe la turbo',
          'Si cobra y paga todo, quedaría',
        ]);
        expect(tarjeta('Viáticos sin gastar')).toBe('$ 40.000');
        expect(subTarjeta('Si cobra y paga todo, quedaría')).toBe(
          'Caja + por cobrar + viáticos sin gastar − lo que debe',
        );
        expect(
          aCentavos(tarjeta('Caja de la turbo')) +
            aCentavos(tarjeta('Por cobrar')) +
            aCentavos(tarjeta('Viáticos sin gastar')) -
            aCentavos(tarjeta('Debe la turbo')),
        ).toBe(aCentavos(tarjeta('Si cobra y paga todo, quedaría')));
        expect(texto()).not.toContain('No cuadra');
      });

      it('dice quién los tiene «según lo anotado» y de qué viaje, y lleva a sus viáticos', async () => {
        await armar((_, c) => (c.respuestaCaja = of(CON_VIATICOS)));
        expect(subsDe('Viáticos sin gastar')).toEqual([
          'Según lo anotado, los tiene Yojan Pérez (viaje Nº 9)',
          'Ver viáticos del viaje →',
        ]);
        expect(tarjetaDe('Viáticos sin gastar')!.closest('a')?.getAttribute('href')).toBe(
          '/transporte/viajes/viaje-9/viaticos',
        );
        // En el celular, con un solo viaje, «Por cobrar» y la de viáticos van de a dos.
        expect(tarjetaDe('Viáticos sin gastar')!.closest('.kpi-ancho')).toBeNull();
        expect(tarjetaDe('Por cobrar')!.closest('.kpi-ancho')).toBeNull();
      });

      it('con varios viajes, uno por renglón con su enlace, y la lista suma la cifra', async () => {
        await armar((_, c) => {
          c.respuestaCaja = of({
            ...CON_VIATICOS,
            estado: {
              ...CON_VIATICOS.estado,
              viaticos_en_poder: '140000.00',
              viaticos_por_viaje: [
                { viaje_id: 'viaje-9', viaje_numero: 9, conductor: 'Yojan Pérez', por_devolver: '40000.00' },
                { viaje_id: 'viaje-14', viaje_numero: 14, conductor: 'Pedro', por_devolver: '100000.00' },
              ],
              posicion_neta: '940000',
            },
          });
        });
        const card = tarjetaDe('Viáticos sin gastar')!;
        const filas = Array.from(card.querySelectorAll('.viaticos-por-viaje li')) as HTMLElement[];
        expect(filas.map((li) => limpio(li.querySelector('a')!.textContent))).toEqual([
          'Yojan Pérez · viaje Nº 9',
          'Pedro · viaje Nº 14',
        ]);
        expect(filas.map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual([
          '/transporte/viajes/viaje-9/viaticos',
          '/transporte/viajes/viaje-14/viaticos',
        ]);
        const suma = filas.reduce((t, li) => t + aCentavos(limpio(li.querySelector('.cifra-viaje')!.textContent)), 0);
        expect(suma).toBe(aCentavos(tarjeta('Viáticos sin gastar')));
        // En el celular la lista va a lo ancho, y «Por cobrar» también (no queda sola en medio renglón).
        expect(card.classList).toContain('kpi-ancho');
        expect(tarjetaDe('Por cobrar')!.closest('.kpi-ancho')).not.toBeNull();
      });

      it('con dos cifras de cartera, la cuenta dice cuál suma y nombra los viáticos', async () => {
        await armar((_, c) => {
          c.respuestaCaja = of({
            ...CON_VIATICOS,
            estado: { ...CON_VIATICOS.estado, por_cobrar: '260000.50', posicion_neta: '900000.50' },
          });
        });
        expect(subTarjeta('Si cobra y paga todo, quedaría')).toBe(
          'Caja + por cobrar al 31/03/2026 + viáticos sin gastar − lo que debe',
        );
        expect(texto()).not.toContain('No cuadra');
      });

      it('si la cifra del servidor no da la cuenta, lo dice', async () => {
        await armar((_, c) => {
          c.respuestaCaja = of({ ...CON_VIATICOS, estado: { ...CON_VIATICOS.estado, posicion_neta: '800000' } });
        });
        expect(limpio(tarjetaDe('Si cobra y paga todo, quedaría')!.textContent)).toContain(
          'No cuadra: las cifras de arriba no dan esta cuenta.',
        );
      });

      it('un servidor de antes de los viáticos: no hay tarjeta ni se nombran', async () => {
        await armar();
        expect(titulos()).not.toContain('Viáticos sin gastar');
        expect(texto()).not.toContain('viáticos');
      });

      it('con los viáticos en cero no hay tarjeta y la cuenta es la de siempre', async () => {
        await armar((_, c) => {
          c.respuestaCaja = of({
            ...CAJA,
            estado: { ...CAJA.estado, viaticos_en_poder: '0.00', viaticos_por_viaje: [] },
          });
        });
        expect(titulos()).not.toContain('Viáticos sin gastar');
        expect(subTarjeta('Si cobra y paga todo, quedaría')).toBe('Caja + por cobrar − lo que debe');
      });
    });
  });

  describe('indicadores', () => {
    it('van en una sola lista: utilidad sobre los fletes, por km, por kilo y utilidad promedio por viaje', async () => {
      await armar();
      expect(indicador('Utilidad sobre los fletes')?.valor).toContain('58,3');
      expect(indicador('Fletes por km')?.valor).toBe('$ 1.500');
      expect(indicador('Gastos por km')?.valor).toBe('$ 625');
      expect(indicador('Fletes por kilo')?.valor).toBe('$ 300');
      expect(indicador('Gastos por kilo')?.valor).toBe('$ 125');
      expect(indicador('Utilidad promedio por viaje')?.valor).toBe('$ 175.000');
      // Seis renglones en una tarjeta, no seis tarjetas de cifra.
      expect(fixture.nativeElement.querySelectorAll('.indicadores-card .indicador').length).toBe(6);
      expect(tarjeta('Utilidad sobre los fletes')).toBeNull();
      // Con cifra no hay motivo que dar.
      expect(indicador('Utilidad sobre los fletes')?.motivo).toBeNull();
    });

    it('un «—» siempre dice por qué, y nunca NaN ni Infinity', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ kilometros: '0', kilos_transportados: '0' }));
      });
      expect(indicador('Fletes por km')).toEqual({ valor: '—', motivo: 'sin kilómetros registrados', negativo: false });
      expect(indicador('Gastos por km')).toEqual({ valor: '—', motivo: 'sin kilómetros registrados', negativo: false });
      expect(indicador('Fletes por kilo')).toEqual({ valor: '—', motivo: 'sin kilos en el período', negativo: false });
      expect(indicador('Gastos por kilo')).toEqual({ valor: '—', motivo: 'sin kilos en el período', negativo: false });
      expect(indicador('Utilidad sobre los fletes')?.valor).toContain('58,3');
      expect(texto()).not.toContain('NaN');
      expect(texto()).not.toContain('Infinity');
    });

    it('sin fletes la utilidad sobre los fletes dice por qué, y una utilidad por viaje negativa va en rojo', async () => {
      await armar((v) => {
        v.respuesta = of(
          resumen({
            ingresos_terceros: '0',
            ingresos_internos: '0',
            total_ingresos: '0',
            utilidad_operativa: '-400000',
            utilidad_neta: '-500000',
          }),
        );
      });
      expect(indicador('Utilidad sobre los fletes')).toEqual({ valor: '—', motivo: 'sin fletes en el período', negativo: false });
      expect(indicador('Utilidad promedio por viaje')?.valor).toMatch(/-\s?\$\s?125\.000/);
      expect(indicador('Utilidad promedio por viaje')?.negativo).toBeTrue();
      expect(indicador('Fletes por km')?.valor).toBe('$ 0');
    });

    it('con fletes que no se miden en kilos lo «por kilo» no se calcula, y lo dice', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ ingresos_sin_kilos: '50000' }));
      });
      expect(indicador('Fletes por kilo')).toEqual({
        valor: '—',
        motivo: 'hay fletes que no se miden en kilos',
        negativo: false,
      });
      expect(indicador('Gastos por kilo')?.motivo).toBe('hay fletes que no se miden en kilos');
    });

    it('sin viajes ni fletes, una sola línea en vez de seis «—»', async () => {
      await armar((v, c) => {
        v.respuesta = of(resumen(PERIODO_VACIO));
        c.respuestaAnalisis = of(analisis([], []));
      });
      expect(texto()).toContain('Sin viajes ni fletes en el período: no hay indicadores que calcular.');
      expect(fixture.nativeElement.querySelector('.lista-indicadores')).toBeNull();
      expect(texto()).not.toContain('NaN');
      expect(texto()).not.toContain('Infinity');
    });

    it('las definiciones van plegadas en «¿Cómo se calcula?» dentro de la tarjeta', async () => {
      await armar();
      const explicacion = fixture.nativeElement.querySelector(
        '.indicadores-card details.explicacion',
      ) as HTMLDetailsElement;
      expect(explicacion.open).toBeFalse();
      expect(limpio(explicacion.querySelector('summary')?.textContent ?? null)).toBe('¿Cómo se calcula?');
      expect(limpio(explicacion.textContent)).toContain(
        'Utilidad sobre los fletes: utilidad del período ÷ fletes. Por ejemplo, 20 % quiere decir que de cada $ 100 de fletes quedaron $ 20.',
      );
      expect(limpio(explicacion.textContent)).toContain(
        'Utilidad promedio por viaje: utilidad del período ÷ viajes del período.',
      );
      expect(limpio(explicacion.textContent)).toContain('Los fletes incluyen el queso de la quesera');
    });

    it('avisa que lo «por km» sale más alto cuando hay viajes sin odómetro', async () => {
      await armar();
      expect(texto()).toContain('2 de 3 viajes no tienen los dos odómetros');
      expect(texto()).toContain('salen más altos de lo real');
    });

    it('con un solo viaje sin odómetro lo dice en singular', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([viaje(1), viaje(2, { kilometros: null })]));
      });
      expect(texto()).toContain('1 de 2 viajes no tiene los dos odómetros');
    });

    it('si todos los viajes tienen odómetro no avisa nada', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([viaje(1), viaje(2)]));
      });
      expect(texto()).not.toContain('no tienen los dos odómetros');
      expect(texto()).not.toContain('no tiene los dos odómetros');
    });

    it('sin kilómetros no avisa que lo «por km» sale alto: ya sale «—» con su motivo', async () => {
      await armar((v, c) => {
        v.respuesta = of(resumen({ kilometros: '0' }));
        c.respuestaAnalisis = of(analisis([viaje(1, { kilometros: null }), viaje(2, { kilometros: null })]));
      });
      expect(indicador('Fletes por km')?.motivo).toBe('sin kilómetros registrados');
      expect(texto()).not.toContain('salen más altos de lo real');
    });
  });

  describe('¿en qué se fue la plata?', () => {
    it('cada rubro en su renglón, del más grande al más chico, con su parte del total', async () => {
      await armar();
      // Combustible 200.000 + Peajes 100.000 + Pago 100.000 + Mantenimientos 50.000 + Documentos 50.000
      // = 500.000; la multa en $ 0 no se nombra.
      expect(rubros()).toEqual([
        ['Combustible', '$ 200.000', '40 %'],
        ['Peajes', '$ 100.000', '20 %'],
        ['Pago a conductores', '$ 100.000', '20 %'],
        ['Mantenimientos · Del vehículo, no de un viaje', '$ 50.000', '10 %'],
        ['Documentos · SOAT, tecnomecánica y demás', '$ 50.000', '10 %'],
      ]);
      expect(texto()).not.toContain('Multa');
    });

    it('el pie es «Gastos del período» con la misma cifra de la tarjeta, y los renglones la suman exacto', async () => {
      await armar();
      const pie = Array.from(seccionGastos()!.querySelectorAll('tfoot td')).map((td) => limpio(td.textContent));
      expect(pie.slice(0, 2)).toEqual(['Gastos del período', tarjeta('Gastos del período')!]);
      expect(componente.rubrosCuadran()).toBeTrue();
      expect(seccionGastos()!.querySelector('.no-cuadra-rubros')).toBeNull();
    });

    it('un mantenimiento de $ 1.000.000 se ve como el rubro más grande, con enlace a su pantalla', async () => {
      await armar((v) => {
        v.respuesta = of(
          resumen({
            gastos_por_categoria: { combustible: '335006', multa: '200000' },
            total_gastos: '535006',
            total_pago_conductores: '0',
            total_mantenimientos: '1000000',
            total_documentos: '0',
          }),
        );
      });
      expect(rubros()[0]).toEqual(['Mantenimientos · Del vehículo, no de un viaje', '$ 1.000.000', '65 %']);
      const enlace = seccionGastos()!.querySelector('tbody tr a') as HTMLAnchorElement;
      expect(limpio(enlace.textContent)).toBe('Mantenimientos');
      expect(enlace.getAttribute('href')).toBe('/transporte/mantenimiento');
      expect(tarjeta('Gastos del período')).toBe('$ 1.535.006');
    });

    it('la dona dibuja los mismos renglones, en el mismo orden y sin leyenda (la tabla la explica)', async () => {
      await armar();
      const datos = componente.gastosChart();
      expect(datos.labels).toEqual(['Combustible', 'Peajes', 'Pago a conductores', 'Mantenimientos', 'Documentos']);
      expect(datos.datasets[0].data).toEqual([200000, 100000, 100000, 50000, 50000]);
      expect(componente.opcionesDona.plugins?.legend?.display).toBeFalse();
    });

    it('un rubro muy chico dice «menos de 1 %», no «0 %»', async () => {
      await armar((v) => {
        v.respuesta = of(
          resumen({
            gastos_por_categoria: { combustible: '999000', peajes: '1000' },
            total_gastos: '1000000',
            total_pago_conductores: '0',
            total_mantenimientos: '0',
            total_documentos: '0',
          }),
        );
      });
      expect(rubros()).toEqual([
        ['Combustible', '$ 999.000', '100 %'],
        ['Peajes', '$ 1.000', 'menos de 1 %'],
      ]);
    });

    it('si las categorías no suman los gastos del vehículo, lo dice en vez de callarlo', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ total_gastos: '300001' }));
      });
      expect(seccionGastos()!.querySelector('.no-cuadra-rubros')).not.toBeNull();
    });

    it('sin gastos en el período lo dice, sin tabla ni dona vacías', async () => {
      await armar((v) => {
        v.respuesta = of(resumen(PERIODO_VACIO));
      });
      expect(limpio(seccionGastos()!.textContent)).toContain('Sin gastos en el período');
      expect(seccionGastos()!.querySelector('table')).toBeNull();
      expect(seccionGastos()!.querySelector('app-chart')).toBeNull();
    });
  });

  describe('lo que no tiene nada que decir no se pinta', () => {
    it('sin queso de la quesera no hay tarjeta en $ 0, y la cuenta sigue cuadrando', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ ingresos_internos: '0', total_ingresos: '1000000', utilidad_neta: '500000' }));
      });
      expect(tarjetaDe('Queso de la quesera')).toBeUndefined();
      const signos = (
        Array.from(fixture.nativeElement.querySelectorAll('.tablero-card:first-of-type .kpi-grid > *')) as HTMLElement[]
      ).map((el) => el.getAttribute('data-op'));
      expect(signos).toEqual([null, null, '−', '=']);
      // 1.000.000 − 500.000 = 500.000.
      expect(tarjeta('Fletes de clientes')).toBe('$ 1.000.000');
      expect(tarjeta('Gastos del período')).toBe('$ 500.000');
      expect(tarjeta('Utilidad del período')).toBe('$ 500.000');
    });
  });

  describe('la utilidad de cada viaje y lo que no es de un viaje', () => {
    const nota = (): string | null => {
      const p = grafica('Utilidad de cada viaje')?.querySelector('.nota-fuera-de-viajes');
      return p ? limpio(p.textContent) : null;
    };

    it('dice que los mantenimientos y documentos del período no salen en las barras pero sí restan', async () => {
      await armar();
      expect(nota()).toBe(
        'info Los mantenimientos y documentos del período ($ 100.000) y los gastos generales del vehículo no son de ningún viaje: no salen en estas barras, pero sí restan en la utilidad del período.',
      );
    });

    it('sin mantenimientos ni documentos no hay nota', async () => {
      await armar((v) => {
        v.respuesta = of(resumen({ total_mantenimientos: '0', total_documentos: '0' }));
      });
      expect(grafica('Utilidad de cada viaje')).toBeDefined();
      expect(nota()).toBeNull();
    });
  });

  describe('gráficas del período', () => {
    it('con datos dibuja la serie por mes a lo ancho; la dona de los gastos vive con su tabla', async () => {
      await armar();
      const serie = grafica('Fletes, gastos y utilidad por mes')!;
      expect(serie.querySelector('app-chart')).not.toBeNull();
      expect(serie.classList).toContain('ancho');
      // La dona vieja (solo gastos del vehículo) ya no está.
      expect(grafica('Gastos del vehículo por categoría')).toBeUndefined();
      // El lienzo no se lee con lector de pantalla: cada gráfica dice qué dibuja.
      expect(serie.querySelector('[role="img"]')?.getAttribute('aria-label')).toBeTruthy();
      expect(seccionGastos()!.querySelector('.dona-gastos[role="img"]')?.getAttribute('aria-label')).toBe(
        'Dona con los gastos del período repartidos por rubro',
      );
    });

    it('con todo en $ 0 no dibuja ejes vacíos: dice que no hay datos, en una sola tarjeta', async () => {
      await armar((v) => {
        v.respuesta = of(resumen(PERIODO_VACIO));
      });
      const serie = grafica('Fletes, gastos y utilidad por mes')!;
      expect(serie.querySelector('app-chart')).toBeNull();
      expect(limpio(serie.textContent)).toContain('Sin fletes ni gastos en el período');
      // Sin gastos tampoco hay dona que mostrar: no queda una segunda tarjeta vacía al lado.
      expect(grafica('Gastos del vehículo por categoría')).toBeUndefined();
      expect(serie.classList).toContain('ancho');
    });

    it('no repite las gráficas de la caja: esas viven en Caja y deudas', async () => {
      await armar();
      for (const repetida of [
        'Cómo se mueve la plata',
        'Caja de la turbo y lo que debe',
        'Entradas y salidas de la caja',
        'Gastos por rubro',
      ]) {
        expect(texto()).withContext(repetida).not.toContain(repetida);
      }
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

    it('sin clientes que cobrar (solo queso de la quesera) la gráfica de rutas toma el ancho', async () => {
      await armar((_, c) => {
        c.respuestaAnalisis = of(analisis([viaje(1)], [QUESO_PROPIO]));
      });
      expect(grafica('Lo cobrado y lo por cobrar de cada cliente')).toBeUndefined();
      expect(grafica('Utilidad por ruta')?.classList).toContain('ancho');
    });

    it('con clientes, la de rutas comparte el renglón con la de clientes', async () => {
      await armar();
      expect(grafica('Lo cobrado y lo por cobrar de cada cliente')).toBeDefined();
      expect(grafica('Utilidad por ruta')?.classList).not.toContain('ancho');
    });

    it('la tabla de clientes suma por columna y aclara que el queso de la quesera no se cobra', async () => {
      await armar();
      const pie = Array.from(
        fixture.nativeElement.querySelectorAll('.clientes-card tr.mat-mdc-footer-row td'),
      ).map((td) => limpio((td as HTMLElement).textContent));
      expect(pie).toEqual([
        'Total incluye el queso de la quesera, que no se cobra',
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
      // El queso de la quesera no se cobra: ni «cobrado» ni «por cobrar», solo el valor de sus fletes.
      expect(filas[1]).toContain(nombreDelCliente(QUESO_PROPIO));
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

    it('sin queso de la quesera el total no lleva la aclaración', async () => {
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
      expect(tarjeta('Utilidad del período')).toBe('$ 700.000');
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

  describe('palabras de todos los días', () => {
    it('las cifras del período se llaman como en el negocio, y el queso de la quesera dice que no se cobra', async () => {
      await armar();
      const titulosDeSeccion = Array.from(fixture.nativeElement.querySelectorAll('h2.titulo-seccion')).map((h) =>
        limpio((h as HTMLElement).textContent),
      );
      expect(titulosDeSeccion[0]).toBe('Fletes, gastos y utilidad del período');
      expect(titulos().slice(0, 5)).toEqual([
        'Viajes del período',
        'Fletes de clientes',
        'Queso de la quesera',
        'Gastos del período',
        'Utilidad del período',
      ]);
      expect(subTarjeta('Queso de la quesera')).toBe('No se cobra; cuenta en la utilidad');
      // La cuenta que se lee cuadra: 1.000.000 + 200.000 − 500.000 = 700.000.
      expect(tarjeta('Fletes de clientes')).toBe('$ 1.000.000');
      expect(tarjeta('Queso de la quesera')).toBe('$ 200.000');
      expect(tarjeta('Gastos del período')).toBe('$ 500.000');
      expect(tarjeta('Utilidad del período')).toBe('$ 700.000');
    });

    it('cada grupo va en su tarjeta con el título adentro, las cifras llevan el signo de la cuenta y la utilidad positiva va en verde', async () => {
      await armar();
      const tarjetas = Array.from(fixture.nativeElement.querySelectorAll('.tablero-card')) as HTMLElement[];
      // Las cifras del período, en qué se fue la plata y la caja.
      expect(tarjetas.length).toBe(3);
      expect(limpio(tarjetas[1].querySelector('h2')!.textContent)).toBe('¿En qué se fue la plata?');
      expect(limpio(tarjetas[0].querySelector('h2')!.textContent)).toBe('Fletes, gastos y utilidad del período');
      expect(tarjetas[0].querySelector('details.explicacion-cifras')).not.toBeNull();
      const signos = (Array.from(tarjetas[0].querySelectorAll('.kpi-grid > *')) as HTMLElement[]).map((el) =>
        el.getAttribute('data-op'),
      );
      // Viajes y fletes no llevan signo; queso +, gastos −, utilidad =.
      expect(signos).toEqual([null, null, '+', '−', '=']);
      const utilidad = tarjetas[0].querySelector('.cifra-final .valor') as HTMLElement;
      expect(limpio(utilidad.textContent)).toBe('$ 700.000');
      expect(utilidad.classList).toContain('positiva');
      expect(utilidad.classList).not.toContain('negativa');
      // La caja: el encabezado con su enlace, dentro de la tercera tarjeta.
      expect(tarjetas[2].querySelector('.seccion-header a[href="/transporte/caja"]')).not.toBeNull();
      // Indicadores: el título dentro de su tarjeta.
      expect(limpio(fixture.nativeElement.querySelector('.indicadores-card h2')?.textContent ?? null)).toBe(
        'Indicadores del período',
      );
    });

    it('la explicación plegada usa las mismas palabras y dice qué viajes cuenta', async () => {
      await armar();
      const explicacion = limpio(
        (fixture.nativeElement.querySelector('details.explicacion-cifras') as HTMLElement).textContent,
      );
      expect(explicacion).toContain(
        'Utilidad del período = fletes de clientes + queso de la quesera − gastos del período.',
      );
      expect(explicacion).toContain(
        'El queso de la quesera se valora a la tarifa por kilo para medir lo que deja la turbo, pero nadie lo paga ni queda en la cartera.',
      );
      expect(explicacion).toContain(
        '«Viajes del período» cuenta los viajes que salen en esas fechas, también los que siguen en curso; no cuenta los anulados.',
      );
    });

    it('la caja dice qué es su cifra, y la cuenta final se lee como pregunta de todos los días', async () => {
      await armar();
      expect(subTarjeta('Caja de la turbo')).toBe('Lo que debería haber, sumando banco y efectivo');
      expect(tarjeta('Si cobra y paga todo, quedaría')).toBe('$ 800.000');
    });

    it('los indicadores llevan nombres claros, en el mismo orden', async () => {
      await armar();
      const nombres = Array.from(fixture.nativeElement.querySelectorAll('.lista-indicadores dt')).map((dt) =>
        limpio((dt as HTMLElement).textContent),
      );
      expect(nombres).toEqual([
        'Utilidad sobre los fletes',
        'Utilidad promedio por viaje',
        'Fletes por km',
        'Gastos por km',
        'Fletes por kilo',
        'Gastos por kilo',
      ]);
    });

    it('las gráficas hablan de fletes, y la serie por mes rotula «Fletes»', async () => {
      await armar();
      expect(componente.serieChart().datasets.map((d) => d.label)).toEqual(['Fletes', 'Gastos', 'Utilidad']);
      const serie = grafica('Fletes, gastos y utilidad por mes')!;
      expect(serie.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
        'Barras de cada mes con los fletes, los gastos y la utilidad',
      );
      const clientes = grafica('Lo cobrado y lo por cobrar de cada cliente')!;
      expect(limpio(clientes.querySelector('.chart-sub')?.textContent ?? null)).toBe(
        'Fletes del período; la barra completa es el valor de los fletes',
      );
      expect(clientes.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
        'Barras horizontales con lo cobrado y lo por cobrar de cada cliente',
      );
    });

    it('la tabla de clientes: Nº de fletes, Valor de los fletes, Cobrado y Por cobrar (encabezado y ficha)', async () => {
      await armar();
      const encabezados = Array.from(
        fixture.nativeElement.querySelectorAll('.clientes-card th.mat-mdc-header-cell'),
      ).map((th) => limpio((th as HTMLElement).textContent));
      expect(encabezados).toEqual(['Cliente', 'Nº de fletes', 'Kilos', 'Valor de los fletes', 'Cobrado', 'Por cobrar']);
      const etiquetas = (selector: string): (string | null)[] =>
        Array.from(fixture.nativeElement.querySelectorAll(selector)).map((td) =>
          (td as HTMLElement).getAttribute('data-label'),
        );
      // La ficha del celular lee el data-label: tiene que decir lo mismo que el encabezado.
      expect(etiquetas('.clientes-card tr.mat-mdc-row:first-of-type td')).toEqual(encabezados);
      expect(etiquetas('.clientes-card tr.mat-mdc-footer-row td').slice(1)).toEqual(encabezados.slice(1));
      // Valor − cobrado = por cobrar, en el cliente que se cobra: 1.000.000 − 400.000 = 600.000.
      const cliente = Array.from(
        fixture.nativeElement.querySelectorAll('.clientes-card tr.mat-mdc-row:first-of-type td'),
      ).map((td) => limpio((td as HTMLElement).textContent));
      expect(cliente.slice(3)).toEqual(['$ 1.000.000', '$ 400.000', '$ 600.000']);
    });

    it('no queda la jerga de antes en ningún texto visible', async () => {
      await armar();
      const visible = texto();
      for (const vieja of [
        'Rentabilidad',
        'Viajes realizados',
        'Ingresos',
        'ingresos',
        'Utilidad neta',
        'utilidad neta',
        'Posición neta',
        'Margen',
        'Ingreso por',
        'Costo por',
        'Facturado',
        'Ya pagó',
        'Aún debe',
        'Queso propio (interno)',
        'Efectivo que debería haber',
        'utilidad operativa',
        'chofer',
      ]) {
        expect(visible).withContext(vieja).not.toContain(vieja);
      }
    });
  });
});
