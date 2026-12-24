/**
 * Modelos TypeScript espejo de los schemas Pydantic del backend.
 * Los montos Decimal llegan como string en JSON; se tipan como `number | string`
 * y las vistas los formatean con los pipes `money` / `litros`.
 */

export type Monto = number | string;

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface AuditFields {
  id: string;
  estado: string;
  created_at: string;
  updated_at: string;
}

export interface TenantFields extends AuditFields {
  empresa_id: string;
}

// ------------------------------------------------------------------- auth
export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

/** Empresa reducida a lo que necesita el selector de la barra. */
export interface EmpresaResumen {
  id: string;
  nombre: string;
}

export interface Perfil {
  id: string;
  nombre: string;
  apellido: string;
  correo: string;
  username: string;
  foto_url: string | null;
  /** Empresa ACTIVA del contexto (la del header X-Empresa-Id o la principal). */
  empresa_id: string | null;
  sucursal_id: string | null;
  /** Roles y permisos SOLO de la empresa activa (más los globales). */
  roles: string[];
  permisos: string[]; // "modulo:accion"
  es_superadmin: boolean;
  /**
   * Empresas a las que puede entrar: sus membresías, o TODAS las activas si es
   * superadmin. Opcional porque un backend viejo no lo manda: consumir con `?? []`.
   */
  empresas?: EmpresaResumen[];
  /**
   * Estado de la suscripción de la empresa ACTIVA (alimenta el banner del
   * layout y el guard del paywall). Null para el superadmin sin empresa;
   * opcional porque un backend viejo no lo manda: consumir con `??`.
   */
  suscripcion?: SuscripcionResumen | null;
}

// ---------------------------------------------------------------- empresas
export interface Empresa extends AuditFields {
  nombre: string;
  nit: string;
  direccion: string | null;
  ciudad: string | null;
  departamento: string | null;
  pais: string;
  telefono: string | null;
  correo: string | null;
  logo_url: string | null;
  // Suscripción (los edita solo el superadmin). Opcionales porque un backend
  // viejo no los manda: consumir con `??`.
  /** Tarifa mensual propia; null = usa la tarifa global del sistema. */
  tarifa_mensual?: Monto | null;
  /** Empresa exenta de pago: no se le cobra ni se bloquea. */
  exenta?: boolean;
  /** Hasta cuándo está pagada; null = período de prueba desde su creación. */
  pagada_hasta?: string | null;
}

// ------------------------------------------------------------- suscripción
export type EstadoSuscripcion = 'exenta' | 'activa' | 'por_vencer' | 'gracia' | 'bloqueada';

/** Bloque `suscripcion` de GET /auth/me: lo mínimo para el banner y el guard. */
export interface SuscripcionResumen {
  estado: EstadoSuscripcion;
  /** Límite EFECTIVO de vigencia (incluye la prueba); null solo para exentas. */
  pagada_hasta: string | null;
  /** Negativo = días vencidos; null solo para exentas. */
  dias_restantes: number | null;
  dias_gracia: number;
  /** Días antes del vencimiento en que se avisa y se puede pagar ya. */
  dias_aviso: number;
  tarifa: Monto;
  tiene_fuente_pago: boolean;
}

/**
 * Tarjeta tokenizada en Wompi con la que se cobra la mensualidad.
 * Los datos públicos son nullables en el backend (dependen de lo que Wompi
 * devuelva al tokenizar); en la práctica siempre vienen, pero el tipo refleja
 * el contrato de FuentePagoRead.
 */
export interface FuentePago {
  id: string;
  marca: string | null;
  ultimos4: string | null;
  exp_mes: string | null;
  exp_anio: string | null;
  customer_email: string | null;
}

/** GET /suscripcion: el detalle completo de la pantalla de suscripción. */
export interface SuscripcionDetalle extends SuscripcionResumen {
  exenta: boolean;
  /** Hay un pago PENDING en curso: no se permite otro hasta que se resuelva. */
  pago_pendiente: boolean;
  fuente_pago: FuentePago | null;
}

export interface PagoSuscripcion {
  id: string;
  referencia: string;
  wompi_transaction_id: string | null;
  monto: Monto;
  moneda: string;
  estado_transaccion: 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' | string;
  origen: 'manual' | 'automatico' | 'cron' | string;
  /** Con qué se pagó. Los pagos viejos, de cuando solo había tarjeta, son 'CARD'. */
  metodo: 'CARD' | 'PSE' | string;
  /**
   * Solo en PSE y mientras esté PENDING: el portal del banco donde quedó el
   * pago a medias. Sirve para RETOMARLO si cerró la pestaña.
   */
  url_banco: string | null;
  /** Período de vigencia que compró el pago (null si no fue APPROVED). */
  periodo_desde: string | null;
  periodo_hasta: string | null;
  created_at: string;
}

/** Tokens de aceptación de Wompi (JWT frescos, con su página de términos). */
export interface AceptacionWompi {
  acceptance_token: string;
  permalink: string;
}

/** GET /suscripcion/config: llave pública y tokens frescos para tokenizar. */
export interface SuscripcionConfig {
  public_key: string;
  /** URL de tokenización de Wompi: el navegador manda la tarjeta DIRECTO allá. */
  tokenizacion_url: string;
  acceptance: AceptacionWompi;
  personal_data_auth: AceptacionWompi;
}

/** Un banco habilitado para PSE (GET /suscripcion/pse/bancos, viene de Wompi). */
export interface BancoPSE {
  financial_institution_code: string;
  financial_institution_name: string;
}

/**
 * Body de POST /suscripcion/pse/pagar. Son los datos que exige PSE: el banco
 * al que se manda a la persona y el documento con el que el banco la
 * identifica.
 */
export interface PagarPsePayload {
  banco: string;
  /** PSE lo maneja así: '0' natural, '1' jurídica. */
  tipo_persona: '0' | '1';
  tipo_documento: 'CC' | 'CE' | 'NIT' | 'TI' | 'PP';
  documento: string;
  /**
   * Los dos van al `customer_data` que PSE exige. Si no se mandan, el backend
   * los completa con lo que sepa del usuario o de la empresa.
   */
  nombre_completo?: string;
  telefono?: string;
}

/**
 * Respuesta de POST /suscripcion/pse/pagar. No hay resultado todavía: el pago
 * nace PENDING y `url_banco` es a donde hay que mandar a la persona para que
 * lo apruebe. El resultado llega después por el webhook.
 */
export interface ResultadoPse {
  pago: PagoSuscripcion;
  url_banco: string | null;
  suscripcion: SuscripcionDetalle;
}

/**
 * Respuesta de POST /suscripcion/actualizar-estado: qué contestó la pasarela
 * sobre el pago que estaba en curso.
 */
export interface ActualizarEstadoRespuesta {
  suscripcion: SuscripcionDetalle;
  /** ¿El pago que estaba pendiente se resolvió? */
  cambio: boolean;
  /** Cómo quedó, o null si no había nada en curso. */
  estado_pago: string | null;
}

/** Respuesta de POST /suscripcion/pagar (DECLINED también llega aquí, con 200). */
export interface ResultadoPagoSuscripcion {
  pago: PagoSuscripcion;
  suscripcion: SuscripcionDetalle;
}

export interface Sucursal extends TenantFields {
  nombre: string;
  tipo: 'planta' | 'centro_acopio' | 'punto_venta' | string;
  direccion: string | null;
  telefono: string | null;
  responsable: string | null;
}

// ---------------------------------------------------------------- usuarios
export interface PermisoRbac extends AuditFields {
  modulo: string;
  accion: string;
  descripcion: string | null;
}

export interface Rol extends AuditFields {
  nombre: string;
  descripcion: string | null;
  es_sistema: boolean;
  permisos: PermisoRbac[];
}

export interface RolResumen {
  id: string;
  nombre: string;
}

export interface Usuario extends AuditFields {
  nombre: string;
  apellido: string;
  documento: string | null;
  correo: string;
  telefono: string | null;
  username: string;
  foto_url: string | null;
  /** Empresa PRINCIPAL (a la que entra sin elegir otra en el selector). */
  empresa_id: string | null;
  sucursal_id: string | null;
  ultimo_acceso: string | null;
  bloqueado: boolean;
  /** Roles en la empresa activa del contexto (todos, para el superadmin sin header). */
  roles: RolResumen[];
  /** Nombres de las empresas de las que es miembro. Opcional: backend viejo no lo manda. */
  empresas?: string[];
  /** Quién eliminó la cuenta y cuándo. Vienen en el POST que reactiva una
   * cuenta borrada y en el listado cuando se pide "Ver eliminados". */
  reactivado?: boolean;
  eliminado_por?: string | null;
  eliminado_en?: string | null;
}

/** Fila de GET /usuarios/{id}/empresas: una membresía con sus roles. */
export interface MembresiaEmpresa {
  empresa_id: string;
  empresa_nombre: string;
  roles: RolResumen[];
}

/** Membresía tal como la recibe PUT /usuarios/{id}/empresas. */
export interface MembresiaEmpresaPayload {
  empresa_id: string;
  rol_ids: string[];
}

// --------------------------------------------------------------- empleados
export interface Empleado extends TenantFields {
  nombre: string;
  apellido: string;
  documento: string | null;
  cargo: string | null;
  telefono: string | null;
  direccion: string | null;
  fecha_ingreso: string | null;
  salario: number | null;
  valor_dia: number | null;
}

/** Pago de nómina a un empleado (pago por jornal). */
export interface PagoEmpleado extends TenantFields {
  empleado_id: string;
  empleado_nombre: string;
  fecha: string;
  periodo: string | null;
  dias_trabajados: number;
  valor_dia: number;
  anticipos: number;
  total: number;
  observaciones: string | null;
}

// ------------------------------------------------------------------- leche
export interface Ruta extends TenantFields {
  nombre: string;
  municipio: string | null;
  descripcion: string | null;
}

/**
 * CÓMO SE LE PAGA EL FLETE: por litro (como siempre) o un FIJO POR DÍA.
 *
 * Lo pidió el dueño así: "en el transporte hay un nuevo requerimiento: que sea por
 * litro o que sea por día fijo, es decir, el transporte de leche a fábrica vale 150k
 * independientemente de los litros".
 *
 * Los dos valores son los del backend, tal cual (`MODOS_DE_TRANSPORTE` en
 * Back-Lactis/app/modules/transportadores/models.py). No se traducen ni se abrevian:
 * viajan por el API en los dos sentidos y un "fijo" o un "DIA_FIJO" inventado acá
 * rebota con un 422.
 */
export type ModoTransporte = 'litro' | 'dia_fijo';

export const MODO_POR_LITRO: ModoTransporte = 'litro';
export const MODO_DIA_FIJO: ModoTransporte = 'dia_fijo';

/**
 * ¿Esa tarifa (o ese renglón) se cobra por DÍA COMPLETO?
 *
 * Existe como función y no como comparación suelta porque la pregunta la hacen cinco
 * pantallas y TODAS tienen que contestarla igual: el formulario del transportador, su
 * lista, el comprobante, el avance y las pruebas. Y por el `undefined`: mientras una
 * respuesta vieja —o cacheada— llegue sin el campo, se lee como POR LITRO, que es lo
 * que esas tarifas y esos renglones significaron desde que existen. Adivinar por las
 * cifras ("litros × precio no da el valor") es lo que hace imprimir un comprobante que
 * no cuadra: eso también le pasa a una fila corregida a mano en la base.
 */
export function esDiaFijo(modo: ModoTransporte | string | null | undefined): boolean {
  return modo === MODO_DIA_FIJO;
}

/**
 * Una ruta que hace el transportador, CON LA TARIFA que cobra en ella.
 *
 * El mismo señor puede hacer dos rutas el mismo día y cobrar distinto en cada
 * una (Alex Agudelo hace Nápoles y Mira Valle), así que la ruta no es una
 * etiqueta: entra en la plata. La tarifa que le aplica a un día de recepción es
 * la de SU ruta, y solo si esa ruta no tiene tarifa propia se usa la general del
 * transportador.
 *
 * El `nombre` lo manda el backend aquí mismo para que ninguna pantalla tenga que
 * ir a pedir el catálogo de /rutas aparte solo para poder escribir "Nápoles".
 * Puede venir null si la ruta se borró después de haberla asignado.
 */
export interface TransportadorRuta {
  ruta_id: string;
  nombre: string | null;
  valor_transporte: Monto;
  /**
   * CÓMO se cobra ESTA ruta. `valor_transporte` cambia de significado con él: por
   * litro son $/L (242,76) y en día fijo es lo que vale el día completo (150.000).
   *
   * Por eso los dos campos no se pueden leer ni mandar por separado. Alex puede tener
   * Nápoles por litro y "a fábrica" por día fijo AL MISMO TIEMPO, así que el modo va
   * en cada ruta y no solo en el transportador.
   *
   * Opcional para leer una respuesta vieja como POR LITRO (ver `esDiaFijo`), nunca
   * para mandarlo a medias: el payload manda siempre los dos juntos.
   */
  modo_transporte?: ModoTransporte;
  /**
   * La ruta se BORRÓ después de habérsela asignado, y la tarifa sigue guardada.
   *
   * Opcional porque el backend todavía no manda el campo: mientras llegue en
   * `undefined` la pantalla se ve igual que hoy. Cuando llegue, el renglón sale
   * con una marca discreta "(borrada)" —la tarifa se sigue mostrando, que es plata
   * guardada— porque si no, el dueño se pone a buscar en Rutas una ruta que ya no
   * existe. Ver `ruta_borrada` en LiquidacionDetalle: es el mismo campo.
   */
  ruta_borrada?: boolean;
}

export interface Transportador extends TenantFields {
  nombre: string;
  documento: string | null;
  telefono: string | null;
  /**
   * Tarifa GENERAL por litro: la que se usa cuando el día no tiene ruta, o
   * cuando la ruta que hizo no tiene tarifa propia en `rutas`. No es un
   * duplicado de las de abajo: es el único valor posible cuando no hay ruta de
   * dónde sacar la tarifa.
   */
  valor_transporte: Monto;
  /**
   * El modo de esa tarifa GENERAL. El de cada ruta va en su propia fila.
   *
   * Un fijo general se cobra POR DÍA Y POR RUTA igual que el de una ruta: si ese día
   * recogió en dos rutas sin tarifa propia, son DOS fijos; y si en una ruta recogió de
   * cinco proveedores, ese día sigue valiendo UNO.
   */
  modo_transporte?: ModoTransporte;
  /** Sus rutas con tarifa propia. Vacío = solo cobra la tarifa general. */
  rutas: TransportadorRuta[];
}

export interface Proveedor extends TenantFields {
  nombre: string;
  documento: string | null;
  vereda: string | null;
  municipio: string | null;
  telefono: string | null;
  precio_litro: Monto;
  ruta_id: string | null;
  observaciones: string | null;
}

/**
 * Estado de la liquidación que manda sobre un día de recepción. Bloquean las
 * que YA TIENEN PAGOS ('parcial' y 'pagada'); en borrador y en aprobada el día
 * se puede corregir y el backend recuadra la liquidación solo (y si estaba
 * aprobada, la devuelve a borrador).
 */
export type EstadoLiquidacionDia = 'borrador' | 'aprobada' | 'parcial' | 'pagada' | null;

/**
 * ¿Por este día ya salió plata, y por eso tiene CAMPOS trabados?
 *
 * Basta UN abono: si al proveedor se le pagó la mitad de la quincena y después
 * le cambian los litros, ese pago queda contra un total que ya no existe.
 *
 * OJO con lo que esto significa hoy: ya NO es "el día no se puede editar". El
 * candado del backend es por CAMPO, así que un día con la leche pagada y el
 * flete sin liquidar tiene campos trabados Y campos corregibles a la vez. Para
 * saber si un campo puntual se puede tocar está `campoTrabado`; esta función
 * sirve para lo otro: decidir si el día lleva el ícono de candado.
 */
export function diaTrabadoPorPago(estado: EstadoLiquidacionDia): boolean {
  return estado === 'pagada' || estado === 'parcial';
}

/**
 * ¿EL CANDADO DE ESTE DÍA ES OTRA COSA QUE PLATA ENTREGADA? Solo para una respuesta SIN
 * `candado_aviso`: cuando el backend manda el aviso, la razón es esa y no esta.
 *
 * `leche_pagada` / `flete_pagado` son el `_traba_el_dia` del backend: ya salió plata o
 * papel, O lo que el tercero quedó debiendo ya se le cobró en otra quincena. Por el día
 * de Beto —quincena 'aprobada' cuya deuda de $120.000 ya se cobró la siguiente— no salió
 * un peso, y "la leche ya se pagó" lo mandaba a buscar un pago que no existe. Una
 * 'aprobada' o un borrador nunca tienen pagos (`_estado_pago`), así que un candado sobre
 * una de ellas NO es plata. Lo contrario no vale: una 'pagada' del Pagar de antes puede
 * no tener un peso entregado, y eso solo lo sabe el aviso del servidor.
 *
 * Si la respuesta no trae el estado de cada liquidación se cae en `liquidacion_estado`.
 */
export function trabadoSinPlataEntregada(
  dia: Pick<
    Recepcion,
    | 'leche_pagada'
    | 'flete_pagado'
    | 'liquidacion_estado'
    | 'liquidacion_estado_leche'
    | 'liquidacion_estado_flete'
  >,
): boolean {
  const leche = dia.liquidacion_estado_leche ?? dia.liquidacion_estado;
  const flete = dia.liquidacion_estado_flete ?? dia.liquidacion_estado;
  return (
    (dia.leche_pagada && !diaTrabadoPorPago(leche)) ||
    (dia.flete_pagado && !diaTrabadoPorPago(flete))
  );
}

/**
 * Los campos de una recepción, con el mismo nombre que usa el backend.
 *
 * Son las llaves que llegan en `campos_bloqueados` / `campos_editables`. Se
 * escriben igual a propósito: la regla de a quién le mueve la plata cada campo
 * vive en UN solo lugar (`_CAMPOS_DE_LA_LECHE` y `_CAMPOS_DEL_FLETE` en
 * Back-Lactis/app/modules/recepcion/service.py) y la pantalla solo la obedece.
 * Si se repitiera aquí, mañana las dos versiones dirían cosas distintas y la
 * pantalla ofrecería lo que el servidor va a negar.
 */
export type CampoRecepcion =
  | 'fecha'
  | 'proveedor_id'
  | 'cantidad_litros'
  | 'precio_litro'
  | 'bonificaciones'
  | 'descuentos'
  | 'transportador_id'
  | 'ruta_id'
  | 'sucursal_id'
  | 'observaciones'
  | 'estado';

export interface Recepcion extends TenantFields {
  fecha: string;
  proveedor_id: string;
  proveedor_nombre: string | null;
  transportador_id: string | null;
  ruta_id: string | null;
  sucursal_id: string | null;
  cantidad_litros: Monto;
  precio_litro: Monto;
  bonificaciones: Monto;
  descuentos: Monto;
  valor_bruto: Monto;
  valor_transporte: Monto;
  valor_neto: Monto;
  observaciones: string | null;
  liquidacion_id: string | null;
  /** La liquidación del FLETE, que es otra y de otra persona. */
  liquidacion_transporte_id: string | null;
  /** Ver EstadoLiquidacionDia: null = todavía no está en ninguna liquidación. */
  liquidacion_estado: EstadoLiquidacionDia;

  // ---------------------------------------------------- el candado por campo
  // Un día vive en DOS liquidaciones de dos personas distintas: la leche al
  // proveedor y el flete al transportador. `liquidacion_estado` es el estado de
  // la MÁS TRABADA de las dos y no alcanza para decidir nada campo por campo:
  // con la leche pagada y el flete sin liquidar decía 'pagada', y la pantalla
  // trababa el formulario entero cuando el transportador sí se podía corregir.
  liquidacion_estado_leche: EstadoLiquidacionDia;
  liquidacion_estado_flete: EstadoLiquidacionDia;
  leche_pagada: boolean;
  flete_pagado: boolean;
  /** Los campos que el backend va a rebotar. La pantalla los apaga. */
  campos_bloqueados: CampoRecepcion[];
  /** Los que sí se pueden corregir. */
  campos_editables: CampoRecepcion[];
  /**
   * La explicación ya escrita en español, lista para mostrar ("la leche de este
   * día ya se le pagó a Patricia Laguna: … sí se puede corregir el
   * transportador, porque su flete todavía no se ha liquidado"). Viene del
   * backend para que el aviso y el guardia no se puedan desincronizar. Null
   * cuando no hay nada trabado.
   */
  candado_aviso: string | null;
  /**
   * LAS LIQUIDACIONES QUE ESTE GUARDADO DEVOLVIÓ A BORRADOR, dichas por el servidor. Solo
   * en la respuesta de crear o editar el día. Es el hecho, no una deducción: cubre la
   * que el día DEJA y también la que el día ENTRA —el transportador nuevo cuyo viaje de
   * esa fecha ya estaba en un comprobante aprobado—, que desde el día de antes no se ve.
   * Vacía = ninguna volvió. Ausente (una respuesta vieja) = no se sabe, y se deduce (ver
   * `avisoDelGuardado`).
   */
  liquidaciones_devueltas_a_borrador?: LiquidacionDevueltaABorrador[];
  /**
   * ¿La liquidación que manda en `liquidacion_estado` está en 'parcial' CON UN ABONO DE
   * VERDAD? La quincena corregida queda 'parcial' sin ningún pago, y ahí el chip no puede
   * decir "Con abono". Lo decide el servidor. Ausente en una respuesta vieja.
   */
  liquidacion_con_abono?: boolean;
}

/** Las acciones de una liquidación que la deuda borrada por la migración traba. */
export type AccionTrabadaPorLaDeudaBorrada = 'corregir' | 'pagar' | 'registrar_pago' | 'anular';

/** Las acciones de una liquidación que la deuda ya cobrada en otra puede trabar. */
export type AccionTrabadaPorLaDeuda =
  | 'anular'
  | 'corregir'
  | 'recalcular'
  | 'precio'
  | 'eliminar_pago'
  // Pagar y abonar solo rebotan por la deuda cobrada cuando los dos comprobantes ya no
  // cuadran entre sí (la quincena que la dejó o la que la cobró cambió después).
  | 'pagar'
  | 'registrar_pago';

/** Una liquidación que volvió a borrador al guardar un día. */
export interface LiquidacionDevueltaABorrador {
  id: string;
  /** 'proveedor' = la de la leche; 'transportador' = la del flete. */
  tipo: string;
}

export interface ResumenDia {
  fecha: string;
  total_litros: Monto;
  valor_bruto: Monto;
  valor_transporte: Monto;
  valor_neto: Monto;
  recepciones: number;
}

export interface ResumenPeriodo {
  desde: string;
  hasta: string;
  total_litros: Monto;
  valor_bruto: Monto;
  valor_transporte: Monto;
  valor_neto: Monto;
  precio_promedio: Monto;
  dias: ResumenDia[];
}

export interface LiquidacionDetalle {
  /** Señala el día al corregirle el precio; no se muestra en pantalla. */
  id: string;
  fecha: string;
  litros: Monto;
  precio_litro: Monto;
  valor: Monto;
  /**
   * SOLO en el comprobante del transportador: la ruta de ese renglón.
   *
   * Los renglones del transportador son por DÍA Y RUTA, no por día: el mismo
   * señor puede hacer Nápoles a $242,76 y Mira Valle a $300 el mismo martes, y
   * un solo renglón con las dos no cuadraría (litros × precio ≠ valor). Por eso
   * un día puede traer DOS renglones, y sin decir cuál ruta es cada uno la
   * pantalla parecería tener el día repetido.
   *
   * Opcionales las dos: el comprobante del proveedor no las trae, y un renglón
   * viejo (o de un día sin ruta) tampoco.
   */
  ruta_id?: string | null;
  ruta_nombre?: string | null;
  /**
   * La ruta de ese renglón ya está BORRADA del catálogo.
   *
   * Opcional porque el backend todavía no manda el campo (mientras venga en
   * `undefined` el renglón se ve igual que hoy). Cuando llegue, al nombre de la
   * ruta se le pega una marca "(borrada)": el comprobante es de una quincena
   * pasada y la ruta pudo haberse borrado después, así que el renglón tiene que
   * poder decirlo sin que la cifra cambie.
   */
  ruta_borrada?: boolean;
  /**
   * CÓMO SE COBRÓ ESTE RENGLÓN, y sin esto la pantalla no lo puede escribir bien:
   *
   *  · 'litro'    → "219,45 L × $242,76 = $53.273,68", y se verifica multiplicando;
   *  · 'dia_fijo' → NO hay tarifa por litro que escribir (`precio_litro` viaja en CERO,
   *    que es la verdad: ninguna tarifa por litro reproduce $150.000 el día), así que
   *    en esa columna va la palabra "Día completo" y los litros quedan al lado como
   *    información. Se verifica leyéndolo: el día vale $150.000.
   *
   * Se guarda EN EL RENGLÓN, así que un comprobante viejo sigue significando lo mismo
   * el día que a esa ruta le cambien el modo. Opcional para leer una respuesta vieja
   * como por litro; ver `esDiaFijo`.
   */
  modo_transporte?: ModoTransporte;
  /**
   * POR QUÉ UN RENGLÓN DE DÍA FIJO VALE $0,00, que son DOS cosas distintas y la
   * pantalla no las puede confundir:
   *
   *  · true  → ese día completo YA SE COBRÓ en otro comprobante (leche que se anotó
   *    después de liquidar ese día: el viaje costó $150.000 una vez y recoger un
   *    proveedor más no cuesta más). La columna Precio/L escribe "Ya cobrado";
   *  · false → simplemente vale eso. Si el valor es $0,00 es porque la tarifa fija de
   *    esa ruta es de $0,00 —el dueño decidió no cobrar ese viaje— y la columna escribe
   *    "Día completo", igual que cualquier otro día fijo.
   *
   * NO SE DEDUCE DE `valor === 0`: así se deducía y era falso la mitad de las veces.
   * Sobre un fijo de $0,00 que NUNCA se cobró, "Ya cobrado" le afirma al dueño que ya
   * se le pagó al conductor mientras el PDF —que sí usa este campo— dice lo contrario.
   *
   * Opcional para leer una respuesta vieja: sin el campo, ningún renglón dice "Ya
   * cobrado", que es exactamente lo que era cierto antes de que existiera.
   */
  dia_fijo_ya_cobrado?: boolean;
}

/** Un pago parcial (abono) hecho contra una liquidación aprobada. */
export interface PagoLiquidacion {
  id: string;
  fecha: string;
  valor: Monto;
  destinatario?: string | null;
  observaciones: string | null;
  /**
   * CUÁNTOS SOPORTES (fotos de la transferencia) TIENE ESTE PAGO. Solo el número.
   *
   * Los soportes con sus enlaces se piden aparte, cuando se abren: cada enlace hay
   * que FIRMARLO, y firmar los de todos los pagos de una quincena para pintar una
   * lista sería regalar accesos que casi nadie va a abrir. Con el número alcanza
   * para poner el clip al lado del pago que sí tiene la foto.
   *
   * OPCIONAL para leer una respuesta vieja: sin el campo no sale ningún clip con
   * número, que es exactamente lo que era cierto antes de que existiera. Se lee
   * siempre con `?? 0` y nunca se pinta "undefined".
   */
  adjuntos_count?: number;
}

/**
 * OTRA LIQUIDACIÓN, NOMBRADA DESDE ESTA: el id y su período, nada más.
 *
 * Viaja plana y no como una liquidación completa —eso se llamaría a sí mismo sin fin—
 * porque lo único que la pantalla necesita para decir "se le cobró en la del 16/06/2026
 * al 30/06/2026" es el período y el id para poder abrirla.
 *
 * `periodo_texto` viene YA ARMADO del backend a propósito: si cada pantalla lo
 * formateara, alguna mostraría "2026-06-16" y el dueño no lee fechas así.
 */
export interface LiquidacionReferencia {
  id: string;
  periodo_inicio: string;
  periodo_fin: string;
  /** "16/06/2026 al 30/06/2026", como lo escribe el comprobante en PDF. */
  periodo_texto: string;
}

/**
 * UNA DE LAS QUINCENAS DE DONDE VINO EL `saldo_anterior` que esta liquidación cobra.
 *
 * Es la otra punta del enlace: la liquidación que quedó en negativo apunta a la que se
 * lo cobró (`deuda_trasladada_a`) y la que se lo cobró tiene que poder decir DE DÓNDE
 * salió ese descuento. Sin esto la pantalla muestra un renglón que le quita plata al
 * proveedor sin explicar por qué, y eso es exactamente lo que hace que el dueño
 * desconfíe del sistema entero.
 *
 * Puede haber MÁS DE UNA: si dos quincenas seguidas quedaron en negativo y ninguna se
 * había cobrado, las dos se cobran juntas en la siguiente. LA SUMA DE ESTOS
 * `le_queda_debiendo` DA EXACTO el `saldo_anterior` del resumen: es el desglose de ese
 * renglón, y todo desglose de este proyecto suma la cifra grande al centavo.
 */
export interface DeudaCobrada extends LiquidacionReferencia {
  /** Lo que ESA quincena dejó debiendo, en positivo. */
  le_queda_debiendo: Monto;
}

export interface Liquidacion extends TenantFields {
  /**
   * EL ESTADO COMO SE LEE: igual a `estado` casi siempre, y "pagada · quedó debiendo"
   * cuando la quincena está en firme (aprobada, parcial o pagada) y el tercero quedó
   * debiendo —no hay nada que entregarle—. Nunca en borrador ni en anulada.
   *
   * La regla vive en el backend (`Liquidacion.estado_visible`) y la pantalla solo la
   * pinta, siempre por `estadoComoSeLee` (liquidaciones/estado-como-se-lee.ts). Y SOLO SE
   * PINTA: los botones y los candados siguen mirando `estado`.
   *
   * OPCIONAL a propósito: una respuesta vieja o cacheada no lo trae, y ahí se cae en
   * `estado`.
   */
  estado_visible?: string;
  tipo: 'proveedor' | 'transportador' | string;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  transportador_id: string | null;
  transportador_nombre: string | null;
  periodo_inicio: string;
  periodo_fin: string;
  total_litros: Monto;
  precio_promedio: Monto;
  /**
   * EL COMPROBANTE TRAE ALGÚN DÍA COBRADO POR DÍA COMPLETO, y por eso el
   * `precio_promedio` de arriba NO SE PUEDE AFIRMAR.
   *
   * Cuando llega en true el backend manda el promedio en CERO a propósito: con días
   * fijos mezclados esa división no reproduce la tarifa de ningún renglón ($150.000 del
   * día más $53.273,68 a $242,76 daría "$363,80/L", que no es la tarifa de nada), y
   * escribirla sería afirmar una tarifa por litro que no existe. La pantalla del
   * transportador NO imprime ese promedio —su comprobante en PDF tampoco lo imprime, y
   * las dos hojas tienen que decir lo mismo—, así que hoy no hay dónde mentir; el día
   * en que alguien agregue ese renglón, ESTA bandera es la que tiene que hacerlo decir
   * "—" y nunca "$ 0,00" el litro. Hay una prueba que lo mide.
   */
  tiene_dias_fijos?: boolean;
  valor_bruto: Monto;
  bonificaciones: Monto;
  descuentos: Monto;
  valor_transporte: Monto;
  anticipos: Monto;
  valor_total: Monto;
  /**
   * LO QUE EL TERCERO QUEDÓ DEBIENDO DE QUINCENAS PASADAS Y SE LE COBRA EN ESTA.
   *
   * Es un descuento del neto, igual que los anticipos: cuando los anticipos que se le
   * entregaron sumaron más que su quincena, el proveedor le quedó debiendo a la
   * quesera, y esa plata se cobra en la siguiente liquidación que se le genere. Antes
   * de esto la pantalla decía "le queda debiendo $X" y ahí moría: era un rótulo, nadie
   * la cobraba.
   *
   * La cuenta queda: neto_a_pagar = valor_total − anticipos − saldo_anterior.
   *
   * OPCIONAL en el tipo aunque el backend ya lo manda siempre: así una respuesta vieja
   * —o un comprobante cacheado— no deja la pantalla mostrando "$ NaN". Es el mismo
   * trato que `ruta_borrada`. El renglón solo sale cuando hay algo que cobrar.
   */
  saldo_anterior?: Monto;
  /**
   * EN LA LIQUIDACIÓN QUE DEJÓ LA DEUDA: el id de la que se la cobró.
   *
   * Null (o ausente) = todavía nadie se la cobró, así que la deuda está PENDIENTE y
   * viaja a la próxima quincena que se le genere. Con id = ya se cobró y no se le
   * vuelve a cobrar; es la marca que hace imposible cobrar dos veces la misma plata,
   * el mismo idioma que ya usan las recepciones (`liquidacion_id` marca el documento
   * que las consumió).
   *
   * Y ES UN CANDADO, no solo una seña: mientras esté puesta, el servidor REBOTA anular
   * y recalcular esta liquidación —cambiarle el total le cambiaría el descuento a un
   * comprobante ya emitido—. La pantalla no puede ofrecer esos botones acá: ver
   * `motivoNoAnular` en liquidacion-detail.dialog.ts.
   */
  deuda_trasladada_a_id?: string | null;
  /**
   * ESA MISMA LIQUIDACIÓN, con su período, para poder nombrarla sin ir a buscarla.
   *
   * Un id no le dice nada al dueño: lo que él necesita leer es "ya se le cobró en la
   * del 16/06/2026 al 30/06/2026", y eso es también lo que tiene que saber si algún día
   * quiere anular esta (primero hay que anular esa). Va al lado del id como
   * `proveedor_nombre` va al lado de `proveedor_id` en todo el proyecto.
   */
  deuda_trasladada_a?: LiquidacionReferencia | null;
  /**
   * DE DÓNDE SALIÓ EL `saldo_anterior`: las quincenas que dejaron esa deuda.
   *
   * Sus `le_queda_debiendo` suman EXACTO el `saldo_anterior`; es lo que le permite a la
   * pantalla explicar el descuento renglón por renglón. Vacía cuando no se cobró nada,
   * que es el caso de casi todos los comprobantes.
   */
  deudas_cobradas?: DeudaCobrada[];
  /** Lo que hay que entregarle al tercero: valor_total − anticipos − saldo_anterior. */
  neto_a_pagar: Monto;
  /** Lo que ya se le entregó, sumando los pagos parciales. */
  pagado: Monto;
  /** Lo que TODAVÍA se le debe. Siempre: neto_a_pagar = pagado + saldo. */
  saldo: Monto;
  /**
   * La vuelta del saldo cuando queda POR DEBAJO de cero: cuánto le quedó debiendo
   * EL TERCERO al negocio, en POSITIVO (cero cuando no debe nada). Pasa cuando los
   * anticipos que ya se le entregaron suman más que lo que produjo la quincena.
   *
   * Viene calculada del backend a propósito: así la pantalla dice "Henri le queda
   * debiendo $4.955,77" sin voltearle el signo a mano, y el comprobante en PDF —que
   * cambia el rótulo por "LE QUEDA DEBIENDO"— dice exactamente lo mismo.
   *
   * Y ESTA CIFRA YA NO ES SOLO UN RÓTULO: se cobra. Cuando se le genere la próxima
   * quincena, esta plata baja como `saldo_anterior` de la nueva y esta liquidación
   * queda marcada con `deuda_trasladada_a_id` apuntando a la que se la cobró. Mientras
   * esa marca esté vacía la deuda está pendiente, y la pantalla lo tiene que decir con
   * esas palabras: una promesa sin fecha es lo que había antes.
   */
  le_queda_debiendo: Monto;
  /**
   * LA DEUDA QUE BORRÓ LA MIGRACIÓN DE LOS ABONOS, en positivo; "0.00" en todas las demás.
   *
   * La migración de agosto de 2026 les escribió a las 'pagada' de antes pagado = valor
   * total − anticipos y saldo = 0, sin renglón de pago. Con $180.000 de leche contra
   * $300.000 de adelanto eso dejó pagado en −$120.000: los $120.000 que el tercero debía
   * desaparecieron. La cifra es Σ(pagos) − pagado —lo que `pagado` tiene que no salió por
   * ningún pago— y NO el signo de `pagado`: corregida con $50.000 más y pagada, la fila
   * queda con pagado −$70.000 y un pago de $50.000, y lo borrado sigue siendo $120.000.
   *
   * Mientras sea mayor que cero (y la fila no esté anulada) el servidor rebota Corregir,
   * Pagar, los abonos, Anular y mover sus anticipos (`_exigir_sin_deuda_borrada`), y la
   * pantalla lee ESTE campo para no ofrecerlos: la pregunta es la del backend
   * (`Liquidacion.deuda_borrada_por_la_migracion`), no una cuenta hecha acá. En el resumen
   * va como renglón propio, y lo que de verdad falta entregar es saldo − esta cifra.
   *
   * Opcional: una respuesta vieja no lo trae, y ausente se lee como cero.
   */
  deuda_borrada_por_la_migracion?: Monto;
  /**
   * LA POSICIÓN DE HOY DE LA FILA CON DEUDA BORRADA, escrita por el servidor: cuánto debe
   * todavía el tercero, o cuánto falta de verdad por entregarle. Es la misma frase que
   * sale en el 422 de Pagar o Corregir esa fila y en la nota del PDF, así que la pantalla
   * la pinta tal cual en el aviso rojo, sin hacer la cuenta por su lado.
   * Null en todas las demás. Ausente en una respuesta vieja: ahí se usa la redacción local.
   */
  aviso_deuda_borrada?: string | null;
  /**
   * LOS PORQUÉS DE LA DEUDA BORRADA, uno por acción y escritos por el servidor: el mismo
   * texto del 422 que esa acción da sobre esta fila (`_aviso_deuda_borrada` con su verbo).
   * Solo en las filas con deuda borrada. Ausente en una respuesta vieja: ahí se usa la
   * redacción local.
   */
  avisos_deuda_borrada?: Partial<Record<AccionTrabadaPorLaDeudaBorrada, string>> | null;
  /**
   * POR QUÉ PAGAR REBOTA CUANDO LA DEUDA DE LA QUINCENA PASADA SE LLEVÓ EL NETO: el texto
   * del 422 de Pagar (`_no_sale_un_peso_por_la_deuda`). Con él la pantalla esconde
   * "Marcar pagada" y explica el porqué sin copiar las condiciones del servidor. Null
   * cuando Pagar no rebota por eso. Ausente en una respuesta vieja: se deduce como antes.
   */
  aviso_sin_un_peso_por_la_deuda?: string | null;
  /**
   * LOS PORQUÉS DE LA DEUDA YA COBRADA, uno por acción y escritos por el servidor: el
   * mismo texto del 422 que esa acción da sobre esta fila, con la salida que DE VERDAD
   * existe para quien está mirando (si la otra quincena no se puede anular, o si este
   * usuario no tiene el permiso, el texto no lo manda ahí). Solo trae las acciones que
   * esa deuda traba. Vacío o ausente cuando la deuda no se ha cobrado en otra.
   */
  avisos_deuda_cobrada?: Partial<Record<AccionTrabadaPorLaDeuda, string>> | null;
  /**
   * ¿YA SALIÓ PLATA POR PAGOS CONTRA ESTA QUINCENA? La pregunta del servidor, para que la
   * palabra "abono" no salga del estado guardado: la corregida que quedó 'parcial' sin un
   * solo pago no tiene ningún abono. Ausente en una respuesta vieja: se deduce de `pagos`.
   */
  con_abonos?: boolean;
  /**
   * POR QUÉ ESTA 'pagada' QUEDÓ CERRADA SIN QUE SE REGISTRARA UN PAGO, escrito por el
   * servidor (la misma frase que dicen sus días y sus anticipos). Null en las demás, y
   * en la pagada que de verdad se pagó.
   */
  cerrada_sin_pago?: string | null;
  /**
   * QUÉ NÚMERO DE HOJA ES ESTA. Arranca en 1 y sube CADA VEZ que se corrige la quincena
   * después de pagada.
   *
   * Existe porque el productor YA TIENE UN PAPEL EN LA MANO con la cifra vieja: cuando
   * esto vale 2, hay dos hojas de la misma quincena dando vueltas y la pantalla tiene
   * que decirlo en voz alta —y rotular el PDF como "comprobante corregido (v2)"— para
   * que el dueño sepa cuál de las dos manda y recoja la anterior.
   *
   * ES TAMBIÉN LA LLAVE QUE DECIDE SI SE PIDE EL MOTIVO. Las correcciones NO viajan
   * dentro de la liquidación (la relación es diferida en el backend: meterlas en el
   * esquema dispararía una consulta POR FILA al listar una página, para un dato que en
   * casi todas está vacío), así que se piden aparte por
   * `GET /liquidaciones/{id}/correcciones` y SOLO cuando esto es mayor que 1.
   *
   * OPCIONAL para leer una respuesta vieja —o un comprobante cacheado— sin que la
   * pantalla muestre "vundefined": se lee siempre con `?? 1`, que es exactamente lo que
   * era cierto antes de que este campo existiera.
   */
  version?: number;
  /**
   * CUÁNDO SE IMPRIMIÓ ESTE COMPROBANTE POR PRIMERA VEZ, o null si nunca se imprimió.
   *
   * Es el dato que separa "me equivoqué y todavía nadie vio el papel" de "el productor
   * ya se llevó la hoja". No traba nada —corregir no lo consulta— pero es lo que
   * permite decir, el día que haga falta, desde cuándo hay una cifra vieja circulando.
   *
   * Opcional por la misma razón que `version`.
   */
  fecha_primera_impresion?: string | null;
  observaciones: string | null;
  detalles: LiquidacionDetalle[];
  pagos: PagoLiquidacion[];
}

export interface Anticipo extends TenantFields {
  tipo: 'proveedor' | 'transportador' | 'empleado' | string;
  proveedor_id: string | null;
  transportador_id: string | null;
  empleado_id: string | null;
  proveedor_nombre: string | null;
  tercero_nombre: string | null;
  fecha: string;
  valor: Monto;
  observaciones: string | null;
  liquidacion_id: string | null;
  pago_empleado_id: string | null;
  /**
   * Ya está descontado en una liquidación o en una nómina. Es una SEÑA, no un
   * candado: desde que el anticipo se puede corregir mientras a esa liquidación
   * no se le haya pagado nada, "aplicado" y "trabado" dejaron de ser lo mismo.
   * Para saber si se puede tocar hay que mirar `bloqueado`.
   */
  aplicado: boolean;
  /** 'borrador' | 'aprobada' | 'parcial' | 'pagada' de la liquidación que lo tiene. */
  liquidacion_estado: string | null;
  /**
   * El candado de verdad: las cifras de su quincena quedaron en firme (salió plata o
   * papel, o su deuda ya se cobró en otra), o quedó en una nómina.
   */
  bloqueado: boolean;
  /**
   * POR QUÉ ESTÁ TRABADO, escrito por el backend: el mismo texto que daría el 422 al
   * editarlo o eliminarlo. Null cuando no está trabado. Opcional para leer una respuesta
   * vieja: ahí `motivoDelCandado` dice lo que se puede saber con los demás campos.
   */
  candado_aviso?: string | null;
}

// -------------------------------------------------------------- producción
export interface TipoQueso extends TenantFields {
  nombre: string;
  descripcion: string | null;
  precio_referencia: Monto;
}

export interface Produccion extends TenantFields {
  fecha: string;
  tipo_queso_id: string;
  tipo_queso_nombre: string | null;
  sucursal_id: string | null;
  cantidad: Monto;
  peso_kg: Monto;
  litros_usados: Monto;
  rendimiento: Monto;
  merma: Monto;
  observaciones: string | null;
}

// -------------------------------------------------------------- inventario
export interface Producto extends TenantFields {
  nombre: string;
  categoria: 'leche' | 'insumo' | 'empaque' | 'producto_terminado' | string;
  unidad: string;
  stock_minimo: Monto;
  costo_unitario: Monto;
  tipo_queso_id: string | null;
}

export interface ProductoStock extends Producto {
  stock_actual: Monto;
  bajo_minimo: boolean;
}

export interface MovimientoInventario extends TenantFields {
  producto_id: string;
  producto_nombre: string | null;
  sucursal_id: string | null;
  fecha: string;
  tipo: 'entrada' | 'salida' | 'ajuste' | string;
  cantidad: Monto;
  costo_unitario: Monto;
  referencia: string | null;
  observaciones: string | null;
}

export interface KardexEntry {
  fecha: string;
  tipo: string;
  cantidad: Monto;
  costo_unitario: Monto;
  referencia: string | null;
  saldo: Monto;
}

export interface Kardex {
  producto_id: string;
  producto_nombre: string;
  unidad: string;
  stock_actual: Monto;
  movimientos: KardexEntry[];
}

// ------------------------------------------------------------------ ventas
export interface Cliente extends TenantFields {
  nombre: string;
  documento: string | null;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  ciudad: string | null;
  observaciones: string | null;
}

export interface VentaDetalle {
  producto_id: string;
  descripcion: string | null;
  cantidad: Monto;
  precio_unitario: Monto;
  total: Monto;
}

export interface Venta extends TenantFields {
  numero: number;
  tipo: 'factura' | 'remision' | string;
  cliente_id: string;
  cliente_nombre: string | null;
  fecha: string;
  subtotal: Monto;
  descuento: Monto;
  total: Monto;
  pagado: Monto;
  saldo: Monto;
  observaciones: string | null;
  /**
   * Lo que cuesta LLEVAR el despacho (el flete a Bogotá o a donde sea).
   *
   * NO está dentro de `total`: el cliente no lo paga, lo paga la quesera. Es lo que
   * hace que el kilo puesto en destino valga más que el kilo en la planta, y sale
   * restado en la utilidad por lote de producción.
   *
   * Estos tres son el RESUMEN de `tramos_flete`: la ruta leída de corrido, la
   * suma de lo que cobra cada tramo por kilo y la suma de los totales. El dato
   * original son los tramos.
   */
  gasto_concepto: string | null;
  gasto_por_kilo: Monto;
  gasto_monto: Monto;
  tramos_flete: VentaTramoFlete[];
  detalles: VentaDetalle[];
}

/**
 * Un tramo del recorrido del despacho: "de la quesera a San Vicente 400" y "de
 * San Vicente a Bogotá 600". El conductor es texto libre; el backend lo canoniza
 * para que la misma persona escrita de dos formas no quede partida en dos.
 */
export interface VentaTramoFlete {
  id: string;
  orden: number;
  origen: string | null;
  destino: string | null;
  conductor: string | null;
  valor_por_kilo: Monto;
  valor_total: Monto;
}

export interface Pago extends TenantFields {
  venta_id: string;
  fecha: string;
  valor: Monto;
  metodo: string;
  referencia: string | null;
  observaciones: string | null;
}

export interface CarteraCliente {
  cliente_id: string;
  cliente_nombre: string;
  ventas_pendientes: number;
  total_facturado: Monto;
  total_pagado: Monto;
  saldo: Monto;
}

// ------------------------------------------------------------------ gastos
export interface CategoriaGasto extends TenantFields {
  nombre: string;
  descripcion: string | null;
}

export interface Gasto extends TenantFields {
  fecha: string;
  categoria_id: string;
  categoria_nombre: string | null;
  concepto: string;
  proveedor: string | null;
  /** Opcional: gastos por unidad (ej. flete por kilo). */
  cantidad: Monto | null;
  precio_unitario: Monto | null;
  valor: Monto;
  numero_factura: string | null;
  observaciones: string | null;
  /**
   * LA FACTURA VIEJA, la que quedó en la carpeta pública `uploads/` del servidor.
   * Ya no se escribe —las nuevas van al bucket privado, ver `adjuntos_count`—
   * pero se sigue mostrando cuando trae algo: son facturas que el dueño ya subió.
   */
  adjunto_url: string | null;
  /** Cuántas facturas tiene colgadas en el almacenamiento privado. */
  adjuntos_count: number;
  sucursal_id: string | null;
}

// -------------------------------------------------------------------- caja
export interface MovimientoCaja extends TenantFields {
  caja_id: string;
  tipo: 'ingreso' | 'egreso' | string;
  concepto: string;
  valor: Monto;
  referencia: string | null;
}

export interface CajaDiaria extends TenantFields {
  fecha: string;
  sucursal_id: string | null;
  saldo_inicial: Monto;
  total_ingresos: Monto;
  total_egresos: Monto;
  saldo_final: Monto;
  efectivo_contado: Monto | null;
  diferencia: Monto | null;
  observaciones: string | null;
  movimientos: MovimientoCaja[];
}

// ------------------------------------------------------------------ bancos
export interface CuentaBancaria extends TenantFields {
  banco: string;
  numero_cuenta: string;
  tipo: string;
  titular: string | null;
  saldo_inicial: Monto;
}

export interface CuentaSaldo extends CuentaBancaria {
  saldo_actual: Monto;
}

export interface MovimientoBancario extends TenantFields {
  cuenta_id: string;
  fecha: string;
  tipo: 'ingreso' | 'egreso' | string;
  valor: Monto;
  concepto: string;
  referencia: string | null;
  conciliado: boolean;
  fecha_conciliacion: string | null;
}

// ------------------------------------------------------------- contabilidad
export interface AsientoLibroDiario {
  fecha: string;
  origen: string;
  concepto: string;
  ingreso: Monto;
  egreso: Monto;
  referencia: string | null;
}

export interface LibroDiario {
  desde: string;
  hasta: string;
  total_ingresos: Monto;
  total_egresos: Monto;
  asientos: AsientoLibroDiario[];
}

export interface LineaCategoria {
  categoria: string;
  total: Monto;
}

/**
 * Estado de resultados del período.
 *
 * LA CORRECCIÓN IMPORTANTE: antes se restaba toda la leche que entró en el mes
 * contra todo el queso que se vendió en el mes. Pero la leche del 1 de julio se
 * convierte en queso que puede venderse 60 días después: no son el mismo queso, y
 * la utilidad salía negativa sin que el negocio estuviera perdiendo.
 *
 * Ahora se resta el COSTO DE LO QUE SE VENDIÓ, y la leche comprada queda en un
 * bloque informativo junto con lo que sigue sin venderse.
 */
/**
 * Una producción de la que salió parte del queso vendido en el período.
 *
 * La suma de sus costos ES `costo_queso_vendido`: es la cuenta que el usuario
 * puede seguir para comprobar que la leche sí se está restando.
 */
export interface OrigenDelCosto {
  fecha: string;
  tipo_queso: string;
  origen: 'produccion' | 'existencia';
  /** Kilos de ese lote que se vendieron en el período. */
  kilos: Monto;
  costo: Monto;
}

export interface EstadoResultados {
  desde: string;
  hasta: string;
  /** Total facturado. Los tres renglones de abajo lo suman exacto. */
  ingresos_ventas: Monto;
  queso_vendido: Monto;
  otras_ventas: Monto;
  descuentos: Monto;
  /** Lo que entra en la utilidad, de la cadena de lotes de producción. */
  costo_queso_vendido: Monto;
  transporte_despachos: Monto;
  queso_danado: Monto;
  /** Queso vendido que no salió de ningún lote: no se pudo costear. */
  queso_vendido_sin_costo: Monto;
  /** De qué producciones salió el queso vendido. Suman costo_queso_vendido. */
  origen_del_costo: OrigenDelCosto[];
  /** Informativo: NO entra en la utilidad, porque no es pérdida. */
  costo_leche: Monto;
  costo_transporte: Monto;
  leche_sin_usar: Monto;
  queso_en_bodega: Monto;
  gastos_por_categoria: LineaCategoria[];
  total_gastos: Monto;
  utilidad_bruta: Monto;
  utilidad_neta: Monto;
  margen_neto: Monto;
}

export interface Balance {
  fecha_corte: string;
  saldo_cajas: Monto;
  saldo_bancos: Monto;
  cartera_por_cobrar: Monto;
  /** Cuánta plata hay que SACAR por liquidaciones: solo los saldos positivos. */
  liquidaciones_por_pagar: Monto;
  /**
   * LO QUE LOS TERCEROS LE QUEDARON DEBIENDO A LA QUESERA, en positivo y aparte.
   *
   * Es la otra mitad de la pregunta, y va separada porque revuelta con la de arriba
   * RESTABA: $130.000 por pagarle a uno y $120.000 que otro quedó debiendo mostraban
   * "$10.000 por pagar" cuando de la caja tienen que salir $130.000. Y no es plata que el
   * dueño tenga que sacar: se cobra descontándola de la próxima quincena de cada tercero.
   *
   * Opcional porque una respuesta vieja del servidor no la trae, y así la pantalla no
   * muestra "$ NaN" mientras el despliegue se pone al día. Cero en la enorme mayoría de
   * las queseras.
   */
  terceros_le_quedan_debiendo?: Monto;
  /**
   * CUÁNTAS QUINCENAS CON DEUDA BORRADA POR LA MIGRACIÓN quedaron POR FUERA de
   * `liquidaciones_por_pagar` (el servidor no deja pagarlas hasta repararlas). Con más de
   * cero la pantalla lo dice al lado de la cifra, para que no se lea como "no se le debe
   * nada a nadie". Ausente en una respuesta vieja: se lee como cero.
   */
  quincenas_por_reparar?: number;
  total_disponible: Monto;
}

// ---------------------------------------------------------------- reportes
export interface SerieDia {
  fecha: string;
  valor: Monto;
}

export interface SerieCategoria {
  etiqueta: string;
  valor: Monto;
}

export interface Dashboard {
  fecha: string;
  litros_hoy: Monto;
  litros_quincena: Monto;
  valor_leche_quincena: Monto;
  produccion_kg_mes: Monto;
  ventas_mes: Monto;
  gastos_mes: Monto;
  litros_quincena_anterior: Monto;
  produccion_kg_mes_anterior: Monto;
  ventas_mes_anterior: Monto;
  gastos_mes_anterior: Monto;
  cartera_pendiente: Monto;
  /**
   * CUÁNTA PLATA TIENE QUE SACAR EL DUEÑO por liquidaciones: los saldos POSITIVOS de las
   * que están en borrador, aprobadas o con abonos, de cualquier fecha. Los negativos no la
   * bajan: van aparte, en `terceros_le_quedan_debiendo` (antes se restaban y decía
   * $10.000 con $130.000 por sacar).
   *
   * NO es la cifra de la tarjeta "Aprobadas por pagar" de la lista de liquidaciones: esa
   * suma solo las aprobadas, y con los filtros de tipo y fechas de la lista.
   */
  liquidaciones_por_pagar: Monto;
  /**
   * LO QUE LOS TERCEROS LE QUEDARON DEBIENDO A ÉL, en positivo y en su propia tarjeta.
   *
   * No es plata por pagar: se cobra descontándola de la próxima quincena de cada tercero.
   * Opcional porque una respuesta vieja del servidor no la trae; ausente se lee como cero
   * y la tarjeta no sale, en vez de mostrar "$ NaN".
   */
  terceros_le_quedan_debiendo?: Monto;
  /** Igual que en `Balance.quincenas_por_reparar`: las que no entran en "por pagar". */
  quincenas_por_reparar?: number;
  alertas_no_leidas: number;
  litros_por_dia: SerieDia[];
  ventas_por_dia: SerieDia[];
  gastos_por_categoria: SerieCategoria[];
  produccion_por_tipo: SerieCategoria[];
  top_proveedores: SerieCategoria[];
}

// ------------------------------------------------------------ notificaciones
export interface Notificacion extends TenantFields {
  usuario_id: string | null;
  tipo: string;
  titulo: string;
  mensaje: string;
  referencia: string | null;
  leida: boolean;
}

// --------------------------------------------------------------- auditoría
export interface Auditoria {
  id: string;
  created_at: string;
  empresa_id: string | null;
  usuario_id: string | null;
  ip: string | null;
  modulo: string;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  /**
   * Quién lo hizo, legible: el nombre del usuario o, si lo anotó un conductor desde Telegram,
   * «Pedro Pérez (Telegram)». Null si no se sabe (un servidor de antes no lo manda).
   */
  usuario_nombre?: string | null;
}

export interface LoginAudit {
  id: string;
  created_at: string;
  usuario_id: string | null;
  username_intentado: string | null;
  exito: boolean;
  motivo: string | null;
  ip: string | null;
  user_agent: string | null;
}

// -------------------------------------------------------------- transporte
export interface Vehiculo extends TenantFields {
  placa: string;
  /** Alias con el que la finca conoce al vehículo ("la turbo"). */
  nombre: string | null;
  marca: string | null;
  linea: string | null;
  anio: number | null;
  capacidad_kg: Monto | null;
  /** Tarifa base por kilo transportado; cada servicio puede ajustarla. */
  tarifa_kilo: Monto;
  odometro_actual: Monto;
  observaciones: string | null;
  /**
   * Desde esta fecha de salida el pago del conductor de cada viaje NO sale de la caja el día de
   * salida: se le queda debiendo a su nombre («Lo que debe la turbo») hasta que se le pague, p. ej.
   * todo el mes de una vez. Null: sale de la caja el día de salida. Opcional: un servidor viejo no
   * lo manda.
   */
  pago_conductor_se_debe_desde?: string | null;
  /**
   * La cuota mensual de la turbo: vencimiento de la primera cuota que vigila Lactis (su DÍA es el de
   * cada mes; el 31 cae el último día de los meses cortos) y cuánto se paga. Null: no hay cuota.
   * Opcionales: un servidor viejo no los manda.
   */
  cuota_desde?: string | null;
  cuota_valor?: Monto | null;
}

export interface AbonoFlete {
  id: string;
  fecha: string;
  valor: Monto;
  metodo: string;
  referencia: string | null;
  observaciones: string | null;
}

/** En qué se mide un producto del flete: kilos, cajas, bultos, unidades o un valor fijo acordado. */
export type UnidadLinea = 'kg' | 'caja' | 'bulto' | 'unidad' | 'fijo';

/** Un producto dentro de un flete (p. ej. «200 cajas de tomate a $5.000»). */
export interface LineaServicio {
  id: string;
  orden: number;
  descripcion: string;
  unidad: UnidadLinea | string;
  cantidad: Monto;
  precio_unitario: Monto;
  /** cantidad × precio, ya redondeado a centavos por el servidor. */
  valor: Monto;
}

/** Un flete dentro de un viaje: carga de terceros o queso propio (interno). */
export interface ViajeServicio extends TenantFields {
  viaje_id: string;
  sentido: 'ida' | 'regreso' | string;
  tipo_cobro: 'por_kilo' | 'precio_fijo' | string;
  /** Queso propio: se valora a tarifa para medir rentabilidad, sin cartera. */
  es_interno: boolean;
  cliente_id: string | null;
  cliente_nombre: string | null;
  descripcion: string;
  kilos: Monto | null;
  tarifa_kilo: Monto | null;
  valor_total: Monto;
  abonado: Monto;
  saldo: Monto;
  observaciones: string | null;
  abonos: AbonoFlete[];
  /** Los productos del flete. Vacía en los fletes de antes (un solo renglón por kilo o precio fijo). */
  lineas?: LineaServicio[];
}

/**
 * Quién puso la plata de un egreso del vehículo: la caja de la turbo (lo de siempre), el chofer
 * de su bolsillo (la turbo le queda debiendo), la quesera directamente (la turbo le queda
 * debiendo a la quesera) o nadie todavía: 'proveedor' = quedó fiado en la bomba, el taller…, y la
 * turbo le queda debiendo a ese proveedor (por su nombre) hasta que le pague.
 */
export type Pagador = 'caja' | 'conductor' | 'quesera' | 'proveedor';
/**
 * Todo lo que puede llegar como `pagado_por` de un gasto: lo de `Pagador` y 'viaticos' = se pagó con
 * la plata de viáticos que la caja le entregó al conductor de un viaje. Solo se lee: un gasto así se
 * anota y se corrige en «Viáticos del viaje» (/transporte/viajes/:id/viaticos), nunca escogiendo
 * el pagador en un formulario de gasto.
 */
export type PagadorLeido = Pagador | 'viaticos';

export interface VehiculoGasto extends TenantFields {
  vehiculo_id: string;
  /** Null = gasto general del vehículo (no atado a un viaje). */
  viaje_id: string | null;
  fecha: string;
  categoria: string;
  concepto: string | null;
  valor: Monto;
  odometro: Monto | null;
  adjunto_url: string | null;
  /**
   * Quién puso la plata. El servidor lo manda siempre ('caja' por defecto). 'viaticos' = pagado con
   * los viáticos del conductor (solo en gastos de un viaje).
   */
  pagado_por: PagadorLeido | string;
  /** Solo si pagó el chofer o quedó fiado ('proveedor'): a quién se le debe. */
  pagado_por_nombre: string | null;
  /**
   * De dónde salió: 'lactis' (anotado a mano) o 'telegram' (lo anotó el bot con lo que mandó el
   * conductor). Opcional porque un servidor de antes no lo manda: léase con `?? 'lactis'`.
   */
  origen?: 'lactis' | 'telegram' | string;
  /** Solo de Telegram: el mensaje del bot que lo creó. */
  telegram_mensaje_id?: string | null;
  /** Solo de Telegram: el conductor que lo mandó. */
  reportado_por?: string | null;
  /** Solo de Telegram: lo que mandó, tal cual («(nota de voz) …»). */
  mensaje_original?: string | null;
  /** Solo de Telegram: lo que leyó la IA (comida, combustible, peaje…). */
  categoria_leida?: string | null;
}

/** Viaje del listado, con los agregados que calcula el backend (evita N+1). */
export interface Viaje extends TenantFields {
  numero: number;
  vehiculo_id: string;
  vehiculo_placa: string | null;
  vehiculo_nombre: string | null;
  fecha_salida: string;
  fecha_regreso: string | null;
  origen: string;
  destino: string;
  conductor_nombre: string | null;
  pago_conductor: Monto;
  odometro_salida: Monto | null;
  odometro_regreso: Monto | null;
  observaciones: string | null;
  total_ingresos: Monto;
  ingresos_terceros: Monto;
  ingresos_internos: Monto;
  /** Gastos del viaje INCLUYENDO el pago del conductor. */
  total_gastos_viaje: Monto;
  utilidad: Monto;
  saldo_cartera: Monto;
  /**
   * La plata del viaje, en efectivo. Los SEIS pedazos:
   *   total_gastos_viaje = pago_conductor + gastos_pagados_caja + puesto_por_conductor +
   *                        puesto_por_quesera + puesto_por_proveedor + viaticos_gastados
   *   caja_del_viaje = total_cobrado - pago_conductor_de_caja - gastos_pagados_caja
   *                    - viaticos_entregados + viaticos_devueltos
   * Opcionales: un servidor viejo no los manda (y uno de antes de lo fiado no manda
   * `puesto_por_proveedor`, ni uno de antes de los viáticos los `viaticos_*`: valen 0).
   */
  total_cobrado?: Monto;
  /**
   * El pago del conductor se le queda debiendo (su vehículo lo dice desde una fecha): no sale de la
   * caja al salir el viaje, y `pago_conductor_de_caja` es 0. Un servidor viejo no los manda: el pago
   * salía entero de la caja.
   */
  pago_conductor_se_debe?: boolean;
  pago_conductor_de_caja?: Monto;
  gastos_pagados_caja?: Monto;
  puesto_por_conductor?: Monto;
  puesto_por_quesera?: Monto;
  /** Gastos del viaje que quedaron fiados (pagador 'proveedor'): no salieron de la caja. */
  puesto_por_proveedor?: Monto;
  caja_del_viaje?: Monto;
  // Los viáticos del viaje (ver «Viáticos del viaje»):
  //   viaticos_saldo = viaticos_entregados - viaticos_gastados - viaticos_devueltos
  //                  = viaticos_por_devolver - viaticos_puesto_de_mas
  /** Lo que la caja le entregó al conductor (también lo que se le pagó por lo que puso de más). */
  viaticos_entregados?: Monto;
  /** Gastos del viaje pagados con esa plata (pagado_por 'viaticos'). */
  viaticos_gastados?: Monto;
  /** Lo que el conductor devolvió a la caja. */
  viaticos_devueltos?: Monto;
  /** La parte de `viaticos_entregados` que venía de lo que sobró de otro viaje (no salió de la caja). */
  viaticos_recibidos?: Monto;
  /** La parte de `viaticos_devueltos` que pasó a otro viaje (no volvió a la caja). */
  viaticos_pasados?: Monto;
  /** entregados - gastados - devueltos (con signo). */
  viaticos_saldo?: Monto;
  /** Lo que el conductor tiene sin gastar, según lo anotado (si el saldo es > 0; si no, 0). */
  viaticos_por_devolver?: Monto;
  /** Lo que el conductor puso de su bolsillo: la turbo se lo debe (si el saldo es < 0; si no, 0). */
  viaticos_puesto_de_mas?: Monto;
}

/** Detalle del viaje (= reporte de rentabilidad): servicios y gastos. */
export interface ViajeDetalle extends Viaje {
  servicios: ViajeServicio[];
  gastos: VehiculoGasto[];
}

export interface VehiculoMantenimiento extends TenantFields {
  vehiculo_id: string;
  fecha: string;
  tipo: 'preventivo' | 'correctivo' | string;
  descripcion: string;
  taller: string | null;
  odometro: Monto | null;
  valor: Monto;
  proximo_odometro: Monto | null;
  proxima_fecha: string | null;
  adjunto_url: string | null;
  pagado_por: Pagador | string;
  pagado_por_nombre: string | null;
  /**
   * Solo en el listado: su «próximo» ya lo reemplazó otro más reciente del mismo vehículo y
   * tipo (las alertas ya no lo vigilan). Un servidor viejo no lo manda.
   */
  reemplazado?: boolean;
}

export interface VehiculoDocumento extends TenantFields {
  vehiculo_id: string;
  tipo: 'soat' | 'tecnomecanica' | 'seguro' | 'impuesto' | 'otro' | string;
  descripcion: string | null;
  numero: string | null;
  fecha_expedicion: string | null;
  fecha_vencimiento: string;
  valor: Monto;
  adjunto_url: string | null;
  pagado_por: Pagador | string;
  pagado_por_nombre: string | null;
}

/** Fila de GET /transporte/cartera (saldos de fletes por cliente). */
export interface CarteraFleteCliente {
  /** Null = cliente ocasional (texto libre), agrupado por nombre. */
  cliente_id: string | null;
  cliente_nombre: string;
  servicios_pendientes: number;
  total_facturado: Monto;
  total_abonado: Monto;
  saldo: Monto;
}

export interface CarteraFleteServicio {
  id: string;
  viaje_id: string;
  viaje_numero: number;
  viaje_fecha: string;
  sentido: string;
  tipo_cobro: string;
  descripcion: string;
  kilos: Monto | null;
  tarifa_kilo: Monto | null;
  valor_total: Monto;
  abonado: Monto;
  saldo: Monto;
  estado: string;
  abonos: AbonoFlete[];
  /** Los productos del flete (vacía en los fletes de antes). */
  lineas?: LineaServicio[];
}

export interface CarteraFleteDetalle {
  cliente_id: string | null;
  cliente_nombre: string;
  servicios: CarteraFleteServicio[];
  total_facturado: Monto;
  total_abonado: Monto;
  saldo: Monto;
}

export interface SerieMesTransporte {
  /** 'YYYY-MM' */
  mes: string;
  ingresos: Monto;
  gastos: Monto;
  utilidad: Monto;
}

export interface ResumenTransporte {
  desde: string;
  hasta: string;
  vehiculo_id: string | null;
  viajes_realizados: number;
  kilos_transportados: Monto;
  /** Solo suma viajes con ambos odómetros registrados. */
  kilometros: Monto;
  ingresos_terceros: Monto;
  ingresos_internos: Monto;
  /** Plata de fletes con productos que no se miden en kilos (cajas, bultos…): no entra en lo «por kilo». */
  ingresos_sin_kilos?: Monto;
  total_ingresos: Monto;
  total_pago_conductores: Monto;
  gastos_por_categoria: Record<string, Monto>;
  total_gastos: Monto;
  total_mantenimientos: Monto;
  total_documentos: Monto;
  utilidad_operativa: Monto;
  utilidad_neta: Monto;
  /** Cartera de HOY (histórica), no del rango consultado. */
  por_cobrar: Monto;
  serie_mensual: SerieMesTransporte[];
}

export interface AlertaDocumento {
  documento_id: string;
  vehiculo_id: string;
  vehiculo_placa: string;
  vehiculo_nombre: string | null;
  tipo: string;
  descripcion: string | null;
  numero: string | null;
  fecha_vencimiento: string;
  /** Negativo = ya venció. */
  dias_restantes: number;
  estado: 'vencido' | 'por_vencer';
}

export interface AlertaMantenimiento {
  mantenimiento_id: string;
  vehiculo_id: string;
  vehiculo_placa: string;
  vehiculo_nombre: string | null;
  tipo: string;
  descripcion: string;
  fecha: string;
  proxima_fecha: string | null;
  proximo_odometro: Monto | null;
  dias_restantes: number | null;
  km_restantes: Monto | null;
  estado: 'vencido' | 'por_vencer';
}

/** La cuota mensual de un vehículo por vencer (desde 5 días antes) o sin pagar. */
export interface AlertaCuota {
  vehiculo_id: string;
  vehiculo_placa: string;
  vehiculo_nombre: string | null;
  /** La más vieja de las que faltan: la que hay que pagar primero. */
  fecha_vencimiento: string;
  /** Negativo = ya se pasó. */
  dias_restantes: number;
  /** Cuántas faltan por pagar, contando la que está por vencer. */
  cuotas_sin_pagar: number;
  valor_cuota: Monto | null;
  estado: 'vencido' | 'por_vencer';
}

export interface AlertasTransporte {
  documentos: AlertaDocumento[];
  mantenimientos: AlertaMantenimiento[];
  /** Opcional: un servidor de antes de la cuota no lo manda. */
  cuotas?: AlertaCuota[];
}

// ------------------------------------------- caja y deudas de la turbo (transporte)
/** Lo que se registra con «Registrar préstamo», «Pagar deuda» y el botón «Más». */
/**
 * 'prestamo_dado' = la turbo le PRESTA a alguien (sale de la caja; esa persona le queda debiendo; a
 * un chofer se le descuenta de lo que se le debe). 'devolucion' = esa persona le devuelve (entra).
 */
export type TipoMovimientoTurbo =
  | 'prestamo'
  | 'pago'
  | 'aporte'
  | 'retiro'
  | 'prestamo_dado'
  | 'devolucion';
/**
 * Los ajustes para cuadrar la caja con el banco (solo se crean con POST /transporte/caja/cuadre):
 * 'ajuste_entra' = en el banco había MÁS de lo que decía Lactis (entra a la caja);
 * 'ajuste_sale' = había MENOS (sale de la caja). Solo mueven la caja: no tocan deudas ni utilidad.
 */
export type TipoAjusteCaja = 'ajuste_entra' | 'ajuste_sale';
/** Todo lo que puede llegar en la lista de movimientos. */
export type TipoMovimientoLeido = TipoMovimientoTurbo | TipoAjusteCaja;
/**
 * 'admin' = el administrador del negocio cuando presta de su bolsillo (una sola cuenta, sin nombre).
 * 'proveedor' = a quien se le quedó debiendo un gasto fiado (la bomba, el taller…), una deuda por
 * nombre como el chofer. A un proveedor solo se le paga: no presta, no aporta ni retira.
 * 'persona' = cualquier otra persona, por su nombre (a quien la turbo le presta, o quien le presta).
 */
export type ContraparteTurbo = 'quesera' | 'conductor' | 'admin' | 'proveedor' | 'persona';
/** 'ninguna' = un ajuste para cuadrar con el banco: no es plata de nadie. Solo se lee. */
export type ContraparteLeida = ContraparteTurbo | 'ninguna';
export type GranularidadCaja = 'dia' | 'semana' | 'mes';

/**
 * Un préstamo, un pago de deuda, un aporte, un retiro o un ajuste para cuadrar con el banco de la
 * cuenta de la turbo.
 */
export interface MovimientoTurbo extends TenantFields {
  vehiculo_id: string;
  vehiculo_placa: string | null;
  vehiculo_nombre: string | null;
  fecha: string;
  tipo: TipoMovimientoLeido | string;
  contraparte: ContraparteLeida | string;
  /** Solo cuando la contraparte es un chofer o un proveedor (lo fiado). */
  contraparte_nombre: string | null;
  valor: Monto;
  metodo: string;
  concepto: string | null;
}

/** Cuerpo de POST /transporte/caja/movimientos. */
export interface MovimientoTurboPayload {
  vehiculo_id: string;
  fecha: string;
  tipo: TipoMovimientoTurbo;
  contraparte: ContraparteTurbo;
  contraparte_nombre: string | null;
  valor: number;
  metodo: string;
  concepto: string | null;
}

/** Cuerpo de POST /transporte/caja/cuadre: cuadrar la caja de un vehículo con el banco. */
export interface CuadreCajaPayload {
  vehiculo_id: string;
  /** Al cierre de qué día se cuadra (no puede ser futura). */
  fecha: string;
  /** Lo que hay de verdad en el banco (≥ 0). */
  saldo_real: number;
  /**
   * La caja que la pantalla le mostró al usuario para ese vehículo y esa fecha. Si el servidor
   * calcula otra (alguien registró algo mientras tanto), rechaza el cuadre en vez de ajustar a ciegas.
   */
  caja_vista: number;
  concepto: string | null;
}

/** Respuesta de POST /transporte/caja/cuadre. */
export interface CuadreCaja {
  /** El ajuste anotado ('ajuste_entra' o 'ajuste_sale', valor siempre positivo). */
  movimiento: MovimientoTurbo;
  /** Lo que decía Lactis antes del ajuste. */
  caja_antes: Monto;
  saldo_real: Monto;
  /** saldo_real − caja_antes, con signo. */
  diferencia: Monto;
  /** = saldo_real. */
  caja_despues: Monto;
}

/**
 * 'viaticos' = lo que el conductor de UN viaje puso de su bolsillo en los viáticos (una fila por
 * viaje). Solo se lee: se le paga con una entrega en «Viáticos del viaje», nunca con un pago suelto.
 */
export type ContraparteDeuda = ContraparteTurbo | 'viaticos';

/**
 * Lo que la turbo le debe a UNA contraparte: la quesera, el administrador, un chofer o un proveedor
 * que le fió (estos dos, por su nombre), o el conductor de un viaje por lo que puso de más en los
 * viáticos (`contraparte: 'viaticos'`, con `viaje_id` y `viaje_numero`). `saldo` negativo = la turbo
 * le pagó de más (queda a favor de ella); el de viáticos nunca es negativo.
 */
export interface DeudaTurbo {
  contraparte: ContraparteDeuda | string;
  /** Null para la quesera y el administrador. En la de viáticos, el conductor del viaje (o null). */
  nombre: string | null;
  /** Préstamos recibidos (un proveedor y la de viáticos: siempre 0). */
  prestado: Monto;
  /**
   * Gastos que esa contraparte puso de su bolsillo (o, si es un proveedor, que le fió a la turbo); en
   * la de viáticos, lo que el conductor puso de más.
   */
  gastos_pagados: Monto;
  /** Lo que la turbo ya le devolvió; en la de viáticos, lo que una entrega posterior le cubrió. */
  pagado: Monto;
  /** Solo de un chofer: el pago de sus viajes que se le quedó debiendo. Opcional (servidor viejo: 0). */
  pago_viajes?: Monto;
  /** Lo que la turbo LE prestó, y lo que ya le devolvió. Opcionales (servidor viejo: 0). */
  le_presto?: Monto;
  devolvio?: Monto;
  /**
   * prestado + gastos_pagados + pago_viajes + devolvio − pagado − le_presto. Negativo: esa
   * contraparte le debe a la turbo (lo que se le prestó, o lo que se le pagó de más).
   */
  saldo: Monto;
  /** Solo en la de viáticos: de qué viaje es (null u omitido en las demás). */
  viaje_id?: string | null;
  viaje_numero?: number | null;
}

/**
 * Plata de viáticos que el conductor de un viaje tiene sin gastar al corte, según lo anotado
 * (entregado − gastado − devuelto, si es mayor que 0). Sigue siendo de la turbo.
 */
export interface ViaticosEnPoder {
  viaje_id: string;
  viaje_numero: number | null;
  /** El conductor del viaje (null si el viaje no tiene). */
  conductor: string | null;
  por_devolver: Monto;
}

/** GET /transporte/caja/estado: cómo está la turbo AL CORTE (sin `hasta`: todo lo registrado). */
export interface EstadoCajaTurbo {
  hasta: string | null;
  vehiculo_id: string | null;
  /** Efectivo que debería haber en la caja de la turbo. */
  caja: Monto;
  deudas: DeudaTurbo[];
  /**
   * Lo que DEBE la turbo: suma de los saldos positivos de `deudas`. (Un servidor viejo sumaba todos,
   * también los negativos.)
   */
  total_deuda: Monto;
  /** Lo que le deben a la turbo: suma de los saldos negativos, en positivo. Opcional (viejo: 0). */
  total_le_deben?: Monto;
  /** Cartera de fletes al corte. */
  por_cobrar: Monto;
  /**
   * Viáticos entregados que los conductores todavía tienen sin gastar (según lo anotado): salieron
   * de la caja pero siguen siendo de la turbo. Opcional: un servidor de antes de los viáticos no lo
   * manda (vale 0).
   */
  viaticos_en_poder?: Monto;
  /** Quién la tiene y de qué viaje, por número de viaje (Σ por_devolver = viaticos_en_poder). */
  viaticos_por_viaje?: ViaticosEnPoder[];
  /** caja + por_cobrar + viaticos_en_poder + total_le_deben − total_deuda. */
  posicion_neta: Monto;
}

export interface EntradasCaja {
  cobros_fletes: Monto;
  prestamos: Monto;
  aportes: Monto;
  /**
   * Ajustes para cuadrar con el banco que METIERON plata a la caja (en el banco había más).
   * Opcional: un servidor de antes del cuadre no lo manda (vale 0).
   */
  ajustes?: Monto;
  /**
   * Lo que los conductores devolvieron de los viáticos que se les entregaron (vuelve a la caja).
   * Opcional: un servidor de antes de los viáticos no lo manda (vale 0).
   */
  viaticos_devueltos?: Monto;
  /** Lo que devolvieron de lo que la turbo les prestó. Opcional (servidor viejo: 0). */
  prestamos_devueltos?: Monto;
  /** cobros_fletes + prestamos + aportes + ajustes + viaticos_devueltos + prestamos_devueltos. */
  total: Monto;
}

export interface SalidasCaja {
  gastos: Monto;
  pago_conductores: Monto;
  mantenimientos: Monto;
  documentos: Monto;
  /** Devoluciones a la quesera y al administrador, reintegros a choferes y pagos de lo fiado. */
  pagos_deudas: Monto;
  retiros: Monto;
  /**
   * Ajustes para cuadrar con el banco que SACARON plata de la caja (en el banco había menos).
   * Opcional: un servidor de antes del cuadre no lo manda (vale 0).
   */
  ajustes?: Monto;
  /**
   * Plata entregada a los conductores para viáticos (también lo que se les pagó por lo que pusieron
   * de más: es una entrega). Sale el día que se entrega; lo que el conductor gaste con ella ya no
   * vuelve a salir. Opcional: un servidor de antes de los viáticos no lo manda (vale 0).
   */
  viaticos_entregados?: Monto;
  /** Lo que la turbo le prestó a alguien (el chofer, otra persona). Opcional (servidor viejo: 0). */
  prestamos_dados?: Monto;
  /** La suma de todo lo de arriba. */
  total: Monto;
}

/**
 * Todos los egresos del vehículo del período según quién puso la plata.
 * total = caja + conductor + quesera + proveedor + viaticos + pago_debido.
 */
export interface EgresosPorPagador {
  caja: Monto;
  conductor: Monto;
  quesera: Monto;
  /** Lo que quedó fiado. Opcional: un servidor de antes de lo fiado no lo manda (vale 0). */
  proveedor?: Monto;
  /**
   * Gastos pagados con los viáticos del conductor (esa plata salió de la caja al entregarla; si el
   * conductor puso de más, eso está en lo que debe la turbo). Opcional: un servidor de antes de los
   * viáticos no lo manda (vale 0).
   */
  viaticos?: Monto;
  /**
   * El pago de los viajes que se le quedó debiendo al conductor (el vehículo le paga el mes): ni
   * salió de la caja ni lo puso él; está en lo que debe la turbo. Opcional: un servidor de antes no
   * lo manda (vale 0).
   */
  pago_debido?: Monto;
  total: Monto;
}

/** Un tramo del tiempo (día, semana o mes) para las gráficas. */
export interface PuntoCajaTurbo {
  /** Primer día del tramo (lunes en semanas, día 1 en meses). */
  periodo: string;
  entradas: Monto;
  salidas: Monto;
  /** Caja al cierre del tramo. */
  saldo: Monto;
  /** Deuda total de la turbo al cierre del tramo. */
  deuda: Monto;
  /** Egresos del tramo por rubro, sin importar quién pagó ('pago_conductor', 'mantenimiento'…). */
  egresos_por_rubro: Record<string, Monto>;
}

/** GET /transporte/caja: flujo del período, deudas y serie para las gráficas. */
export interface CajaTurbo {
  desde: string;
  hasta: string;
  vehiculo_id: string | null;
  granularidad: GranularidadCaja;
  /** Caja al cierre del día anterior a `desde`. */
  caja_inicial: Monto;
  entradas: EntradasCaja;
  salidas: SalidasCaja;
  /** entradas.total − salidas.total. */
  variacion: Monto;
  /** caja_inicial + variacion (= estado.caja). */
  caja_final: Monto;
  egresos_por_pagador: EgresosPorPagador;
  estado: EstadoCajaTurbo;
  serie: PuntoCajaTurbo[];
}

export interface ViajeAnalisis {
  viaje_id: string;
  numero: number;
  fecha_salida: string;
  origen: string;
  destino: string;
  conductor_nombre: string | null;
  vehiculo_placa: string | null;
  estado: string;
  /** Terceros + queso propio. */
  kilos: Monto;
  /** Null si falta algún odómetro. */
  kilometros: Monto | null;
  ingresos_terceros: Monto;
  ingresos_internos: Monto;
  total_ingresos: Monto;
  /** Incluye el pago del conductor. */
  total_gastos_viaje: Monto;
  utilidad: Monto;
  total_cobrado: Monto;
  saldo_cartera: Monto;
  caja_del_viaje: Monto;
}

/** Fletes del período por cliente. El queso propio va en una sola fila (`es_interno`). */
export interface ClienteAnalisis {
  cliente_id: string | null;
  cliente_nombre: string;
  es_interno: boolean;
  servicios: number;
  kilos: Monto;
  facturado: Monto;
  abonado: Monto;
  saldo: Monto;
}

/** GET /transporte/analisis: cada viaje del período y cada cliente de sus fletes. */
export interface AnalisisTransporte {
  desde: string;
  hasta: string;
  vehiculo_id: string | null;
  viajes: ViajeAnalisis[];
  clientes: ClienteAnalisis[];
}

// --------------------------------------------- viáticos del viaje (transporte)
/** 'entrega' = salió de la caja hacia el conductor; 'devolucion' = el conductor devolvió y volvió a la caja. */
export type TipoMovimientoViatico = 'entrega' | 'devolucion';

/**
 * Una entrega o una devolución de viáticos. Pagarle al conductor lo que puso de su bolsillo también
 * es una entrega.
 */
export interface ViaticoMovimiento extends TenantFields {
  viaje_id: string;
  tipo: TipoMovimientoViatico | string;
  fecha: string;
  valor: Monto;
  /** «En efectivo», «por Nequi»… (opcional). */
  concepto: string | null;
  /**
   * Solo en GET .../viaticos: si el servidor rechazaría borrar este movimiento, el mismo mensaje que
   * daría (p. ej. la entrega sin la cual una devolución habría sido mayor que lo que el conductor
   * tenía ese día, o el viaje anulado); null si se puede borrar. La pantalla deshabilita el botón y
   * muestra este texto (visible, no solo en un tooltip). Las respuestas de POST lo traen en null.
   */
  motivo_para_no_eliminar?: string | null;
  /** Si no es null, esta plata pasó de un viaje a otro: ni salió de la caja ni volvió. */
  traspaso_id?: string | null;
  /** El OTRO viaje del traspaso (solo en GET .../viaticos). */
  traspaso_viaje_id?: string | null;
  traspaso_viaje_numero?: number | null;
}

/** Cuerpo de POST .../viaticos/traspasos: pasar lo que sobró del viaje de la ruta a otro posterior. */
export interface ViaticoTraspasoPayload extends ViaticoMovimientoPayload {
  destino_viaje_id: string;
}

/** El otro viaje al que se pueden pasar los viáticos que sobraron, o del que se pueden traer. */
export interface ViajeParaTraspaso {
  viaje_id: string;
  numero: number;
  origen: string;
  destino: string;
  fecha_salida: string;
  /** Lo que el conductor tiene sin gastar de ESE viaje. */
  por_devolver: Monto;
  /** Un día en que el servidor acepta pasar todo lo que sobró. */
  fecha_sugerida: string;
}

/** Cuerpo de POST .../viaticos/entregas y .../viaticos/devoluciones (el tipo lo da la ruta). */
export interface ViaticoMovimientoPayload {
  /** ISO 'YYYY-MM-DD'; no puede ser futura. */
  fecha: string;
  /** Mayor que 0, dos decimales. */
  valor: number;
  concepto?: string | null;
}

/** Cuerpo de POST .../viaticos/gastos: en qué se gastó plata de los viáticos. */
export interface ViaticoGastoPayload {
  /** ISO 'YYYY-MM-DD'; no puede ser futura. */
  fecha: string;
  /** En qué se gastó (almuerzo, hotel, parqueadero…). Obligatorio: el servidor lo exige con su mensaje. */
  concepto: string;
  /** Mayor que 0, dos decimales. */
  valor: number;
}

/**
 * Cuerpo de PUT .../viaticos/gastos/{id}: solo se corrige la fecha, el concepto y el valor (el
 * pagador, la categoría y el viaje de un gasto de viáticos no cambian).
 */
export interface ViaticoGastoUpdatePayload {
  fecha?: string;
  concepto?: string;
  valor?: number;
}

/**
 * GET /transporte/viajes/{id}/viaticos: todo lo de «Viáticos del viaje» en una respuesta, ya
 * calculado:
 *   saldo = entregado − gastado − devuelto = por_devolver − puesto_de_mas
 *   Σ gastos[].valor = gastado; Σ entregas = entregado; Σ devoluciones = devuelto
 * Toda la plata llega con dos decimales ("0.00").
 */
export interface ViaticosDelViaje {
  viaje_id: string;
  numero: number;
  /** 'en_curso' | 'finalizado' | 'anulado'. Anulado = solo lectura; finalizado SÍ permite viáticos. */
  estado: string;
  vehiculo_id: string;
  vehiculo_placa: string | null;
  vehiculo_nombre: string | null;
  conductor_nombre: string | null;
  origen: string;
  destino: string;
  fecha_salida: string;
  fecha_regreso: string | null;
  entregado: Monto;
  gastado: Monto;
  devuelto: Monto;
  /** entregado − gastado − devuelto (con signo). */
  saldo: Monto;
  /** Lo que el conductor tiene sin gastar, según lo anotado (saldo > 0; si no, 0). */
  por_devolver: Monto;
  /** Lo que puso de su bolsillo: la turbo se lo debe (saldo < 0; si no, 0). */
  puesto_de_mas: Monto;
  /** Entregas y devoluciones, en orden (fecha, creación, id). */
  movimientos: ViaticoMovimiento[];
  /** Gastos pagados con los viáticos (pagado_por 'viaticos', categoría 'viaticos'), en el mismo orden. */
  gastos: VehiculoGasto[];
  /**
   * Gastos del viaje con categoría 'viaticos' anotados como gasto normal (pagados por la caja, el
   * chofer, la quesera o fiados): NO entran en esta cuenta; la pantalla los menciona aparte si no
   * son 0.
   */
  viaticos_como_gasto_normal: Monto;
  /** Parte de `entregado` que venía de otro viaje, y parte de `devuelto` que se fue para otro. */
  recibido?: Monto;
  pasado?: Monto;
  /** El siguiente viaje del mismo conductor en la misma turbo; null si todavía no existe. */
  siguiente?: ViajeParaTraspaso | null;
  /** El viaje anterior más reciente en que le quedó plata; null si no hay. */
  anterior?: ViajeParaTraspaso | null;
}

// ----------------------------------------------------------------------------- Telegram
// «Transporte > Telegram»: los conductores le mandan los gastos del viaje al bot y Lactis los
// anota en los viáticos. Los tipos copian EXACTO el JSON de Back-Lactis/app/modules/telegram/
// schemas.py. El servidor nunca manda el chat_id, el token del bot ni el hash de un código.

/**
 * Cuántos avisos recibe el dueño por cada gasto que anota un conductor:
 * - 'cada_gasto': uno por gasto, sin sonido (el de fábrica).
 * - 'resumen': uno al día, a las 8 p. m. hora de Colombia.
 * - 'ninguno': ninguno por gasto.
 * Lo que necesita que él haga algo (reenvíos, preguntas sin responder, fin de viaje, cambio de
 * Telegram) le llega siempre, con sonido.
 */
export type TelegramAvisosModo = 'cada_gasto' | 'resumen' | 'ninguno';

/** El viaje en curso que el bot le encuentra a un conductor (con la misma regla de nombres). */
export interface TelegramViajeEnCurso {
  id: string;
  numero: number;
  destino: string;
  /** ISO 'YYYY-MM-DD'. */
  fecha_salida: string;
}

/** Un conductor vinculado: fila de «Conductores vinculados». */
export interface TelegramVinculo {
  id: string;
  /** Hoy siempre 'conductor' (los vínculos de los dueños no se listan). */
  tipo: 'conductor' | string;
  estado: string;
  conductor_nombre: string | null;
  usuario_id: string | null;
  /** Sin la @. Null si la persona no tiene usuario en Telegram. */
  telegram_usuario: string | null;
  telegram_nombre: string | null;
  vinculado_en: string;
  ultimo_mensaje_en: string | null;
  /**
   * El más reciente de sus viajes en curso. Null = el bot no le encuentra viaje a ese nombre
   * (la página avisa que revise el «Conductor» del viaje).
   */
  viaje_en_curso: TelegramViajeEnCurso | null;
  viajes_en_curso: number;
}

/**
 * El Telegram del usuario que mira la página («Sus avisos»). 'pendiente' = alguien abrió su enlace
 * propio y falta que él confirme en Lactis que ese Telegram es suyo, antes de `confirmar_antes_de`.
 */
export interface TelegramMiVinculo {
  id: string;
  estado: 'pendiente' | 'activo' | string;
  telegram_usuario: string | null;
  telegram_nombre: string | null;
  vinculado_en: string;
  avisos_modo: TelegramAvisosModo;
  confirmar_antes_de: string | null;
}

/**
 * Un enlace que todavía no se usa: de conductor («Enlaces sin usar») o de invitado a los avisos. No
 * trae el código: solo se ve al crearlo.
 */
export interface TelegramCodigo {
  id: string;
  tipo: 'conductor' | 'invitado' | string;
  conductor_nombre: string | null;
  invitado_nombre?: string | null;
  vence_en: string;
}

/** Alguien sin usuario de Lactis que recibe en su Telegram los avisos de los gastos anotados. */
export interface TelegramInvitado {
  id: string;
  invitado_nombre: string;
  telegram_usuario: string | null;
  telegram_nombre: string | null;
  vinculado_en: string;
  avisos_modo: TelegramAvisosModo;
}

/** El enlace recién creado. Es la ÚNICA vez que se ve: en la base solo queda el hash. */
export interface TelegramCodigoCreado {
  id: string;
  tipo: 'conductor' | 'usuario' | string;
  codigo: string;
  /** https://t.me/<bot>?start=<código> */
  enlace: string;
  vence_en: string;
  conductor_nombre: string | null;
  invitado_nombre?: string | null;
  /** Si hay viajes con ese nombre de conductor (si no, se le avisa que lo escriba igual en el viaje). */
  tiene_viajes: boolean;
  /** Si ese conductor ya tiene un Telegram vinculado: cuando abra este enlace, el otro se cae. */
  ya_vinculado: boolean;
  /** El QR del enlace: documento SVG completo, para mostrarlo como <img src="data:image/svg+xml;base64,…">. */
  qr_svg: string | null;
}

/** GET /transporte/telegram: todo lo que pinta la página. */
export interface TelegramEstado {
  bot_configurado: boolean;
  ia_configurada: boolean;
  voz_configurada: boolean;
  /** A quién se le mandan los mensajes: «Google (Gemini)», «Anthropic (Claude)»… (opcional: back viejo). */
  ia_servicio?: string | null;
  /** Quién pasa las notas de voz a texto: «OpenAI», «Deepgram», «Google (Gemini)». */
  voz_servicio?: string | null;
  /** Quién convierte en voz la respuesta del bot a una nota de voz: «ElevenLabs» (o null). */
  habla_servicio?: string | null;
  /** Si el bot está abierto para la empresa activa. */
  habilitado: boolean;
  /** Sin la @. */
  bot_usuario: string | null;
  /** El propio: el pendiente si alguien abrió su enlace y falta confirmar; si no, el activo. */
  mi_vinculo: TelegramMiVinculo | null;
  /**
   * El propio que HOY recibe los avisos (estado 'activo'), aunque haya un pendiente: los dos conviven
   * hasta que el pendiente se confirma (y reemplaza a este) o se cae. Sin pendiente es el mismo de
   * `mi_vinculo`. Opcional: un servidor de antes no lo manda.
   */
  mi_vinculo_activo?: TelegramMiVinculo | null;
  vinculos: TelegramVinculo[];
  codigos_pendientes: TelegramCodigo[];
  /** Los invitados a los avisos y sus enlaces sin usar (opcionales: un servidor de antes no los manda). */
  invitados?: TelegramInvitado[];
  invitaciones_pendientes?: TelegramCodigo[];
  /** Cuántos invitados caben (contando los enlaces sin usar). */
  max_invitados?: number;
  es_superadmin: boolean;
}

/** Un nombre para autocompletar el conductor (de los viajes o de un vínculo). */
export interface SugerenciaConductorTransporte {
  nombre: string;
  /** Tiene un Telegram vinculado y activo. */
  vinculado: boolean;
  tiene_viajes: boolean;
}

/** GET /transporte/conductores/sugerencias, en orden alfabético. */
export interface SugerenciasConductoresTransporte {
  conductores: SugerenciaConductorTransporte[];
}

export interface TelegramErrorReciente {
  motivo: string;
  fecha: string;
}

/** GET/POST/DELETE /telegram/admin/webhook: la tarjeta del administrador general (todo Lactis). */
export interface TelegramWebhookEstado {
  bot_configurado: boolean;
  ia_configurada: boolean;
  voz_configurada: boolean;
  bot_usuario: string | null;
  /** La URL que Telegram tiene registrada. Null = sin conectar (o no se pudo consultar). */
  url_registrada: string | null;
  /** Mensajes que Telegram tiene esperando para entregar. */
  pendientes: number;
  ultimo_error_telegram: string | null;
  errores_24h: number;
  ultimos_errores: TelegramErrorReciente[];
  /** Lecturas de la IA de hoy (hora de Colombia), sumando todas las empresas. */
  lecturas_hoy: number;
}

// «Gasto en IA»: GET /transporte/telegram/gasto-ia. Los costos son ESTIMADOS con los precios
// configurados en el servidor (la factura real está en Google y en ElevenLabs), en dólares y en
// pesos. Regla de todos los costos: null = hubo uso y NO se puede calcular (nunca se muestra 0);
// 0 = no hubo uso; `completo: false` = el número es un piso («al menos»).

/** Google (Gemini): lecturas de gastos y notas de voz pasadas a texto. */
export interface TelegramGastoGemini {
  /** Llamadas a la IA cobradas (reintentos y fallas incluidos). */
  lecturas: number;
  lecturas_con_tokens: number;
  /** Cobradas que no dejaron sus tokens: no entran en el estimado. */
  lecturas_sin_tokens: number;
  /** Con tokens de un modelo sin precio configurado (otro Gemini, o Claude). */
  lecturas_sin_precio: number;
  /** Entrada a precio completo (sin la leída de la caché). */
  tokens_entrada: number;
  tokens_cache: number;
  tokens_salida: number;
  lecturas_usd: number | null;
  segundos_voz: number;
  /** false: algunos días no tienen precio y voz_usd es un piso (servidores viejos no lo mandan). */
  voz_completa?: boolean;
  voz_usd: number | null;
  usd: number | null;
  cop: number | null;
  completo: boolean;
}

/** ElevenLabs: respuestas en voz. El costo es la parte del plan mensual que representan esos créditos. */
export interface TelegramGastoElevenLabs {
  caracteres: number;
  creditos: number;
  usd: number | null;
  cop: number | null;
}

export interface TelegramGastoIaPeriodo {
  /** ISO 'YYYY-MM-DD' (hora de Colombia). */
  desde: string;
  hasta: string;
  gemini: TelegramGastoGemini;
  elevenlabs: TelegramGastoElevenLabs;
  total_usd: number | null;
  total_cop: number | null;
  completo: boolean;
}

export interface TelegramGastoIa {
  hoy: TelegramGastoIaPeriodo;
  /** Del día 1 del mes a hoy. */
  mes: TelegramGastoIaPeriodo;
  /** Los últimos días, hoy primero. */
  dias: TelegramGastoIaPeriodo[];
  ia_servicio: string | null;
  voz_servicio: string | null;
  modelos_gemini: string[];
  modelo_voz: string | null;
  /** Por qué no se pudo estimar (texto listo para la pantalla), o null. */
  motivo_sin_precio_voz: string | null;
  motivo_sin_precio_lecturas: string | null;
  habla_modelo: string;
  habla_creditos_por_caracter: number;
  /** Caracteres de respuestas en voz por día para la empresa. */
  habla_tope_dia: number;
  habla_plan_usd_mes: number;
  /** Créditos del plan de ElevenLabs al mes: de toda la cuenta de Lactis, no de una empresa. */
  habla_creditos_mes: number;
  tasa_cop_por_usd: number;
}
