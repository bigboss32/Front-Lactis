import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { Pagador, Vehiculo, VehiculoGasto, ViajeDetalle } from '../../core/models';
import { dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { pesosExactos } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SelectBuscable } from '../../shared/select-buscable';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { aNumero, centavos, cuerpoPagador, normalizarPagador } from './caja-calculos';
import { PagadorCampos } from './pagador-campos';
import {
  CATEGORIA_CUOTA,
  CATEGORIAS_GASTO_VEHICULO,
  ETIQUETAS_CATEGORIA_GASTO,
  TransporteGastosService,
} from './transporte-gastos.service';
import { VehiculosService } from './vehiculos.service';
import { ViajesService } from './viajes.service';

export interface VehiculoGastoFormData {
  /** Viaje al que se ata el gasto (registro desde el detalle del viaje). */
  viaje?: ViajeDetalle;
  /**
   * Gasto general del vehículo, sin viaje (desde la ficha del vehículo o el filtro de la lista).
   * Si no llega ni este ni el viaje ni el gasto, el formulario pregunta el vehículo.
   */
  vehiculoId?: string;
  /** Gasto a editar; si falta, se crea uno nuevo. */
  item?: VehiculoGasto;
  /**
   * «Pagar cuota»: el gasto general nuevo llega listo como «Cuota de la turbo», con el valor de la
   * cuota del vehículo (si lo tiene) y el mes en el concepto. Todo se puede cambiar antes de guardar.
   */
  cuota?: { valor: number | null; concepto: string };
}

/**
 * Registra o edita un gasto del vehículo (combustible, peajes…). Los documentos
 * legales (SOAT, seguro, impuestos) NO se registran aquí: tienen su propio
 * módulo con alertas de vencimiento y su propio renglón en el resumen.
 * Tras guardar ofrece adjuntar el recibo (dos fases, patrón de gastos).
 */
@Component({
  selector: 'app-vehiculo-gasto-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatIconModule, MatDatepickerModule,
    MilesInputDirective, SelectBuscable, SpinnerBoton, PagadorCampos,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>
      {{ data.item ? 'Editar gasto' : (data.viaje ? 'Nuevo gasto del viaje Nº ' + data.viaje.numero : (data.cuota ? 'Pagar cuota de la turbo' : 'Nuevo gasto general')) }}
    </h2>
    <mat-dialog-content>
      @if (!gastoGuardado()) {
        <!-- Un gasto NUEVO de un viaje: lo que el conductor paga con la plata de viáticos se anota
             en «Viáticos del viaje». Arriba, antes de la categoría: si se anota aquí, la plata se
             cuenta dos veces (ya salió de la caja con la entrega). -->
        @if (pistaViaticos(); as pista) {
          <div class="pista-viaticos" role="note">
            <p>{{ pista }}</p>
            <button mat-stroked-button type="button" (click)="irAViaticos()">Ir a «Viáticos del viaje»</button>
          </div>
        }
        <form [formGroup]="form" class="form-grid" id="form-gasto-vehiculo" (ngSubmit)="guardar()">
          @if (mostrarVehiculo()) {
            <app-select-buscable
              class="full"
              formControlName="vehiculo_id"
              [opciones]="opcionesVehiculos()"
              label="Vehículo"
            />
          }
          <!-- Sin pistas de «Opcional»: lo obligatorio ya lleva su asterisco. En el celular van de a
               dos (clase «mitad») las parejas cortas: fecha y categoría, valor y odómetro. -->
          <mat-form-field class="mitad">
            <mat-label>Fecha</mat-label>
            <input matInput [matDatepicker]="pFecha" (click)="pFecha.open()" formControlName="fecha" required />
            <mat-datepicker-toggle matSuffix [for]="pFecha" />
            <mat-datepicker #pFecha />
          </mat-form-field>
          <mat-form-field class="mitad">
            <mat-label>Categoría</mat-label>
            <mat-select formControlName="categoria" required>
              @for (categoria of categorias; track categoria) {
                <mat-option [value]="categoria">{{ etiquetas[categoria] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="full">
            <mat-label>Concepto</mat-label>
            <input matInput formControlName="concepto" maxlength="200" cdkFocusInitial />
          </mat-form-field>
          <mat-form-field class="mitad">
            <mat-label>Valor</mat-label>
            <input matInput type="text" inputmode="numeric" appMiles formControlName="valor" required />
            <span matTextPrefix>$&nbsp;</span>
          </mat-form-field>
          <mat-form-field class="mitad">
            <mat-label>Odómetro</mat-label>
            <!-- appMiles y no type="number": en un campo numérico nativo «130.000» se lee 130 km. -->
            <input matInput type="text" inputmode="numeric" appMiles formControlName="odometro" />
            <span matTextSuffix>km</span>
          </mat-form-field>
          <app-pagador-campos
            [pagadoPor]="form.controls.pagado_por"
            [nombre]="form.controls.pagado_por_nombre"
            [vehiculoId]="vehiculoDelGasto()"
            [conductorDelViaje]="data.viaje?.conductor_nombre ?? null"
          />
        </form>
      } @else {
        <p>Gasto guardado. Si lo desea, adjunte el recibo o soporte:</p>
        <input type="file" accept="image/*,.pdf" (change)="seleccionarArchivo($event)" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!gastoGuardado()) {
        <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
        <button
          mat-flat-button
          type="submit"
          form="form-gasto-vehiculo"
          [disabled]="form.invalid || guardando()"
        >
          @if (guardando()) {
            <app-spinner-boton /> Guardando…
          } @else {
            Guardar
          }
        </button>
      } @else {
        <button mat-button type="button" (click)="finalizar()">Omitir</button>
        <button
          mat-flat-button
          type="button"
          [disabled]="!archivo() || subiendo()"
          (click)="subirAdjunto()"
        >
          <!-- El icono/spinner va SOLO en su rama: si comparte raíz con el texto,
               MatButton no lo proyecta en su ranura de icono (NG8011). -->
          @if (subiendo()) {
            <app-spinner-boton />
          } @else {
            <mat-icon>attach_file</mat-icon>
          }
          {{ subiendo() ? 'Subiendo adjunto…' : 'Subir adjunto' }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .pista-viaticos {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin: 0 0 14px;
      padding: 10px 14px;
      border-radius: 12px;
      border-left: 4px solid var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
      font-size: 0.86rem;
      line-height: 1.4;
    }
    .pista-viaticos p { flex: 1 1 260px; margin: 0; }
  `,
})
export class VehiculoGastoFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly gastosService = inject(TransporteGastosService);
  private readonly viajesService = inject(ViajesService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialogRef = inject(MatDialogRef<VehiculoGastoFormDialog>);
  private readonly snackbar = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly data = inject<VehiculoGastoFormData>(MAT_DIALOG_DATA);
  /**
   * Un gasto NUEVO de un viaje no ofrece «Viáticos»: esa plata se anota en «Viáticos del viaje».
   * Los gastos generales (sin viaje) la siguen ofreciendo, y al editar uno viejo se conserva. Con un
   * servidor de antes de los viáticos (el viaje no trae `viaticos_entregados`) no hay esa pantalla:
   * todo queda como antes.
   */
  private readonly nuevoDeViaje =
    !!this.data.viaje && !this.data.item && this.data.viaje.viaticos_entregados !== undefined;
  /**
   * La cuota de la turbo es un gasto general: en un viaje no se ofrece (el servidor la rechaza con
   * «La cuota de la turbo es un gasto general del vehículo: no va en un viaje»).
   */
  private readonly deViaje = !!this.data.viaje || !!this.data.item?.viaje_id;
  readonly categorias: readonly string[] = CATEGORIAS_GASTO_VEHICULO.filter(
    (c) => !(this.nuevoDeViaje && c === 'viaticos') && !(this.deViaje && c === CATEGORIA_CUOTA),
  );
  /**
   * La pista de arriba en un gasto nuevo de un viaje (null = no sale: sin viaje, al editar, o con un
   * servidor de antes de los viáticos, que no tendría esa pantalla). Con plata sin gastar se dice
   * cuánta, «según lo anotado».
   */
  readonly pistaViaticos = computed<string | null>(() => {
    const viaje = this.data.viaje;
    if (!this.nuevoDeViaje || !viaje) return null;
    const sinGastar = centavos(aNumero(viaje.viaticos_por_devolver));
    if (sinGastar > 0) {
      const quien = viaje.conductor_nombre?.trim() || 'el conductor';
      return (
        `Según lo anotado, ${quien} tiene ${pesosExactos(sinGastar / 100)} de viáticos sin gastar. ` +
        'Si pagó este gasto con esa plata, anótelo en «Viáticos del viaje», no aquí: aquí se ' +
        'contaría dos veces.'
      );
    }
    return '¿Viáticos del conductor (almuerzo, hotel…)? Se anotan aparte, en «Viáticos del viaje».';
  });
  readonly etiquetas = ETIQUETAS_CATEGORIA_GASTO;
  readonly guardando = signal(false);
  readonly gastoGuardado = signal<VehiculoGasto | null>(null);
  readonly archivo = signal<File | null>(null);
  readonly subiendo = signal(false);

  /**
   * El vehículo solo se pregunta cuando no llega de ninguna parte: ni del viaje, ni del gasto que
   * se edita, ni de la ficha del vehículo o del filtro de la lista (con el filtro en «Todos»).
   * Sin él el servidor rechaza el gasto.
   */
  readonly pideVehiculo = !this.data.viaje && !this.data.item && !this.data.vehiculoId;
  readonly vehiculos = signal<Vehiculo[]>([]);

  readonly opcionesVehiculos = computed(() =>
    this.vehiculos().map((v) => ({
      id: v.id,
      nombre: v.nombre ? `${v.placa} — ${v.nombre}` : v.placa,
    })),
  );

  readonly form = this.fb.group({
    vehiculo_id: [
      (this.data.viaje?.vehiculo_id ??
        this.data.item?.vehiculo_id ??
        this.data.vehiculoId ??
        null) as string | null,
      this.pideVehiculo ? [Validators.required] : [],
    ],
    fecha: [
      this.data.item ? (isoToDate(this.data.item.fecha) ?? hoyDate()) : hoyDate(),
      Validators.required,
    ],
    categoria: [
      this.data.item?.categoria ?? (this.data.cuota ? CATEGORIA_CUOTA : ''),
      Validators.required,
    ],
    concepto: [this.data.item?.concepto ?? this.data.cuota?.concepto ?? ''],
    valor: [
      Number(this.data.item?.valor ?? this.data.cuota?.valor ?? 0),
      [Validators.required, Validators.min(1)],
    ],
    odometro: [
      (this.data.item?.odometro !== null && this.data.item?.odometro !== undefined
        ? Number(this.data.item.odometro)
        : null) as number | null,
      [Validators.min(0)],
    ],
    pagado_por: [normalizarPagador(this.data.item?.pagado_por) as Pagador],
    pagado_por_nombre: [this.data.item?.pagado_por_nombre ?? ''],
  });

  /**
   * El vehículo del gasto (el que llegó o el elegido): de él salen los choferes y proveedores con
   * deuda que se sugieren como pagadores.
   */
  readonly vehiculoDelGasto = toSignal(this.form.controls.vehiculo_id.valueChanges, {
    initialValue: this.form.controls.vehiculo_id.value,
  });

  /** Ya llegó la lista de vehículos (o falló): hasta entonces no se sabe si hay que preguntar. */
  private readonly vehiculosCargados = signal(false);

  /**
   * Cuando hay que preguntar el vehículo, el campo solo se pinta si hay de dónde escoger: con uno
   * solo activo (el caso real: la turbo) queda elegido solo, y el valor viaja igual sin mostrarlo.
   * Mientras carga la lista tampoco se pinta, para que no aparezca y desaparezca en un parpadeo.
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.pideVehiculo || !this.vehiculosCargados()) return false;
    const lista = this.vehiculos();
    return !(lista.length === 1 && this.vehiculoDelGasto() === lista[0].id);
  });

  constructor() {
    if (this.pideVehiculo) {
      firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
        (pagina) => {
          this.vehiculos.set(pagina.items);
          if (pagina.items.length === 1 && !this.form.controls.vehiculo_id.value) {
            // Con un solo vehículo (el caso real: la turbo) se preselecciona.
            this.form.controls.vehiculo_id.setValue(pagina.items[0].id);
          }
          this.vehiculosCargados.set(true);
        },
        // Sin la lista no se puede elegir el vehículo: se dice por qué, no un «Sin resultados»,
        // y el campo se muestra igual (vacío) para que se vea qué falta.
        (err: unknown) => {
          this.vehiculosCargados.set(true);
          avisarErrorAlGuardar(this.snackbar, err, 'No fue posible cargar los vehículos');
        },
      );
    }

    protegerCambios(this.dialogRef, () => this.form, {
      // Mientras guarda (o sube el adjunto), tocar afuera o Escape no cierra: cerrar no detiene
      // el envío, y la pantalla de origen se quedaría sin saber que sí se guardó.
      ocupado: () => this.guardando() || this.subiendo(),
      // Ya guardado (fase «adjunte el recibo»): no hay cambios que descartar; se cierra como
      // «guardado» y la pantalla de origen recarga.
      resultadoGuardado: () => (this.gastoGuardado() ? true : undefined),
    });
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const base = {
        fecha: dateToIso(valores.fecha)!,
        categoria: valores.categoria,
        concepto: valores.concepto.trim() || null,
        valor: Number(valores.valor),
        odometro: valores.odometro === null ? null : Number(valores.odometro),
        ...cuerpoPagador(valores.pagado_por, valores.pagado_por_nombre),
      };
      let guardado: VehiculoGasto;
      if (this.data.item) {
        guardado = await firstValueFrom(this.gastosService.update(this.data.item.id, base));
      } else if (this.data.viaje) {
        // Atajo del backend: fija el viaje y su vehículo, sin repetirlos aquí.
        guardado = await firstValueFrom(this.viajesService.agregarGasto(this.data.viaje.id, base));
      } else {
        guardado = await firstValueFrom(
          this.gastosService.create({ ...base, vehiculo_id: valores.vehiculo_id! }),
        );
      }
      this.gastoGuardado.set(guardado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el gasto');
    } finally {
      this.guardando.set(false);
    }
  }

  seleccionarArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    this.archivo.set(input.files?.[0] ?? null);
  }

  async subirAdjunto(): Promise<void> {
    const gasto = this.gastoGuardado();
    const archivo = this.archivo();
    if (!gasto || !archivo) return;
    this.subiendo.set(true);
    try {
      await firstValueFrom(this.gastosService.adjuntar(gasto.id, archivo));
      this.snackbar.open('Adjunto subido', 'OK', { duration: 3000 });
      this.dialogRef.close(true);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible subir el adjunto');
    } finally {
      this.subiendo.set(false);
    }
  }

  finalizar(): void {
    this.dialogRef.close(true);
  }

  /** Cierra sin guardar y va a «Viáticos del viaje» (si escribió algo, pregunta antes). */
  irAViaticos(): void {
    const viaje = this.data.viaje;
    if (!viaje || this.guardando()) return;
    if (this.form.dirty && !confirm('¿Descartar lo que escribió en este gasto?')) return;
    this.dialogRef.close();
    void this.router.navigate(['/transporte/viajes', viaje.id, 'viaticos']);
  }
}
