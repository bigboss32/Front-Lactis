import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { AbonoFlete } from '../../core/models';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MoneyPipe } from '../../shared/pipes';
import { ViajesService } from './viajes.service';

export interface AbonosFleteDialogData {
  titulo: string;
  servicioId: string;
  abonos: AbonoFlete[];
}

/**
 * Lista de abonos de un servicio de flete. Permite eliminar un abono
 * registrado por error: el backend baja el "abonado" y recalcula el estado
 * (se permite incluso con el viaje finalizado, porque es corrección de cartera).
 */
@Component({
  selector: 'app-abonos-flete-list',
  // La clase le da al diálogo el aspecto de «hoja inferior» en el celular (_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  imports: [
    DatePipe, MatDialogModule, MatButtonModule, MatIconModule, MatTableModule,
    MatTooltipModule, MoneyPipe, HasPermissionDirective,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.titulo }}</h2>
    <mat-dialog-content>
      @if (abonos().length > 0) {
        <!-- En el celular cada abono es una ficha (ver los estilos de abajo y _transporte-movil.scss):
             el valor arriba con el botón de eliminar al lado, y debajo la fecha, el método y las
             observaciones. En escritorio las clases no hacen nada. -->
        <div class="pagina-transporte">
          <div class="table-card fichas">
            <table mat-table [dataSource]="abonos()">
              <ng-container matColumnDef="fecha">
                <th mat-header-cell *matHeaderCellDef>Fecha</th>
                <td mat-cell *matCellDef="let abono" [attr.data-label]="'Fecha'">{{ abono.fecha | date: 'dd/MM/yyyy' }}</td>
              </ng-container>

              <ng-container matColumnDef="valor">
                <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                <td mat-cell *matCellDef="let abono" class="num f-titulo abono-valor" [attr.data-label]="'Valor'">{{ abono.valor | money }}</td>
              </ng-container>

              <ng-container matColumnDef="metodo">
                <th mat-header-cell *matHeaderCellDef>Método</th>
                <td mat-cell *matCellDef="let abono" [attr.data-label]="'Método'">{{ nombreMetodo(abono.metodo) }}</td>
              </ng-container>

              <ng-container matColumnDef="observaciones">
                <th mat-header-cell *matHeaderCellDef>Observaciones</th>
                <td mat-cell *matCellDef="let abono" class="f-completa" [class.f-vacia]="!abono.observaciones" [attr.data-label]="'Observaciones'">{{ abono.observaciones || '—' }}</td>
              </ng-container>

              <ng-container matColumnDef="acciones">
                <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                <td mat-cell *matCellDef="let abono" class="col-acciones abono-eliminar">
                  <button
                    mat-icon-button
                    *hasPermission="'transporte:eliminar'"
                    matTooltip="Eliminar este abono (registrado por error)"
                    aria-label="Eliminar este abono"
                    [disabled]="eliminando()"
                    (click)="eliminarAbono(abono)"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                </td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columnas"></tr>
              <tr mat-row *matRowDef="let abono; columns: columnas"></tr>
            </table>
          </div>
        </div>
      } @else {
        <div class="empty-state">
          <mat-icon>payments</mat-icon>
          <p>No hay abonos registrados</p>
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="cerrar()" [disabled]="eliminando()">Cerrar</button>
    </mat-dialog-actions>
  `,
  styles: `
    table { width: 100%; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .col-acciones { width: 48px; text-align: right; }

    @media (max-width: 700px) {
      /* Fichas: dentro del diálogo la superficie ya es la de las tarjetas, así que cada ficha sube
         un tono para distinguirse. El valor va grande arriba y el botón de eliminar en su misma
         fila, a la derecha (el valor deja libre la última columna). */
      :host .table-card.fichas tr.mat-mdc-row { background: var(--mat-sys-surface-container); }
      :host .table-card td.mat-mdc-cell.abono-valor {
        grid-column: span 5;
        font-size: 1.25rem;
        font-weight: 700;
        text-align: left;
      }
      :host .table-card td.mat-mdc-cell.col-acciones.abono-eliminar {
        grid-column: 6;
        grid-row: 1;
        order: -3;
        align-self: center;
        justify-self: end;
        margin: -8px -10px -8px 0;
        padding: 0;
        border-top: 0;
      }
    }
  `,
})
export class AbonosFleteListDialog {
  private readonly servicio = inject(ViajesService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogRef = inject(MatDialogRef<AbonosFleteListDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<AbonosFleteDialogData>(MAT_DIALOG_DATA);
  readonly abonos = signal<AbonoFlete[]>([...this.data.abonos]);
  readonly eliminando = signal(false);
  readonly columnas = ['fecha', 'valor', 'metodo', 'observaciones', 'acciones'];
  readonly metodos: Record<string, string> = {
    efectivo: 'Efectivo',
    transferencia: 'Transferencia',
    otro: 'Otro',
  };

  /** Se pone en true si se eliminó algún abono, para que la pantalla se recargue al cerrar. */
  private cambiado = false;

  constructor() {
    // El cierre se controla a mano para devolver SIEMPRE `cambiado`, también con Escape o con el
    // clic afuera: si se borró un abono y la pantalla de origen no se recarga, sigue mostrando el
    // cobro borrado (y ofrece borrarlo otra vez, cosa que el servidor siempre rechaza).
    this.dialogRef.disableClose = true;
    this.dialogRef.backdropClick().pipe(takeUntilDestroyed()).subscribe(() => this.cerrar());
    this.dialogRef.keydownEvents().pipe(takeUntilDestroyed()).subscribe((evento) => {
      if (evento.key === 'Escape') this.cerrar();
    });
  }

  nombreMetodo(metodo: string): string {
    return this.metodos[metodo] ?? metodo;
  }

  eliminarAbono(abono: AbonoFlete): void {
    const valor = `$${Number(abono.valor).toLocaleString('es-CO')}`;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Eliminar abono',
          mensaje: `¿Eliminar el abono de ${valor}? Se recalculará el saldo. Esta acción no se puede deshacer.`,
          accion: 'Eliminar',
        },
      })
      .afterClosed()
      .subscribe(async (confirmado) => {
        if (!confirmado) return;
        this.eliminando.set(true);
        try {
          const actualizado = await firstValueFrom(
            this.servicio.eliminarAbono(this.data.servicioId, abono.id),
          );
          this.abonos.set(actualizado.abonos);
          this.cambiado = true;
          this.snackbar.open('Abono eliminado', 'OK', { duration: 3000 });
        } catch (err) {
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible eliminar el abono');
        } finally {
          this.eliminando.set(false);
        }
      });
  }

  cerrar(): void {
    // Mientras se borra un abono no se cierra: si el borrado termina después, la pantalla de
    // origen ya no se enteraría y seguiría mostrando el cobro borrado.
    if (this.eliminando()) return;
    this.dialogRef.close(this.cambiado);
  }
}
