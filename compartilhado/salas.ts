import type { Canto } from './tipos.ts';

const c = (x: number, y: number, curva = 0): Canto => ({ x, y, curva });

export interface MedidaDoModelo {
  id: string;
  nome: string;
  valor: number;
}

/** Um formato de salão que a pessoa ajusta só trocando as medidas. */
export interface ModeloDeSala {
  id: string;
  nome: string;
  medidas: MedidaDoModelo[];
  desenhar(m: Record<string, number>): Canto[];
}

const medida = (id: string, nome: string, valor: number): MedidaDoModelo => ({ id, nome, valor });

export const MODELOS_DE_SALA: ModeloDeSala[] = [
  {
    id: 'retangular',
    nome: 'Retangular',
    medidas: [medida('l', 'Largura', 15), medida('p', 'Profundidade', 10)],
    desenhar: ({ l = 15, p = 10 }) => [c(0, 0), c(l, 0), c(l, p), c(0, p)],
  },
  {
    id: 'funil',
    nome: 'Dois salões com diagonal',
    medidas: [
      medida('l', 'Largura do maior', 14),
      medida('p', 'Profundidade do maior', 12),
      medida('d', 'Comprimento da diagonal', 3),
      medida('l2', 'Largura do menor', 6),
      medida('p2', 'Profundidade do menor', 6),
    ],
    desenhar({ l = 14, p = 12, d = 3, l2 = 6, p2 = 6 }) {
      const menor = Math.min(p2, p);
      const topo = (p - menor) / 2;
      const base = topo + menor;
      return [c(0, 0), c(l, 0), c(l + d, topo), c(l + d + l2, topo), c(l + d + l2, base), c(l + d, base), c(l, p), c(0, p)];
    },
  },
  {
    id: 'redondo',
    nome: 'Redondo',
    medidas: [medida('d', 'Diâmetro', 14)],
    desenhar({ d = 14 }) {
      const r = d / 2;
      // Quatro quartos de círculo. O meio da parede 1 fica no topo, o da 2 na direita, e assim por diante.
      const s = r * Math.SQRT1_2;
      const curva = r - s;
      return [c(r - s, r - s, curva), c(r + s, r - s, curva), c(r + s, r + s, curva), c(r - s, r + s, curva)];
    },
  },
  {
    id: 'arredondado',
    nome: 'Ponta arredondada',
    medidas: [medida('l', 'Largura da parte reta', 12), medida('p', 'Profundidade', 10), medida('r', 'Avanço da curva', 4)],
    desenhar: ({ l = 12, p = 10, r = 4 }) => [c(0, 0), c(l, 0, Math.min(r, p / 2)), c(l, p), c(0, p)],
  },
  {
    id: 'l',
    nome: 'Em L',
    medidas: [
      medida('l', 'Largura total', 18),
      medida('p', 'Profundidade total', 15),
      medida('rl', 'Largura do recorte', 6),
      medida('rp', 'Profundidade do recorte', 6),
    ],
    desenhar({ l = 18, p = 15, rl = 6, rp = 6 }) {
      const x = Math.max(0.5, l - rl);
      const y = Math.max(0.5, p - rp);
      return [c(0, 0), c(l, 0), c(l, y), c(x, y), c(x, p), c(0, p)];
    },
  },
  {
    id: 't',
    nome: 'Em T',
    medidas: [
      medida('l', 'Largura de cima', 18),
      medida('p', 'Profundidade de cima', 8),
      medida('l2', 'Largura de baixo', 8),
      medida('p2', 'Profundidade de baixo', 6),
    ],
    desenhar({ l = 18, p = 8, l2 = 8, p2 = 6 }) {
      const x = (l - Math.min(l2, l - 1)) / 2;
      return [c(0, 0), c(l, 0), c(l, p), c(l - x, p), c(l - x, p + p2), c(x, p + p2), c(x, p), c(0, p)];
    },
  },
  {
    id: 'chanfrado',
    nome: 'Cantos cortados',
    medidas: [medida('l', 'Largura', 16), medida('p', 'Profundidade', 12), medida('k', 'Corte dos cantos', 2.5)],
    desenhar({ l = 16, p = 12, k = 2.5 }) {
      const q = Math.min(k, l / 2 - 0.25, p / 2 - 0.25);
      return [c(q, 0), c(l - q, 0), c(l, q), c(l, p - q), c(l - q, p), c(q, p), c(0, p - q), c(0, q)];
    },
  },
  {
    id: 'leque',
    nome: 'Leque',
    medidas: [medida('l', 'Largura da frente', 8), medida('f', 'Largura do fundo', 18), medida('p', 'Profundidade', 12)],
    desenhar({ l = 8, f = 18, p = 12 }) {
      const maior = Math.max(l, f);
      return [c((maior - l) / 2, 0), c((maior + l) / 2, 0), c((maior + f) / 2, p), c((maior - f) / 2, p)];
    },
  },
];

export const medidasIniciais = (modelo: ModeloDeSala): Record<string, number> =>
  Object.fromEntries(modelo.medidas.map((m) => [m.id, m.valor]));
