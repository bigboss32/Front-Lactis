import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService, ListOpts } from '../../core/api.service';
import {
  AnalisisTransporte,
  CajaTurbo,
  CuadreCaja,
  CuadreCajaPayload,
  EstadoCajaTurbo,
  MovimientoTurbo,
  MovimientoTurboPayload,
  Page,
} from '../../core/models';

/** Filtros del listado GET /transporte/caja/movimientos. */
export interface MovimientoTurboFiltro extends ListOpts {
  vehiculo_id?: string | null;
  tipo?: string | null;
  contraparte?: string | null;
  desde?: string | null;
  hasta?: string | null;
}

/**
 * La caja y las deudas de la turbo (y el análisis del tablero).
 *
 * Toda cifra sale de UNA lista de hechos en el servidor, así que los desgloses suman exacto la
 * cifra grande: caja final = caja inicial + entradas − salidas, y saldo de una deuda = prestado
 * + gastos que puso − pagado.
 */
@Injectable({ providedIn: 'root' })
export class CajaTurboService {
  private readonly api = inject(ApiService);

  /** Flujo del período, deudas al corte (`hasta`) y la serie para las gráficas. */
  caja(desde: string, hasta: string, vehiculoId?: string | null): Observable<CajaTurbo> {
    return this.api.get<CajaTurbo>('/transporte/caja', {
      desde,
      hasta,
      vehiculo_id: vehiculoId,
    });
  }

  /**
   * Cómo está la turbo AL CORTE. Sin `hasta` cuenta TODO lo registrado, sin importar la fecha:
   * es la misma pregunta que se hace el servidor al validar un pago ("¿cuánto debe en total?").
   */
  estado(hasta?: string | null, vehiculoId?: string | null): Observable<EstadoCajaTurbo> {
    return this.api.get<EstadoCajaTurbo>('/transporte/caja/estado', {
      hasta,
      vehiculo_id: vehiculoId,
    });
  }

  /** Préstamos, pagos, aportes, retiros y ajustes con el banco de la cuenta de la turbo. */
  movimientos(opts: MovimientoTurboFiltro = {}): Observable<Page<MovimientoTurbo>> {
    return this.api.get<Page<MovimientoTurbo>>('/transporte/caja/movimientos', opts);
  }

  registrarMovimiento(payload: MovimientoTurboPayload): Observable<MovimientoTurbo> {
    return this.api.post<MovimientoTurbo>('/transporte/caja/movimientos', payload);
  }

  /**
   * Cuadra la caja de un vehículo con lo que hay de verdad en el banco: el servidor anota la
   * diferencia como un ajuste que solo mueve la caja (no toca la utilidad de los viajes ni las
   * deudas). Si la caja que calcula ya no es `caja_vista` (alguien registró algo mientras tanto),
   * lo rechaza con su mensaje.
   */
  cuadrar(payload: CuadreCajaPayload): Observable<CuadreCaja> {
    return this.api.post<CuadreCaja>('/transporte/caja/cuadre', payload);
  }

  /** Borra un movimiento mal registrado (pide el permiso de eliminar). */
  eliminarMovimiento(id: string): Observable<void> {
    return this.api.delete(`/transporte/caja/movimientos/${id}`);
  }

  /** Cada viaje del período y cada cliente de sus fletes, para las gráficas del tablero. */
  analisis(desde: string, hasta: string, vehiculoId?: string | null): Observable<AnalisisTransporte> {
    return this.api.get<AnalisisTransporte>('/transporte/analisis', {
      desde,
      hasta,
      vehiculo_id: vehiculoId,
    });
  }
}
