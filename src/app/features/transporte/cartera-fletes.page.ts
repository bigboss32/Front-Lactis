import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';

import { CarteraFleteCliente, Monto } from '../../core/models';
import { PageHeader } from '../../shared/page-header';
import { MoneyPipe } from '../../shared/pipes';
import { detalleDeError } from '../../shared/errores-ui';
import { sumarMontos } from './caja-calculos';
import { ESTILOS_CIFRAS, ESTILOS_TABLAS } from './estilos-transporte';
import { CarteraClienteDetalleDialog } from './cartera-cliente-detalle.dialog';
import { ViajesService } from './viajes.service';

/** Lo que cada cliente debe de fletes: la cartera de fletes por cobrar (clon de la cartera de ventas). */
@Component({
  selector: 'app-cartera-fletes',
  imports: [
    MatCardModule, MatTableModule, MatButtonModule, MatIconModule,
    MatProgressBarModule, MatTooltipModule, PageHeader, MoneyPipe,
  ],
  template: `
    <div class="page pagina-transporte">
      <!-- El subtítulo dice el siguiente paso (abrir un cliente): en el celular la flechita de la ficha
           sola no lo dice, y el tooltip de la fila no se ve. Solo cuando hay clientes que abrir: sobre
           «Ningún cliente debe fletes» (o un error) no habría a cuál. -->
      <app-page-header
        titulo="Cartera de fletes"
        [subtitulo]="filas().length > 0 ? 'Abra un cliente para ver sus fletes por cobrar' : undefined"
      />

      <!-- Las tres cifras de la cartera de un vistazo; el detalle por cliente va abajo. Solo la
           etiqueta y la cifra: la línea que llevaban debajo repetía la etiqueta con otras palabras.
           En el celular «Por cobrar» (la plata) toma el ancho completo y las otras dos van de a dos. -->
      @if (!errorCarga() && filas().length > 0) {
        <div class="kpi-grid">
          <mat-card class="total-card kpi-ancho">
            <p class="titulo">Por cobrar</p>
            <p class="valor">{{ totalSaldo() | money: true }}</p>
          </mat-card>
          <mat-card class="total-card">
            <p class="titulo">Clientes que deben</p>
            <p class="valor">{{ filas().length }}</p>
          </mat-card>
          <mat-card class="total-card">
            <p class="titulo">Fletes por cobrar</p>
            <p class="valor">{{ fletesPendientes() }}</p>
          </mat-card>
        </div>
      }

      <!-- Las cifras van CON centavos cuando los tienen (money: true): un flete por kilo los tiene
           (1.234,57 kg × $150), y redondeando cada renglón al peso la columna dejaba de sumar el
           Total.
           Las clases f-* y cartera-* acomodan cada cliente como ficha en el celular (ver los estilos
           de abajo y _transporte-movil.scss): el nombre arriba, el saldo grande debajo y luego una
           cifra por renglón. La ficha entera abre el detalle (también con Enter desde el teclado), y la
           flechita del borde lo dice. En
           escritorio no hacen nada. -->
      <mat-card class="table-card fichas alto-limitado">
        @if (cargando()) {
          <mat-progress-bar mode="indeterminate" />
        }

        <!-- La tabla se oculta si la consulta falló: una tabla con solo el
             encabezado se lee igual que "no hay nada", que es justo lo que hay
             que evitar aquí. -->
        @if (!errorCarga()) {
          <!-- .zona-tabla es lo único que se desplaza: el encabezado fijo necesita
               un antecesor con scroll al que pegarse. -->
          <div class="zona-tabla">
            <table mat-table [dataSource]="filas()">
              <!-- Casi todos los clientes que deben son del directorio (el ocasional paga de contado),
                   así que se marca la excepción —el ocasional, agrupado por el nombre escrito— en vez
                   de poner un icono en cada renglón. Es la misma palabra del formulario del flete. -->
              <ng-container matColumnDef="cliente">
                <th mat-header-cell *matHeaderCellDef>Cliente</th>
                <td mat-cell *matCellDef="let fila" class="f-titulo" [attr.data-label]="'Cliente'">
                  {{ fila.cliente_nombre }}
                  @if (!fila.cliente_id) {
                    <span class="nota-ocasional">Ocasional</span>
                  }
                </td>
                <td mat-footer-cell *matFooterCellDef>Total</td>
              </ng-container>

              <ng-container matColumnDef="servicios_pendientes">
                <th mat-header-cell *matHeaderCellDef class="num">Fletes por cobrar</th>
                <td mat-cell *matCellDef="let fila" class="num f-linea" [attr.data-label]="'Fletes por cobrar'">{{ fila.servicios_pendientes }}</td>
                <td mat-footer-cell *matFooterCellDef></td>
              </ng-container>

              <ng-container matColumnDef="total_facturado">
                <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
                <td mat-cell *matCellDef="let fila" class="num f-linea" [attr.data-label]="'Valor'">{{ fila.total_facturado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef></td>
              </ng-container>

              <ng-container matColumnDef="total_abonado">
                <th mat-header-cell *matHeaderCellDef class="num">Cobrado</th>
                <!-- En la ficha del celular «Cobrado $ 0» no dice nada (lo por cobrar ya es todo el
                     valor) y no se pinta; en la tabla la columna de plata se queda. -->
                <td mat-cell *matCellDef="let fila" class="num f-linea" [class.f-vacia]="esCero(fila.total_abonado)" [attr.data-label]="'Cobrado'">{{ fila.total_abonado | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef></td>
              </ng-container>

              <ng-container matColumnDef="saldo">
                <th mat-header-cell *matHeaderCellDef class="num">Por cobrar</th>
                <td mat-cell *matCellDef="let fila" class="num f-grande" [attr.data-label]="'Por cobrar'">{{ fila.saldo | money: true }}</td>
                <td mat-footer-cell *matFooterCellDef class="num">{{ totalSaldo() | money: true }}</td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columnas; sticky: true"></tr>
              <tr
                mat-row
                *matRowDef="let fila; columns: columnas"
                class="fila-click"
                tabindex="0"
                matTooltip="Ver los fletes por cobrar"
                [attr.aria-label]="'Ver los fletes por cobrar de ' + fila.cliente_nombre"
                (click)="abrirDetalle(fila)"
                (keydown.enter)="abrirDetalle(fila)"
              ></tr>
              <!-- El pie va SIEMPRE presente, nunca dentro de un @if: MatTable
                   registra las definiciones de fila en el primer render y no
                   vuelve a pintar el <tfoot> si la definición aparece después,
                   así que el "Total" no se pintaba jamás y el dueño tenía que
                   sumar de cabeza. Cuando no hay filas se oculta con [hidden]
                   (CSS), que no toca el registro de la definición. -->
              <tr mat-footer-row class="pie-linea" *matFooterRowDef="columnas; sticky: true" [hidden]="filas().length === 0"></tr>
            </table>
          </div>
        }

        @if (errorCarga(); as error) {
          <div class="error-state" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <p>{{ error }}</p>
            <p class="aclara">Esto no quiere decir que no le deban: la consulta no alcanzó a llegar.</p>
            <button mat-stroked-button type="button" (click)="cargar()">
              <mat-icon>refresh</mat-icon> Reintentar
            </button>
          </div>
        }

        <!-- El estado vacío solo cuando de verdad se consultó y no había nada. -->
        @if (!cargando() && !errorCarga() && filas().length === 0) {
          <div class="empty-state">
            <mat-icon>account_balance_wallet</mat-icon>
            <p>Ningún cliente debe fletes</p>
          </div>
        }
      </mat-card>
    </div>
  `,
  styles: [ESTILOS_CIFRAS, ESTILOS_TABLAS, `
    .mat-mdc-footer-cell { font-weight: 600; }

    .fila-click { cursor: pointer; }
    /* Con el teclado (Tab) se ve en qué cliente se está antes de pulsar Enter. */
    .fila-click:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: -2px; }
    /* Solo donde hay cursor: en pantalla táctil el «hover» se queda pegado tras tocar una ficha. */
    @media (hover: hover) {
      .fila-click:hover td { background: color-mix(in srgb, currentColor 5%, transparent); }
    }

    /* «Ocasional»: texto pequeño y atenuado bajo el nombre, sin fondo (no es un estado). */
    .nota-ocasional {
      display: block;
      font-size: 0.75rem;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }

    // El atributo [hidden] lo esconde el navegador con display:none, pero
    // cualquier regla de Material sobre la fila gana por especificidad. Se
    // reafirma aquí para que ocultar el pie sin filas funcione siempre.
    tr[hidden] { display: none; }

    @media (max-width: 700px) {
      /* El nombre deja libre la última columna para la flechita que dice «toque para abrir». */
      :host .table-card td.mat-mdc-cell.f-titulo { grid-column: span 5; }
      :host .table-card tr.mat-mdc-row::after {
        content: '';
        grid-column: 6;
        grid-row: 1;
        align-self: center;
        justify-self: end;
        width: 24px;
        height: 24px;
        background-color: var(--mat-sys-on-surface-variant);
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'/%3E%3C/svg%3E") center / contain no-repeat;
        mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'/%3E%3C/svg%3E") center / contain no-repeat;
      }
      :host .table-card td.mat-mdc-cell.f-titulo { font-size: 1.1rem; }
    }
  `],
})
export class CarteraFletesPage implements OnInit {
  private readonly servicio = inject(ViajesService);
  private readonly dialog = inject(MatDialog);

  readonly columnas = ['cliente', 'servicios_pendientes', 'total_facturado', 'total_abonado', 'saldo'];
  readonly filas = signal<CarteraFleteCliente[]>([]);
  readonly cargando = signal(false);
  /**
   * Mensaje de la consulta fallida. Mientras esté puesto NO se muestra el estado
   * vacío: "Ningún cliente debe fletes" sobre un fallo de red es una
   * mentira sobre la plata que le deben, y el usuario decide cobros con eso.
   */
  readonly errorCarga = signal<string | null>(null);

  /** Suma exacta en centavos: el Total y la tarjeta «Por cobrar» son la suma de la columna «Por cobrar». */
  readonly totalSaldo = computed(() => sumarMontos(this.filas().map((fila) => fila.saldo)));

  readonly fletesPendientes = computed(() =>
    this.filas().reduce((acum, fila) => acum + Number(fila.servicios_pendientes), 0),
  );

  /** Una cifra en cero: en la ficha del celular ese renglón no se pinta (no cambia ninguna suma). */
  esCero(monto: Monto): boolean {
    return Number(monto) === 0;
  }

  ngOnInit(): void {
    this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set(null);
    try {
      const cartera = await firstValueFrom(this.servicio.cartera());
      this.filas.set([...cartera].sort((a, b) => Number(b.saldo) - Number(a.saldo)));
    } catch (err) {
      // Se borran los saldos anteriores a propósito: si la recarga falló, las
      // cifras de la pantalla ya no se pueden confirmar y cobrar sobre un saldo
      // viejo es el mismo error que cobrar sobre uno inventado.
      this.filas.set([]);
      this.errorCarga.set(
        detalleDeError(
          err,
          'No se pudo cargar la cartera de fletes. Revise la conexión e intente de nuevo.',
        ),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  abrirDetalle(fila: CarteraFleteCliente): void {
    this.dialog
      .open(CarteraClienteDetalleDialog, {
        data: { cliente: fila },
        width: '900px',
        // Material recorta todo diálogo a 560 px aunque se pidan 900: la tabla de fletes no cabía y
        // el saldo, el estado y «Abonar» quedaban escondidos a la derecha. `dialogo-detalle` sube el
        // tope (styles.scss); en el celular manda la hoja inferior de _transporte-dialogos.scss.
        panelClass: 'dialogo-detalle',
        // Es una consulta, no un formulario: el foco va al diálogo y no al primer «Abonar», que se
        // veía resaltado como si ya estuviera escogido.
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((cambiado) => {
        if (cambiado) this.cargar();
      });
  }
}
