import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { EstadoCajaTurbo, VehiculoGasto, ViajeDetalle } from '../../core/models';
import { CajaTurboService } from './caja.service';
import { TransporteGastosService } from './transporte-gastos.service';
import { ViajeDetailPage } from './viaje-detail.page';
import { ViajesService } from './viajes.service';

/**
 * «Plata del viaje» y el botón «Reintegrar al chofer». Lo de siempre del detalle (servicios,
 * abonos, finalizar) no se vuelve a probar aquí.
 *
 * La regla que se cuida: el viaje solo sabe lo que el chofer PUSO, no si ya se le devolvió, así
 * que el botón se ofrece con lo que la turbo le debe HOY al chofer (la misma pregunta que se hace
 * el servidor). Un botón que abre un diálogo sin nada que pagar sería un botón que siempre falla.
 */

function gasto(extra: Partial<VehiculoGasto>): VehiculoGasto {
  return {
    id: 'g-1',
    empresa_id: 'e-1',
    estado: 'activo',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    vehiculo_id: 'veh-1',
    viaje_id: 'v-1',
    fecha: '2026-03-10',
    categoria: 'peajes',
    concepto: null,
    valor: '120000',
    odometro: null,
    adjunto_url: null,
    pagado_por: 'conductor',
    pagado_por_nombre: 'Yojan Pérez',
    ...extra,
  };
}

function detalle(extra: Partial<ViajeDetalle> = {}): ViajeDetalle {
  return {
    id: 'v-1',
    empresa_id: 'e-1',
    estado: 'finalizado',
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    numero: 1,
    vehiculo_id: 'veh-1',
    vehiculo_placa: 'ABC123',
    vehiculo_nombre: 'La turbo',
    fecha_salida: '2026-03-10',
    fecha_regreso: null,
    origen: 'Nápoles',
    destino: 'Cali',
    conductor_nombre: 'Yojan Pérez',
    pago_conductor: '100000',
    odometro_salida: null,
    odometro_regreso: null,
    observaciones: null,
    total_ingresos: '900000',
    ingresos_terceros: '900000',
    ingresos_internos: '0',
    total_gastos_viaje: '370000',
    utilidad: '530000',
    saldo_cartera: '0',
    total_cobrado: '800000',
    gastos_pagados_caja: '150000',
    puesto_por_conductor: '120000',
    puesto_por_quesera: '0',
    caja_del_viaje: '550000',
    servicios: [],
    gastos: [gasto({})],
    ...extra,
  } as ViajeDetalle;
}

/** Lo que la turbo debe hoy a Yojan (con otra grafía del nombre, como lo junta el servidor). */
function estadoCon(saldoYojan: string | null): EstadoCajaTurbo {
  return {
    hasta: null,
    vehiculo_id: 'veh-1',
    caja: '0',
    deudas:
      saldoYojan === null
        ? []
        : [
            {
              contraparte: 'conductor',
              nombre: 'yojan  pérez',
              prestado: '0',
              gastos_pagados: '120000',
              pagado: '0',
              saldo: saldoYojan,
            },
          ],
    total_deuda: saldoYojan ?? '0',
    por_cobrar: '0',
    posicion_neta: '0',
  };
}

describe('ViajeDetailPage: la plata del viaje y el reintegro al chofer', () => {
  let fixture: ComponentFixture<ViajeDetailPage>;
  let estado: jasmine.Spy;
  let abrirDialogo: jasmine.Spy;

  const armar = async (
    viaje: ViajeDetalle,
    respuestaEstado: () => Observable<EstadoCajaTurbo>,
  ): Promise<void> => {
    estado = jasmine.createSpy('estado').and.callFake(respuestaEstado);
    abrirDialogo = jasmine
      .createSpy('open')
      .and.callFake(() => ({ afterClosed: () => of(undefined) }));
    await TestBed.configureTestingModule({
      imports: [ViajeDetailPage, NoopAnimationsModule],
      providers: [
        provideRouter([]),
        { provide: ViajesService, useValue: { detalle: () => of(viaje) } },
        { provide: TransporteGastosService, useValue: {} },
        { provide: CajaTurboService, useValue: { estado } },
        { provide: MatDialog, useValue: { open: abrirDialogo } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('snack') } },
        {
          provide: AuthService,
          useValue: { hasPermission: () => true, perfil: () => null, esSuperadmin: () => false },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ViajeDetailPage);
    fixture.componentRef.setInput('id', 'v-1');
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const boton = (): HTMLButtonElement | null =>
    Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
      (b) => (b.textContent ?? '').includes('Reintegrar al chofer'),
    ) ?? null;

  const texto = (): string =>
    ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');

  it('suma en la tarjeta lo que puso cada quien y deja la cuenta a la vista', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    const t = texto();
    expect(t).toContain('Plata del viaje');
    expect(t).toContain('Gastos pagados con la caja');
    expect(t).toContain('Puestos por el chofer, de su bolsillo');
    expect(t).toContain('Caja del viaje');
  });

  it('ofrece «Reintegrar al chofer» si la turbo todavía le debe', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    expect(boton()).not.toBeNull();
    expect(estado).toHaveBeenCalledWith(null, 'veh-1'); // sin corte de fecha, del vehículo del viaje
  });

  it('NO lo ofrece cuando ya se le devolvió todo (el saldo es cero)', async () => {
    await armar(detalle(), () => of(estadoCon('0')));
    expect(boton()).toBeNull();
  });

  it('tampoco lo ofrece si la turbo no le debe nada a ese chofer', async () => {
    await armar(detalle(), () => of(estadoCon(null)));
    expect(boton()).toBeNull();
  });

  it('no consulta ni ofrece nada si el chofer no puso plata de su bolsillo', async () => {
    await armar(
      detalle({ puesto_por_conductor: '0', gastos: [gasto({ pagado_por: 'caja', pagado_por_nombre: null })] }),
      () => of(estadoCon('120000')),
    );
    expect(boton()).toBeNull();
    expect(estado).not.toHaveBeenCalled();
  });

  it('si la consulta falla lo ofrece igual: el diálogo vuelve a consultar y decide', async () => {
    await armar(detalle(), () => throwError(() => new Error('sin red')));
    expect(boton()).not.toBeNull();
  });

  it('abre el pago ya llenado con el chofer, su vehículo y el valor que él puso', async () => {
    await armar(detalle(), () => of(estadoCon('120000')));
    boton()!.click();
    expect(abrirDialogo).toHaveBeenCalledTimes(1);
    const datos = abrirDialogo.calls.mostRecent().args[1].data;
    expect(datos).toEqual({
      tipo: 'pago',
      vehiculoId: 'veh-1',
      contraparte: 'conductor',
      contraparteNombre: 'Yojan Pérez',
      valor: 120000,
    });
  });
});
