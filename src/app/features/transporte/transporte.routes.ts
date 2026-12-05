import { Routes } from '@angular/router';

/** Rutas del módulo de transporte (la turbo). */
export const TRANSPORTE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'viajes' },
  {
    path: 'resumen',
    title: 'Resumen de transporte | Lactis',
    loadComponent: () => import('./resumen.page').then((m) => m.TransporteResumenPage),
  },
  {
    path: 'viajes',
    title: 'Viajes | Lactis',
    loadComponent: () => import('./viaje-list.page').then((m) => m.ViajeListPage),
  },
  {
    // El id llega al componente por input (withComponentInputBinding en app.config).
    path: 'viajes/:id',
    title: 'Detalle del viaje | Lactis',
    loadComponent: () => import('./viaje-detail.page').then((m) => m.ViajeDetailPage),
  },
  {
    // La plata que la caja le entrega al conductor del viaje, en qué la gasta y lo que devuelve.
    path: 'viajes/:id/viaticos',
    title: 'Viáticos del viaje | Lactis',
    loadComponent: () => import('./viaticos-viaje.page').then((m) => m.ViaticosViajePage),
  },
  {
    path: 'caja',
    title: 'Caja y deudas | Lactis',
    loadComponent: () => import('./caja-turbo.page').then((m) => m.CajaTurboPage),
  },
  {
    path: 'cartera',
    title: 'Cartera de fletes | Lactis',
    loadComponent: () => import('./cartera-fletes.page').then((m) => m.CarteraFletesPage),
  },
  {
    path: 'vehiculos',
    title: 'Vehículos | Lactis',
    loadComponent: () => import('./vehiculo-list.page').then((m) => m.VehiculoListPage),
  },
  {
    path: 'mantenimiento',
    title: 'Mantenimiento | Lactis',
    loadComponent: () => import('./mantenimiento.page').then((m) => m.MantenimientoPage),
  },
  {
    // Vincular el Telegram de los conductores (para que le manden los gastos al bot) y el propio
    // (para recibir los avisos).
    path: 'telegram',
    title: 'Telegram | Lactis',
    loadComponent: () => import('./telegram.page').then((m) => m.TelegramPage),
  },
];
