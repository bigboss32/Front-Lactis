import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { AlertaDocumento, Vehiculo, VehiculoDocumento } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EstadoChip } from '../../shared/estado-chip';
import { EstadoFiltrosService } from '../../shared/estado-filtros.service';
import { MoneyPipe } from '../../shared/pipes';
import { RangoFechasRapido } from '../../shared/rango-fechas-rapido';
import { dateToIso, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { aNumero, etiquetaPagador, explicacionPagador, hayPagoAjeno } from './caja-calculos';
import { DocumentoFormDialog } from './documento-form.dialog';
import { ESTILOS_BARRA_FILTROS, ESTILOS_TABLAS } from './estilos-transporte';
import { ESTILOS_PESTANA_MANTENIMIENTO } from './mantenimiento-list.tab';
import {
  ETIQUETAS_TIPO_DOCUMENTO,
  TIPOS_DOCUMENTO_VEHICULO,
  VehiculoDocumentosService,
} from './vehiculo-documentos.service';
import { VehiculosService } from './vehiculos.service';

/**
 * Pestaña de documentos legales del vehículo (SOAT, tecnomecánica, seguros…),
 * con banner de vencimientos y chip de vigencia calculado en el cliente.
 */
@Component({
  selector: 'app-documento-list-tab',
  imports: [
    ReactiveFormsModule, DatePipe, MatCardModule, MatTableModule, MatPaginatorModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule,
    MatIconModule, MatProgressBarModule, MatTooltipModule, MatDatepickerModule,
    EstadoChip, MoneyPipe, HasPermissionDirective, RangoFechasRapido,
  ],
  templateUrl: './documento-list.tab.html',
  styles: [ESTILOS_TABLAS, ESTILOS_BARRA_FILTROS, ESTILOS_PESTANA_MANTENIMIENTO, `
    :host { display: block; padding-top: 8px; }

    // Banner de vencimientos: mismo molde ámbar del indicador de reventa. Cada documento va como
    // texto (no como un chip dentro del aviso: eran cajas dentro de una caja); el ya vencido, en
    // negrita y con el color de error del tema.
    .banner-alertas {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 12px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, #b26a00 35%, transparent);
      background: color-mix(in srgb, #b26a00 12%, transparent);
      color: #b26a00;
      font-size: 0.9rem;
      line-height: 1.5;

      mat-icon { flex-shrink: 0; }
      strong { font-weight: 600; }

      .avisos {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 2px 14px;
        min-width: 0;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .vencido { font-weight: 600; color: var(--mat-sys-error); }
    }

    :host-context(html.dark) {
      .banner-alertas { color: #ffb74d; border-color: color-mix(in srgb, #ffb74d 35%, transparent); }
    }

    @media (max-width: 700px) {
      :host { padding-top: 2px; }

      // El aviso de vencimientos: cada documento en su propio renglón (corrían seguidos y se
      // partían a media frase).
      .banner-alertas .avisos { flex-direction: column; gap: 4px; }

      // El vencimiento en la ficha: con el color de su aviso, como el chip de vigencia.
      .table-card.fichas td.mat-mdc-cell.vence-vencido { color: #c62828; }
      .table-card.fichas td.mat-mdc-cell.vence-pronto { color: #b26a00; }
      :host-context(html.dark) {
        .table-card.fichas td.mat-mdc-cell.vence-vencido { color: #e57373; }
        .table-card.fichas td.mat-mdc-cell.vence-pronto { color: #ffb74d; }
      }
    }
  `],
})
export class DocumentoListTab implements OnInit {
  private readonly servicio = inject(VehiculoDocumentosService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly estadoFiltros = inject(EstadoFiltrosService);
  private readonly destroyRef = inject(DestroyRef);

  readonly uploadsBase = UPLOADS_BASE;
  readonly tipos = TIPOS_DOCUMENTO_VEHICULO;
  readonly etiquetasTipo = ETIQUETAS_TIPO_DOCUMENTO;
  readonly filas = signal<VehiculoDocumento[]>([]);
  /**
   * Las columnas que dicen algo en las filas a la vista. La descripción y el adjunto que nadie
   * llenó no salen: una columna entera de «—» solo estorba. «Vehículo» no sale con un solo
   * vehículo, y «Quién puso la plata» solo cuando alguna fila no la pagó la caja de la turbo. Tipo, fechas,
   * vigencia, valor y acciones se ven siempre (la expedición también: es una fecha).
   */
  readonly columnas = computed(() => {
    const filas = this.filas();
    const columnas: string[] = [];
    if (this.mostrarVehiculo()) columnas.push('vehiculo');
    columnas.push('tipo');
    if (filas.some((fila) => !!fila.descripcion?.trim())) columnas.push('descripcion');
    columnas.push('expedicion', 'vencimiento', 'vigencia', 'valor');
    if (hayPagoAjeno(filas)) columnas.push('pago');
    if (filas.some((fila) => !!fila.adjunto_url)) columnas.push('adjunto');
    columnas.push('acciones');
    return columnas;
  });
  readonly total = signal(0);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el
   * estado vacío: un fallo de red no es lo mismo que no tener documentos.
   */
  readonly errorCarga = signal<string | null>(null);
  readonly page = signal(1);
  readonly pageSize = signal(20);
  /**
   * El paginador solo hace falta si no caben todos en una página: con todo a la vista solo diría
   * «1 – 3 de 3» (y sin resultados, «0 de 0»). Si se quedó en una página después de la primera
   * (se borró lo último de la última), sale para poder volver.
   */
  readonly hayVariasPaginas = computed(() => this.total() > this.pageSize() || this.page() > 1);
  readonly vehiculos = signal<Vehiculo[]>([]);
  /** Ya llegó la lista de vehículos: hasta entonces no se sabe si hay uno o varios. */
  private readonly vehiculosCargados = signal(false);
  /** Documentos vencidos o por vencer (banner); vacío si la consulta falla. */
  readonly alertas = signal<AlertaDocumento[]>([]);

  /**
   * ¿Se ven el filtro y la columna «Vehículo»? El dueño tiene un camión: con un solo vehículo, y
   * todas las filas de él, la columna repetiría la misma placa en cada renglón y el filtro no
   * tendría qué elegir. Con dos o más vehículos, o con alguna fila de otro, se ven. Mientras la
   * lista no llega tampoco (sin ella no hay placas que mostrar).
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.vehiculosCargados()) return false;
    const vehiculos = this.vehiculos();
    if (vehiculos.length > 1) return true;
    // Sin ningún vehículo registrado tampoco hay qué elegir (a menos que una fila sea de otro).
    const unico = vehiculos[0]?.id;
    return this.filas().some((fila) => fila.vehiculo_id !== unico);
  });

  readonly buscar = new FormControl('', { nonNullable: true });
  readonly vehiculoId = new FormControl<string | null>(null);
  readonly tipo = new FormControl<string | null>(null);
  readonly desde = new FormControl<Date | null>(null);
  readonly hasta = new FormControl<Date | null>(null);

  /** En el celular los filtros (menos el buscador) van plegados hasta que se toca «Filtros». */
  readonly filtrosAbiertos = signal(false);
  /** Mientras se limpian los filtros no se recarga por cada uno: se recarga una sola vez al final. */
  private limpiando = false;

  constructor() {
    this.buscar.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.recargar());
    const filtros: AbstractControl[] = [this.vehiculoId, this.tipo, this.desde, this.hasta];
    for (const control of filtros) {
      control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.recargar());
    }
    // Todos los vehículos (también inactivos): resuelven la placa de registros viejos. Si la lista
    // no llega, la columna y el filtro «Vehículo» no salen: no habría placas que mostrar.
    firstValueFrom(this.vehiculosService.list({ page_size: 100 }))
      .then((pagina) => {
        this.vehiculos.set(pagina.items);
        this.vehiculosCargados.set(true);
      })
      .catch(() => undefined);
    this.cargarAlertas();
  }

  ngOnInit(): void {
    this.estadoFiltros.vincular(
      'transporte.documentos',
      {
        buscar: this.buscar,
        vehiculoId: this.vehiculoId,
        tipo: this.tipo,
        desde: this.desde,
        hasta: this.hasta,
      },
      this.destroyRef,
    );
    this.cargar();
  }

  recargar(): void {
    if (this.limpiando) return;
    this.page.set(1);
    this.cargar();
  }

  /** Cuántos de los filtros plegables (vehículo, tipo, fechas de vencimiento) están puestos: va en el botón «Filtros». */
  contarFiltros(): number {
    return [this.vehiculoId.value, this.tipo.value, this.desde.value, this.hasta.value].filter(
      (valor) => valor !== null && valor !== '',
    ).length;
  }

  /** Vuelve a la lista completa: sin búsqueda, vehículo, tipo ni fechas. */
  limpiarFiltros(): void {
    this.limpiando = true;
    try {
      // El buscador se limpia sin avisar: su aviso llega 300 ms tarde y recargaría por segunda vez.
      this.buscar.setValue('', { emitEvent: false });
      this.vehiculoId.setValue(null);
      this.tipo.setValue(null);
      this.desde.setValue(null);
      this.hasta.setValue(null);
    } finally {
      this.limpiando = false;
    }
    this.recargar();
  }

  /**
   * El filtro «Vehículo» también sale si quedó puesto (de otra visita, p. ej.) aunque haya un solo
   * vehículo: escondido no se podría ver ni quitar.
   */
  mostrarFiltroVehiculo(): boolean {
    return this.mostrarVehiculo() || this.vehiculoId.value !== null;
  }

  /**
   * Un renglón del aviso de vencimientos: «SOAT — vence en 12 días». La placa va solo si hay más
   * de un vehículo (con uno sobra: es siempre la misma); si no se sabe cuántos hay, se deja, que el
   * aviso la trae y dice de qué vehículo es el documento.
   */
  textoAviso(alerta: AlertaDocumento): string {
    const vehiculos = this.vehiculos();
    const unico = this.vehiculosCargados() && vehiculos.length === 1 ? vehiculos[0] : null;
    const placa = unico && alerta.vehiculo_id === unico.id ? '' : ` ${alerta.vehiculo_placa}`;
    return `${this.etiquetaTipo(alerta.tipo)}${placa} — ${this.textoVencimiento(alerta)}`;
  }

  /** Quién puso la plata cuando NO fue la caja de la turbo (vacío si la pagó la caja). */
  textoPago(documento: VehiculoDocumento): string | null {
    return etiquetaPagador(documento.pagado_por, documento.pagado_por_nombre);
  }

  /**
   * ¿El documento costó algo? Uno en $ 0 no sacó plata de ningún lado: ahí «Caja de la turbo» diría
   * algo falso, así que la casilla queda en blanco.
   */
  conPlata(documento: VehiculoDocumento): boolean {
    return aNumero(documento.valor) !== 0;
  }

  /** Lo que dice «Quién puso la plata» al pasar el mouse (lo fiado no lo «puso» nadie: quedó como deuda). */
  explicacionPago(documento: VehiculoDocumento): string | null {
    return explicacionPagador(documento.pagado_por, documento.pagado_por_nombre);
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const respuesta = await firstValueFrom(
        this.servicio.filtrar({
          page: this.page(),
          page_size: this.pageSize(),
          search: this.buscar.value || null,
          vehiculo_id: this.vehiculoId.value,
          tipo: this.tipo.value,
          desde: dateToIso(this.desde.value),
          hasta: dateToIso(this.hasta.value),
        }),
      );
      this.filas.set(respuesta.items);
      this.total.set(respuesta.total);
    } catch (err) {
      // Se limpia lo anterior: las filas del filtro de antes se leerían como el resultado nuevo.
      this.filas.set([]);
      this.total.set(0);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudieron cargar los documentos. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** El banner es informativo: si la consulta falla, la pestaña sale sin él. */
  private cargarAlertas(): void {
    firstValueFrom(this.vehiculosService.alertas())
      .then((alertas) => this.alertas.set(alertas.documentos))
      .catch(() => undefined);
  }

  cambiarPagina(evento: PageEvent): void {
    this.page.set(evento.pageIndex + 1);
    this.pageSize.set(evento.pageSize);
    this.cargar();
  }

  etiquetaTipo(tipo: string): string {
    return this.etiquetasTipo[tipo] ?? tipo;
  }

  placaDe(vehiculoId: string): string {
    const vehiculo = this.vehiculos().find((v) => v.id === vehiculoId);
    return vehiculo?.placa ?? '—';
  }

  /** Vigencia calculada en el cliente: vencido / por vencer (30 días) / vigente. */
  vigenciaDe(documento: VehiculoDocumento): string {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const vencimiento = isoToDate(documento.fecha_vencimiento);
    if (!vencimiento) return 'vigente';
    const dias = Math.round((vencimiento.getTime() - hoy.getTime()) / 86_400_000);
    if (dias < 0) return 'vencido';
    if (dias <= 30) return 'por vencer';
    return 'vigente';
  }

  /** Texto del banner: "venció hace N días" / "vence hoy" / "vence en N días". */
  textoVencimiento(alerta: AlertaDocumento): string {
    const dias = alerta.dias_restantes;
    if (dias < 0) return `venció hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`;
    if (dias === 0) return 'vence hoy';
    return `vence en ${dias} ${dias === 1 ? 'día' : 'días'}`;
  }

  abrirFormulario(item?: VehiculoDocumento): void {
    this.dialog
      .open(DocumentoFormDialog, {
        data: { item, vehiculoId: this.vehiculoId.value ?? undefined },
        width: '720px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.snackbar.open('Documento guardado', 'OK', { duration: 3000 });
          this.cargar();
          this.cargarAlertas();
        }
      });
  }

  eliminar(item: VehiculoDocumento): void {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar documento',
          mensaje: `¿Eliminar el documento "${this.etiquetaTipo(item.tipo)}"? El registro quedará inactivo.`,
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        try {
          await firstValueFrom(this.servicio.remove(item.id));
          this.snackbar.open('Documento eliminado', 'OK', { duration: 3000 });
          this.cargar();
          this.cargarAlertas();
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el documento');
        }
      });
  }
}
