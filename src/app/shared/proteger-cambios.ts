import { MatDialogRef } from '@angular/material/dialog';
import { FormGroup } from '@angular/forms';

/** Lo que el diálogo le cuenta a la protección, si lo necesita. */
export interface OpcionesProteccion {
  /**
   * Mientras devuelva true (está guardando), el clic afuera y Escape no cierran:
   * cerrar no cancela el envío, y la pantalla de origen se quedaría sin saber
   * que sí se guardó. El diálogo debe deshabilitar también su botón «Cancelar».
   */
  ocupado?: () => boolean;
  /**
   * Si devuelve algo distinto de undefined, el registro YA se guardó (diálogos de
   * dos fases, como «adjunte el recibo»): se cierra con ese resultado sin preguntar
   * por «cambios sin guardar», que ya no existen, y la pantalla de origen recarga.
   */
  resultadoGuardado?: () => unknown;
}

/**
 * Evita perder lo tecleado al cerrar un diálogo por accidente.
 * Intercepta el clic fuera del diálogo (backdrop) y la tecla Escape: si el
 * formulario tiene cambios sin guardar, pide confirmación antes de cerrar.
 * El botón "Cancelar" sigue cerrando directo (es una acción intencional).
 *
 * Uso (una vez en el constructor del diálogo):
 *   protegerCambios(this.dialogRef, () => this.form);
 *   protegerCambios(this.dialogRef, () => this.form, { ocupado: () => this.guardando() });
 */
export function protegerCambios(
  dialogRef: MatDialogRef<unknown>,
  form: () => FormGroup,
  opciones: OpcionesProteccion = {},
): void {
  dialogRef.disableClose = true;

  const intentarCerrar = (): void => {
    if (opciones.ocupado?.()) return;
    const guardado = opciones.resultadoGuardado?.();
    if (guardado !== undefined) {
      dialogRef.close(guardado);
      return;
    }
    if (!form().dirty || confirm('Tienes cambios sin guardar. ¿Deseas descartarlos?')) {
      dialogRef.close();
    }
  };

  dialogRef.backdropClick().subscribe(() => intentarCerrar());
  dialogRef.keydownEvents().subscribe((evento) => {
    if (evento.key === 'Escape') intentarCerrar();
  });
}
