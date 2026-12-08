import {
  cadeirasDaMesa,
  contorno,
  corpo,
  distancia,
  formaDoFixo,
  formaRetangular,
  girar,
  ehPorta,
  localizarPorta,
  maximoPorTamanho,
  noTamanho,
  ocupacao,
  quantoSaiDaSala,
  type Forma,
} from './geometria.ts';
import type { Evento, Item, Movel, Ponto, Porta } from './tipos.ts';

export const TOLERANCIA = 0.01;
/** Passagem mínima até um lugar (gente passando de lado entre fileiras). */
export const PASSAGEM_ATE_LUGAR = 0.4;
/** Espaço livre na frente do buffet ou bar, pra fila. */
export const ESPACO_DA_FILA = 1;
/** Passagem usada pra contar os lugares com acesso largo. */
export const PASSAGEM_ACESSIVEL = 0.9;

/** A mesa de DJ pode ficar em cima do palco. */
export const vaiEmCima = (a: Movel, b: Movel) =>
  (a.visual === 'dj' && b.visual === 'palco') || (a.visual === 'palco' && b.visual === 'dj');

/** Fica no lugar ao gerar e ao corrigir: travado, ou colocado e mexido à mão. */
export const fica = (i: Pick<Item, 'travado' | 'manter'> | undefined): boolean => !!i && (i.travado || i.manter === true);

export const ehMesa = (movel: Movel) => movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular';

export interface Colocado {
  item: Item;
  movel: Movel;
  corpo: Forma;
  /** O corpo mais as cadeiras com gente sentada. */
  ocupacao: Forma;
  /** A ocupação mais a passagem atrás das cadeiras. */
  comPassagem: Forma;
  /** Distância do centro até a ponta mais longe. */
  alcance: number;
}

export function medir(item: Item, original: Movel, espacoCadeira: number, passagem = PASSAGEM_ATE_LUGAR): Colocado {
  const movel = noTamanho(item, original);
  const comPassagem = ocupacao(item, movel, espacoCadeira + passagem);
  const alcance = comPassagem.raio + Math.max(...comPassagem.pontos.map((p) => Math.hypot(p.x - item.x, p.y - item.y)));
  return { item, movel, corpo: corpo(item, movel), ocupacao: ocupacao(item, movel, espacoCadeira), comPassagem, alcance };
}

/** Lugares de um item: as cadeiras da mesa ou a própria cadeira solta. */
export function lugaresDoItem(item: Item, movel: Movel): { x: number; y: number; rotacao: number }[] {
  return movel.categoria === 'cadeira' ? [item] : cadeirasDaMesa(item, movel);
}

export function maximoDeCadeiras(item: Pick<Item, 'lado'> & Partial<Pick<Item, 'largura' | 'profundidade'>>, movel: Movel): number {
  return Math.min(movel.lugares, maximoPorTamanho(item, movel));
}

/** A faixa da fila, na frente (1) ou atrás (-1) do buffet. */
export function faixaDaFila({ item, movel }: Colocado, lado: 1 | -1): Forma {
  const centro = girar({ x: 0, y: (lado * (movel.profundidade + ESPACO_DA_FILA)) / 2 }, item.rotacao);
  return formaRetangular(item.x + centro.x, item.y + centro.y, movel.largura, ESPACO_DA_FILA, item.rotacao);
}

/** Duas mesas retangulares encostadas formam uma mesa só e não precisam de passagem. */
export function estaoEncostadas(a: Colocado, b: Colocado): boolean {
  return (
    a.movel.categoria === 'mesa_retangular' &&
    b.movel.categoria === 'mesa_retangular' &&
    distancia(a.corpo, b.corpo) <= 0.05
  );
}

export function cadeirasSeBatem(a: Colocado, b: Colocado): boolean {
  const formas = (c: Colocado): Forma[] => cadeirasDaMesa(c.item, c.movel).map((k) => ({ pontos: [{ x: k.x, y: k.y }], raio: 0.2 }));
  const deB = formas(b);
  return formas(a).some((x) => deB.some((y) => distancia(x, y) < -TOLERANCIA));
}

/** O salão com o que já está nele. Responde rápido se mais um item cabe num ponto. */
export class Cena {
  readonly sala: Ponto[];
  readonly portas: { porta: Porta; areaLivre: Forma; centro: Ponto; paraDentro: Ponto }[];
  readonly fixos: { nome: string; forma: Forma; tapaVisao: boolean }[];
  readonly colocados: Colocado[] = [];
  /** Corredores que precisam continuar livres. */
  reservas: Forma[] = [];
  /** Espaço a mais que o mínimo, em metros. Só é usado na hora de montar o layout. */
  folga = 0;
  private readonly moveis: Map<string, Movel>;

  constructor(
    readonly evento: Evento,
    itens: Item[] = [],
  ) {
    this.sala = contorno(evento.sala.pontos);
    this.moveis = new Map(evento.moveis.map((m) => [m.id, m]));
    // Janela e vidro ficam na parede, mas não são entrada: não entram aqui.
    this.portas = evento.portas.filter(ehPorta).flatMap((porta) => {
      const local = localizarPorta(porta, evento.sala.pontos);
      return local ? [{ porta, areaLivre: local.areaLivre, centro: local.centro, paraDentro: local.paraDentro }] : [];
    });
    this.fixos = evento.fixos.map((f) => ({ nome: f.nome, forma: formaDoFixo(f), tapaVisao: f.tapaVisao }));
    itens.forEach((i) => this.colocar(i));
  }

  /** Passagem entre mesas, já com a folga. */
  get corredor(): number {
    return this.evento.regras.corredor + this.folga;
  }

  movel(id: string): Movel | undefined {
    return this.moveis.get(id);
  }

  medir(item: Item): Colocado | null {
    const movel = this.moveis.get(item.movelId);
    return movel ? medir(item, movel, this.evento.regras.espacoCadeira, PASSAGEM_ATE_LUGAR + this.folga * 0.3) : null;
  }

  colocar(item: Item): void {
    const medido = this.medir(item);
    if (medido) this.colocados.push(medido);
  }

  tirar(item: Item): void {
    const i = this.colocados.findIndex((c) => c.item === item);
    if (i >= 0) this.colocados.splice(i, 1);
  }

  usados(movelId: string): number {
    return this.colocados.filter((c) => c.movel.id === movelId).length;
  }

  /** O palco, telão ou mesa principal, pra onde as pessoas olham. */
  foco(): Colocado | undefined {
    return this.colocados.find((c) => c.movel.papel === 'foco');
  }

  /** Diz se o item cabe ali seguindo todas as distâncias. */
  cabe(item: Item): boolean {
    const novo = this.medir(item);
    if (!novo) return false;
    if (quantoSaiDaSala(novo.comPassagem, this.sala) > TOLERANCIA) return false;
    if (this.portas.some((p) => distancia(novo.ocupacao, p.areaLivre) < -TOLERANCIA)) return false;
    if (this.fixos.some((f) => distancia(novo.comPassagem, f.forma) < -TOLERANCIA)) return false;
    if (!novo.movel.circulavel && this.reservas.some((r) => distancia(novo.ocupacao, r) < -TOLERANCIA)) return false;
    return this.colocados.every((outro) => outro.item === item || this.convivem(novo, outro));
  }

  private convivem(a: Colocado, b: Colocado): boolean {
    const { corredor } = this;
    const { distanciaFoco } = this.evento.regras;
    const entreCentros = Math.hypot(a.item.x - b.item.x, a.item.y - b.item.y);
    if (entreCentros > a.alcance + b.alcance + Math.max(corredor, distanciaFoco)) return true;
    if (vaiEmCima(a.movel, b.movel)) return true;
    if (distancia(a.corpo, b.corpo) < -TOLERANCIA) return false;
    if (distancia(a.ocupacao, b.corpo) < -TOLERANCIA || distancia(a.corpo, b.ocupacao) < -TOLERANCIA) return false;

    for (const [estrutura, outro] of [
      [a, b],
      [b, a],
    ] as const) {
      if (estrutura.movel.categoria !== 'estrutura') continue;
      if (outro.movel.categoria === 'estrutura') return true;
      const temGente = outro.item.cadeiras > 0 || outro.movel.categoria === 'cadeira';
      if (!temGente) return true;
      if (estrutura.movel.papel === 'foco') return distancia(outro.ocupacao, estrutura.corpo) >= distanciaFoco - TOLERANCIA;
      return estrutura.movel.circulavel || distancia(outro.comPassagem, estrutura.corpo) >= -TOLERANCIA;
    }
    if (ehMesa(a.movel) && ehMesa(b.movel)) {
      if (estaoEncostadas(a, b)) return !cadeirasSeBatem(a, b);
      return distancia(a.ocupacao, b.ocupacao) >= corredor - TOLERANCIA;
    }
    if (ehMesa(a.movel) !== ehMesa(b.movel)) return distancia(a.ocupacao, b.ocupacao) >= PASSAGEM_ATE_LUGAR - TOLERANCIA;
    return true;
  }

  /** Procura, em círculos cada vez maiores, o lugar válido mais perto. */
  acharPerto(item: Item, distanciaMaxima: number, passo = 0.1): Item | null {
    if (this.cabe(item)) return item;
    for (let raio = passo; raio <= distanciaMaxima + 1e-6; raio += passo) {
      const pontos = Math.max(8, Math.min(32, Math.round((2 * Math.PI * raio) / passo)));
      for (let k = 0; k < pontos; k++) {
        const angulo = (2 * Math.PI * k) / pontos;
        const candidato = { ...item, x: item.x + raio * Math.cos(angulo), y: item.y + raio * Math.sin(angulo) };
        if (this.cabe(candidato)) return candidato;
      }
    }
    return null;
  }
}
