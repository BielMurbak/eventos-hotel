import {
  arestas,
  cadeirasDaMesa,
  corpo,
  dentroDoPoligono,
  distancia,
  formaRetangular,
  limites,
  localizarPorta,
  maximoPorTamanho,
  ocupacao,
  quantoSaiDaSala,
  type Forma,
} from './geometria.ts';
import type { Conferencia, Evento, Item, Movel, Plano, Ponto, Problema } from './tipos.ts';

const TOLERANCIA = 0.01;
const MAX_ITENS = 3000;
/** Lado de cada quadradinho usado pra procurar caminhos, em metros. */
const PASSO = 0.1;
/** Passagem mínima até um lugar (gente passando de lado entre fileiras). */
export const PASSAGEM_ATE_LUGAR = 0.4;

const m = (valor: number) => `${valor.toFixed(2).replace('.', ',')} m`;
const onde = (item: Item) => `${item.rotulo} (x ${item.x.toFixed(2)}, y ${item.y.toFixed(2)})`;
const ehMesa = (movel: Movel) => movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular';

/** Transforma os conjuntos decididos pela IA em itens posicionados. */
export function expandirPlano(plano: Plano, evento: Evento, travados: Item[] = []): { itens: Item[]; problemas: Problema[] } {
  const moveis = new Map(evento.moveis.map((movel) => [movel.id, movel]));
  const itens: Item[] = travados.map((item) => ({ ...item, travado: true }));
  const problemas: Problema[] = [];
  const rotulos = new Set(itens.map((item) => item.rotulo));
  const ids = new Set(itens.map((item) => item.id));
  const contadores = new Map<string, number>();

  const proximo = (prefixo: string, usados: Set<string>, sempreNumerar: boolean): string => {
    let n = contadores.get(prefixo) ?? 0;
    let nome: string;
    do {
      n++;
      nome = !sempreNumerar && n === 1 ? prefixo : `${prefixo}${sempreNumerar ? '' : ' '}${n}`;
    } while (usados.has(nome));
    contadores.set(prefixo, n);
    usados.add(nome);
    return nome;
  };
  const erro = (mensagem: string) => problemas.push({ nivel: 'erro', mensagem, itens: [] });

  for (const conjunto of plano.conjuntos) {
    const movel = moveis.get(conjunto.movelId);
    if (!movel) {
      erro(`O conjunto "${conjunto.nome}" usa o móvel "${conjunto.movelId}", que não existe na lista.`);
      continue;
    }
    if (conjunto.colunas < 1 || conjunto.linhas < 1) {
      erro(`O conjunto "${conjunto.nome}" precisa ter pelo menos 1 coluna e 1 linha.`);
      continue;
    }
    if (itens.length + conjunto.colunas * conjunto.linhas > MAX_ITENS) {
      erro(`O conjunto "${conjunto.nome}" passa do limite de ${MAX_ITENS} itens.`);
      continue;
    }
    const prefixo = ehMesa(movel) ? 'M' : movel.categoria === 'cadeira' ? 'C' : movel.nome;
    for (let linha = 0; linha < conjunto.linhas; linha++) {
      for (let coluna = 0; coluna < conjunto.colunas; coluna++) {
        itens.push({
          id: proximo('item-', ids, true),
          rotulo: proximo(prefixo, rotulos, movel.categoria !== 'estrutura'),
          movelId: movel.id,
          x: conjunto.x + coluna * conjunto.espacoX,
          y: conjunto.y + linha * conjunto.espacoY,
          rotacao: conjunto.rotacao,
          cadeiras: ehMesa(movel) ? Math.max(0, conjunto.cadeiras) : 0,
          lado: ehMesa(movel) ? conjunto.lado : 'nenhum',
          travado: false,
        });
      }
    }
  }
  return { itens, problemas };
}

interface Colocado {
  item: Item;
  movel: Movel;
  corpo: Forma;
  ocupacao: Forma;
  alcance: number;
}

/** Confere medidas, estoque, lugares, portas e caminhos. É conta pura, sem IA. */
export function conferir(evento: Evento, itens: Item[]): Conferencia {
  const problemas: Problema[] = [];
  const erro = (mensagem: string, ...envolvidos: Item[]) =>
    problemas.push({ nivel: 'erro', mensagem, itens: envolvidos.map((i) => i.id) });
  const aviso = (mensagem: string, ...envolvidos: Item[]) =>
    problemas.push({ nivel: 'aviso', mensagem, itens: envolvidos.map((i) => i.id) });

  const { regras } = evento;
  const sala = evento.sala.pontos;
  const moveis = new Map(evento.moveis.map((movel) => [movel.id, movel]));
  const colocados: Colocado[] = [];

  for (const item of itens) {
    const movel = moveis.get(item.movelId);
    if (!movel) {
      erro(`${onde(item)} usa um móvel que não está na lista.`, item);
      continue;
    }
    const area = ocupacao(item, movel, regras.espacoCadeira);
    const alcance = area.raio + Math.max(...area.pontos.map((p) => Math.hypot(p.x - item.x, p.y - item.y)));
    colocados.push({ item, movel, corpo: corpo(item, movel), ocupacao: area, alcance });
  }

  // Cada item sozinho: dentro da sala, longe de portas e itens fixos, cadeiras que cabem.
  const portas = evento.portas.flatMap((porta) => {
    const local = localizarPorta(porta, sala);
    return local ? [{ porta, local }] : [];
  });
  for (const { item, movel, ocupacao: area } of colocados) {
    const fora = quantoSaiDaSala(area, sala);
    if (fora > TOLERANCIA) erro(`${onde(item)} passa ${m(fora)} da parede${item.cadeiras ? ', contando as cadeiras' : ''}.`, item);
    for (const { porta, local } of portas) {
      if (distancia(area, local.areaLivre) < -TOLERANCIA) erro(`${onde(item)} invade a área livre da porta "${porta.nome}".`, item);
    }
    for (const fixo of evento.fixos) {
      const d = distancia(area, formaRetangular(fixo.x, fixo.y, fixo.largura, fixo.profundidade));
      if (d < -TOLERANCIA) erro(`${onde(item)} bate em "${fixo.nome}" (entra ${m(-d)}).`, item);
    }
    if (ehMesa(movel) && item.cadeiras > 0) {
      const maximo = Math.min(movel.lugares, maximoPorTamanho(item, movel));
      if (item.cadeiras > maximo) {
        erro(`${onde(item)} tem ${item.cadeiras} cadeiras, mas nessa posição cabem ${maximo}.`, item);
      }
    }
  }

  // Cada par de itens: batidas e passagens apertadas.
  for (let i = 0; i < colocados.length; i++) {
    const a = colocados[i]!;
    for (let j = i + 1; j < colocados.length; j++) {
      const b = colocados[j]!;
      const entreCentros = Math.hypot(a.item.x - b.item.x, a.item.y - b.item.y);
      if (entreCentros > a.alcance + b.alcance + regras.corredor) continue;

      const entreCorpos = distancia(a.corpo, b.corpo);
      if (entreCorpos < -TOLERANCIA) {
        erro(`${onde(a.item)} e ${onde(b.item)} estão um em cima do outro (${m(-entreCorpos)}).`, a.item, b.item);
        continue;
      }
      const cadeiraBate = Math.min(distancia(a.ocupacao, b.corpo), distancia(a.corpo, b.ocupacao));
      if (cadeiraBate < -TOLERANCIA) {
        erro(`As cadeiras entre ${onde(a.item)} e ${onde(b.item)} não cabem: faltam ${m(-cadeiraBate)}.`, a.item, b.item);
        continue;
      }
      if (!ehMesa(a.movel) || !ehMesa(b.movel)) continue;
      const encostadas =
        a.movel.categoria === 'mesa_retangular' && b.movel.categoria === 'mesa_retangular' && entreCorpos <= 0.05;
      const passagem = distancia(a.ocupacao, b.ocupacao);
      if (encostadas) {
        if (passagem < -TOLERANCIA && cadeirasSeBatem(a, b)) {
          erro(`As cadeiras de ${onde(a.item)} e ${onde(b.item)} se batem no canto.`, a.item, b.item);
        }
        continue;
      }
      if (passagem < regras.corredor - TOLERANCIA) {
        const texto = passagem < 0 ? `as áreas ocupadas se cruzam em ${m(-passagem)}` : `a passagem tem ${m(passagem)}`;
        erro(
          `Entre ${onde(a.item)} e ${onde(b.item)}, ${texto}. O mínimo é ${m(regras.corredor)}: afaste mais ${m(regras.corredor - passagem)}.`,
          a.item,
          b.item,
        );
      }
    }
  }

  // Estoque e itens obrigatórios.
  for (const movel of evento.moveis) {
    const usados = colocados.filter((c) => c.movel.id === movel.id).length;
    if (usados > movel.estoque) erro(`Foram usadas ${usados} unidades de "${movel.nome}", mas há ${movel.estoque} no estoque.`);
    if (usados < movel.obrigatorio) erro(`Faltam ${movel.obrigatorio - usados} de "${movel.nome}", que é obrigatório.`);
  }
  const soltas = colocados.filter((c) => c.movel.categoria === 'cadeira').length;
  const nasMesas = colocados.reduce((soma, c) => soma + cadeirasDaMesa(c.item, c.movel).length, 0);
  const lugares = soltas + nasMesas;
  const estoqueCadeiras = evento.moveis.filter((x) => x.categoria === 'cadeira').reduce((soma, x) => soma + x.estoque, 0);
  if (nasMesas > 0 && lugares > estoqueCadeiras) erro(`São ${lugares} cadeiras no total, mas há ${estoqueCadeiras} no estoque.`);
  if (lugares < evento.lugaresSentados) {
    erro(`Há ${lugares} lugares, mas o evento pede ${evento.lugaresSentados}. Faltam ${evento.lugaresSentados - lugares}.`);
  } else if (lugares > evento.lugaresSentados) {
    aviso(`Há ${lugares - evento.lugaresSentados} lugares a mais do que o pedido.`);
  }

  if (portas.length === 0) aviso('Nenhuma porta cadastrada: não deu pra conferir os caminhos.');
  else conferirCaminhos(evento, colocados, erro);

  return { ok: !problemas.some((p) => p.nivel === 'erro'), lugares, problemas };
}

function cadeirasSeBatem(a: Colocado, b: Colocado): boolean {
  const formas = (c: Colocado) => cadeirasDaMesa(c.item, c.movel).map((k) => formaRetangular(k.x, k.y, 0.45, 0.45, k.rotacao));
  const deB = formas(b);
  return formas(a).some((x) => deB.some((y) => distancia(x, y) < -TOLERANCIA));
}

/** Procura caminhos na sala como quem pinta um papel quadriculado. */
function conferirCaminhos(evento: Evento, colocados: Colocado[], erro: (mensagem: string, ...itens: Item[]) => void) {
  const sala = evento.sala.pontos;
  const { x0, y0, x1, y1 } = limites(sala);
  const colunas = Math.ceil((x1 - x0) / PASSO);
  const linhas = Math.ceil((y1 - y0) / PASSO);
  const centro = (indice: number): Ponto => ({
    x: x0 + ((indice % colunas) + 0.5) * PASSO,
    y: y0 + (Math.floor(indice / colunas) + 0.5) * PASSO,
  });
  const perto = (p: Ponto, raio: number, visitar: (indice: number, distancia: number) => void) => {
    const c0 = Math.max(0, Math.floor((p.x - raio - x0) / PASSO));
    const c1 = Math.min(colunas - 1, Math.floor((p.x + raio - x0) / PASSO));
    const l0 = Math.max(0, Math.floor((p.y - raio - y0) / PASSO));
    const l1 = Math.min(linhas - 1, Math.floor((p.y + raio - y0) / PASSO));
    for (let l = l0; l <= l1; l++) {
      for (let c = c0; c <= c1; c++) {
        const indice = l * colunas + c;
        const q = centro(indice);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d <= raio) visitar(indice, d);
      }
    }
  };

  const obstaculos: Forma[] = [
    ...colocados.filter((c) => !c.movel.circulavel).map((c) => c.ocupacao),
    ...evento.fixos.map((f) => formaRetangular(f.x, f.y, f.largura, f.profundidade)),
    ...arestas(sala).map(([a, b]) => ({ pontos: [a, b], raio: 0 })),
  ];
  const dentro = new Uint8Array(colunas * linhas);
  for (let i = 0; i < dentro.length; i++) dentro[i] = dentroDoPoligono(centro(i), sala) ? 1 : 0;

  /** Quadradinhos onde cabe alguém (ou um carrinho) com essa largura. */
  const livres = (largura: number): Uint8Array => {
    const raio = Math.max(0, largura / 2 - PASSO / 2);
    const mapa = dentro.slice();
    for (const forma of obstaculos) {
      const b = limites(forma.pontos);
      const folga = forma.raio + raio;
      const c0 = Math.max(0, Math.floor((b.x0 - folga - x0) / PASSO));
      const c1 = Math.min(colunas - 1, Math.floor((b.x1 + folga - x0) / PASSO));
      const l0 = Math.max(0, Math.floor((b.y0 - folga - y0) / PASSO));
      const l1 = Math.min(linhas - 1, Math.floor((b.y1 + folga - y0) / PASSO));
      for (let l = l0; l <= l1; l++) {
        for (let c = c0; c <= c1; c++) {
          const i = l * colunas + c;
          if (mapa[i] && distancia({ pontos: [centro(i)], raio: 0 }, forma) < raio - 1e-6) mapa[i] = 0;
        }
      }
    }
    return mapa;
  };

  const espalhar = (mapa: Uint8Array, inicio: number[]): Uint8Array => {
    const visitado = new Uint8Array(mapa.length);
    const fila = inicio.filter((i) => mapa[i]);
    for (const i of fila) visitado[i] = 1;
    for (let k = 0; k < fila.length; k++) {
      const i = fila[k]!;
      const c = i % colunas;
      const vizinhos = [c > 0 ? i - 1 : -1, c < colunas - 1 ? i + 1 : -1, i - colunas, i + colunas];
      for (const v of vizinhos) {
        if (v >= 0 && v < mapa.length && mapa[v] && !visitado[v]) {
          visitado[v] = 1;
          fila.push(v);
        }
      }
    }
    return visitado;
  };

  const entradas = (mapa: Uint8Array, largura: number) =>
    evento.portas.flatMap((porta) => {
      const local = localizarPorta(porta, sala);
      if (!local) return [];
      const celulas: number[] = [];
      perto(local.centro, Math.max(porta.livre, largura / 2 + 0.3), (i) => {
        if (mapa[i]) celulas.push(i);
      });
      return [{ porta, celulas }];
    });

  // 1. Corredor principal ligando as portas.
  const largo = livres(evento.regras.corredorPrincipal);
  const portasLargas = entradas(largo, evento.regras.corredorPrincipal);
  const primeira = portasLargas[0];
  if (primeira) {
    const alcancado = espalhar(largo, primeira.celulas);
    for (const { porta, celulas } of portasLargas) {
      if (celulas.length === 0) {
        erro(`Não há passagem de ${m(evento.regras.corredorPrincipal)} na frente da porta "${porta.nome}".`);
      } else if (porta !== primeira.porta && primeira.celulas.length > 0 && !celulas.some((i) => alcancado[i])) {
        erro(`Falta um corredor de ${m(evento.regras.corredorPrincipal)} ligando "${primeira.porta.nome}" e "${porta.nome}".`);
      }
    }
  }

  // 2. Todo lugar com caminho até alguma porta.
  const estreito = livres(PASSAGEM_ATE_LUGAR);
  const alcancado = espalhar(estreito, entradas(estreito, PASSAGEM_ATE_LUGAR).flatMap((e) => e.celulas));
  const alcance = evento.regras.espacoCadeira + PASSAGEM_ATE_LUGAR / 2;
  const presos: { item: Item; quantos: number }[] = [];
  for (const { item, movel } of colocados) {
    const lugares = movel.categoria === 'cadeira' ? [{ x: item.x, y: item.y }] : cadeirasDaMesa(item, movel);
    const quantos = lugares.filter((lugar) => {
      let chega = false;
      perto(lugar, alcance, (i) => {
        if (alcancado[i]) chega = true;
      });
      return !chega;
    }).length;
    if (quantos > 0) presos.push({ item, quantos });
  }
  if (presos.length > 0) {
    const total = presos.reduce((soma, p) => soma + p.quantos, 0);
    const exemplos = presos.slice(0, 4).map((p) => onde(p.item)).join('; ');
    erro(`${total} lugar(es) sem caminho até uma porta, por exemplo: ${exemplos}. Atrás de cada cadeira precisa sobrar ${m(PASSAGEM_ATE_LUGAR)} livres, ligados a um corredor. Afaste da parede ou do obstáculo, ou tire as cadeiras desse lado.`, ...presos.map((p) => p.item));
  }
}
