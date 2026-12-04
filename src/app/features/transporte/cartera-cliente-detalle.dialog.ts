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
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import {
  CarteraFleteCliente,
  CarteraFleteDetalle,
  CarteraFleteServicio,
  Monto,
} from '../../core/models';
import { EstadoChip } from '../../shared/estado-chip';
import { CantidadPipe, MoneyPipe } from '../../shared/pipes';
import { detalleDeError } from '../../shared/errores-ui';
import { AbonoFleteFormDialog } from './abono-flete-form.dialog';
import { AbonosFleteListDialog } from './abonos-flete-list.dialog';
import { ProductosFlete } from './productos-flete';
import { ViajesService } from './viajes.service';

export interface CarteraClienteDetalleData {
  /** Fila de la cartera: identifica al cliente (del directorio o por nombre). */
  cliente: CarteraFleteCliente;
}

/**
 * Detalle de la cartera de un cliente: sus fletes por cobrar, con abono desde
 * aquí mismo (el cobro llega después del viaje) y salto al viaje de origen.
 * Cierra devolviendo true si hubo abonos, para que la cartera se recargue.
 */
@Component({
  selector: 'app-cartera-cliente-detalle',
  // La clase le da al diálogo el aspecto de «hoja inferior» en el celular (_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  imports: [
    DatePipe, MatDialogModule, MatButtonModule, MatIconModule, MatMenuModule, MatTableModule,
    MatProgressBarModule, MatTooltipModule, EstadoChip, MoneyPipe, CantidadPipe,
    HasPermissionDirective, ProductosFlete,
  ],
  template: `
    <h2 mat-dialog-title>Cartera de {{ data.cliente.cliente_nombre }}</h2>
    <mat-dialog-content>
      @if (cargando()) {
        <mat-progress-bar mode="indeterminate" />
      }

      @if (errorCarga(); as error) {
        <div class="error-state" role="alert">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          <p>{{ error }}</p>
          <button mat-stroked-button type="button" (click)="cargar()">
            <mat-icon>refresh</mat-icon> Reintentar
          </button>
        </div>
      }

      <!-- Todas las cifras CON centavos cuando los tienen (money: true), como el detalle del viaje: un
           flete por kilo los tiene, y redondeados al peso los renglones no sumaban los totales ni
           «kilos × tarifa» daba el valor que se ve. -->
      @if (detalle(); as d) {
        @if (d.servicios.length > 0) {
          <!-- Lo primero que se ve es lo que debe el cliente (por cobrar); debajo, de dónde sale: el
               valor de estos fletes menos lo cobrado (el servidor calcula saldo = facturado − abonado,
               así que cuadra al centavo). Si no ha abonado nada esa línea no se escribe: diría
               «cobrado $ 0» y un valor igual a lo por cobrar, la misma cifra dos veces. Sin recuadros
               ni rojo: el diálogo ya es la caja, y deber un flete no es una cifra «mala». Sin fletes no
               se pinta: serían tres ceros sobre «ya no debe fletes». -->
          <div class="resumen">
            <span class="etq">Por cobrar</span>
            <span class="saldo">{{ d.saldo | money: true }}</span>
            @if (!esCero(d.total_abonado)) {
              <span class="desglose">
                Valor de los fletes {{ d.total_facturado | money: true }} · cobrado {{ d.total_abonado | money: true }}
              </span>
            }
          </div>

          <!-- En el celular cada flete es una ficha (ver los estilos de abajo y _transporte-movil.scss):
               la descripción y el estado arriba, lo por cobrar grande, el viaje y el cobro, una cifra por
               renglón y al pie los botones. En escritorio las clases no hacen nada. -->
          <div class="pagina-transporte">
            <div class="table-card fichas">
              <table mat-table [dataSource]="d.servicios">
                <ng-container matColumnDef="viaje">
                  <th mat-header-cell *matHeaderCellDef>Viaje</th>
                  <td mat-cell *matCellDef="let fila" class="flete-mitad" [attr.data-label]="'Viaje'">
                    Nº {{ fila.viaje_numero }}
                    <span class="nota">{{ fila.viaje_fecha | date: 'dd/MM/yyyy' }}</span>
                  </td>
                </ng-container>

                <ng-container matColumnDef="descripcion">
                  <th mat-header-cell *matHeaderCellDef>Descripción</th>
                  <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'Descripción'">
                    {{ fila.descripcion }}
                    <span class="nota">{{ fila.sentido === 'ida' ? 'Ida' : 'Regreso' }}</span>
                  </td>
                </ng-container>

                <ng-container matColumnDef="cobro">
                  <th mat-header-cell *matHeaderCellDef>Cobro</th>
                  <td
                    mat-cell
                    *matCellDef="let fila"
                    class="flete-mitad"
                    [class.f-completa]="fila.tipo_cobro !== 'por_kilo' && !!fila.lineas?.length"
                    [attr.data-label]="fila.tipo_cobro !== 'por_kilo' && fila.lineas?.length ? 'Productos' : 'Cobro'"
                  >
                    @if (fila.tipo_cobro === 'por_kilo') {
                      {{ fila.kilos | cantidad: 'kg' : 2 }} × {{ fila.tarifa_kilo | money: true }}
                    } @else if (fila.lineas?.length) {
                      <app-productos-flete [lineas]="fila.lineas" />
                    } @else {
                      Precio fijo
                    }
                  </td>
                </ng-container>

                <ng-container matColumnDef="valor">
                  <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                  <td mat-cell *matCellDef="let fila" class="num f-linea" [attr.data-label]="'Valor'">{{ fila.valor_total | money: true }}</td>
                </ng-container>

                <!-- En la ficha del celular «Cobrado $ 0» no se pinta: el chip ya dice «Pendiente» y lo
                     por cobrar es todo el valor. En la tabla la columna de plata se queda. -->
                <ng-container matColumnDef="abonado">
                  <th mat-header-cell *matHeaderCellDef class="num">Cobrado</th>
                  <td mat-cell *matCellDef="let fila" class="num f-linea" [class.f-vacia]="esCero(fila.abonado)" [attr.data-label]="'Cobrado'">{{ fila.abonado | money: true }}</td>
                </ng-container>

                <ng-container matColumnDef="saldo">
                  <th mat-header-cell *matHeaderCellDef class="num">Por cobrar</th>
                  <td mat-cell *matCellDef="let fila" class="num f-grande flete-saldo" [attr.data-label]="'Por cobrar'">{{ fila.saldo | money: true }}</td>
                </ng-container>

                <ng-container matColumnDef="estado">
                  <th mat-header-cell *matHeaderCellDef>Estado</th>
                  <td mat-cell *matCellDef="let fila" class="f-estado" [attr.data-label]="'Estado'"><app-estado-chip [estado]="fila.estado" /></td>
                </ng-container>

                <!-- Abonar es lo que se viene a hacer aquí: va a la vista y con su nombre. Ver los abonos
                     y abrir el viaje, menos usados, van en el menú «⋮» (como en el detalle del viaje). -->
                <ng-container matColumnDef="acciones">
                  <th mat-header-cell *matHeaderCellDef class="col-acciones"></th>
                  <td mat-cell *matCellDef="let fila" class="col-acciones">
                    @if (puedeAbonar(fila)) {
                      <button
                        mat-stroked-button
                        type="button"
                        class="btn-abonar"
                        *hasPermission="'transporte:crear'"
                        [attr.aria-label]="'Abonar al flete «' + fila.descripcion + '» del viaje Nº ' + fila.viaje_numero"
                        (click)="abonar(fila)"
                      >
                        <mat-icon>payments</mat-icon> Abonar
                      </button>
                    }
                    <button
                      mat-icon-button
                      type="button"
                      matTooltip="Más acciones"
                      [attr.aria-label]="'Más acciones del flete «' + fila.descripcion + '» del viaje Nº ' + fila.viaje_numero"
                      [matMenuTriggerFor]="menuFlete"
                      [matMenuTriggerData]="{ fila: fila }"
                    >
                      <mat-icon>more_vert</mat-icon>
                    </button>
                  </td>
                </ng-container>

                <tr mat-header-row *matHeaderRowDef="columnas"></tr>
                <tr mat-row *matRowDef="let fila; columns: columnas"></tr>
              </table>
            </div>
          </div>
        } @else if (!cargando()) {
          <div class="empty-state">
            <mat-icon>account_balance_wallet</mat-icon>
            <p>Este cliente ya no debe fletes</p>
          </div>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="cerrar()">Cerrar</button>
    </mat-dialog-actions>

    <!-- El menú «⋮» de cada flete, a nivel raíz para que su referencia se vea desde la tabla. Las
         dos opciones se ven siempre, como cuando eran iconos sueltos. -->
    <mat-menu #menuFlete="matMenu" aria-label="Más acciones del flete">
      <ng-template matMenuContent let-fila="fila">
        <button mat-menu-item type="button" (click)="verAbonos(fila)">
          <mat-icon>receipt_long</mat-icon> Ver abonos ({{ fila.abonos?.length ?? 0 }})
        </button>
        <button mat-menu-item type="button" (click)="irAlViaje(fila)">
          <mat-icon>open_in_new</mat-icon> Abrir el viaje Nº {{ fila.viaje_numero }}
        </button>
      </ng-template>
    </mat-menu>
  `,
  styles: `
    table { width: 100%; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }

    // «Abonar» y el «⋮»: la columna toma solo lo que necesitan, sin partirlos en dos renglones (con
    // .table-card delante para ganarle a los 110 px fijos de styles.scss).
    .table-card .col-acciones { width: 1%; text-align: right; white-space: nowrap; }
    .btn-abonar { margin-right: 4px; }
    // Un botón con texto y uno de icono en la misma celda se alinean por la línea base del texto, y
    // el «⋮» quedaba unos píxeles más arriba que «Abonar». Centrados, quedan a la misma altura. (En
    // el celular la celda es flex y esto no aplica.)
    .table-card td.col-acciones button { vertical-align: middle; }

    // En el PC «Abonar» va sin el dibujo, como en el detalle del viaje: una columna de botones con
    // icono pesaba más que las cifras, y el ancho que libera es para la descripción y el cobro. En
    // el celular el icono se queda (es el botón del pie de la ficha).
    // Ocho columnas comparten unos 850 px: con los 16 px por lado que trae cada celda, «Carga de
    // queso» y «76 kg × $ 1.200» se partían en dos renglones y cada flete ocupaba tres. Con 8 px
    // caben, y el respiro de arriba y abajo evita que un flete con productos toque las rayas.
    @media (min-width: 701px) {
      .btn-abonar { min-width: 0; padding: 0 12px; }
      .btn-abonar mat-icon { display: none; }
      .table-card th.mat-mdc-header-cell,
      .table-card td.mat-mdc-cell { padding-left: 8px; padding-right: 8px; }
      .table-card td.mat-mdc-cell { padding-top: 8px; padding-bottom: 8px; }
      .table-card th.mat-mdc-header-cell:first-child,
      .table-card td.mat-mdc-cell:first-child { padding-left: 16px; }
    }

    .nota {
      display: block;
      font-size: 0.72rem;
      color: var(--mat-sys-on-surface-variant);
    }

    // ------------------------------------------------------------- resumen
    // Lo que debe el cliente, grande, y debajo de dónde sale, en letra pequeña. Sin recuadros: el
    // diálogo ya es la caja.
    .resumen {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 4px 0 16px;

      .etq { font-size: 0.82rem; color: var(--mat-sys-on-surface-variant); }
      .saldo {
        font-size: 1.6rem;
        font-weight: 600;
        line-height: 1.2;
        letter-spacing: -0.01em;
        font-variant-numeric: tabular-nums;
      }
      .desglose {
        font-size: 0.85rem;
        color: var(--mat-sys-on-surface-variant);
        font-variant-numeric: tabular-nums;
      }
    }

    @media (max-width: 700px) {
      .resumen { margin-bottom: 14px; }
      .resumen .saldo { font-size: 1.4rem; overflow-wrap: anywhere; }

      /* Fichas: dentro del diálogo la superficie ya es la de las tarjetas, así que cada ficha sube
         un tono para distinguirse. El saldo va grande justo bajo la descripción y el estado. */
      :host .table-card.fichas tr.mat-mdc-row { background: var(--mat-sys-surface-container); }
      :host .table-card td.mat-mdc-cell.flete-saldo { order: -1; }
      :host .table-card td.mat-mdc-cell.f-titulo { font-size: 1.02rem; }
      :host .table-card .nota { font-size: 0.78rem; font-weight: 400; }

      /* Al pie de la ficha: «Abonar» con su nombre y el «⋮», a la derecha y del alto del dedo. */
      :host .table-card td.mat-mdc-cell.col-acciones { gap: 8px; }
      :host .table-card .btn-abonar { margin-right: 0; }
    }
  `,
})
export class CarteraClienteDetalleDialog {
  private readonly servicio = inject(ViajesService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogRef = inject(MatDialogRef<CarteraClienteDetalleDialog>);
  private readonly snackbar = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly data = inject<CarteraClienteDetalleData>(MAT_DIALOG_DATA);

  readonly columnas = [
    'viaje', 'descripcion', 'cobro', 'valor', 'abonado', 'saldo', 'estado', 'acciones',
  ];
  readonly detalle = signal<CarteraFleteDetalle | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  /** True si se registró o eliminó algún abono: la cartera debe recargarse. */
  readonly huboCambios = signal(false);

  constructor() {
    // Se controla el cierre manualmente para devolver siempre `huboCambios`
    // aunque el usuario cierre con Escape o clic en el fondo.
    this.dialogRef.disableClose = true;
    this.dialogRef.backdropClick().pipe(takeUntilDestroyed()).subscribe(() => this.cerrar());
    this.dialogRef.keydownEvents().pipe(takeUntilDestroyed()).subscribe((evento) => {
      if (evento.key === 'Escape') this.cerrar();
    });
    this.cargar();
  }

  cerrar(): void {
    this.dialogRef.close(this.huboCambios());
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      // El backend exige cliente_id O cliente_nombre (los ocasionales no tienen id).
      const cliente = this.data.cliente;
      const params = cliente.cliente_id
        ? { cliente_id: cliente.cliente_id }
        : { cliente_nombre: cliente.cliente_nombre };
      this.detalle.set(await firstValueFrom(this.servicio.carteraDetalle(params)));
    } catch (err) {
      this.detalle.set(null);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudo cargar el detalle de la cartera. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  /** Una cifra en cero: ese renglón no se escribe (no cambia ninguna suma). */
  esCero(monto: Monto): boolean {
    return Number(monto) === 0;
  }

  puedeAbonar(servicioFlete: CarteraFleteServicio): boolean {
    return (
      ['pendiente', 'parcial'].includes(servicioFlete.estado) &&
      Number(servicioFlete.saldo) > 0
    );
  }

  abonar(servicioFlete: CarteraFleteServicio): void {
    this.dialog
      .open(AbonoFleteFormDialog, {
        data: {
          servicioId: servicioFlete.id,
          titulo: `Abono al flete "${servicioFlete.descripcion}"`,
          saldo: servicioFlete.saldo,
        },
        width: '520px',
      })
      .afterClosed()
      .subscribe((guardado) => {
        if (guardado) {
          this.huboCambios.set(true);
          this.snackbar.open('Abono registrado', 'OK', { duration: 3000 });
          this.cargar();
        }
      });
  }

  verAbonos(servicioFlete: CarteraFleteServicio): void {
    this.dialog
      .open(AbonosFleteListDialog, {
        data: {
          titulo: `Abonos de "${servicioFlete.descripcion}"`,
          servicioId: servicioFlete.id,
          abonos: servicioFlete.abonos,
        },
        width: '640px',
      })
      .afterClosed()
      .subscribe((cambiado) => {
        if (cambiado) {
          this.huboCambios.set(true);
          this.cargar();
        }
      });
  }

  /** Salta al detalle del viaje de origen del flete (y cierra este diálogo). */
  irAlViaje(servicioFlete: CarteraFleteServicio): void {
    this.cerrar();
    this.router.navigate(['/transporte/viajes', servicioFlete.viaje_id]);
  }
}
