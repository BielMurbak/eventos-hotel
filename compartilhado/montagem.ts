import { ehMesa, lugaresDoItem } from './cena.ts';
import { contorno, girar, noTamanho, paredesDaSala, sobMedida } from './geometria.ts';
import type { Canto, Evento, Item, Movel, Ponto } from './tipos.ts';

export interface DistanciaAteParede {
  parede: number;
  metros: number;
  /** Onde a medida encosta na parede. */
  ponto: Ponto;
}

/**
 * Distância do centro até a parede mais perto na horizontal e na vertical.
 * Com as duas medidas e uma trena, a equipe acha o ponto exato.
 */
export function distanciasAteParedes(p: Ponto, cantos: Canto[]): DistanciaAteParede[] {
  const trechos = paredesDaSala(cantos).flatMap((parede, i) =>
    parede.pontos.slice(1).map((b, k) => ({ a: parede.pontos[k]!, b, numero: i + 1 })),
  );
  const maisPerto = (eixo: 'x' | 'y'): DistanciaAteParede[] => {
    const outro = eixo === 'x' ? 'y' : 'x';
    let melhor: DistanciaAteParede | null = null;
    for (const { a, b, numero } of trechos) {
      if (a[outro] > p[outro] === b[outro] > p[outro]) continue;
      const valor = a[eixo] + ((p[outro] - a[outro]) / (b[outro] - a[outro])) * (b[eixo] - a[eixo]);
      const metros = Math.abs(valor - p[eixo]);
      if (!melhor || metros < melhor.metros) {
        melhor = { parede: numero, metros, ponto: eixo === 'x' ? { x: valor, y: p.y } : { x: p.x, y: valor } };
      }
    }
    return melhor ? [melhor] : [];
  };
  return [...maisPerto('x'), ...maisPerto('y')];
}

export interface Fileira {
  nome: string;
  cadeiras: number;
  /** Quantas há em cada bloco, separados por corredor. */
  blocos: number[];
  /** A cadeira da ponta esquerda, pra quem olha pra frente. É por ela que a equipe começa. */
  primeira: Ponto;
}

/** Junta as cadeiras soltas em fileiras, da frente pro fundo. */
export function montarFileiras(cadeiras: Item[]): Fileira[] {
  const porDirecao = new Map<number, Item[]>();
  for (const c of cadeiras) {
    const direcao = ((Math.round(c.rotacao) % 360) + 360) % 360;
    porDirecao.set(direcao, [...(porDirecao.get(direcao) ?? []), c]);
  }
  const fileiras: Omit<Fileira, 'nome'>[] = [];
  for (const [direcao, grupo] of porDirecao) {
    // Desvira a sala, pra todo mundo olhar pra cima e as fileiras ficarem na horizontal.
    const locais = grupo.map((c) => ({ ...girar(c, -direcao), cadeira: { x: c.x, y: c.y } })).sort((a, b) => a.y - b.y);
    const linhas: (typeof locais)[] = [];
    for (const p of locais) {
      const ultima = linhas.at(-1);
      if (ultima && Math.abs(ultima[0]!.y - p.y) < 0.3) ultima.push(p);
      else linhas.push([p]);
    }
    for (const linha of linhas) {
      linha.sort((a, b) => a.x - b.x);
      const blocos: number[] = [];
      linha.forEach((p, i) => {
        if (i === 0 || p.x - linha[i - 1]!.x > 0.9) blocos.push(1);
        else blocos[blocos.length - 1]!++;
      });
      fileiras.push({ cadeiras: linha.length, blocos, primeira: linha[0]!.cadeira });
    }
  }
  return fileiras.map((f, i) => ({ ...f, nome: `Fileira ${i + 1}` }));
}

export interface ItemDaFolha {
  item: Item;
  movel: Movel;
  cadeiras: number;
  distancias: DistanciaAteParede[];
}

export interface FolhaDeMontagem {
  /** O que separar no depósito. */
  separar: { nome: string; quantidade: number; /** Quantos passam do estoque e precisam ser alugados ou emprestados. */ alugar: number }[];
  estruturas: ItemDaFolha[];
  mesas: ItemDaFolha[];
  /** Ex.: 8 mesas com 9 cadeiras. */
  resumoDasMesas: { mesas: number; cadeiras: number; nome: string }[];
  fileiras: (Fileira & { distancias: DistanciaAteParede[] })[];
  totalCadeiras: number;
}

const ordemNatural = new Intl.Collator('pt-BR', { numeric: true });

export function montarFolha(evento: Evento, itens: Item[]): FolhaDeMontagem {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const linhas = itens
    .flatMap((item): ItemDaFolha[] => {
      const cadastrado = moveis.get(item.movelId);
      if (!cadastrado) return [];
      const movel = noTamanho(item, cadastrado);
      const distancias = movel.categoria === 'cadeira' ? [] : distanciasAteParedes(item, evento.sala.pontos);
      return [{ item, movel, cadeiras: lugaresDoItem(item, movel).length, distancias }];
    })
    .sort((a, b) => ordemNatural.compare(a.item.rotulo, b.item.rotulo));
  const totalCadeiras = linhas.reduce((s, l) => s + l.cadeiras, 0);

  // Cada tamanho é uma linha: a peça puxada sob medida não é a mesma que está no depósito.
  const porTamanho = new Map<string, { nome: string; quantidade: number; alugar: number }>();
  for (const m of evento.moveis.filter((x) => x.categoria !== 'cadeira')) {
    porTamanho.set(m.id, { nome: m.foraDoEstoque ? `${m.nome} (fora do estoque)` : m.nome, quantidade: 0, alugar: 0 });
  }
  const usados = new Map<string, number>();
  for (const { item, movel } of linhas) {
    if (movel.categoria === 'cadeira') continue;
    usados.set(movel.id, (usados.get(movel.id) ?? 0) + 1);
    const chave = sobMedida(item) ? `${movel.id}/${movel.largura}x${movel.profundidade}` : movel.id;
    const linha = porTamanho.get(chave) ?? { nome: `${movel.nome} sob medida ${medida(movel.largura)} × ${medida(movel.profundidade)} m`, quantidade: 0, alugar: 0 };
    porTamanho.set(chave, { ...linha, quantidade: linha.quantidade + 1 });
  }
  // O que passar do estoque vai na linha do móvel, pra equipe saber quanto alugar.
  for (const [id, quantos] of usados) {
    const cadastrado = moveis.get(id);
    const linha = porTamanho.get(id);
    if (cadastrado && linha && !cadastrado.foraDoEstoque) linha.alugar = Math.max(0, quantos - cadastrado.estoque);
  }
  const separar = [...porTamanho.values()];
  const cadeirasNoEstoque = evento.moveis.filter((m) => m.categoria === 'cadeira').reduce((s, m) => s + m.estoque, 0);
  separar.push({ nome: 'Cadeiras', quantidade: totalCadeiras, alugar: Math.max(0, totalCadeiras - cadeirasNoEstoque) });

  const mesas = linhas.filter((l) => ehMesa(l.movel));
  const resumo = new Map<string, FolhaDeMontagem['resumoDasMesas'][number]>();
  for (const { movel, cadeiras } of mesas) {
    const chave = `${movel.id}/${cadeiras}`;
    const atual = resumo.get(chave) ?? { mesas: 0, cadeiras, nome: movel.nome };
    resumo.set(chave, { ...atual, mesas: atual.mesas + 1 });
  }
  return {
    separar: separar.filter((s) => s.quantidade > 0),
    estruturas: linhas.filter((l) => l.movel.categoria === 'estrutura'),
    mesas,
    resumoDasMesas: [...resumo.values()].sort((a, b) => b.mesas - a.mesas),
    fileiras: montarFileiras(linhas.filter((l) => l.movel.categoria === 'cadeira').map((l) => l.item)).map((f) => ({
      ...f,
      distancias: distanciasAteParedes(f.primeira, evento.sala.pontos),
    })),
    totalCadeiras,
  };
}

const medida = (v: number) => v.toFixed(2).replace('.', ',');

/** O espaço especial não deixa o número e o "m" ficarem em linhas diferentes. */
export const emMetros = (v: number) => `${v.toFixed(2).replace('.', ',')}\u00a0m`;

export function textoDasDistancias(distancias: DistanciaAteParede[]): string {
  return distancias.map((d) => `${emMetros(d.metros)} da parede ${d.parede}`).join(' e ');
}

export function dataPorExtenso(data: string): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  if (!ano || !mes || !dia) return '';
  return new Date(ano, mes - 1, dia).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Resumo pronto pra colar no WhatsApp. */
export function textoDaMontagem(evento: Evento, itens: Item[], erros: number): string {
  const folha = montarFolha(evento, itens);
  const quando = [dataPorExtenso(evento.data), evento.horario && `pronto até ${evento.horario}`].filter(Boolean).join(', ');
  const blocos = [
    [`*${evento.nome}*`, evento.sala.nome, quando].filter(Boolean).join('\n'),
    erros > 0 ? `*ATENÇÃO: há ${erros} ponto(s) pra corrigir antes de montar.*` : '',
    `*Separar*\n${folha.separar.map((s) => `- ${s.quantidade}x ${s.nome}${s.alugar > 0 ? ` (alugar ${s.alugar})` : ''}`).join('\n')}`,
    folha.resumoDasMesas.length > 0
      ? `*Mesas*\n${folha.resumoDasMesas.map((r) => `- ${r.mesas}x ${r.nome}${r.cadeiras ? ` com ${r.cadeiras} cadeiras` : ''}`).join('\n')}`
      : '',
    folha.fileiras.length > 0
      ? `*Fileiras*\n${folha.fileiras.map((f) => `- ${f.nome}: ${f.cadeiras} cadeiras${f.blocos.length > 1 ? ` (${f.blocos.join(' + ')})` : ''}`).join('\n')}`
      : '',
    evento.recado ? `*Recado*\n${evento.recado}` : '',
  ];
  return blocos.filter(Boolean).join('\n\n');
}

/** O salão como desenho SVG, pras miniaturas. */
export function desenhoDaSala(cantos: Canto[]): { caminho: string; caixa: string } {
  const pontos = contorno(cantos);
  const xs = pontos.map((p) => p.x);
  const ys = pontos.map((p) => p.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const folga = Math.max(w, h) * 0.06;
  return {
    caminho: `M${pontos.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L')}Z`,
    caixa: `${x - folga} ${y - folga} ${w + folga * 2} ${h + folga * 2}`,
  };
}
