import { SugerenciaConductorTransporte } from '../../core/models';
import {
  avisoConductorSinTelegram,
  claveConductor,
  coincideFlexible,
  loEncuentraElBot,
  palabrasDeNombre,
  parecido,
  vinculadoMasParecido,
} from './nombres-conductor';

/**
 * Las reglas de nombres del bot (copia de app/modules/telegram/nombres.py) y el aviso de U0 bajo
 * «Conductor» del viaje. Lo que se cuida: la pantalla nunca dice «no lo va a encontrar» de un
 * nombre que el bot SÍ encuentra, y la sugerencia es la misma que daría difflib en el servidor.
 */

const vinculado = (nombre: string): SugerenciaConductorTransporte => ({ nombre, vinculado: true, tiene_viajes: true });
const sinTelegram = (nombre: string): SugerenciaConductorTransporte => ({ nombre, vinculado: false, tiene_viajes: true });

describe('nombres del conductor (U0)', () => {
  it('palabrasDeNombre quita espacios de sobra, mayúsculas y los tratamientos del comienzo', () => {
    expect(palabrasDeNombre('  Don  Pedro   Pérez ')).toEqual(['pedro', 'perez']);
    expect(palabrasDeNombre('Señor Luis')).toEqual(['luis']);
    expect(palabrasDeNombre('DOÑA Rosa')).toEqual(['rosa']);
    expect(palabrasDeNombre('Sr. Luis')).toEqual(['luis']);
    expect(palabrasDeNombre('Doña Rosa')).toEqual(['rosa']);
    expect(palabrasDeNombre('Don')).toEqual([]);
    expect(palabrasDeNombre(null)).toEqual([]);
    // Solo al comienzo: un «don» en medio es parte del nombre.
    expect(palabrasDeNombre('Pedro Don')).toEqual(['pedro', 'don']);
  });

  it('claveConductor da lo mismo que clave_conductor del servidor (sin tildes, sin mayúsculas, sin espacios de sobra)', () => {
    // Valores sacados de app/modules/telegram/nombres.py en el back.
    expect(claveConductor('  Pedro   PÉREZ ')).toBe('pedro perez');
    expect(claveConductor('Pe\u0301rez')).toBe('perez');
    expect(claveConductor('Muñoz')).toBe('munoz');
    expect(claveConductor('Señor Luis')).toBe('senor luis');
    expect(claveConductor('DOÑA Rosa')).toBe('dona rosa');
    expect(claveConductor('Straße')).toBe('strasse');
    expect(claveConductor('Ünal Çelik')).toBe('unal celik');
    expect(claveConductor(null)).toBe('');
  });

  it('«Pedro Perez» sin tilde es «Pedro Pérez» para el bot (reglas 1 y 2)', () => {
    expect(loEncuentraElBot('Pedro Perez', ['Pedro Pérez'])).toBeTrue();
    expect(loEncuentraElBot('Don Pedro Perez Gómez', ['Pedro Pérez'])).toBeTrue();
    expect(coincideFlexible('Pedro Perez', 'Pedro Pérez Gómez')).toBeTrue();
    expect(avisoConductorSinTelegram('Pedro Perez', [vinculado('Pedro Pérez')])).toBeNull();
  });

  it('coincideFlexible: un nombre es el comienzo del otro, palabra por palabra (no letra por letra)', () => {
    expect(coincideFlexible('Don Pedro', 'Pedro')).toBeTrue();
    expect(coincideFlexible('Pedro Pérez', 'pedro')).toBeTrue();
    expect(coincideFlexible('Pedro', 'Pedrito')).toBeFalse();
    expect(coincideFlexible('Ana', 'Anabel')).toBeFalse();
    expect(coincideFlexible('Pérez Pedro', 'Pedro')).toBeFalse();
    expect(coincideFlexible('Don', 'Pedro')).toBeFalse();
  });

  it('parecido da lo mismo que difflib.SequenceMatcher(None, a, b).ratio() de Python', () => {
    // Valores sacados de Python 3 en el back.
    expect(parecido('pedro perez', 'pedro pérez')).toBeCloseTo(0.9090909, 6);
    expect(parecido('yojan', 'yohan')).toBeCloseTo(0.8, 6);
    expect(parecido('pedro', 'pedrito')).toBeCloseTo(0.8333333, 6);
    expect(parecido('abcd', 'bcde')).toBeCloseTo(0.75, 6);
    expect(parecido('jhon', 'john')).toBeCloseTo(0.75, 6);
    expect(parecido('luis', 'pedro pérez')).toBe(0);
    expect(parecido('', '')).toBe(1);
  });

  it('loEncuentraElBot: clave exacta, o flexible solo si sale UN vinculado', () => {
    expect(loEncuentraElBot('pedro  PÉREZ', ['Pedro Pérez'])).toBeTrue();
    expect(loEncuentraElBot('Don Pedro', ['Pedro Pérez', 'Yojan'])).toBeTrue();
    // Dos Pedros vinculados: el bot no escoge entre los dos.
    expect(loEncuentraElBot('Pedro', ['Pedro Pérez', 'Pedro Gómez'])).toBeFalse();
    // Pero el nombre exacto de uno de ellos sí.
    expect(loEncuentraElBot('Pedro Gómez', ['Pedro Pérez', 'Pedro Gómez'])).toBeTrue();
    expect(loEncuentraElBot('', ['Pedro'])).toBeFalse();
  });

  it('vinculadoMasParecido: el de mayor parecido, solo desde 0,6', () => {
    expect(vinculadoMasParecido('Yohan', ['Pedro Pérez', 'Yojan'])).toBe('Yojan');
    expect(vinculadoMasParecido('Luis', ['Pedro Pérez', 'Yojan'])).toBeNull();
  });

  describe('avisoConductorSinTelegram', () => {
    const lista = [vinculado('Pedro Pérez'), vinculado('Yojan'), sinTelegram('Luis Gómez')];

    it('con sugerencia: el texto de U0 con el vinculado más parecido', () => {
      expect(avisoConductorSinTelegram('Yohan', lista)).toBe(
        'Ojo: ningún conductor vinculado a Telegram se llama así. Si es Yojan, escríbalo igual para que el bot le anote los gastos.',
      );
    });

    it('sin ninguno parecido: no inventa un nombre y dice qué hacer', () => {
      expect(avisoConductorSinTelegram('Luis Gómez', lista)).toBe(
        'Ojo: ningún conductor vinculado a Telegram se llama así. Si él manda los gastos por Telegram, escriba el nombre igual que en «Transporte › Telegram» para que el bot se los anote.',
      );
    });

    it('nada que decir: vacío, el nombre de un vinculado, o uno que el bot encuentra por la regla flexible', () => {
      expect(avisoConductorSinTelegram('', lista)).toBeNull();
      expect(avisoConductorSinTelegram('   ', lista)).toBeNull();
      expect(avisoConductorSinTelegram(null, lista)).toBeNull();
      expect(avisoConductorSinTelegram('yojan', lista)).toBeNull();
      expect(avisoConductorSinTelegram('Don Pedro', lista)).toBeNull();
    });

    it('sin conductores vinculados no avisa (si nadie usa el bot, el aviso sobra)', () => {
      expect(avisoConductorSinTelegram('Cualquiera', [sinTelegram('Luis Gómez')])).toBeNull();
      expect(avisoConductorSinTelegram('Cualquiera', [])).toBeNull();
    });

    it('con dos vinculados que coinciden por la flexible, sí avisa: el bot no escogería', () => {
      const dos = [vinculado('Pedro Pérez'), vinculado('Pedro Gómez')];
      expect(avisoConductorSinTelegram('Pedro', dos)).toContain('ningún conductor vinculado a Telegram se llama así');
    });
  });
});
