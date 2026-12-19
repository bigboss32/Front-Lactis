import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { CrudService, QueryParams } from '../../core/api.service';
import { AlertasTransporte, Vehiculo } from '../../core/models';

export interface VehiculoPayload {
  placa: string;
  nombre?: string | null;
  marca?: string | null;
  linea?: string | null;
  anio?: number | null;
  capacidad_kg?: number | null;
  tarifa_kilo: number;
  /** Al editar va solo si el usuario lo corrigió: sin él, el backend deja el que tiene. */
  odometro_actual?: number;
  observaciones?: string | null;
  /** Desde qué fecha de salida el pago del conductor se le queda debiendo; null = sale de la caja. */
  pago_conductor_se_debe_desde?: string | null;
  /** La cuota mensual: vencimiento de la primera que vigila Lactis (null = sin cuota) y su valor. */
  cuota_desde?: string | null;
  cuota_valor?: number | null;
  estado?: string;
}

/** Parámetros de GET /transporte/alertas. */
export interface AlertasOpts extends QueryParams {
  /** Documentos/mantenimientos que vencen dentro de estos días (default 30). */
  dias?: number;
  /** Mantenimientos a menos de estos km del próximo odómetro (default 500). */
  umbral_km?: number;
  vehiculo_id?: string | null;
}

@Injectable({ providedIn: 'root' })
export class VehiculosService extends CrudService<Vehiculo, VehiculoPayload> {
  constructor() {
    super('/transporte/vehiculos');
  }

  /** Documentos y mantenimientos vencidos o por vencer. */
  alertas(opts: AlertasOpts = {}): Observable<AlertasTransporte> {
    return this.api.get<AlertasTransporte>('/transporte/alertas', opts);
  }
}
