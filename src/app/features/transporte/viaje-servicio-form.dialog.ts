import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, merge } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { HasPermissionDirective } from '../../core/auth/has-permission.directive';
import { Cliente, Page, UnidadLinea, ViajeDetalle, ViajeServicio } from '../../core/models';
import { ClientesService } from '../clientes/clientes.service';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { avisarErrorAlGuardar } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { MoneyPipe, pesosExactos } from '../../shared/pipes';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SelectBuscable } from '../../shared/select-buscable';
import { SpinnerBoton } from '../../shared/spinner-boton';
import {
  UNIDADES,
  UnidadInfo,
  centavosDeLinea,
  infoUnidad,
  resumenDeProductos,
  totalDeLineas,
  valorDeLinea,
} from './lineas-servicio';
import { VehiculosService } from './vehiculos.service';
import { LineaServicioPayload, ViajeServicioPayload, ViajesService } from './viajes.service';

/** Un producto del flete tal como vive en el formulario. */
type GrupoProducto = FormGroup<{
  descripcion: FormControl<string>;
  unidad: FormControl<UnidadLinea>;
  cantidad: FormControl<number | null>;
  precio: FormControl<number | null>;
}>;

/**
 * La tarifa por kilo (dos decimales) que, multiplicada por esos kilos como lo hace el servidor
 * (centavos enteros, mitades al par), da EXACTO ese valor; null si no hay ninguna. $500.000 en
 * 800 kg son $625/kg; $100.000 en 3 kg no se reparte exacto.
 */
function tarifaExacta(kilos: number, valor: number | null): number | null {
  if (!(kilos > 0) || valor === null || !(valor > 0)) return null;
  const tarifa = Math.round((valor / kilos) * 100) / 100;
  return tarifa > 0 && centavosDeLinea(kilos, tarifa) === Math.round(valor * 100) ? tarifa : null;
}

export interface ViajeServicioFormData {
  viaje: ViajeDetalle;
  /** Servicio a editar; si falta, se crea uno nuevo. */
  servicio?: ViajeServicio;
  /** Sentido con el que arranca un flete NUEVO (el de la tarjeta o vista desde la que se pidió). Al editar manda el del servicio. */
  sentidoInicial?: 'ida' | 'regreso';
}

/**
 * Crea o edita un servicio de flete dentro de un viaje.
 *
 * - "Es queso de la quesera (no se cobra)" (es_interno): se valora a tarifa por kilo para medir
 *   la rentabilidad real del viaje, sin cliente ni cartera.
 * - Cliente híbrido: del directorio (crédito permitido) o texto libre para
 *   ocasionales; el crédito EXIGE cliente del directorio, así que un ocasional
 *   solo puede quedar pagado de contado.
 * - Un flete de un tercero lleva uno o VARIOS PRODUCTOS (200 cajas de tomate a
 *   $5.000 + 30 kg de queso a $1.200): cada uno con su unidad (kilos, cajas,
 *   bultos, unidades o un valor fijo), cantidad y precio; el valor del flete es
 *   la suma. El queso propio (interno) y los fletes de antes —un solo renglón
 *   por kilo o a precio fijo— conservan el formulario clásico: por kilo el valor
 *   se calcula (kilos × tarifa) y queda bloqueado; a precio fijo se digita.
 *   Un flete de antes se puede pasar a productos con un botón.
 *
 * Presentación: con UN producto no hay recuadro ni subtotal (el subtotal sería el mismo total
 * escrito dos veces); con varios, cada uno va en su recuadro con su subtotal, y el total del flete
 * (siempre a la vista) es la suma exacta de esos subtotales. Un solo botón relleno: «Guardar».
 */
@Component({
  selector: 'app-viaje-servicio-form',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule,
    MatButtonModule, MatButtonToggleModule, MatCheckboxModule, MatIconModule, MatSelectModule,
    MilesInputDirective, SelectBuscable, SpinnerBoton, HasPermissionDirective, MoneyPipe,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ titulo() }}</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="form-grid" id="form-servicio" (ngSubmit)="guardar()">
        <div class="full toggles">
          <mat-button-toggle-group formControlName="sentido" aria-label="Sentido del flete">
            <mat-button-toggle value="ida">Ida</mat-button-toggle>
            <mat-button-toggle value="regreso">Regreso</mat-button-toggle>
          </mat-button-toggle-group>
          <mat-checkbox formControlName="es_interno">Es queso de la quesera (no se cobra)</mat-checkbox>
        </div>
        @if (esInterno()) {
          <p class="full nota-queso">
            No se le cobra a nadie: cuenta en los fletes y la utilidad del viaje, pero no entra a la
            caja ni a la cartera.
          </p>
        }

        @if (!esInterno()) {
          <div class="full toggles">
            <span class="etq">Cliente:</span>
            <mat-button-toggle-group formControlName="modo_cliente" aria-label="Tipo de cliente">
              <mat-button-toggle value="directorio">Del directorio</mat-button-toggle>
              <mat-button-toggle value="ocasional">Ocasional</mat-button-toggle>
            </mat-button-toggle-group>
          </div>
          @if (modoCliente() === 'directorio') {
            <app-select-buscable
              class="full"
              formControlName="cliente_id"
              [opciones]="opcionesClientes()"
              label="Cliente"
            />
            <!-- ¿No está en el directorio? Se crea aquí mismo, sin salir del servicio: basta el nombre
                 (lo demás se completa después en «Clientes»). Queda elegido al crearlo. Sin recuadro
                 alrededor (una caja dentro del diálogo): el campo y sus dos botones van juntos, y el
                 relleno queda solo para «Guardar». -->
            <ng-container *hasPermission="'clientes:crear'">
              @if (!creandoCliente()) {
                <button mat-button type="button" class="full btn-nuevo-cliente" (click)="abrirNuevoCliente()">
                  <mat-icon>person_add</mat-icon> ¿No está? Crear cliente nuevo
                </button>
              } @else {
                <div class="full nuevo-cliente">
                  <mat-form-field subscriptSizing="dynamic">
                    <mat-label>Nombre del cliente nuevo</mat-label>
                    <input
                      #campoNuevo
                      matInput
                      [formControl]="nombreNuevo"
                      maxlength="150"
                      autocomplete="off"
                      (keydown.enter)="$event.preventDefault(); crearClienteNuevo()"
                    />
                  </mat-form-field>
                  <div class="acciones-nuevo-cliente">
                    <button mat-button type="button" (click)="cerrarNuevoCliente()">Cancelar</button>
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="!nombreNuevoValido() || creandoEnCurso()"
                      (click)="crearClienteNuevo()"
                    >
                      @if (creandoEnCurso()) {
                        <app-spinner-boton /> Creando…
                      } @else {
                        Crear y elegir
                      }
                    </button>
                  </div>
                </div>
              }
            </ng-container>
          } @else {
            <mat-form-field class="full">
              <mat-label>Nombre del cliente ocasional</mat-label>
              <input matInput formControlName="cliente_nombre" maxlength="150" />
              <!-- Solo al editar: en un flete nuevo lo dice el aviso de «Pagado de contado» (con su
                   atajo para pasarlo al directorio), y decirlo dos veces era ruido. Al editar no hay
                   casilla ni aviso, y el servidor rechaza un ocasional que quede debiendo. -->
              @if (data.servicio) {
                <mat-hint>Los fletes a crédito van al directorio; el ocasional paga de contado</mat-hint>
              }
            </mat-form-field>
          }
        }

        @if (esClasico()) {
        <mat-form-field class="full">
          <mat-label>Descripción de la carga</mat-label>
          <input matInput formControlName="descripcion" required maxlength="200" cdkFocusInitial />
        </mat-form-field>

        @if (!esInterno()) {
          <div class="full toggles">
            <span class="etq">Cobro:</span>
            <mat-button-toggle-group formControlName="tipo_cobro" aria-label="Tipo de cobro">
              <mat-button-toggle value="por_kilo">Por kilo</mat-button-toggle>
              <mat-button-toggle value="precio_fijo">Precio fijo</mat-button-toggle>
            </mat-button-toggle-group>
          </div>
        }

        <mat-form-field>
          <mat-label>Kilos</mat-label>
          <!-- appMiles con 2 decimales (los de la columna): «1.500» son mil quinientos kilos, como se
               escribe la plata; en un type="number" ese punto era decimal y quedaban 1,5 kg. -->
          <input matInput type="text" inputmode="decimal" appMiles [decimales]="2" formControlName="kilos" />
          <span matTextSuffix>kg</span>
        </mat-form-field>
        @if (porKilo()) {
          <!-- CON DECIMALES: es la TARIFA por kilo del flete, la que se hereda del
               vehículo, y de ella sale el valor del servicio. -->
          <mat-form-field>
            <mat-label>Tarifa por kilo</mat-label>
            <input matInput type="text" inputmode="decimal" appMiles [decimales]="2"
                   formControlName="tarifa_kilo" />
            <span matTextPrefix>$&nbsp;</span>
            <span matTextSuffix>/kg</span>
          </mat-form-field>
        }
        <!--
          El VALOR TOTAL también lleva decimales, aunque sea un total: cobrando por
          kilo lo calcula recalcularValor y queda con centavos (100,5 kg a $242,76
          son $24.397,38), igual que lo calcula el backend con quantize a dos. En
          pesos enteros la caja mostraba $24.397 y se guardaba $24.397,38. A precio
          fijo, que es cuando se escribe a mano, no cambia nada: un valor entero se
          sigue viendo sin ",00".
        -->
        <mat-form-field>
          <mat-label>Valor total</mat-label>
          <input matInput type="text" inputmode="decimal" appMiles [decimales]="2"
                 formControlName="valor_total" />
          <span matTextPrefix>$&nbsp;</span>
          <!-- La única pista del formulario clásico: dice por qué el campo no se deja escribir. -->
          @if (form.controls.valor_total.disabled) {
            <mat-hint>Calculado: kilos × tarifa</mat-hint>
          }
        </mat-form-field>

        @if (data.servicio && !esInterno()) {
          <!-- Un flete de antes (un solo renglón): se puede pasar a la lista de productos. -->
          <button mat-stroked-button type="button" class="full btn-productos" (click)="pasarAProductos()">
            <mat-icon>playlist_add</mat-icon> Pasar a varios productos
          </button>
        }
        } @else {
          <!-- LOS PRODUCTOS DEL FLETE: cada uno con su unidad, cantidad y precio; el flete vale la suma.
               Con varios, cada uno va en su recuadro con su subtotal (clase «varios»). -->
          <div class="full productos" formArrayName="lineas" [class.varios]="variosProductos()">
            <p class="productos-titulo">¿Qué lleva este flete?</p>
            @for (producto of lineas.controls; track producto; let i = $index) {
              <div class="producto" [formGroupName]="i">
                <mat-form-field class="producto-nombre" subscriptSizing="dynamic">
                  <mat-label>Producto</mat-label>
                  <input
                    matInput
                    formControlName="descripcion"
                    required
                    maxlength="120"
                    autocomplete="off"
                    placeholder="Ej.: cajas de tomate"
                    cdkFocusInitial
                  />
                </mat-form-field>
                <div class="producto-fila">
                  @if (producto.controls.unidad.value !== 'fijo') {
                    <mat-form-field subscriptSizing="dynamic">
                      <mat-label>{{ unidadDe(producto).cantidad }}</mat-label>
                      <!-- appMiles con 2 decimales: «1.500» cajas son mil quinientas, no 1,5. -->
                      <input
                        matInput
                        type="text"
                        inputmode="decimal"
                        appMiles
                        [decimales]="2"
                        formControlName="cantidad"
                      />
                    </mat-form-field>
                  }
                  <mat-form-field subscriptSizing="dynamic">
                    <mat-label>Se mide en</mat-label>
                    <mat-select formControlName="unidad" (selectionChange)="alCambiarUnidad(producto)">
                      @for (u of unidades; track u.valor) {
                        <mat-option [value]="u.valor">{{ u.nombre }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                </div>
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>{{ unidadDe(producto).precio }}</mat-label>
                  <input
                    matInput
                    type="text"
                    inputmode="decimal"
                    appMiles
                    [decimales]="2"
                    formControlName="precio"
                  />
                  <span matTextPrefix>$&nbsp;</span>
                </mat-form-field>
                <!-- Con un solo producto el subtotal ES el total del flete (que se ve abajo): no se
                     repite, y tampoco hay nada que quitar. -->
                @if (variosProductos()) {
                  <div class="producto-pie">
                    <span class="subtotal">
                      Subtotal <strong>{{ valoresProductos()[i] | money: true }}</strong>
                    </span>
                    <button
                      mat-icon-button
                      type="button"
                      aria-label="Quitar este producto"
                      (click)="quitarProducto(i)"
                    >
                      <mat-icon>delete</mat-icon>
                    </button>
                  </div>
                }
              </div>
            }
            <button mat-stroked-button type="button" class="btn-agregar-producto" (click)="agregarProducto()">
              <mat-icon>add</mat-icon> Agregar otro producto
            </button>
            <div class="total-flete">
              <span>Total del flete</span>
              <strong>{{ totalProductos() | money: true }}</strong>
            </div>
          </div>
        }

        <!-- «dynamic»: no lleva pista ni error, así que no reserva el renglón vacío de debajo (antes
             dejaba un hueco grande antes de «Pagado de contado»). -->
        <mat-form-field class="full" subscriptSizing="dynamic">
          <mat-label>Observaciones</mat-label>
          <textarea matInput formControlName="observaciones" rows="2" maxlength="500"></textarea>
        </mat-form-field>

        @if (!data.servicio && !esInterno()) {
          <mat-checkbox class="full" formControlName="pagado_de_contado">
            Pagado de contado
          </mat-checkbox>
          @if (avisoCredito()) {
            <div class="aviso full">
              <p>
                Un cliente ocasional no puede quedar a crédito: marque «Pagado de
                contado». A crédito solo quedan los clientes del directorio.
              </p>
              <!-- El atajo: crea ese mismo nombre en el directorio y lo deja elegido, a crédito. -->
              <ng-container *hasPermission="'clientes:crear'">
                @if (nombreOcasionalValido()) {
                  <button
                    mat-stroked-button
                    type="button"
                    class="btn-fiar"
                    [disabled]="creandoEnCurso()"
                    (click)="pasarOcasionalAlDirectorio()"
                  >
                    <mat-icon>person_add</mat-icon>
                    Crear «{{ nombreOcasional() }}» en el directorio y dejarlo a crédito
                  </button>
                }
              </ng-container>
            </div>
          }
        }
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Cancelar</button>
      <button
        mat-flat-button
        type="submit"
        form="form-servicio"
        [disabled]="!puedeGuardar() || guardando()"
      >
        @if (guardando()) {
          <app-spinner-boton /> Guardando…
        } @else {
          Guardar
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .toggles {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    .etq {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.85rem;
    }
    .nota-queso {
      margin: 0;
      font-size: 0.85rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .aviso {
      font-size: 0.84rem;
      line-height: 1.45;
      color: var(--mat-sys-error);

      p { margin: 0; }
      .btn-fiar {
        height: auto;
        min-height: 40px;
        margin-top: 10px;
        padding: 8px 14px;
        line-height: 1.3;
        white-space: normal;
        text-align: left;
        color: var(--mat-sys-primary);
      }
    }
    /*
     * La lista de productos del flete. Con uno solo, sus campos van sueltos como los demás del
     * formulario; con varios, cada producto lleva un borde fino (sin fondo) para ver dónde empieza
     * y termina cada uno. El total cierra la lista con una raya encima, como el total de una tabla:
     * sin fondo de color, que no significaba nada.
     */
    .productos { display: flex; flex-direction: column; gap: 14px; margin-bottom: 6px; }
    .productos-titulo { margin: 0; font-size: 0.95rem; font-weight: 600; }
    .producto { display: flex; flex-direction: column; gap: 14px; }
    .productos.varios .producto {
      padding: 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 14px;
    }
    .producto-fila { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .producto-fila:has(> :only-child) { grid-template-columns: minmax(0, 1fr); }
    .producto-pie {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 44px;
    }
    .subtotal { font-size: 0.9rem; color: var(--mat-sys-on-surface-variant); strong { color: var(--mat-sys-on-surface); font-size: 1.05rem; } }
    .btn-agregar-producto { align-self: flex-start; min-height: 44px; }
    .btn-productos { justify-self: start; min-height: 44px; }
    .total-flete {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 2px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font-size: 0.95rem;

      strong { font-size: 1.25rem; font-variant-numeric: tabular-nums; }
    }
    /* Crear un cliente sin salir del servicio: el campo y, debajo a la derecha, sus dos botones. */
    .btn-nuevo-cliente { justify-self: start; margin-top: -10px; }
    .nuevo-cliente { display: flex; flex-direction: column; gap: 8px; }
    .acciones-nuevo-cliente { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }

    /* Celular: los botoncitos de crear cliente miden lo que un dedo (≥ 44 px). */
    @media (max-width: 700px) {
      .btn-nuevo-cliente { min-height: 48px; }
      .acciones-nuevo-cliente button { min-height: 44px; }
    }
  `,
})
export class ViajeServicioFormDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViajesService);
  private readonly vehiculosService = inject(VehiculosService);
  private readonly api = inject(ApiService);
  private readonly dialogRef = inject(MatDialogRef<ViajeServicioFormDialog>);
  private readonly dialog = inject(MatDialog);
  private readonly snackbar = inject(MatSnackBar);
  private readonly clientesService = inject(ClientesService);
  private readonly anfitrion = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly data = inject<ViajeServicioFormData>(MAT_DIALOG_DATA);
  readonly clientes = signal<Cliente[]>([]);
  readonly guardando = signal(false);

  /** Crear un cliente nuevo sin salir del servicio: el panelito del nombre y su estado. */
  readonly creandoCliente = signal(false);
  readonly creandoEnCurso = signal(false);
  readonly nombreNuevo = new FormControl('', { nonNullable: true });
  private readonly nombreNuevoTexto = toSignal(this.nombreNuevo.valueChanges, { initialValue: '' });
  readonly nombreNuevoValido = computed(() => this.nombreNuevoTexto().trim().length >= 2);
  private readonly campoNuevo = viewChild<ElementRef<HTMLInputElement>>('campoNuevo');

  readonly opcionesClientes = computed(() =>
    this.clientes().map((c) => ({ id: c.id, nombre: c.nombre })),
  );

  readonly form = this.fb.group({
    sentido: [
      (this.data.servicio?.sentido ?? this.data.sentidoInicial ?? 'ida') as 'ida' | 'regreso',
      Validators.required,
    ],
    es_interno: [this.data.servicio?.es_interno ?? false],
    modo_cliente: [
      (this.data.servicio && !this.data.servicio.cliente_id
        ? 'ocasional'
        : 'directorio') as 'directorio' | 'ocasional',
    ],
    cliente_id: [(this.data.servicio?.cliente_id ?? null) as string | null],
    cliente_nombre: [this.data.servicio?.cliente_nombre ?? ''],
    descripcion: [
      this.data.servicio?.descripcion ?? '',
      [Validators.required, Validators.minLength(2)],
    ],
    tipo_cobro: [
      (this.data.servicio?.tipo_cobro ?? 'por_kilo') as 'por_kilo' | 'precio_fijo',
      Validators.required,
    ],
    kilos: [
      (this.data.servicio?.kilos !== null && this.data.servicio?.kilos !== undefined
        ? Number(this.data.servicio.kilos)
        : null) as number | null,
      [Validators.min(0)],
    ],
    tarifa_kilo: [Number(this.data.servicio?.tarifa_kilo ?? 0), [Validators.min(0)]],
    valor_total: [Number(this.data.servicio?.valor_total ?? 0), [Validators.min(0)]],
    observaciones: [this.data.servicio?.observaciones ?? ''],
    pagado_de_contado: [false],
    // Los productos del flete (solo los usa el formulario de productos; ver `esClasico`).
    lineas: this.fb.array<GrupoProducto>(this.productosIniciales()),
  });

  /** Re-emite en cada cambio del formulario para recalcular en vivo. */
  private readonly cambios = toSignal(this.form.valueChanges);

  /** «Nuevo flete de ida» / «Editar flete de regreso»: sigue al selector Ida/Regreso en vivo. */
  readonly titulo = computed(() => {
    this.cambios();
    const s = this.form.controls.sentido.value === 'regreso' ? 'regreso' : 'ida';
    return `${this.data.servicio ? 'Editar' : 'Nuevo'} flete de ${s}`;
  });

  readonly unidades = UNIDADES;
  /** Tarifa base del vehículo: se sugiere como precio de un producto que se mide en kilos. */
  private tarifaVehiculo: number | null = null;
  /** Se pulsó «Pasar a varios productos» en un flete de antes. */
  readonly pasoAProductos = signal(false);

  get lineas(): FormArray<GrupoProducto> {
    return this.form.controls.lineas;
  }

  readonly esInterno = computed(() => {
    this.cambios();
    return this.form.getRawValue().es_interno;
  });

  /**
   * Formulario de siempre (descripción, kilos, tarifa, valor): el queso propio y los fletes de
   * antes que no se han pasado a productos. Todo lo demás —fletes nuevos y los que ya tienen
   * productos— usa la lista de productos.
   */
  readonly esClasico = computed(() => {
    if (this.esInterno()) return true;
    return !!this.data.servicio && !this.data.servicio.lineas?.length && !this.pasoAProductos();
  });

  /**
   * Hay más de un producto: cada uno va en su recuadro, con su subtotal y su botón de quitar. Con
   * uno solo el subtotal sería el total del flete repetido. (Agregar, quitar y pasar a productos
   * avisan el cambio al formulario, así que `cambios` lo sigue.)
   */
  readonly variosProductos = computed(() => {
    this.cambios();
    return this.lineas.length > 1;
  });

  /** Valor de cada producto (cantidad × precio) y el total, para ver la cuenta mientras se escribe. */
  readonly valoresProductos = computed(() => {
    this.cambios();
    return this.lineas.controls.map((g) => this.valorDe(g));
  });
  readonly totalProductos = computed(() => {
    this.cambios();
    return totalDeLineas(
      this.lineas.controls.map((g) => ({
        cantidad: this.cantidadDe(g),
        precio: g.controls.precio.value,
      })),
    );
  });
  readonly modoCliente = computed(() => {
    this.cambios();
    return this.form.getRawValue().modo_cliente;
  });
  readonly porKilo = computed(() => {
    this.cambios();
    const valores = this.form.getRawValue();
    return valores.es_interno || valores.tipo_cobro === 'por_kilo';
  });
  /** Crédito sin directorio: bloquea el guardado con el aviso, no con un 422. */
  readonly avisoCredito = computed(() => {
    this.cambios();
    const valores = this.form.getRawValue();
    return (
      !this.data.servicio &&
      !valores.es_interno &&
      valores.modo_cliente === 'ocasional' &&
      !valores.pagado_de_contado
    );
  });

  /** El nombre que se lleva escrito en «Ocasional» (para ofrecer pasarlo al directorio). */
  readonly nombreOcasional = computed(() => {
    this.cambios();
    return this.form.getRawValue().cliente_nombre.trim();
  });
  readonly nombreOcasionalValido = computed(() => this.nombreOcasional().length >= 2);

  readonly puedeGuardar = computed(() => {
    this.cambios();
    const valores = this.form.getRawValue();
    if (this.esClasico()) {
      if (!valores.descripcion || valores.descripcion.trim().length < 2) return false;
      const porKilo = valores.es_interno || valores.tipo_cobro === 'por_kilo';
      if (porKilo) {
        if (!(Number(valores.kilos) > 0) || !(Number(valores.tarifa_kilo) > 0)) return false;
      } else if (!(Number(valores.valor_total) > 0)) {
        return false;
      }
    } else if (!this.productosCompletos()) {
      return false;
    }
    if (!valores.es_interno) {
      if (valores.modo_cliente === 'directorio') {
        if (!valores.cliente_id) return false;
      } else {
        if (!valores.cliente_nombre || valores.cliente_nombre.trim().length < 2) return false;
        if (this.avisoCredito()) return false;
      }
    }
    return true;
  });

  constructor() {
    this.cargarClientes().then((lista) => {
      // Si mientras cargaba se creó un cliente desde aquí, no se pierde de las opciones.
      this.clientes.update((ya) => [
        ...lista,
        ...ya.filter((c) => !lista.some((l) => l.id === c.id)),
      ]);
      const actual = this.form.controls.cliente_id.value;
      if (actual) {
        // Repinta el select buscable, que al construirse aún no tenía opciones.
        this.form.controls.cliente_id.setValue(actual, { emitEvent: false });
      }
    });

    // Tarifa sugerida = la base del vehículo del viaje (editable por servicio).
    firstValueFrom(this.vehiculosService.getById(this.data.viaje.vehiculo_id))
      .then((vehiculo) => {
        this.tarifaVehiculo = Number(vehiculo.tarifa_kilo) > 0 ? Number(vehiculo.tarifa_kilo) : null;
        if (!this.data.servicio && !(Number(this.form.controls.tarifa_kilo.value) > 0)) {
          this.form.controls.tarifa_kilo.setValue(Number(vehiculo.tarifa_kilo), {
            emitEvent: false,
          });
          this.recalcularValor();
        }
        // El primer producto de un flete nuevo parte con la tarifa del vehículo si se mide en kilos.
        if (!this.data.servicio) {
          const primero = this.lineas.at(0);
          if (primero) this.sugerirTarifa(primero);
        }
      })
      .catch(() => undefined);

    // Interno: sin cliente, sin contado y siempre por kilo (así lo valora el negocio).
    this.form.controls.es_interno.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((interno) => {
        if (interno) {
          this.form.patchValue({ tipo_cobro: 'por_kilo', pagado_de_contado: false }, { emitEvent: false });
          if (!this.form.controls.descripcion.value.trim()) {
            this.form.controls.descripcion.setValue('Queso propio', { emitEvent: false });
          }
        }
        this.recalcularValor();
      });

    // Por kilo el valor se calcula y se bloquea; a precio fijo se digita.
    merge(
      this.form.controls.kilos.valueChanges,
      this.form.controls.tarifa_kilo.valueChanges,
      this.form.controls.tipo_cobro.valueChanges,
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.recalcularValor());

    // No se puede volver interno (ni dejar de serlo) un servicio con abonos, ni uno con productos.
    if ((this.data.servicio?.abonos.length ?? 0) > 0 || (this.data.servicio?.lineas?.length ?? 0) > 0) {
      this.form.controls.es_interno.disable();
    }

    this.recalcularValor();
    protegerCambios(this.dialogRef, () => this.form);
  }

  private recalcularValor(): void {
    const valores = this.form.getRawValue();
    const porKilo = valores.es_interno || valores.tipo_cobro === 'por_kilo';
    const control = this.form.controls.valor_total;
    if (porKilo) {
      // La MISMA cuenta del servidor (centavos enteros, mitades al par): con Math.round sobre la
      // coma flotante, 1.250,5 kg × $35,25 se veía $44.080,13 y se guardaba $44.080,12.
      control.setValue(valorDeLinea(valores.kilos, valores.tarifa_kilo), { emitEvent: false });
      if (control.enabled) control.disable({ emitEvent: false });
    } else if (control.disabled) {
      control.enable({ emitEvent: false });
    }
  }

  // ------------------------------------------------------------ productos del flete
  /** Un producto en blanco (o con lo que se le pase). */
  private crearProducto(inicial?: {
    descripcion?: string;
    unidad?: UnidadLinea;
    cantidad?: number | null;
    precio?: number | null;
  }): GrupoProducto {
    return this.fb.group({
      descripcion: [inicial?.descripcion ?? '', [Validators.required, Validators.minLength(2)]],
      unidad: [(inicial?.unidad ?? 'kg') as UnidadLinea],
      cantidad: [(inicial?.cantidad ?? null) as number | null, [Validators.min(0)]],
      precio: [(inicial?.precio ?? null) as number | null, [Validators.min(0)]],
    });
  }

  /** Los productos con que abre el formulario: los del flete, o uno en blanco si es nuevo. */
  private productosIniciales(): GrupoProducto[] {
    const servicio = this.data.servicio;
    if (servicio?.lineas?.length) {
      return servicio.lineas.map((l) =>
        this.crearProducto({
          descripcion: l.descripcion,
          unidad: infoUnidad(l.unidad).valor,
          cantidad: l.unidad === 'fijo' ? null : Number(l.cantidad),
          precio: Number(l.precio_unitario),
        }),
      );
    }
    // Un flete de antes arranca sin productos: se llenan si se pasa a productos.
    return servicio ? [] : [this.crearProducto()];
  }

  /** «fijo» no tiene cantidad: cuenta como 1. */
  private cantidadDe(g: GrupoProducto): number | null {
    return g.controls.unidad.value === 'fijo' ? 1 : g.controls.cantidad.value;
  }

  private valorDe(g: GrupoProducto): number {
    return valorDeLinea(this.cantidadDe(g), g.controls.precio.value);
  }

  unidadDe(g: GrupoProducto): UnidadInfo {
    return infoUnidad(g.controls.unidad.value);
  }

  /** Todos los productos con nombre, cantidad y precio. */
  private productosCompletos(): boolean {
    const grupos = this.lineas.controls;
    if (grupos.length === 0) return false;
    return grupos.every((g) => {
      const v = g.getRawValue();
      if (v.descripcion.trim().length < 2) return false;
      if (v.unidad !== 'fijo' && !(Number(v.cantidad) > 0)) return false;
      return Number(v.precio) > 0;
    });
  }

  /** Un producto que se mide en kilos y no tiene precio parte con la tarifa del vehículo. */
  private sugerirTarifa(g: GrupoProducto): void {
    if (this.tarifaVehiculo && g.controls.unidad.value === 'kg' && !(Number(g.controls.precio.value) > 0)) {
      g.controls.precio.setValue(this.tarifaVehiculo);
    }
  }

  alCambiarUnidad(g: GrupoProducto): void {
    const precio = g.controls.precio;
    // La tarifa del vehículo es por KILO: si se sugirió sola (no la escribió nadie) y la unidad deja de
    // ser kilos, se quita para que «$1.200 por caja» no pase por un precio ya pensado.
    if (
      g.controls.unidad.value !== 'kg' &&
      !precio.dirty &&
      this.tarifaVehiculo !== null &&
      Number(precio.value) === this.tarifaVehiculo
    ) {
      precio.setValue(null);
    }
    this.sugerirTarifa(g);
  }

  agregarProducto(): void {
    const nuevo = this.crearProducto();
    this.sugerirTarifa(nuevo);
    this.lineas.push(nuevo);
    this.form.markAsDirty();
    // El teclado del celular se abre en el nombre del producto nuevo.
    setTimeout(() => {
      const nombres = this.anfitrion.nativeElement.querySelectorAll<HTMLInputElement>('.producto-nombre input');
      nombres[nombres.length - 1]?.focus();
    }, 0);
  }

  quitarProducto(indice: number): void {
    if (this.lineas.length <= 1) return;
    this.lineas.removeAt(indice);
    this.form.markAsDirty();
  }

  /**
   * Un flete de antes (un solo renglón) pasa a la lista de productos con lo que ya tenía: por kilo
   * queda como un producto en kilos (mismo valor), a precio fijo como un valor fijo.
   *
   * LOS KILOS ANOTADOS A PRECIO FIJO no se botan callados: un producto de «valor fijo» no lleva
   * kilos, y el servidor solo cuenta los kilos de los productos en kilos, así que se saldrían de los
   * kilos transportados del resumen. Si el valor se reparte EXACTO en esos kilos (una tarifa con
   * centavos que, multiplicada como la multiplica el servidor, da el mismo valor), queda como un
   * producto en kilos: mismo valor y mismos kilos. Si no, se pregunta diciendo lo que va a pasar.
   */
  pasarAProductos(): void {
    const v = this.form.getRawValue();
    const porKilo = v.tipo_cobro === 'por_kilo';
    if (porKilo) {
      const cantidad = Number(v.kilos) || null;
      this.convertirAProductos(v.descripcion, 'kg', cantidad, Number(v.tarifa_kilo) || null);
      return;
    }
    const valor = Number(v.valor_total) || null;
    const kilos = Number(v.kilos) > 0 ? Number(v.kilos) : 0;
    if (kilos === 0) {
      this.convertirAProductos(v.descripcion, 'fijo', null, valor);
      return;
    }
    const tarifa = tarifaExacta(kilos, valor);
    if (tarifa !== null) {
      this.convertirAProductos(v.descripcion, 'kg', kilos, tarifa);
      return;
    }
    const kg = `${kilos.toLocaleString('es-CO', { maximumFractionDigits: 2 })} kg`;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titulo: 'Pasar a varios productos',
          mensaje:
            `Este flete a precio fijo (${pesosExactos(valor)}) tiene ${kg} anotados, y ese valor no da ` +
            `una tarifa exacta por kilo. Como producto de «valor fijo» no lleva kilos: al guardar, esos ` +
            `${kg} dejan de contarse en los kilos transportados del resumen. El valor del flete no ` +
            'cambia. ¿Pasarlo a varios productos de todos modos?',
          accion: 'Pasar sin los kilos',
          peligro: false,
        },
      })
      .afterClosed()
      .subscribe((confirmado) => {
        if (confirmado) this.convertirAProductos(v.descripcion, 'fijo', null, valor);
      });
  }

  /** Cambia el renglón de antes por un solo producto y abre la lista de productos. */
  private convertirAProductos(
    descripcion: string,
    unidad: UnidadLinea,
    cantidad: number | null,
    precio: number | null,
  ): void {
    this.lineas.clear({ emitEvent: false });
    this.lineas.push(this.crearProducto({ descripcion, unidad, cantidad, precio }));
    this.pasoAProductos.set(true);
    this.form.markAsDirty();
  }

  /**
   * TODOS los clientes activos del directorio, página por página. Con una sola página de 100 los
   * más antiguos (el servidor ordena del más nuevo al más viejo) no salían en el selector: no se
   * les podía dejar un flete a crédito y «Crear cliente nuevo» los duplicaba.
   */
  private async cargarClientes(): Promise<Cliente[]> {
    const todos: Cliente[] = [];
    const vistos = new Set<string>();
    for (let page = 1; ; page++) {
      const pagina = await firstValueFrom(
        this.api.get<Page<Cliente>>('/clientes', { page, page_size: 200, estado: 'activo' }),
      );
      for (const c of pagina.items) {
        if (!vistos.has(c.id)) {
          vistos.add(c.id);
          todos.push(c);
        }
      }
      // `pages` puede faltar (o venir en 0 sin clientes): entonces no hay más que pedir.
      if (pagina.items.length === 0 || page >= (pagina.pages ?? 1)) return todos;
    }
  }

  abrirNuevoCliente(): void {
    this.creandoCliente.set(true);
    // Espera a que el campo exista en pantalla y le da el foco (en el celular abre el teclado).
    setTimeout(() => this.campoNuevo()?.nativeElement.focus(), 0);
  }

  cerrarNuevoCliente(): void {
    this.creandoCliente.set(false);
    this.nombreNuevo.reset('');
  }

  /** Crea el cliente del panelito, lo deja elegido y cierra el panelito. */
  async crearClienteNuevo(): Promise<void> {
    if (!this.nombreNuevoValido() || this.creandoEnCurso()) return;
    const cliente = await this.crearEnElDirectorio(this.nombreNuevo.value);
    if (!cliente) return;
    this.form.controls.cliente_id.setValue(cliente.id);
    this.form.controls.cliente_id.markAsDirty();
    this.cerrarNuevoCliente();
  }

  /**
   * «Ocasional» + crédito: el cliente ocasional no puede quedar debiendo porque la cartera cuenta
   * por cliente del directorio. Con un toque se crea ese mismo nombre en el directorio y se pasa el
   * servicio a «Del directorio» con él elegido; el servicio queda a crédito (sin «pagado de contado»).
   */
  async pasarOcasionalAlDirectorio(): Promise<void> {
    if (!this.nombreOcasionalValido() || this.creandoEnCurso()) return;
    const cliente = await this.crearEnElDirectorio(this.nombreOcasional());
    if (!cliente) return;
    this.form.patchValue({ modo_cliente: 'directorio', cliente_id: cliente.id, cliente_nombre: '' });
    this.form.markAsDirty();
  }

  /**
   * Crea el cliente en el directorio (solo el nombre es obligatorio) y lo agrega a la lista de
   * opciones. Si ya hay uno con ese mismo nombre (sin importar mayúsculas ni espacios de más) NO se
   * duplica: se usa el que ya estaba. Se pregunta también al SERVIDOR, no solo a la lista de la
   * pantalla (que pudo no haber terminado de cargar), porque el servidor no frena un nombre repetido
   * y un cliente duplicado parte su cartera en dos. Devuelve `null` si no se pudo, avisando el motivo.
   */
  private async crearEnElDirectorio(nombre: string): Promise<Cliente | null> {
    const limpio = nombre.trim().replace(/\s+/g, ' ');
    if (limpio.length < 2) return null;
    const igual = (c: Cliente) =>
      c.nombre.trim().replace(/\s+/g, ' ').toLowerCase() === limpio.toLowerCase();
    const yaEstaba = (cliente: Cliente): Cliente => {
      this.snackbar.open(`«${cliente.nombre}» ya estaba en el directorio: lo elegí`, 'OK', {
        duration: 4000,
      });
      return cliente;
    };
    const existente = this.clientes().find(igual);
    if (existente) return yaEstaba(existente);
    this.creandoEnCurso.set(true);
    try {
      const enServidor = await firstValueFrom(
        this.api.get<Page<Cliente>>('/clientes', {
          search: limpio,
          estado: 'activo',
          page_size: 200,
        }),
      );
      const delServidor = enServidor.items.find(igual);
      if (delServidor) {
        this.clientes.update((lista) =>
          lista.some((c) => c.id === delServidor.id) ? lista : [...lista, delServidor],
        );
        return yaEstaba(delServidor);
      }
      const nuevo = await firstValueFrom(this.clientesService.create({ nombre: limpio }));
      this.clientes.update((lista) =>
        [...lista, nuevo].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      );
      this.snackbar.open(`Cliente «${nuevo.nombre}» creado en el directorio`, 'OK', {
        duration: 3500,
      });
      return nuevo;
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible crear el cliente');
      return null;
    } finally {
      this.creandoEnCurso.set(false);
    }
  }

  async guardar(): Promise<void> {
    if (!this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      const valores = this.form.getRawValue();
      const interno = valores.es_interno;
      const porKilo = interno || valores.tipo_cobro === 'por_kilo';
      const clienteDelServicio = {
        cliente_id: !interno && valores.modo_cliente === 'directorio' ? valores.cliente_id : null,
        cliente_nombre:
          !interno && valores.modo_cliente === 'ocasional'
            ? valores.cliente_nombre.trim()
            : null,
      };
      let payload: ViajeServicioPayload;
      if (this.esClasico()) {
        payload = {
          sentido: valores.sentido,
          tipo_cobro: porKilo ? 'por_kilo' : 'precio_fijo',
          es_interno: interno,
          ...clienteDelServicio,
          descripcion: valores.descripcion.trim(),
          kilos: Number(valores.kilos) > 0 ? Number(valores.kilos) : null,
          tarifa_kilo: porKilo ? Number(valores.tarifa_kilo) : null,
          // Por kilo el backend calcula el valor (kilos × tarifa); no se envía.
          valor_total: porKilo ? null : Number(valores.valor_total),
          observaciones: valores.observaciones || null,
        };
      } else {
        // Productos: el servidor suma el valor y deriva descripción, kilos y tipo de cobro. Se manda
        // igual un resumen y un tipo de cobro razonables por si alguno de esos campos fuera obligatorio.
        const lineas: LineaServicioPayload[] = this.lineas.controls.map((g) => {
          const v = g.getRawValue();
          return {
            descripcion: v.descripcion.trim().replace(/\s+/g, ' '),
            unidad: v.unidad,
            cantidad: v.unidad === 'fijo' ? 1 : Number(v.cantidad),
            precio_unitario: Number(v.precio),
          };
        });
        payload = {
          sentido: valores.sentido,
          tipo_cobro: lineas.length === 1 && lineas[0].unidad === 'kg' ? 'por_kilo' : 'precio_fijo',
          es_interno: false,
          ...clienteDelServicio,
          descripcion: resumenDeProductos(lineas.map((l) => l.descripcion)),
          observaciones: valores.observaciones || null,
          lineas,
        };
      }
      // Se cierra con el flete que devolvió el servidor: la página lee de ahí en qué sentido quedó.
      let guardado: ViajeServicio | undefined;
      if (this.data.servicio) {
        guardado = await firstValueFrom(
          this.servicio.actualizarServicio(this.data.viaje.id, this.data.servicio.id, payload),
        );
      } else {
        guardado = await firstValueFrom(
          this.servicio.agregarServicio(this.data.viaje.id, {
            ...payload,
            pagado_de_contado: interno ? false : valores.pagado_de_contado,
          }),
        );
      }
      this.dialogRef.close(guardado ?? true);
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el flete');
    } finally {
      this.guardando.set(false);
    }
  }
}
