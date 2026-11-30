import type { Canto, Ponto } from './tipos.ts';

/**
 * Contas da importação de planta baixa. A pessoa clica nos cantos do salão
 * em cima da imagem (em pixels) e diz quanto mede uma parede. Daqui sai o
 * salão em metros e o lugar da imagem embaixo dele.
 */

/** Até este ângulo, em graus, a parede vira reta na horizontal ou na vertical. */
export const ANGULO_DO_IMA = 6;

const arredondar = (v: number) => Math.round(v * 100) / 100;

/** Endireita a parede que vai do canto anterior até o novo, se ela estiver quase reta. */
export function endireitar(anterior: Ponto, novo: Ponto, graus = ANGULO_DO_IMA): Ponto {
  const dx = novo.x - anterior.x;
  const dy = novo.y - anterior.y;
  if (dx === 0 && dy === 0) return novo;
  const angulo = (Math.abs(Math.atan2(dy, dx)) * 180) / Math.PI;
  if (angulo <= graus || angulo >= 180 - graus) return { x: novo.x, y: anterior.y };
  if (Math.abs(angulo - 90) <= graus) return { x: anterior.x, y: novo.y };
  return novo;
}

/** Tamanho de cada parede do contorno fechado, em pixels. A parede i vai do canto i ao i+1. */
export function paredesEmPixels(pontos: Ponto[]): number[] {
  return pontos.map((p, i) => {
    const q = pontos[(i + 1) % pontos.length]!;
    return Math.hypot(q.x - p.x, q.y - p.y);
  });
}

/** Quantos metros vale um pixel, a partir de uma parede de medida conhecida. */
export function metrosPorPixel(comprimentoPx: number, metros: number): number {
  if (!(comprimentoPx > 0) || !(metros > 0)) return 0;
  return metros / comprimentoPx;
}

/** Área com sinal (positiva no sentido horário da tela). */
function areaComSinal(pontos: Ponto[]): number {
  return pontos.reduce((s, p, i) => {
    const q = pontos[(i + 1) % pontos.length]!;
    return s + (p.x * q.y - q.x * p.y);
  }, 0) / 2;
}

export interface PlantaConvertida {
  cantos: Canto[];
  /** Onde a imagem fica, em metros, pra aparecer alinhada embaixo do salão. */
  fundo: { x: number; y: number; largura: number; altura: number };
}

/**
 * Converte o contorno clicado em cantos do salão, em metros. O canto mais
 * acima e à esquerda do salão vira (0, 0), e a imagem acompanha.
 */
export function converterPlanta(pontosPx: Ponto[], imagem: { largura: number; altura: number }, escala: number): PlantaConvertida {
  if (pontosPx.length < 3 || !(escala > 0)) throw new Error('Precisa de pelo menos 3 cantos e de uma medida.');
  // Sempre no mesmo sentido, pra as paredes ficarem numeradas igual aos outros formatos.
  const ordenados = areaComSinal(pontosPx) < 0 ? [...pontosPx].reverse() : pontosPx;
  const x0 = Math.min(...ordenados.map((p) => p.x));
  const y0 = Math.min(...ordenados.map((p) => p.y));
  return {
    cantos: ordenados.map((p) => ({ x: arredondar((p.x - x0) * escala), y: arredondar((p.y - y0) * escala), curva: 0 })),
    fundo: {
      x: arredondar(-x0 * escala),
      y: arredondar(-y0 * escala),
      largura: arredondar(imagem.largura * escala),
      altura: arredondar(imagem.altura * escala),
    },
  };
}

/** O canto mais perto do ponto, se estiver a menos de `tolerancia`. Senão, -1. */
export function cantoPerto(pontos: Ponto[], p: Ponto, tolerancia: number): number {
  let melhor = -1;
  let menor = tolerancia;
  pontos.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= menor) {
      menor = d;
      melhor = i;
    }
  });
  return melhor;
}

/**
 * Cria um canto na parede mais perto do ponto (contorno fechado), no pé da
 * perpendicular. Devolve os cantos novos, ou null se nenhuma parede estiver perto.
 */
export function inserirCanto(pontos: Ponto[], p: Ponto, tolerancia: number): { pontos: Ponto[]; indice: number } | null {
  let melhor: { indice: number; ponto: Ponto; distancia: number } | null = null;
  pontos.forEach((a, i) => {
    const b = pontos[(i + 1) % pontos.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const tamanho = dx * dx + dy * dy;
    if (tamanho === 0) return;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / tamanho));
    const pe = { x: a.x + t * dx, y: a.y + t * dy };
    const distancia = Math.hypot(pe.x - p.x, pe.y - p.y);
    // Bem em cima de um canto não cria outro.
    if (t < 0.02 || t > 0.98) return;
    if (distancia <= tolerancia && (!melhor || distancia < melhor.distancia)) melhor = { indice: i + 1, ponto: pe, distancia };
  });
  if (!melhor) return null;
  const { indice, ponto } = melhor as { indice: number; ponto: Ponto };
  return { pontos: [...pontos.slice(0, indice), ponto, ...pontos.slice(indice)], indice };
}
