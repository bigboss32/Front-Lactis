import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { Vehiculo, VehiculoDocumento, VehiculoMantenimiento, Viaje } from '../../core/models';
import { EstadoChip } from '../../shared/estado-chip';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { isoToDate } from '../../shared/date-utils';
import { detalleDeError } from '../../shared/errores-ui';
import { MantenimientosService } from './mantenimientos.service';
import { ETIQUETAS_TIPO_DOCUMENTO, VehiculoDocumentosService } from './vehiculo-documentos.service';
import { VehiculoGastoFormDialog } from './vehiculo-gasto-form.dialog';
import { ViajeFormDialog } from './viaje-form.dialog';

/**
 * Ficha del vehículo: datos generales, documentos legales con su vigencia,
 * últimos mantenimientos y arranque rápido (nuevo viaje / gasto general).
 * Los formularios de mantenimiento y documento viven en la pantalla de
 * Mantenimiento; aquí solo se consultan.
 */
@Component({
  selector: 'app-vehiculo-detail',
  host: { class: 'dlg-transporte' },
  imports: [
    DatePipe, MatDialogModule, MatButtonModule, MatIconModule, MatTableModule,
    MatProgressBarModule, EstadoChip, MoneyPipe, CantidadPipe, HasPermissionDirective,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ data.vehiculo.placa }}{{ data.vehiculo.nombre ? ' — ' + data.vehiculo.nombre : '' }}
    </h2>
    <mat-dialog-content>
      @if (cargando()) {
        <mat-progress-bar mode="indeterminate" />
      }

      <!-- .pagina-transporte da a las tablas de abajo (.table-card.fichas) su forma de fichas en el
           celular (ver _transporte-movil.scss); en escritorio no cambia nada. -->
      <div class="pagina-transporte">
        <!-- Primero lo que se usa (tarifa y odómetro). Marca, año y capacidad son opcionales: si no se
             anotaron no se pintan, en vez de tres «—» que no dicen nada. -->
        @let v = data.vehiculo;
        <div class="info-grid">
          <div>
            <span class="etq">Tarifa por kilo</span>
            <span>{{ v.tarifa_kilo | money: true }}</span>
          </div>
          <div>
            <span class="etq">Odómetro actual</span>
            <span>{{ v.odometro_actual | cantidad: 'km' }}</span>
          </div>
          @if (marcaYLinea(); as marca) {
            <div>
              <span class="etq">Marca / línea</span>
              <span>{{ marca }}</span>
            </div>
          }
          @if (v.anio) {
            <div>
              <span class="etq">Año</span>
              <span>{{ v.anio }}</span>
            </div>
          }
          @if (tieneCapacidad()) {
            <div>
              <span class="etq">Capacidad</span>
              <span>{{ v.capacidad_kg | cantidad: 'kg' }}</span>
            </div>
          }
          <div>
            <span class="etq">Estado</span>
            <app-estado-chip [estado]="v.estado" />
          </div>
        </div>
        @if (data.vehiculo.observaciones) {
          <p class="observaciones">{{ data.vehiculo.observaciones }}</p>
        }

        <div class="arranque">
          <button mat-stroked-button *hasPermission="'transporte:crear'" (click)="nuevoViaje()">
            <mat-icon>local_shipping</mat-icon> Nuevo viaje
          </button>
          <button mat-stroked-button *hasPermission="'transporte:crear'" (click)="nuevoGasto()">
            <mat-icon>receipt_long</mat-icon> Nuevo gasto general
          </button>
        </div>

        <!-- Si la consulta falló se dice, en vez de «sin documentos» / «sin mantenimientos»: un fallo de
             red no es lo mismo que no tenerlos. -->
        @if (errorCarga(); as error) {
          <div class="error-state" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <p>{{ error }}</p>
            <p class="aclara">Esto no quiere decir que no haya documentos ni mantenimientos: la consulta no alcanzó a llegar.</p>
            <button mat-stroked-button type="button" (click)="refrescar()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        } @else {
          <p class="seccion">Documentos legales</p>
          @if (documentos().length > 0) {
            <div class="table-card fichas">
              <table mat-table [dataSource]="documentos()">
                <ng-container matColumnDef="tipo">
                  <th mat-header-cell *matHeaderCellDef>Tipo</th>
                  <td mat-cell *matCellDef="let doc" class="f-titulo" [attr.data-label]="'Tipo'">
                    {{ etiquetaDocumento(doc.tipo) }}{{ doc.numero ? ' · ' + doc.numero : '' }}
                  </td>
                </ng-container>
                <ng-container matColumnDef="vencimiento">
                  <th mat-header-cell *matHeaderCellDef>Vence</th>
                  <td
                    mat-cell
                    *matCellDef="let doc"
                    class="f-fuerte"
                    [class.vence-vencido]="vigenciaDe(doc) === 'vencido'"
                    [class.vence-pronto]="vigenciaDe(doc) === 'por vencer'"
                    [attr.data-label]="'Vence'"
                  >{{ doc.fecha_vencimiento | date: 'dd/MM/yyyy' }}</td>
                </ng-container>
                <ng-container matColumnDef="vigencia">
                  <th mat-header-cell *matHeaderCellDef>Vigencia</th>
                  <td mat-cell *matCellDef="let doc" class="f-estado" [attr.data-label]="'Vigencia'"><app-estado-chip [estado]="vigenciaDe(doc)" /></td>
                </ng-container>
                <ng-container matColumnDef="valor">
                  <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                  <td mat-cell *matCellDef="let doc" class="num" [attr.data-label]="'Valor'">{{ doc.valor | money }}</td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="columnasDocumentos"></tr>
                <tr mat-row *matRowDef="let doc; columns: columnasDocumentos"></tr>
              </table>
            </div>
          } @else if (!cargando()) {
            <p class="sin-datos">Sin documentos registrados</p>
          }

          <p class="seccion">Últimos mantenimientos</p>
          @if (mantenimientos().length > 0) {
            <div class="table-card fichas">
              <table mat-table [dataSource]="mantenimientos()">
                <ng-container matColumnDef="fecha">
                  <th mat-header-cell *matHeaderCellDef>Fecha</th>
                  <td mat-cell *matCellDef="let mant" [attr.data-label]="'Fecha'">{{ mant.fecha | date: 'dd/MM/yyyy' }}</td>
                </ng-container>
                <ng-container matColumnDef="tipo">
                  <th mat-header-cell *matHeaderCellDef>Tipo</th>
                  <td mat-cell *matCellDef="let mant" [attr.data-label]="'Tipo'">{{ mant.tipo === 'preventivo' ? 'Preventivo' : 'Correctivo' }}</td>
                </ng-container>
                <ng-container matColumnDef="descripcion">
                  <th mat-header-cell *matHeaderCellDef>Descripción</th>
                  <td mat-cell *matCellDef="let mant" class="f-titulo" [attr.data-label]="'Descripción'">{{ mant.descripcion }}</td>
                </ng-container>
                <ng-container matColumnDef="valor">
                  <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                  <td mat-cell *matCellDef="let mant" class="num f-estado cifra-ficha" [attr.data-label]="'Valor'">{{ mant.valor | money }}</td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="columnasMantenimientos"></tr>
                <tr mat-row *matRowDef="let mant; columns: columnasMantenimientos"></tr>
              </table>
            </div>
          } @else if (!cargando()) {
            <p class="sin-datos">Sin mantenimientos registrados</p>
          }

          <!-- Aquí solo se consultan: los documentos y mantenimientos se registran, y se ven todos, en
               la pantalla de Mantenimiento. Un enlace en vez de explicarlo con texto. -->
          <button mat-button type="button" class="ir-mantenimiento" (click)="irAMantenimiento()">
            Ir a Mantenimiento <mat-icon iconPositionEnd>arrow_forward</mat-icon>
          </button>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="cerrar()">Cerrar</button>
    </mat-dialog-actions>
  `,
  styles: `
    .info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin-bottom: 8px;

      div { display: flex; flex-direction: column; gap: 2px; }
      .etq { font-size: 0.75rem; color: var(--mat-sys-on-surface-variant); }
    }
    .observaciones {
      margin: 8px 0 0;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
      white-space: pre-line;
    }
    .arranque {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 16px 0 4px;
    }
    .seccion { margin: 16px 0 4px; font-size: 1rem; font-weight: 500; }
    table { width: 100%; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .sin-datos { margin: 4px 0; color: var(--mat-sys-on-surface-variant); font-size: 0.9rem; }
    // El enlace a Mantenimiento, alineado con el texto de arriba (el botón de texto trae su relleno).
    .ir-mantenimiento { margin: 12px 0 0 -12px; }

    // En el celular: los datos de la ficha de a dos por fila (con 160 px mínimos solo cabía uno), los
    // dos botones de arranque del ancho cómodo del dedo y las tablas como fichas (las reglas de
    // .fichas viven en _transporte-movil.scss; aquí solo lo propio de este diálogo). Las etiquetas
    // en letra normal, como en las tarjetas de cifras: en mayúsculas sostenidas «gritaban».
    @media (max-width: 700px) {
      .info-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px 14px;
        div { min-width: 0; overflow-wrap: anywhere; }
        .etq { font-size: 0.78rem; }
      }
      .arranque button { flex: 1 1 140px; min-height: 44px; }
      .seccion { margin-top: 20px; }
      .ir-mantenimiento { min-height: 44px; }

      // El valor del mantenimiento: arriba a la derecha de la ficha y sin partirse.
      .table-card.fichas td.cifra-ficha.mat-mdc-cell { white-space: nowrap; font-size: 1rem; font-weight: 700; }
      // El vencimiento del documento, con el color de su aviso (igual que el chip de vigencia).
      .table-card.fichas td.mat-mdc-cell.vence-vencido { color: #c62828; }
      .table-card.fichas td.mat-mdc-cell.vence-pronto { color: #b26a00; }
      :host-context(html.dark) {
        .table-card.fichas td.mat-mdc-cell.vence-vencido { color: #e57373; }
        .table-card.fichas td.mat-mdc-cell.vence-pronto { color: #ffb74d; }
      }
    }
  `,
})
export class VehiculoDetailDialog {
  private readonly documentosService = inject(VehiculoDocumentosService);
  private readonly mantenimientosService = inject(MantenimientosService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogRef = inject(MatDialogRef<VehiculoDetailDialog>);
  private readonly snackbar = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly data = inject<{ vehiculo: Vehiculo }>(MAT_DIALOG_DATA);

  readonly etiquetasDocumento = ETIQUETAS_TIPO_DOCUMENTO;
  readonly columnasDocumentos = ['tipo', 'vencimiento', 'vigencia', 'valor'];
  readonly columnasMantenimientos = ['fecha', 'tipo', 'descripcion', 'valor'];

  readonly documentos = signal<VehiculoDocumento[]>([]);
  readonly mantenimientos = signal<VehiculoMantenimiento[]>([]);
  readonly cargando = signal(false);
  /** Mensaje de la consulta fallida: mientras esté puesto no se dice «sin documentos». */
  readonly errorCarga = signal<string | null>(null);
  readonly huboCambios = signal(false);

  constructor() {
    // Se controla el cierre manualmente para devolver siempre `huboCambios`
    // aunque el usuario cierre con Escape o clic en el fondo.
    this.dialogRef.disableClose = true;
    this.dialogRef.backdropClick().pipe(takeUntilDestroyed()).subscribe(() => this.cerrar());
    this.dialogRef.keydownEvents().pipe(takeUntilDestroyed()).subscribe((evento) => {
      if (evento.key === 'Escape') this.cerrar();
    });
    this.refrescar();
  }

  cerrar(): void {
    this.dialogRef.close(this.huboCambios());
  }

  async refrescar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const [documentos, mantenimientos] = await Promise.all([
        firstValueFrom(
          this.documentosService.filtrar({ vehiculo_id: this.data.vehiculo.id, page_size: 20 }),
        ),
        firstValueFrom(
          this.mantenimientosService.filtrar({ vehiculo_id: this.data.vehiculo.id, page_size: 5 }),
        ),
      ]);
      this.documentos.set(documentos.items);
      this.mantenimientos.set(mantenimientos.items);
    } catch (err) {
      this.documentos.set([]);
      this.mantenimientos.set([]);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudieron cargar los documentos y mantenimientos. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** «Chevrolet NPR»: la marca y la línea que se hayan anotado; vacío si no hay ninguna. */
  marcaYLinea(): string {
    const { marca, linea } = this.data.vehiculo;
    return [marca, linea].filter(Boolean).join(' ');
  }

  /** La capacidad es opcional: sin ella la casilla no se pinta. */
  tieneCapacidad(): boolean {
    const capacidad = this.data.vehiculo.capacidad_kg;
    return capacidad !== null && capacidad !== undefined && capacidad !== '';
  }

  etiquetaDocumento(tipo: string): string {
    return this.etiquetasDocumento[tipo] ?? tipo;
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

  nuevoViaje(): void {
    this.dialog
      .open(ViajeFormDialog, { data: { vehiculoId: this.data.vehiculo.id }, width: '640px' })
      .afterClosed()
      .subscribe((viaje?: Viaje) => {
        if (!viaje) return;
        this.snackbar.open('Viaje registrado', 'OK', { duration: 3000 });
        // Directo al detalle del viaje a cargar los fletes.
        this.dialogRef.close(this.huboCambios());
        this.router.navigate(['/transporte/viajes', viaje.id]);
      });
  }

  nuevoGasto(): void {
    this.dialog
      .open(VehiculoGastoFormDialog, {
        data: { vehiculoId: this.data.vehiculo.id },
        width: '640px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.huboCambios.set(true);
          this.snackbar.open('Gasto guardado', 'OK', { duration: 3000 });
        }
      });
  }

  /** Salta a la pantalla de Mantenimiento (y cierra la ficha), donde se registran y se ven todos. */
  irAMantenimiento(): void {
    this.cerrar();
    this.router.navigate(['/transporte/mantenimiento']);
  }
}
