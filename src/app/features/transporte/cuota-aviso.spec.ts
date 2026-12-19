import { AlertaCuota } from '../../core/models';
import { pesosExactos } from '../../shared/pipes';
import { conceptoCuota, textoCuota } from './cuota-aviso';

const CUOTA = pesosExactos(1500000);

const BASE: AlertaCuota = {
  vehiculo_id: 'veh-1',
  vehiculo_placa: 'ABC123',
  vehiculo_nombre: 'La Turbo',
  fecha_vencimiento: '2026-12-15',
  dias_restantes: 3,
  cuotas_sin_pagar: 1,
  valor_cuota: '1500000.00',
  estado: 'por_vencer',
};

describe('aviso de la cuota de la turbo', () => {
  it('dice cuándo vence, cuánto es y cuántas faltan', () => {
    expect(textoCuota(BASE)).toBe('vence el 15/12/2026, en 3 días · ' + CUOTA);
    expect(textoCuota({ ...BASE, dias_restantes: 0 })).toBe('vence hoy (15/12/2026) · ' + CUOTA);
    expect(textoCuota({ ...BASE, dias_restantes: 1 })).toBe('vence mañana (15/12/2026) · ' + CUOTA);
    expect(textoCuota({ ...BASE, dias_restantes: -1, estado: 'vencido' })).toBe(
      'venció ayer (15/12/2026) · ' + CUOTA,
    );
    expect(
      textoCuota({ ...BASE, dias_restantes: -34, cuotas_sin_pagar: 2, valor_cuota: null, estado: 'vencido' }),
    ).toBe('venció el 15/12/2026, hace 34 días · faltan 2 cuotas por pagar');
  });

  it('el concepto del pago dice el mes de la cuota', () => {
    expect(conceptoCuota('2026-12-15')).toBe('Cuota de diciembre de 2026');
    expect(conceptoCuota('2027-01-31')).toBe('Cuota de enero de 2027');
  });
});
