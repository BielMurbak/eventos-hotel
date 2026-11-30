import { arestas, dentroDoPoligono, distancia, limites, type Forma } from './geometria.ts';
import type { Ponto } from './tipos.ts';

/** O salão como papel quadriculado, pra procurar caminhos e espaços livres. */
export class Mapa {
  readonly colunas: number;
  readonly linhas: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly dentro: Uint8Array;
  private readonly paredes: Forma[];

  constructor(
    sala: Ponto[],
    readonly passo: number,
  ) {
    const b = limites(sala);
    this.x0 = b.x0;
    this.y0 = b.y0;
    this.colunas = Math.max(1, Math.ceil((b.x1 - b.x0) / passo - 1e-6));
    this.linhas = Math.max(1, Math.ceil((b.y1 - b.y0) / passo - 1e-6));
    this.paredes = arestas(sala).map(([p, q]) => ({ pontos: [p, q], raio: 0 }));
    this.dentro = new Uint8Array(this.colunas * this.linhas);
    for (let i = 0; i < this.dentro.length; i++) this.dentro[i] = dentroDoPoligono(this.centro(i), sala) ? 1 : 0;
  }

  centro(indice: number): Ponto {
    return {
      x: this.x0 + ((indice % this.colunas) + 0.5) * this.passo,
      y: this.y0 + (Math.floor(indice / this.colunas) + 0.5) * this.passo,
    };
  }

  /** Visita os quadradinhos dentro de um retângulo. */
  private visitar(x0: number, y0: number, x1: number, y1: number, fazer: (indice: number) => void): void {
    const c0 = Math.max(0, Math.floor((x0 - this.x0) / this.passo));
    const c1 = Math.min(this.colunas - 1, Math.floor((x1 - this.x0) / this.passo));
    const l0 = Math.max(0, Math.floor((y0 - this.y0) / this.passo));
    const l1 = Math.min(this.linhas - 1, Math.floor((y1 - this.y0) / this.passo));
    for (let l = l0; l <= l1; l++) for (let c = c0; c <= c1; c++) fazer(l * this.colunas + c);
  }

  /** Os quadradinhos a até essa distância de um ponto. */
  perto(p: Ponto, raio: number): number[] {
    const achados: number[] = [];
    this.visitar(p.x - raio, p.y - raio, p.x + raio, p.y + raio, (i) => {
      const q = this.centro(i);
      if (Math.hypot(q.x - p.x, q.y - p.y) <= raio) achados.push(i);
    });
    return achados;
  }

  /**
   * Onde cabe alguém com essa largura. A folga de meio quadradinho evita
   * reprovar uma passagem que tem exatamente a medida pedida.
   */
  livres(obstaculos: Forma[], largura: number, comFolga = true): Uint8Array {
    const raio = Math.max(0, largura / 2 - (comFolga ? this.passo / 2 : 0));
    const mapa = this.dentro.slice();
    for (const forma of [...obstaculos, ...this.paredes]) {
      const b = limites(forma.pontos);
      const f = forma.raio + raio;
      this.visitar(b.x0 - f, b.y0 - f, b.x1 + f, b.y1 + f, (i) => {
        if (mapa[i] && distancia({ pontos: [this.centro(i)], raio: 0 }, forma) < raio - 1e-6) mapa[i] = 0;
      });
    }
    return mapa;
  }

  private vizinhos(i: number): number[] {
    const c = i % this.colunas;
    return [
      i - this.colunas,
      c < this.colunas - 1 ? i + 1 : -1,
      i + this.colunas,
      c > 0 ? i - 1 : -1,
    ];
  }

  /** Tudo que dá pra alcançar andando a partir destes quadradinhos. */
  alcancar(livre: Uint8Array, inicio: number[]): Uint8Array {
    const visitado = new Uint8Array(livre.length);
    const fila = inicio.filter((i) => livre[i]);
    for (const i of fila) visitado[i] = 1;
    for (let k = 0; k < fila.length; k++) {
      for (const v of this.vizinhos(fila[k]!)) {
        if (v >= 0 && v < livre.length && livre[v] && !visitado[v]) {
          visitado[v] = 1;
          fila.push(v);
        }
      }
    }
    return visitado;
  }

  /**
   * O caminho com menos curvas entre dois pontos. `custo` deixa alguns lugares
   * mais caros, pra rota desviar das áreas com mesas quando der.
   */
  rota(livre: Uint8Array, de: Ponto, ate: Ponto, custo: (p: Ponto) => number): Ponto[] | null {
    const inicio = this.maisPerto(livre, de);
    const alvo = this.maisPerto(livre, ate);
    if (inicio < 0 || alvo < 0) return null;
    // Cada estado é um quadradinho e a direção de chegada: virar custa caro.
    const gasto = new Float64Array(livre.length * 4).fill(Infinity);
    const veioDe = new Int32Array(livre.length * 4).fill(-1);
    const fila = new Fila();
    for (let d = 0; d < 4; d++) {
      gasto[inicio * 4 + d] = 0;
      fila.por(inicio * 4 + d, 0);
    }
    for (let atual = fila.tirar(); atual; atual = fila.tirar()) {
      if (atual.custo > gasto[atual.estado]!) continue;
      const celula = Math.floor(atual.estado / 4);
      const direcao = atual.estado % 4;
      if (celula === alvo) {
        const caminho: Ponto[] = [];
        for (let e = atual.estado; e >= 0; e = veioDe[e]!) caminho.push(this.centro(Math.floor(e / 4)));
        return caminho.reverse();
      }
      this.vizinhos(celula).forEach((v, d) => {
        if (v < 0 || v >= livre.length || !livre[v]) return;
        const novo = atual.custo + this.passo * custo(this.centro(v)) + (d === direcao ? 0 : 1.5);
        const estado = v * 4 + d;
        if (novo < gasto[estado]!) {
          gasto[estado] = novo;
          veioDe[estado] = atual.estado;
          fila.por(estado, novo);
        }
      });
    }
    return null;
  }

  private maisPerto(livre: Uint8Array, p: Ponto): number {
    let melhor = -1;
    let menor = Infinity;
    for (const i of this.perto(p, 2)) {
      if (!livre[i]) continue;
      const q = this.centro(i);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < menor) {
        menor = d;
        melhor = i;
      }
    }
    return melhor;
  }
}

/** Fila de prioridade simples: sai primeiro o que custa menos. */
class Fila {
  private readonly itens: { estado: number; custo: number }[] = [];

  por(estado: number, custo: number): void {
    const a = this.itens;
    a.push({ estado, custo });
    let i = a.length - 1;
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (a[pai]!.custo <= a[i]!.custo) break;
      [a[pai], a[i]] = [a[i]!, a[pai]!];
      i = pai;
    }
  }

  tirar(): { estado: number; custo: number } | undefined {
    const a = this.itens;
    const primeiro = a[0];
    const ultimo = a.pop();
    if (!primeiro || !ultimo || a.length === 0) return primeiro;
    a[0] = ultimo;
    let i = 0;
    for (;;) {
      const e = 2 * i + 1;
      const d = e + 1;
      let menor = i;
      if (e < a.length && a[e]!.custo < a[menor]!.custo) menor = e;
      if (d < a.length && a[d]!.custo < a[menor]!.custo) menor = d;
      if (menor === i) return primeiro;
      [a[menor], a[i]] = [a[i]!, a[menor]!];
      i = menor;
    }
  }
}

export interface Retangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Os maiores retângulos vazios do salão. Ajuda muito em salas irregulares e redondas. */
export function espacosLivres(sala: Ponto[], obstaculos: Forma[], quantos = 5): Retangulo[] {
  const passo = 0.5;
  const mapa = new Mapa(sala, passo);
  const livre = mapa.livres(obstaculos, passo, false);
  const achados: Retangulo[] = [];
  while (achados.length < quantos) {
    const alturas = new Array<number>(mapa.colunas).fill(0);
    let melhor = { area: 0, c0: 0, c1: 0, l0: 0, l1: 0 };
    for (let l = 0; l < mapa.linhas; l++) {
      for (let c = 0; c < mapa.colunas; c++) alturas[c] = livre[l * mapa.colunas + c] ? alturas[c]! + 1 : 0;
      for (let c = 0; c < mapa.colunas; c++) {
        let altura = Infinity;
        for (let d = c; d >= 0 && alturas[d]! > 0; d--) {
          altura = Math.min(altura, alturas[d]!);
          const area = altura * (c - d + 1);
          if (area > melhor.area) melhor = { area, c0: d, c1: c, l0: l - altura + 1, l1: l };
        }
      }
    }
    if (melhor.area * passo * passo < 4) break;
    for (let l = melhor.l0; l <= melhor.l1; l++) {
      for (let c = melhor.c0; c <= melhor.c1; c++) livre[l * mapa.colunas + c] = 0;
    }
    const a = mapa.centro(melhor.l0 * mapa.colunas + melhor.c0);
    const b = mapa.centro(melhor.l1 * mapa.colunas + melhor.c1);
    achados.push({ x0: a.x - passo / 2, y0: a.y - passo / 2, x1: b.x + passo / 2, y1: b.y + passo / 2 });
  }
  return achados;
}
