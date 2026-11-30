import { describe, expect, it } from 'vitest';
import { detectarSalao, type Imagem } from '../compartilhado/detectarSalao.ts';
import { cantoPerto, converterPlanta, endireitar, inserirCanto, metrosPorPixel, paredesEmPixels } from '../compartilhado/plantaBaixa.ts';

/** Desenha uma planta de mentira: fundo branco, paredes pretas grossas e traços finos. */
function planta(largura: number, altura: number) {
  const dados = new Uint8ClampedArray(largura * altura * 4).fill(255);
  const pintar = (x0: number, y0: number, x1: number, y1: number, cinza = 0) => {
    for (let y = Math.max(0, y0); y < Math.min(altura, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(largura, x1); x++) {
        const k = (y * largura + x) * 4;
        dados[k] = dados[k + 1] = dados[k + 2] = cinza;
      }
    }
  };
  const imagem: Imagem = { largura, altura, dados };
  return { imagem, pintar };
}

/** Salão em L, de 100,100 até 900,700, com recorte embaixo à direita (600..900 x 450..700). */
function salaoEmL(espessura = 14) {
  const { imagem, pintar } = planta(1000, 800);
  const e = espessura;
  // Paredes de fora do L.
  pintar(100 - e, 100 - e, 900 + e, 100); // topo
  pintar(900, 100 - e, 900 + e, 450 + e); // direita de cima
  pintar(600 - e, 450, 900 + e, 450 + e); // degrau
  pintar(600 - e, 450, 600, 700 + e); // direita de baixo
  pintar(100 - e, 700, 600, 700 + e); // base
  pintar(100 - e, 100 - e, 100, 700 + e); // esquerda
  // Vão de porta de 60 px na base e de 50 px na esquerda.
  pintar(300, 700, 360, 700 + e, 255);
  pintar(100 - e, 300, 100, 350, 255);
  // Móveis e textos: traços finos dentro do salão.
  for (let k = 0; k < 6; k++) pintar(200 + k * 60, 250, 230 + k * 60, 252);
  pintar(400, 300, 402, 400);
  // Cota fora do salão (linha fina) e uma sala vizinha.
  pintar(100, 60, 900, 61);
  pintar(620, 470, 880, 472);
  return imagem;
}

describe('detectar o salão na planta', () => {
  it('acha o L mesmo com portas abertas, móveis e cotas', () => {
    const achado = detectarSalao(salaoEmL());
    expect(achado).not.toBeNull();
    const { pontos } = achado!;
    expect(pontos).toHaveLength(6);
    const xs = pontos.map((p) => p.x);
    const ys = pontos.map((p) => p.y);
    // O contorno é o lado de dentro das paredes, com tolerância de 2% do tamanho.
    expect(Math.min(...xs)).toBeCloseTo(100, -1.3);
    expect(Math.max(...xs)).toBeCloseTo(900, -1.3);
    expect(Math.min(...ys)).toBeCloseTo(100, -1.3);
    expect(Math.max(...ys)).toBeCloseTo(700, -1.3);
    // Todas as paredes ficam retas (horizontais ou verticais).
    pontos.forEach((p, i) => {
      const q = pontos[(i + 1) % pontos.length]!;
      expect(Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBeLessThan(1);
    });
  });

  it('funciona com paredes de traço fino', () => {
    const { imagem, pintar } = planta(600, 400);
    pintar(50, 50, 550, 52);
    pintar(50, 348, 550, 350);
    pintar(50, 50, 52, 350);
    pintar(548, 50, 550, 350);
    const achado = detectarSalao(imagem);
    expect(achado?.pontos).toHaveLength(4);
  });

  it('desiste quando não há salão fechado', () => {
    const { imagem, pintar } = planta(400, 300);
    pintar(0, 100, 400, 101);
    expect(detectarSalao(imagem)).toBeNull();
  });
});

describe('converter a planta pra metros', () => {
  it('endireita paredes quase retas', () => {
    expect(endireitar({ x: 0, y: 0 }, { x: 100, y: 4 })).toEqual({ x: 100, y: 0 });
    expect(endireitar({ x: 0, y: 0 }, { x: 3, y: 90 })).toEqual({ x: 0, y: 90 });
    expect(endireitar({ x: 0, y: 0 }, { x: 50, y: 50 })).toEqual({ x: 50, y: 50 });
  });

  it('usa a medida de uma parede pra achar a escala e leva o canto pra (0, 0)', () => {
    const px = [
      { x: 100, y: 50 },
      { x: 500, y: 50 },
      { x: 500, y: 350 },
      { x: 100, y: 350 },
    ];
    expect(paredesEmPixels(px)).toEqual([400, 300, 400, 300]);
    const escala = metrosPorPixel(400, 20);
    const { cantos, fundo } = converterPlanta(px, { largura: 800, altura: 600 }, escala);
    expect(cantos.map((c) => [c.x, c.y])).toEqual([
      [0, 0],
      [20, 0],
      [20, 15],
      [0, 15],
    ]);
    expect(fundo).toEqual({ x: -5, y: -2.5, largura: 40, altura: 30 });
  });

  it('acerta o sentido quando os cantos foram clicados ao contrário', () => {
    const px = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 0 },
    ];
    const { cantos } = converterPlanta(px, { largura: 200, altura: 100 }, 0.1);
    expect(cantos.map((c) => [c.x, c.y])).toEqual([
      [20, 0],
      [20, 10],
      [0, 10],
      [0, 0],
    ]);
  });
});

describe('salão com cozinha ao lado', () => {
  it('fica com o salão, não com a cozinha que fecha primeiro', () => {
    const { imagem, pintar } = planta(1200, 800);
    const e = 12;
    // Salão 100..800 x 100..700, cozinha 800..1100 x 100..500.
    pintar(100 - e, 100 - e, 1100 + e, 100); // topo dos dois
    pintar(100 - e, 100, 100, 700 + e); // esquerda
    pintar(100 - e, 700, 800 + e, 700 + e); // base do salão
    pintar(800, 100, 800 + e, 700 + e); // parede entre salão e cozinha
    pintar(800, 500, 1100 + e, 500 + e); // base da cozinha
    pintar(1100, 100, 1100 + e, 500 + e); // direita da cozinha
    pintar(800, 250, 800 + e, 300, 255); // porta da cozinha, 50 px
    pintar(350, 700, 460, 700 + e, 255); // entrada, 110 px
    const achado = detectarSalao(imagem)!;
    const xs = achado.pontos.map((p) => p.x);
    expect(Math.max(...xs)).toBeLessThan(820);
    expect(Math.min(...xs)).toBeLessThan(120);
  });
});

describe('editar o contorno', () => {
  const quadrado = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  it('acha o canto perto, ou nenhum', () => {
    expect(cantoPerto(quadrado, { x: 97, y: 4 }, 6)).toBe(1);
    expect(cantoPerto(quadrado, { x: 50, y: 50 }, 6)).toBe(-1);
  });

  it('cria um canto em cima da parede, no lugar certo da lista', () => {
    const r = inserirCanto(quadrado, { x: 100.5, y: 40 }, 5)!;
    expect(r.indice).toBe(2);
    expect(r.pontos[2]).toEqual({ x: 100, y: 40 });
    expect(r.pontos).toHaveLength(5);
    // Na parede que fecha o contorno (do último canto pro primeiro).
    expect(inserirCanto(quadrado, { x: -1, y: 30 }, 5)!.indice).toBe(4);
    expect(inserirCanto(quadrado, { x: 50, y: 50 }, 5)).toBeNull();
  });
});
