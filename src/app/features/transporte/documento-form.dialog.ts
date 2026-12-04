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
import { firstValueFrom } from 'rxjs';

import { Pagador, Vehiculo, VehiculoDocumento } from '../../core/models';
import { dateToIso, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SelectBuscable } from '../../shared/select-buscable';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { cuerpoPagador, normalizarPagador } from './caja-calculos';
import { PagadorCampos } from './pagador-campos';
import {
  ETIQUETAS_TIPO_DOCUMENTO,
  TIPOS_DOCUMENTO_VEHICULO,
  VehiculoDocumentosService,
} from './vehiculo-documentos.service';
import { VehiculosService } from './vehiculos.service';

export interface DocumentoFormData {
  /** Documento a editar; si falta, se crea uno nuevo. */
  item?: VehiculoDocumento;
  /** Vehículo preseleccionado (arranque rápido desde otra pantalla). */
  vehiculoId?: string;
}

/**
 * Registra o edita un documento legal del vehículo (SOAT, tecnomecánica…).
 * Renovar = registrar un documento NUEVO: el vencido se conserva como histórico
 * y las alertas solo miran el de vencimiento más reciente por tipo. El valor va
 * al resumen en su propio renglón de documentos, NO como gasto del vehículo
 * (así no se cuenta dos veces). Tras guardar ofrece adjuntar la copia.
 *
 * Los campos van por lo que se lee junto: qué documento (tipo y número), sus dos fechas, cuánto
 * costó y quién puso la plata. A la vista solo quedan las pistas que evitan un error (la fecha de
 * expedición y, al editar, cómo se renueva); cómo cuenta el valor va plegado al final. Con un
 * solo vehículo el campo «Vehículo» no se muestra: ver `mostrarVehiculo`.
 */
@Component({
  selector: 'app-documento-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatIconModule, MatDatepickerModule,
    MilesInputDirective, SelectBuscable, SpinnerBoton, PagadorCampos,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ data.item ? 'Editar documento' : 'Nuevo documento' }}</h2>
    <mat-dialog-content>
      @if (!documentoGuardado()) {
        <form [formGroup]="form" class="form-grid" id="form-documento" (ngSubmit)="guardar()">
          <!-- A lo ancho: así el resto de campos queda en las mismas parejas se vea o no. -->
          @if (mostrarVehiculo()) {
            <app-select-buscable
              class="full"
              formControlName="vehiculo_id"
              [opciones]="opcionesVehiculos()"
              label="Vehículo"
            />
          }
          <mat-form-field>
            <mat-label>Tipo</mat-label>
            <mat-select formControlName="tipo" required>
              @for (tipo of tipos; track tipo) {
                <mat-option [value]="tipo">{{ etiquetasTipo[tipo] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Número</mat-label>
            <!-- El servidor admite hasta 50 caracteres (columna String(50)). Qué número es va como
                 texto de ejemplo dentro del campo, no como un renglón más debajo. -->
            <input
              matInput
              formControlName="numero"
              maxlength="50"
              placeholder="Nº de la póliza o del recibo"
            />
          </mat-form-field>
          <!-- Las dos fechas en la misma fila. «dynamic»: cuando la pista de la expedición ocupa dos
               renglones (la obligatoria dice por qué, con las palabras del servidor) el campo le hace
               sitio, en vez de montarla sobre el campo de abajo. -->
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Fecha de expedición</mat-label>
            <input
              matInput
              [matDatepicker]="pExpedicion"
              (click)="pExpedicion.open()"
              formControlName="fecha_expedicion"
              [required]="expedicionObligatoria()"
            />
            <mat-datepicker-toggle matSuffix [for]="pExpedicion" />
            <mat-datepicker #pExpedicion />
            <!-- Sin esta fecha el documento no tiene día en la cuenta de la turbo: si lo
                 pagó el chofer o la quesera, o quedó fiado, la deuda desaparecería. -->
            <mat-hint>{{ ayudaExpedicion() }}</mat-hint>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Fecha de vencimiento</mat-label>
            <input matInput [matDatepicker]="pVencimiento" (click)="pVencimiento.open()" formControlName="fecha_vencimiento" required />
            <mat-datepicker-toggle matSuffix [for]="pVencimiento" />
            <mat-datepicker #pVencimiento />
            <!-- Solo al editar: ahí es donde se cae en «renovar» cambiándole la fecha al documento
                 viejo (y se perdería el vencido del historial). Al registrar uno nuevo sobra. -->
            @if (data.item) {
              <mat-hint>Para renovar, registre uno nuevo</mat-hint>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Valor</mat-label>
            <input matInput type="text" inputmode="numeric" appMiles formControlName="valor" required />
            <span matTextPrefix>$&nbsp;</span>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Descripción</mat-label>
            <input matInput formControlName="descripcion" maxlength="200" />
          </mat-form-field>
          <app-pagador-campos
            [pagadoPor]="form.controls.pagado_por"
            [nombre]="form.controls.pagado_por_nombre"
            [vehiculoId]="vehiculoElegido()"
          />
        </form>
        <!-- Cómo cuenta el valor: no hace falta leerlo cada vez, pero sigue a mano. -->
        <details class="explicacion">
          <summary>¿Cómo cuenta el valor?</summary>
          <p>
            Como documento, no como gasto del vehículo, el día de la fecha de expedición. Sin esa fecha
            no entra al resumen ni sale de la caja: solo sirve para avisar el vencimiento.
          </p>
        </details>
      } @else {
        <p>Documento guardado. Si lo desea, adjunte la copia (foto o PDF):</p>
        <input type="file" accept="image/*,.pdf" (change)="seleccionarArchivo($event)" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!documentoGuardado()) {
        <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
        <button
          mat-flat-button
          type="submit"
          form="form-documento"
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
    // Cada campo con su alto natural, arriba de su celda. Las dos fechas van en la misma fila y
    // solo una lleva pista: sin esto la rejilla estiraba la otra y su caja salía más alta.
    .form-grid { align-items: start; }
  `,
})
export class DocumentoFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(VehiculoDocumentosService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly dialogRef = inject(MatDialogRef<DocumentoFormDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<DocumentoFormData>(MAT_DIALOG_DATA);
  readonly tipos = TIPOS_DOCUMENTO_VEHICULO;
  readonly etiquetasTipo = ETIQUETAS_TIPO_DOCUMENTO;
  readonly vehiculos = signal<Vehiculo[]>([]);
  readonly guardando = signal(false);
  readonly documentoGuardado = signal<VehiculoDocumento | null>(null);
  readonly archivo = signal<File | null>(null);
  readonly subiendo = signal(false);

  readonly opcionesVehiculos = computed(() =>
    this.vehiculos().map((v) => ({
      id: v.id,
      nombre: v.nombre ? `${v.placa} — ${v.nombre}` : v.placa,
    })),
  );

  readonly form = this.fb.group({
    vehiculo_id: [
      (this.data.item?.vehiculo_id ?? this.data.vehiculoId ?? null) as string | null,
      Validators.required,
    ],
    tipo: [this.data.item?.tipo ?? '', Validators.required],
    numero: [this.data.item?.numero ?? ''],
    descripcion: [this.data.item?.descripcion ?? ''],
    fecha_expedicion: [isoToDate(this.data.item?.fecha_expedicion) as Date | null],
    fecha_vencimiento: [
      isoToDate(this.data.item?.fecha_vencimiento) as Date | null,
      Validators.required,
    ],
    valor: [Number(this.data.item?.valor ?? 0), [Validators.required, Validators.min(0)]],
    pagado_por: [normalizarPagador(this.data.item?.pagado_por) as Pagador],
    pagado_por_nombre: [this.data.item?.pagado_por_nombre ?? ''],
  });

  /** El vehículo elegido hoy: de él salen los choferes con deuda que se sugieren como pagadores. */
  readonly vehiculoElegido = toSignal(this.form.controls.vehiculo_id.valueChanges, {
    initialValue: this.form.controls.vehiculo_id.value,
  });

  private readonly pagadorElegido = toSignal(this.form.controls.pagado_por.valueChanges, {
    initialValue: this.form.controls.pagado_por.value,
  });
  private readonly valorEscrito = toSignal(this.form.controls.valor.valueChanges, {
    initialValue: this.form.controls.valor.value,
  });

  /**
   * Si no lo pagó la caja —lo puso el chofer o la quesera, o quedó fiado— (y tiene valor), la fecha
   * de expedición es obligatoria: el documento cuenta en la cuenta de la turbo ese día, y sin él la
   * deuda no se vería. El servidor lo exige igual; acá se avisa antes de que el usuario llegue a
   * «Guardar».
   */
  readonly expedicionObligatoria = computed(
    () => this.pagadorElegido() !== 'caja' && Number(this.valorEscrito()) > 0,
  );

  /**
   * Lo fiado no «se pagó» ese día: de esa fecha se sabe desde cuándo se debe. Cuando es opcional,
   * un renglón corto (sin «Opcional»: lo obligatorio ya lleva su asterisco); cuando es
   * obligatoria, las mismas palabras con que el servidor la pide.
   */
  readonly ayudaExpedicion = computed(() => {
    if (!this.expedicionObligatoria()) return 'Con ella, el valor entra al resumen';
    return this.pagadorElegido() === 'proveedor'
      ? 'Obligatoria: de ahí se sabe desde cuándo se debe'
      : 'Obligatoria: de ahí se sabe cuándo se pagó';
  });

  /** Ya llegó la lista de vehículos (o falló): hasta entonces no se sabe si hay que preguntar. */
  private readonly vehiculosCargados = signal(false);

  /**
   * El vehículo se pregunta solo si hay de dónde escoger. Con uno solo (el caso real: la turbo) y
   * ya elegido, el campo sobra: no se muestra, y el valor sigue en el formulario y viaja igual. Si
   * lo que se edita es de otro vehículo (uno inactivo), sí se muestra. Mientras carga la lista
   * tampoco se pinta, para que no aparezca y desaparezca en un parpadeo.
   */
  readonly mostrarVehiculo = computed(() => {
    if (!this.vehiculosCargados()) return false;
    const lista = this.vehiculos();
    return !(lista.length === 1 && this.vehiculoElegido() === lista[0].id);
  });

  constructor() {
    firstValueFrom(this.vehiculosService.list({ page_size: 100, estado: 'activo' })).then(
      (pagina) => {
        this.vehiculos.set(pagina.items);
        const actual = this.form.controls.vehiculo_id.value;
        if (actual) {
          // Repinta el select buscable, que al construirse aún no tenía opciones.
          this.form.controls.vehiculo_id.setValue(actual, { emitEvent: false });
        } else if (pagina.items.length === 1) {
          // Con un solo vehículo (el caso real: la turbo) se preselecciona.
          this.form.controls.vehiculo_id.setValue(pagina.items[0].id);
        }
        this.vehiculosCargados.set(true);
      },
      // Sin la lista el campo se muestra igual (vacío), como antes: no se esconde lo que falta.
      () => this.vehiculosCargados.set(true),
    );

    protegerCambios(this.dialogRef, () => this.form, {
      // Mientras guarda (o sube el adjunto), tocar afuera o Escape no cierra: cerrar no detiene
      // el envío, y la pantalla de origen se quedaría sin saber que sí se guardó.
      ocupado: () => this.guardando() || this.subiendo(),
      // Ya guardado (fase «adjunte la copia»): no hay cambios que descartar; se cierra como
      // «guardado» y la pantalla de origen recarga (lista y alertas).
      resultadoGuardado: () => (this.documentoGuardado() ? true : undefined),
    });
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const payload = {
        vehiculo_id: valores.vehiculo_id!,
        tipo: valores.tipo,
        numero: valores.numero.trim() || null,
        descripcion: valores.descripcion.trim() || null,
        fecha_expedicion: dateToIso(valores.fecha_expedicion),
        fecha_vencimiento: dateToIso(valores.fecha_vencimiento)!,
        valor: Number(valores.valor),
        ...cuerpoPagador(valores.pagado_por, valores.pagado_por_nombre),
      };
      const guardado = this.data.item
        ? await firstValueFrom(this.servicio.update(this.data.item.id, payload))
        : await firstValueFrom(this.servicio.create(payload));
      this.documentoGuardado.set(guardado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el documento');
    } finally {
      this.guardando.set(false);
    }
  }

  seleccionarArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    this.archivo.set(input.files?.[0] ?? null);
  }

  async subirAdjunto(): Promise<void> {
    const documento = this.documentoGuardado();
    const archivo = this.archivo();
    if (!documento || !archivo) return;
    this.subiendo.set(true);
    try {
      await firstValueFrom(this.servicio.adjuntar(documento.id, archivo));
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
}
