import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../core/api.service';
import {
  VehiculoGasto,
  ViaticoGastoPayload,
  ViaticoGastoUpdatePayload,
  ViaticoMovimiento,
  ViaticoMovimientoPayload,
  ViaticosDelViaje,
  ViaticoTraspasoPayload,
} from '../../core/models';

/**
 * «Viáticos del viaje»: la plata que la caja de la turbo le entrega al conductor de un viaje, en
 * qué la gasta (uno a uno) y lo que devuelve. Todo cuelga de /transporte/viajes/{id}/viaticos.
 *
 *   saldo = entregado − gastado − devuelto = por_devolver − puesto_de_mas
 *
 * Pagarle al conductor lo que puso de su bolsillo es una ENTREGA más (`entregar`), nunca un pago
 * suelto en la caja. Permisos del servidor: consultar (obtener), crear (entregar, devolver,
 * anotarGasto, subirFoto; cambiar una foto que ya está pide editar), editar (corregirGasto),
 * eliminar (eliminarMovimiento, eliminarGasto). Un viaje anulado no acepta nada; uno finalizado sí.
 */
@Injectable({ providedIn: 'root' })
export class ViaticosService {
  private readonly api = inject(ApiService);

  private base(viajeId: string): string {
    return `/transporte/viajes/${viajeId}/viaticos`;
  }

  /** Todo lo de la pantalla en una respuesta, ya calculado (con `motivo_para_no_eliminar`). */
  obtener(viajeId: string): Observable<ViaticosDelViaje> {
    return this.api.get<ViaticosDelViaje>(this.base(viajeId));
  }

  /** La caja le entrega plata al conductor (también es como se le paga lo que puso de más). */
  entregar(viajeId: string, payload: ViaticoMovimientoPayload): Observable<ViaticoMovimiento> {
    return this.api.post<ViaticoMovimiento>(`${this.base(viajeId)}/entregas`, payload);
  }

  /** El conductor devolvió lo que le sobró: vuelve a la caja ese día. */
  devolver(viajeId: string, payload: ViaticoMovimientoPayload): Observable<ViaticoMovimiento> {
    return this.api.post<ViaticoMovimiento>(`${this.base(viajeId)}/devoluciones`, payload);
  }

  /** Lo que sobró de `viajeId` pasa a otro viaje posterior del mismo conductor (la caja no cambia). */
  traspasar(viajeId: string, payload: ViaticoTraspasoPayload): Observable<ViaticoMovimiento> {
    return this.api.post<ViaticoMovimiento>(`${this.base(viajeId)}/traspasos`, payload);
  }

  /** Elimina una entrega o una devolución; un traspaso se elimina en los dos viajes (el servidor puede negarse: ver `motivo_para_no_eliminar`). */
  eliminarMovimiento(viajeId: string, movimientoId: string): Observable<void> {
    return this.api.delete(`${this.base(viajeId)}/movimientos/${movimientoId}`);
  }

  /** Anota en qué se gastó plata de los viáticos (cuenta como gasto del viaje). */
  anotarGasto(viajeId: string, payload: ViaticoGastoPayload): Observable<VehiculoGasto> {
    return this.api.post<VehiculoGasto>(`${this.base(viajeId)}/gastos`, payload);
  }

  /** Corrige la fecha, el concepto o el valor de un gasto de viáticos. */
  corregirGasto(
    viajeId: string,
    gastoId: string,
    payload: ViaticoGastoUpdatePayload,
  ): Observable<VehiculoGasto> {
    return this.api.put<VehiculoGasto>(`${this.base(viajeId)}/gastos/${gastoId}`, payload);
  }

  eliminarGasto(viajeId: string, gastoId: string): Observable<void> {
    return this.api.delete(`${this.base(viajeId)}/gastos/${gastoId}`);
  }

  /** Sube la foto del recibo de un gasto de viáticos (campo `file`, como los demás adjuntos). */
  subirFoto(viajeId: string, gastoId: string, file: File): Observable<VehiculoGasto> {
    return this.api.upload<VehiculoGasto>(`${this.base(viajeId)}/gastos/${gastoId}/foto`, file);
  }
}
