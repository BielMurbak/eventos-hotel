import { describe, expect, it } from 'vitest';
import {
  arredondarEscala,
  encaixarNasParedes,
  escalaPelasCotas,
  juntarSegmentos,
  lerEscalaEscrita,
  valorDaCota,
  type Segmento,
  type TextoNaPlanta,
} from '../compartilhado/vetoresDaPlanta.ts';

const texto = (t: string, x: number, y: number, angulo = 0): TextoNaPlanta => ({ texto: t, x, y, angulo, altura: 10, largura: 30 });
const linha = (x0: number, y0: number, x1: number, y1: number): Segmento => ({ a: { x: x0, y: y0 }, b: { x: x1, y: y1 } });

describe('ler a planta em PDF', () => {
  it('acha a escala escrita na prancha', () => {
    expect(lerEscalaEscrita([{ texto: 'PLANTA BAIXA' }, { texto: 'ESCALA 1:100' }])).toBe(100);
    expect(lerEscalaEscrita([{ texto: 'Esc. 1/50' }])).toBe(50);
    // Pedaços separados também valem.
    expect(lerEscalaEscrita([{ texto: 'ESCALA' }, { texto: '1:125' }])).toBe(125);
    expect(lerEscalaEscrita([{ texto: 'Salão 1' }, { texto: '12,40' }])).toBeNull();
  });

  it('entende cotas em metros e em centímetros', () => {
    expect(valorDaCota('12,40')).toBe(12.4);
    expect(valorDaCota('8.5 m')).toBe(8.5);
    expect(valorDaCota('1240')).toBe(12.4);
    expect(valorDaCota('Salão')).toBeNull();
    expect(valorDaCota('3')).toBeNull();
  });

  it('casa cada cota com a linha dela e acha a escala que mais concorda', () => {
    // 1 unidade = 0,05 m: 12 m = 240 unidades, 8 m = 160 unidades.
    const segmentos = [linha(0, 0, 240, 0), linha(300, 0, 300, 160), linha(0, 400, 50, 400)];
    const textos = [
      texto('12,00', 120, -8),
      texto('8,00', 308, 80, 90),
      // Uma cota errada, que não bate com as outras.
      texto('5,00', 25, 392),
    ];
    const lida = escalaPelasCotas(textos, segmentos)!;
    expect(lida.metrosPorUnidade).toBeCloseTo(0.05);
    expect(lida).toMatchObject({ apoio: 2, cotas: 3 });
  });

  it('não confia numa cota só quando há outras que discordam', () => {
    const segmentos = [linha(0, 0, 240, 0), linha(0, 100, 100, 100)];
    expect(escalaPelasCotas([texto('12,00', 120, -8), texto('3,00', 50, 92)], segmentos)).toBeNull();
  });

  it('puxa a escala pra uma escala comum de arquiteto', () => {
    const papel = 0.0254 / 72;
    expect(arredondarEscala(papel * 99, papel) / papel).toBeCloseTo(100);
    expect(arredondarEscala(papel * 90, papel) / papel).toBeCloseTo(90);
  });

  it('junta uma parede desenhada em vários traços', () => {
    const juntos = juntarSegmentos([linha(0, 0, 100, 0), linha(100, 0, 250, 0), linha(0, 50, 0, 200)], 2);
    expect(juntos).toHaveLength(2);
    expect(juntos[0]).toEqual(linha(0, 0, 250, 0));
  });

  it('acerta o contorno em cima das paredes desenhadas', () => {
    // Paredes de 0 a 200 x 0 a 100; contorno achado na imagem, meio torto.
    const paredes = [linha(0, 0, 200, 0), linha(200, 0, 200, 100), linha(200, 100, 0, 100), linha(0, 100, 0, 0)];
    const torto = [
      { x: 3, y: 2 },
      { x: 197, y: -2 },
      { x: 202, y: 103 },
      { x: -1, y: 98 },
    ];
    const { pontos, acertados } = encaixarNasParedes(torto, paredes, 8);
    expect(acertados).toBe(4);
    expect(pontos.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([
      [0, 0],
      [200, 0],
      [200, 100],
      [0, 100],
    ]);
  });
});
