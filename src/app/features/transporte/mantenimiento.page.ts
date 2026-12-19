import { Component, viewChild } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';

import { PageHeader } from '../../shared/page-header';
import { CuotaAviso } from './cuota-aviso';
import { DocumentoListTab } from './documento-list.tab';
import { GastoGeneralListTab } from './gasto-general-list.tab';
import { MantenimientoListTab } from './mantenimiento-list.tab';

/**
 * Página de mantenimiento del vehículo con pestañas: mantenimientos, documentos
 * legales (con alertas de vencimiento) y gastos generales (sin viaje).
 */
@Component({
  selector: 'app-mantenimiento-page',
  imports: [
    MatTabsModule, PageHeader, CuotaAviso, MantenimientoListTab, DocumentoListTab, GastoGeneralListTab,
  ],
  template: `
    <div class="page pagina-transporte">
      <!-- El subtítulo dice qué se anota aquí: «Mantenimiento» solo no deja ver que también están los
           documentos y los gastos del vehículo que no son de un viaje. -->
      <app-page-header titulo="Mantenimiento" subtitulo="Arreglos, documentos (SOAT, tecnomecánica…) y gastos del vehículo que no son de un viaje" />
      <!-- La cuota mensual de la turbo por vencer o sin pagar: arriba de las pestañas, para que se
           vea en cualquiera. Al pagarla queda como gasto general «Cuota de la turbo». -->
      <app-cuota-aviso (pagada)="gastosGenerales()?.cargar()" />
      <!-- En el celular las tres pestañas tienen que caber sin flechas: la última pierde «generales»
           (el botón y el aviso de cada pestaña siguen diciendo «gasto general»). -->
      <mat-tab-group>
        <mat-tab>
          <ng-template mat-tab-label>Mantenimientos</ng-template>
          <app-mantenimiento-list-tab />
        </mat-tab>
        <mat-tab>
          <ng-template mat-tab-label>Documentos</ng-template>
          <app-documento-list-tab />
        </mat-tab>
        <mat-tab>
          <ng-template mat-tab-label><span>Gastos <span class="solo-escritorio">generales</span></span></ng-template>
          <app-gasto-general-list-tab />
        </mat-tab>
      </mat-tab-group>
    </div>
  `,
  styles: `
    @media (max-width: 700px) {
      .solo-escritorio { display: none; }
    }
  `,
})
export class MantenimientoPage {
  readonly gastosGenerales = viewChild(GastoGeneralListTab);
}
