import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { API_BASE, ApiService } from '../../core/api.service';
import {
  SugerenciasConductoresTransporte,
  TelegramAvisosModo,
  TelegramCodigoCreado,
  TelegramEstado,
  TelegramGastoIa,
  TelegramInvitado,
  TelegramMiVinculo,
  TelegramWebhookEstado,
} from '../../core/models';

/**
 * «Transporte > Telegram»: vincular el Telegram de los conductores (para que le manden los gastos
 * al bot) y el propio (para recibir los avisos). Todo cuelga de /transporte/telegram, salvo la
 * tarjeta del administrador general, que es de todo Lactis y vive en /telegram/admin/webhook.
 *
 * Permisos del servidor: consultar (estado, sugerencias y todo lo de «Sus avisos»), editar (crear
 * el enlace de un conductor: vincular a alguien le da poder de meter plata en los viáticos),
 * eliminar (anular un enlace y desvincular a un conductor). Lo del webhook, solo el superadmin.
 */
@Injectable({ providedIn: 'root' })
export class TelegramService {
  private readonly api = inject(ApiService);
  // ApiService no tiene PATCH y es de todo el front: para el único PATCH del módulo se usa
  // HttpClient con la misma base, así pasa igual por los interceptores (token, empresa, errores).
  private readonly http = inject(HttpClient);

  /** Todo lo de la página en una respuesta. */
  estado(): Observable<TelegramEstado> {
    return this.api.get<TelegramEstado>('/transporte/telegram');
  }

  /** Crea el enlace de un conductor (anula los enlaces sin usar de ese mismo nombre). */
  crearCodigoConductor(conductorNombre: string): Observable<TelegramCodigoCreado> {
    return this.api.post<TelegramCodigoCreado>('/transporte/telegram/codigos', { conductor_nombre: conductorNombre });
  }

  /** Crea el enlace para que alguien sin usuario de Lactis reciba los avisos (pide editar). */
  crearCodigoInvitado(nombre: string): Observable<TelegramCodigoCreado> {
    return this.api.post<TelegramCodigoCreado>('/transporte/telegram/codigos/invitado', { nombre });
  }

  /** Cada cuánto le llegan los avisos a un invitado (pide editar). */
  cambiarAvisosInvitado(id: string, avisosModo: TelegramAvisosModo): Observable<TelegramInvitado> {
    return this.http.patch<TelegramInvitado>(`${API_BASE}/transporte/telegram/vinculos/${id}/avisos`, {
      avisos_modo: avisosModo,
    });
  }

  /** Crea el enlace propio, para recibir los avisos (vence a los 30 minutos). */
  crearCodigoMio(): Observable<TelegramCodigoCreado> {
    return this.api.post<TelegramCodigoCreado>('/transporte/telegram/codigos/mio');
  }

  /** Anula un enlace de conductor que todavía no se usa. */
  anularCodigo(id: string): Observable<void> {
    return this.api.delete(`/transporte/telegram/codigos/${id}`);
  }

  /**
   * «Sí, soy yo»: el Telegram que abrió el enlace propio queda recibiendo los avisos. Con el id del
   * pendiente que se mostró: si ya no está, el servidor dice 404 en vez de «confirmar» el activo.
   */
  confirmarMiVinculo(vinculoId?: string): Observable<TelegramMiVinculo> {
    return this.api.post<TelegramMiVinculo>('/transporte/telegram/vinculos/mio/confirmar', undefined, {
      vinculo_id: vinculoId,
    });
  }

  /** Cada cuánto le llegan los avisos de los gastos. */
  cambiarMisAvisos(avisosModo: TelegramAvisosModo): Observable<TelegramMiVinculo> {
    return this.http.patch<TelegramMiVinculo>(`${API_BASE}/transporte/telegram/vinculos/mio`, { avisos_modo: avisosModo });
  }

  /**
   * «Dejar de recibir» y «No soy yo». Es POST y no DELETE: quien solo consulta tiene que poder
   * soltar su propio Telegram, y en el servidor todo DELETE pide permiso de eliminar. El pendiente
   * y el activo conviven: «Dejar de recibir» manda el id del activo y «No soy yo» el del pendiente.
   */
  desvincularMio(vinculoId?: string): Observable<void> {
    return this.api.post<void>('/transporte/telegram/vinculos/mio/desvincular', undefined, { vinculo_id: vinculoId });
  }

  /** Desvincula a un conductor. Lo que ya anotó no se toca. */
  desvincular(id: string): Observable<void> {
    return this.api.delete(`/transporte/telegram/vinculos/${id}`);
  }

  /** «Gasto en IA»: uso y costo ESTIMADO de hoy, del mes y de los últimos días (pide consultar). */
  gastoIa(): Observable<TelegramGastoIa> {
    return this.api.get<TelegramGastoIa>('/transporte/telegram/gasto-ia');
  }

  /** Nombres de conductor para autocompletar: los de los viajes y los vinculados. */
  sugerenciasConductores(): Observable<SugerenciasConductoresTransporte> {
    return this.api.get<SugerenciasConductoresTransporte>('/transporte/conductores/sugerencias');
  }

  // ------------------------------------------------- administrador general (todo Lactis)
  webhook(): Observable<TelegramWebhookEstado> {
    return this.api.get<TelegramWebhookEstado>('/telegram/admin/webhook');
  }

  /** Le dice a Telegram a qué URL de Lactis mandar los mensajes del bot. */
  conectarBot(): Observable<TelegramWebhookEstado> {
    return this.api.post<TelegramWebhookEstado>('/telegram/admin/webhook');
  }

  /** Telegram deja de mandarle los mensajes a Lactis. No se borra nada. */
  desconectarBot(): Observable<TelegramWebhookEstado> {
    return this.api.delete<TelegramWebhookEstado>('/telegram/admin/webhook');
  }
}
