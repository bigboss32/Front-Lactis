import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, merge } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { CategoriaGasto, Gasto, Page } from '../../core/models';
import { comoFecha, dateToIso, isoToDate, hoyDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { GastosService } from './gastos.service';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SelectBuscable } from '../../shared/select-buscable';
import { SoportesDialog } from '../../shared/soportes.dialog';
import { SpinnerBoton } from '../../shared/spinner-boton';

@Component({
  selector: 'app-gasto-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatButtonModule, MatIconModule, MatDatepickerModule,
    MilesInputDirective, SelectBuscable, SpinnerBoton,
  ],
  template: `
    <h2 mat-dialog-title>{{ data?.item ? 'Editar gasto' : 'Nuevo gasto' }}</h2>
    <mat-dialog-content>
      @if (!gastoGuardado()) {
        <form [formGroup]="form" class="form-grid" id="form-gasto" (ngSubmit)="guardar()">
          <mat-form-field>
            <mat-label>Fecha</mat-label>
            <input matInput [matDatepicker]="pFecha" (click)="pFecha.open()" formControlName="fecha" required />
            <mat-datepicker-toggle matSuffix [for]="pFecha" />
            <mat-datepicker #pFecha />
          </mat-form-field>
          <app-select-buscable formControlName="categoria_id" [opciones]="categorias()" label="Categoría" />
          <mat-form-field class="full">
            <mat-label>Concepto</mat-label>
            <!-- cdkFocusInitial: el foco arranca en el concepto, no en la fecha (que se llena con
                 el calendario). Se elige el concepto y no el valor porque el valor se bloquea
                 cuando lo calcula el flete por kilo, y un campo bloqueado no recibe el foco. -->
            <input matInput formControlName="concepto" required cdkFocusInitial />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Proveedor</mat-label>
            <input matInput formControlName="proveedor" />
          </mat-form-field>
          @if (esPorKilo()) {
            <mat-form-field>
              <mat-label>Cantidad (kg)</mat-label>
              <input matInput type="number" min="0" step="0.1" formControlName="cantidad" />
              <mat-hint>Se cobra por kilo</mat-hint>
            </mat-form-field>
            <!-- CON DECIMALES: es el precio de UN kilo del flete, y el valor del gasto
                 sale de multiplicarlo por los kilos. -->
            <mat-form-field>
              <mat-label>Precio por kilo</mat-label>
              <input matInput type="text" inputmode="decimal" appMiles [decimales]="2"
                     formControlName="precio_unitario" />
              <span matTextPrefix>$&nbsp;</span>
            </mat-form-field>
          }
          <!--
            El VALOR también lleva decimales, aunque sea un total: cuando lo calcula
            el flete por kilo (ver recalcularValor) queda con centavos —100,5 kg a
            $242,76 son $24.397,38— y el backend lo guarda en Numeric(14,2). En
            pesos enteros la caja mostraba $24.397 mientras se guardaba $24.397,38,
            o sea una cifra en pantalla y otra en la base. Cuando se escribe a mano
            no cambia nada: un valor entero se sigue viendo sin ",00".
          -->
          <mat-form-field class="full">
            <mat-label>Valor</mat-label>
            <input matInput type="text" inputmode="decimal" appMiles [decimales]="2"
                   formControlName="valor" required />
            <span matTextPrefix>$&nbsp;</span>
            @if (form.controls.valor.disabled) {
              <mat-hint>Calculado: cantidad × precio por kilo</mat-hint>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Nº factura</mat-label>
            <input matInput formControlName="numero_factura" />
          </mat-form-field>
          <mat-form-field class="full">
            <mat-label>Observaciones</mat-label>
            <textarea matInput formControlName="observaciones" rows="2"></textarea>
          </mat-form-field>
        </form>
      } @else {
        <!--
          SEGUNDO PASO: la factura. Ya no se sube desde aquí con un campo de
          archivo suelto —eso guardaba el archivo en una carpeta pública del
          servidor— sino que se abre la misma pantalla de soportes que usan
          reventa y las liquidaciones: bucket privado, varias hojas, y la foto
          pesada se reduce sola. Ver AdjuntoGasto en el backend.
        -->
        <p>Gasto guardado. Si tiene la factura a mano, adjúntela ahora:</p>
        <p class="ayuda">
          Queda guardada <strong>dentro del sistema</strong>, no en una dirección pública.
          Caben varias hojas o el PDF, y si la foto es pesada se reduce sola.
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!gastoGuardado()) {
        <button mat-button mat-dialog-close type="button" [disabled]="guardando()">Cancelar</button>
        <button
          mat-flat-button
          type="submit"
          form="form-gasto"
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
        <button mat-flat-button type="button" (click)="adjuntarFactura()">
          <mat-icon>attach_file</mat-icon>
          Adjuntar factura
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: [
    `
      .ayuda {
        color: var(--mat-sys-on-surface-variant);
        font-size: 0.85rem;
        margin: 0;
      }
    `,
  ],
})
export class GastoFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(GastosService);
  private readonly api = inject(ApiService);
  private readonly dialogRef = inject(MatDialogRef<GastoFormDialog>);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<{ item?: Gasto } | null>(MAT_DIALOG_DATA, { optional: true });
  readonly categorias = signal<CategoriaGasto[]>([]);
  readonly guardando = signal(false);
  readonly gastoGuardado = signal<Gasto | null>(null);

  readonly form = this.fb.group({
    fecha: [
      this.data?.item ? (isoToDate(this.data.item.fecha) ?? hoyDate()) : hoyDate(),
      Validators.required,
    ],
    categoria_id: [this.data?.item?.categoria_id ?? '', Validators.required],
    concepto: [this.data?.item?.concepto ?? '', [Validators.required, Validators.minLength(2)]],
    proveedor: [this.data?.item?.proveedor ?? ''],
    cantidad: [Number(this.data?.item?.cantidad ?? 0), [Validators.min(0)]],
    precio_unitario: [Number(this.data?.item?.precio_unitario ?? 0), [Validators.min(0)]],
    valor: [Number(this.data?.item?.valor ?? 0), [Validators.required, Validators.min(1)]],
    numero_factura: [this.data?.item?.numero_factura ?? ''],
    observaciones: [this.data?.item?.observaciones ?? ''],
  });

  /** Categoría seleccionada; el formulario cambia si se cobra por kilo (fletes). */
  private readonly categoriaId = toSignal(this.form.controls.categoria_id.valueChanges, {
    initialValue: this.form.controls.categoria_id.value,
  });
  readonly esPorKilo = computed(() => this.categoriaPorKilo(this.categoriaId()));

  constructor() {
    firstValueFrom(
      this.api.get<Page<CategoriaGasto>>('/categorias-gasto', { page_size: 100, estado: 'activo' }),
    ).then((pagina) => this.categorias.set(pagina.items));

    // Si hay cantidad y precio por kilo, el valor se calcula solo y se bloquea.
    merge(
      this.form.controls.cantidad.valueChanges,
      this.form.controls.precio_unitario.valueChanges,
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.recalcularValor());

    // Al cambiar de categoría: si no es por kilo, se limpian esos campos.
    this.form.controls.categoria_id.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((id) => {
        if (!this.categoriaPorKilo(id)) {
          this.form.patchValue({ cantidad: 0, precio_unitario: 0 }, { emitEvent: false });
        }
        this.recalcularValor();
      });

    this.recalcularValor();
    protegerCambios(this.dialogRef, () => this.form, {
      // Mientras guarda, tocar afuera o Escape no cierra: el gasto se guardaría igual y la
      // lista no se enteraría.
      ocupado: () => this.guardando(),
      // Ya guardado (fase «adjuntar factura»): no hay cambios que descartar; se cierra como
      // «Omitir», para que la lista se recargue y muestre el gasto.
      resultadoGuardado: () => (this.gastoGuardado() ? true : undefined),
    });
  }

  /** Una categoría se cobra por kilo si su nombre incluye "flete". */
  private categoriaPorKilo(id: string | null): boolean {
    const cat = this.categorias().find((c) => c.id === id);
    return !!cat && /flete/i.test(cat.nombre);
  }

  /** Flete por kilo: valor = cantidad × precio. Si no hay ambos, el valor es manual. */
  private recalcularValor(): void {
    const cantidad = Number(this.form.controls.cantidad.value || 0);
    const precio = Number(this.form.controls.precio_unitario.value || 0);
    if (cantidad > 0 && precio > 0) {
      this.form.controls.valor.setValue(Math.round(cantidad * precio * 100) / 100, { emitEvent: false });
      this.form.controls.valor.disable({ emitEvent: false });
    } else if (this.form.controls.valor.disabled) {
      this.form.controls.valor.enable({ emitEvent: false });
    }
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const payload = {
        ...valores,
        fecha: dateToIso(valores.fecha)!,
        // Solo se envían si se usó el cálculo por kilo; si no, van en null.
        cantidad: valores.cantidad > 0 ? valores.cantidad : null,
        precio_unitario: valores.precio_unitario > 0 ? valores.precio_unitario : null,
      };
      let guardado: Gasto;
      if (this.data?.item) {
        guardado = await firstValueFrom(this.servicio.update(this.data.item.id, payload));
      } else {
        guardado = await firstValueFrom(this.servicio.create(payload));
      }
      this.gastoGuardado.set(guardado);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar');
    } finally {
      this.guardando.set(false);
    }
  }

  /**
   * Abre la pantalla de facturas del gasto que se acabó de guardar.
   *
   * Se cierra este formulario CUANDO SE CIERRA LA DE FACTURAS, y no antes: si se
   * cerrara de una, la lista de gastos se recargaría por debajo mientras el dueño
   * todavía está escogiendo el archivo, y el clip saldría en cero aunque la haya
   * subido.
   */
  adjuntarFactura(): void {
    const gasto = this.gastoGuardado();
    if (!gasto) return;
    this.dialog
      .open(SoportesDialog, {
        data: {
          encabezado: 'Factura del gasto',
          vacio: 'Todavía no hay factura. Anéxela como foto o PDF.',
          titulo: `${gasto.concepto} · ${comoFecha(gasto.fecha)}`,
          ayuda:
            'La factura queda guardada dentro del sistema, no en una dirección ' +
            'pública: se abre desde aquí y el enlace caduca solo. Caben varias ' +
            '(las hojas de una misma factura) o el PDF.',
          permisos: {
            subir: 'gastos:editar',
            compartir: 'gastos:exportar',
            eliminar: 'gastos:eliminar',
          },
          listar: () => this.servicio.adjuntos(gasto.id),
          subir: (archivos: File[]) => this.servicio.subirAdjuntos(gasto.id, archivos),
          compartir: (adjuntoId: string) => this.servicio.compartirAdjunto(adjuntoId),
          eliminar: (adjuntoId: string) => this.servicio.eliminarAdjunto(adjuntoId),
        },
        width: '720px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe(() => this.dialogRef.close(true));
  }

  finalizar(): void {
    this.dialogRef.close(true);
  }
}
