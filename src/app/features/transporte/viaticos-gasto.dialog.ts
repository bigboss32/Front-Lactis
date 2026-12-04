import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { UPLOADS_BASE } from '../../core/api.service';
import { VehiculoGasto, ViaticosDelViaje } from '../../core/models';
import { dateToIso, hoyDate, isoToDate } from '../../shared/date-utils';
import { avisarErrorAlGuardar, detalleDeError } from '../../shared/errores-ui';
import { MilesInputDirective } from '../../shared/miles-input.directive';
import { protegerCambios } from '../../shared/proteger-cambios';
import { SpinnerBoton } from '../../shared/spinner-boton';
import { cts } from './viaje-cuentas';
import { comoQuedaAhora, conductorDe, despuesDelCambio, diasParaElegir, fechaInicialGasto, pesosDeCts } from './viaticos-calculos';
import { ViaticosService } from './viaticos.service';

export interface ViaticosGastoData {
  resumen: ViaticosDelViaje;
  /** Gasto a corregir; si falta, se anota uno nuevo. */
  item?: VehiculoGasto;
  /**
   * Se llama cada vez que un gasto queda guardado (también con «Guardar y anotar otro», que deja
   * el diálogo abierto): la pantalla de atrás recarga y la lista crece mientras se anota.
   */
  alGuardar?: () => void;
}

/** Lo que más se paga con los viáticos: un toque llena «¿En qué se gastó?» con el texto exacto. */
export const CONCEPTOS_RAPIDOS = ['Desayuno', 'Almuerzo', 'Comida', 'Hotel', 'Parqueadero', 'Propina'];

/**
 * «Anotar gasto de viáticos» y «Corregir gasto de viáticos»: en qué se gastó, cuánto y qué día,
 * y la foto del recibo (opcional). Para anotar los recibos de un viaje de una sentada,
 * «Guardar y anotar otro» deja el diálogo abierto, limpio y con la misma fecha.
 *
 * La foto se sube DESPUÉS de guardar el gasto (como el gasto de siempre): si falla, el gasto
 * queda anotado y se avisa que la foto se puede subir desde la lista. Subirla pide `crear`;
 * cambiar una que ya está pide `editar` (al corregir siempre se tiene).
 */
@Component({
  selector: 'app-viaticos-gasto',
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatDatepickerModule,
    MatButtonModule, MatIconModule, MilesInputDirective, SpinnerBoton,
  ],
  // Clase para los estilos de «hoja inferior» en celular (src/styles/_transporte-dialogos.scss).
  host: { class: 'dlg-transporte' },
  template: `
    <h2 mat-dialog-title>{{ data.item ? 'Corregir gasto de viáticos' : 'Anotar gasto de viáticos' }}</h2>
    <mat-dialog-content>
      <p class="texto-fijo">Lo que {{ conductor }} pagó con la plata de viáticos de este viaje.</p>
      @if (ultimoAnotado(); as u) {
        <p class="anotado" role="status">
          <mat-icon aria-hidden="true">check_circle</mat-icon>
          <span>{{ u }}</span>
        </p>
      }
      <form [formGroup]="form" class="form-grid" id="form-viatico-gasto" (ngSubmit)="guardar(false)">
        <mat-form-field class="full">
          <mat-label>¿En qué se gastó?</mat-label>
          <input #campoConcepto matInput formControlName="concepto" maxlength="200" required cdkFocusInitial />
          @if (form.controls.concepto.invalid) {
            <mat-error>Escriba en qué se gastó</mat-error>
          }
        </mat-form-field>
        <div class="full fichas-rapidas" role="group" aria-label="En qué se gastó: opciones rápidas">
          @for (c of conceptos; track c) {
            <button type="button" class="ficha-rapida" [attr.aria-pressed]="conceptoActual() === c" (click)="ponerConcepto(c)">{{ c }}</button>
          }
        </div>
        <mat-form-field class="mitad">
          <mat-label>Valor</mat-label>
          <input matInput type="text" inputmode="decimal" appMiles [decimales]="2" formControlName="valor" required />
          <span matTextPrefix>$&nbsp;</span>
          @if (form.controls.valor.invalid) {
            <mat-error>Escriba cuánto costó</mat-error>
          }
        </mat-form-field>
        <mat-form-field class="mitad">
          <mat-label>Fecha</mat-label>
          <input matInput [matDatepicker]="pFecha" [max]="hoy" (click)="pFecha.open()" formControlName="fecha" required />
          <mat-datepicker-toggle matSuffix [for]="pFecha" />
          <mat-datepicker #pFecha />
          @if (form.controls.fecha.hasError('matDatepickerMax')) {
            <mat-error>La fecha no puede ser futura</mat-error>
          }
        </mat-form-field>
        @if (dias.length > 1) {
          <div class="full fichas-rapidas" role="group" aria-label="Fechas rápidas">
            @for (d of dias; track d.iso) {
              <button type="button" class="ficha-rapida" [attr.aria-pressed]="fechaIso() === d.iso" (click)="ponerFecha(d.iso)">{{ d.etiqueta }}</button>
            }
          </div>
        }
        @if (puedeFoto) {
          <div class="full campo-foto">
            <label for="foto-viatico">{{ fotoActual ? 'Cambiar foto (opcional)' : 'Foto del recibo (opcional)' }}</label>
            @if (fotoActual) {
              <a class="ver-foto" [href]="uploadsBase + '/' + fotoActual" target="_blank" rel="noopener">Ver la foto actual</a>
            }
            <input #campoFoto id="foto-viatico" type="file" accept="image/*,.pdf" (change)="seleccionarArchivo($event)" />
          </div>
        }
      </form>
      @if (vistaPrevia(); as vp) {
        <p class="vista-previa" aria-live="polite">{{ vp }}</p>
      }
      @if (data.item) {
        <p class="nota-pie">¿No se pagó con los viáticos? Elimínelo aquí y anótelo como gasto normal del viaje.</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end" class="acciones-gasto">
      <button mat-button type="button" [disabled]="ocupado()" (click)="cerrar()">{{ anotados() > 0 ? 'Listo' : 'Cancelar' }}</button>
      @if (!data.item) {
        <button mat-stroked-button type="button" class="btn-otro" [disabled]="form.invalid || ocupado()" (click)="guardar(true)">Guardar y anotar otro</button>
      }
      <button mat-flat-button type="submit" form="form-viatico-gasto" [disabled]="form.invalid || ocupado()">
        @if (ocupado()) {
          <app-spinner-boton /> Guardando…
        } @else {
          Guardar
        }
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .texto-fijo { margin: 0 0 8px; font-size: 0.92rem; line-height: 1.45; }
    .anotado {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 4px 0 8px;
      padding: 8px 12px;
      border-radius: 10px;
      background: var(--mat-sys-surface-container);
      font-size: 0.88rem;
      line-height: 1.4;
    }
    .anotado mat-icon { flex: none; color: var(--mat-sys-primary); }
    .form-grid { row-gap: 18px; }
    .fichas-rapidas { display: flex; flex-wrap: wrap; gap: 8px; margin-top: -6px; }
    .ficha-rapida {
      min-height: 36px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 18px;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .ficha-rapida[aria-pressed='true'] {
      border-color: var(--mat-sys-primary);
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .ficha-rapida:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: 1px; }
    .campo-foto { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; font-size: 0.88rem; }
    .campo-foto label { color: var(--mat-sys-on-surface-variant); }
    .campo-foto input[type='file'] { max-width: 100%; font: inherit; font-size: 0.85rem; }
    .ver-foto { color: var(--mat-sys-primary); }
    .vista-previa { margin: 12px 0 0; font-size: 0.88rem; color: var(--mat-sys-on-surface-variant); }
    .nota-pie { margin: 10px 0 0; font-size: 0.8rem; color: var(--mat-sys-on-surface-variant); }
    @media (max-width: 700px) {
      /* Tres botones no caben en una fila de 360 px («Guardar y anotar otro» se partía en tres
         renglones): ese va solo arriba, a todo el ancho, y Cancelar + Guardar debajo. La barra de la
         hoja (_transporte-dialogos.scss) es nowrap con más especificidad: de ahí el !important. */
      .acciones-gasto { flex-wrap: wrap !important; }
      .acciones-gasto .btn-otro { order: -1; flex: 1 1 100% !important; }
      .ficha-rapida { min-height: 44px; }
      .campo-foto input[type='file']::file-selector-button { min-height: 44px; }
    }
  `,
})
export class ViaticosGastoDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly servicio = inject(ViaticosService);
  private readonly dialogRef = inject(MatDialogRef<ViaticosGastoDialog>);
  private readonly snackbar = inject(MatSnackBar);

  readonly data = inject<ViaticosGastoData>(MAT_DIALOG_DATA);
  readonly uploadsBase = UPLOADS_BASE;
  readonly conceptos = CONCEPTOS_RAPIDOS;
  /** Tope del calendario: un gasto que ya se hizo. */
  readonly hoy = hoyDate();
  private readonly hoyIso = dateToIso(this.hoy);
  readonly conductor = conductorDe(this.data.resumen) ?? 'el conductor';
  readonly dias = diasParaElegir(this.data.resumen, this.hoyIso);
  /** La foto que ya tiene el gasto que se corrige (si tiene). */
  readonly fotoActual = this.data.item?.adjunto_url?.trim() || null;
  /** Al anotar, la foto se sube con `crear` (quien abre este diálogo lo tiene); al corregir, con `editar`. */
  readonly puedeFoto = this.data.resumen.estado !== 'anulado';

  readonly guardando = signal(false);
  readonly subiendo = signal(false);
  readonly ocupado = computed(() => this.guardando() || this.subiendo());
  readonly archivo = signal<File | null>(null);
  /** Cuántos se han guardado con este diálogo abierto (con «Guardar y anotar otro»). */
  readonly anotados = signal(0);
  readonly ultimoAnotado = signal<string | null>(null);
  /**
   * El saldo de los viáticos según lo anotado, en centavos: el del servidor, menos lo que se ha
   * anotado con este diálogo. Con él va la vista previa.
   */
  private readonly saldoCts = signal(cts(this.data.resumen.saldo));

  private readonly campoConcepto = viewChild<ElementRef<HTMLInputElement>>('campoConcepto');
  private readonly campoFoto = viewChild<ElementRef<HTMLInputElement>>('campoFoto');

  readonly form = this.fb.group({
    concepto: [this.data.item?.concepto ?? '', [Validators.required, Validators.pattern(/\S/)]],
    valor: [
      (this.data.item ? Number(this.data.item.valor) : null) as number | null,
      [Validators.required, Validators.min(0.01)],
    ],
    fecha: [
      isoToDate(this.data.item ? this.data.item.fecha : fechaInicialGasto(this.data.resumen, this.hoyIso)) ?? hoyDate(),
      Validators.required,
    ],
  });

  private readonly valor = toSignal(this.form.controls.valor.valueChanges, { initialValue: this.form.controls.valor.value });
  private readonly concepto = toSignal(this.form.controls.concepto.valueChanges, { initialValue: this.form.controls.concepto.value });
  private readonly fecha = toSignal(this.form.controls.fecha.valueChanges, { initialValue: this.form.controls.fecha.value });
  readonly conceptoActual = computed(() => (this.concepto() ?? '').trim());
  readonly fechaIso = computed(() => dateToIso(this.fecha()));

  /** «Con este gasto, a Yojan le quedarían $ X por gastar o devolver.» (sin signos). */
  readonly vistaPrevia = computed(() => {
    const valor = Number(this.valor());
    if (!Number.isFinite(valor) || valor <= 0) return null;
    const anterior = this.data.item ? cts(this.data.item.valor) : 0;
    const saldo = this.saldoCts() + anterior - Math.round(valor * 100);
    return `${this.data.item ? 'Con el gasto corregido' : 'Con este gasto'}, ${despuesDelCambio(saldo, this.data.resumen)}.`;
  });

  constructor() {
    protegerCambios(this.dialogRef, () => this.form, {
      ocupado: () => this.ocupado(),
      // Después de «Guardar y anotar otro», cerrar con Escape o tocando afuera (sin nada nuevo
      // escrito) dice cuántos quedaron anotados, igual que «Listo».
      resultadoGuardado: () => (this.anotados() > 0 && !this.form.dirty ? this.anotados() : undefined),
    });
  }

  ponerConcepto(c: string): void {
    this.form.controls.concepto.setValue(c);
    this.form.controls.concepto.markAsDirty();
  }

  ponerFecha(iso: string): void {
    this.form.controls.fecha.setValue(isoToDate(iso) ?? hoyDate());
    this.form.controls.fecha.markAsDirty();
  }

  seleccionarArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    this.archivo.set(input.files?.[0] ?? null);
    this.form.markAsDirty();
  }

  /** Cancelar (o «Listo» después de anotar varios): lo guardado ya está guardado. */
  cerrar(): void {
    if (this.ocupado()) return;
    this.dialogRef.close(this.anotados() > 0 ? this.anotados() : undefined);
  }

  /**
   * Guarda el gasto y, si se escogió, sube la foto. Con `otro`, el diálogo queda abierto: limpia
   * en qué, valor y foto, conserva la fecha y vuelve al primer campo.
   */
  async guardar(otro: boolean): Promise<void> {
    if (this.form.invalid || this.ocupado()) return;
    const v = this.form.getRawValue();
    const concepto = v.concepto.trim();
    const valor = Number(v.valor);
    const fecha = dateToIso(v.fecha)!;
    const viajeId = this.data.resumen.viaje_id;
    let guardado: VehiculoGasto;
    this.guardando.set(true);
    try {
      guardado = this.data.item
        ? await firstValueFrom(this.servicio.corregirGasto(viajeId, this.data.item.id, { fecha, concepto, valor }))
        : await firstValueFrom(this.servicio.anotarGasto(viajeId, { fecha, concepto, valor }));
    } catch (err) {
      avisarErrorAlGuardar(this.snackbar, err, 'No fue posible guardar el gasto');
      return;
    } finally {
      this.guardando.set(false);
    }

    const anterior = this.data.item ? cts(this.data.item.valor) : 0;
    this.saldoCts.update((s) => s + anterior - Math.round(valor * 100));
    this.anotados.update((n) => n + 1);
    this.data.alGuardar?.();

    const archivo = this.archivo();
    if (archivo) {
      this.subiendo.set(true);
      try {
        await firstValueFrom(this.servicio.subirFoto(viajeId, guardado.id, archivo));
      } catch (err) {
        // El gasto ya quedó anotado: solo la foto faltó, y se puede subir desde la lista.
        const detalle = detalleDeError(err, '');
        this.snackbar.open(
          `El gasto quedó anotado, pero la foto no se pudo subir${detalle ? ` (${detalle})` : ''}. Súbala desde la lista.`,
          'OK',
          { duration: 8000 },
        );
      } finally {
        this.subiendo.set(false);
      }
    }

    if (!otro) {
      this.dialogRef.close(this.anotados());
      return;
    }
    const n = this.anotados();
    this.ultimoAnotado.set(
      `Anotado: ${concepto} ${pesosDeCts(Math.round(valor * 100))} (van ${n}). ${comoQuedaAhora(this.saldoCts(), this.data.resumen)}.`,
    );
    // Primero el foco (el campo que lo pierde queda «tocado») y después limpiar: así el formulario
    // vacío no sale en rojo como si se hubiera intentado guardar sin datos.
    this.campoConcepto()?.nativeElement.focus();
    this.form.reset({ concepto: '', valor: null, fecha: v.fecha });
    this.archivo.set(null);
    const foto = this.campoFoto()?.nativeElement;
    if (foto) foto.value = '';
  }
}
