import {
  contorno,
  encaixarNaParede,
  girar,
  limites,
  localizarPorta,
  maximoPorTamanho,
  noTamanho,
  paredesDaSala,
  podeGirar,
  pontoNaParede,
} from './geometria.ts';
import type { Canto, Evento, Item, Movel, Ponto, Porta } from './tipos.ts';

const meio = (minimo: number, valor: number, maximo: number) => Math.max(minimo, Math.min(Math.max(minimo, maximo), valor));
export const arredondar = (v: number, passo = 0.05) => Math.round(Math.round(v / passo) * passo * 100) / 100;

/** Troca os cantos e mantém as portas dentro das paredes. */
export function mudarCantos(evento: Evento, pontos: Canto[], portas: Porta[] = evento.portas): Evento {
  const paredes = paredesDaSala(pontos);
  return {
    ...evento,
    sala: { ...evento.sala, pontos },
    portas: portas.map((p) => {
      const parede = Math.min(p.parede, paredes.length - 1);
      const { comprimento } = paredes[parede]!;
      return { ...p, parede, posicao: meio(p.largura / 2, p.posicao, comprimento - p.largura / 2) };
    }),
  };
}

/** Troca o formato do salão. Portas e pilares vão pro lugar equivalente. */
export function trocarSala(evento: Evento, pontos: Canto[]): Evento {
  const antes = limites(contorno(evento.sala.pontos));
  const depois = limites(contorno(pontos));
  const levar = (p: { x: number; y: number }) => ({
    x: depois.x0 + ((p.x - antes.x0) / (antes.x1 - antes.x0 || 1)) * (depois.x1 - depois.x0),
    y: depois.y0 + ((p.y - antes.y0) / (antes.y1 - antes.y0 || 1)) * (depois.y1 - depois.y0),
  });
  const portas = evento.portas.map((porta) => {
    const local = localizarPorta(porta, evento.sala.pontos);
    const lugar = local && encaixarNaParede(levar(local.centro), pontos, porta.largura);
    return lugar ? { ...porta, parede: lugar.parede, posicao: arredondar(lugar.posicao) } : porta;
  });
  const fixos = evento.fixos.map((f) => {
    const p = levar(f);
    return { ...f, x: arredondar(p.x), y: arredondar(p.y) };
  });
  return mudarCantos({ ...evento, fixos }, pontos, portas);
}

/**
 * Cria um canto no meio da parede. Se tiver uma porta bem ali, o canto
 * desvia dela, e as portas continuam no mesmo lugar.
 */
export function dividirParede(evento: Evento, indice: number): Evento {
  const { pontos } = evento.sala;
  const a = pontos[indice];
  if (!a || pontos.length >= 40) return evento;
  const b = pontos[(indice + 1) % pontos.length]!;
  const parede = paredesDaSala(pontos)[indice]!;
  const livre = (parte: number) =>
    evento.portas.every((p) => p.parede !== indice || Math.abs(p.posicao - parte * parede.comprimento) >= p.largura / 2);
  const parte = [0.5, 0.35, 0.65, 0.2, 0.8].find(livre) ?? 0.5;

  // Numa parede curva, cada pedaço continua seguindo o mesmo arco.
  let curvaDe = (_: number) => 0;
  if (parede.pontos.length > 2) {
    const corda = Math.hypot(b.x - a.x, b.y - a.y);
    const altura = Math.min(Math.abs(a.curva), corda / 2);
    const raio = (corda * corda) / (8 * altura) + altura / 2;
    const abertura = 4 * Math.atan((2 * altura) / corda);
    curvaDe = (pedaco) => Math.sign(a.curva) * raio * (1 - Math.cos((abertura * pedaco) / 2));
  }
  const corte = parede.comprimento * parte;
  const novo: Canto = { ...pontoNaParede(parede, corte), curva: curvaDe(1 - parte) };
  const portas = evento.portas.map((p) => {
    if (p.parede > indice) return { ...p, parede: p.parede + 1 };
    if (p.parede === indice && p.posicao > corte) return { ...p, parede: indice + 1, posicao: p.posicao - corte };
    return p;
  });
  const novos = [...pontos.slice(0, indice), { ...a, curva: curvaDe(parte) }, novo, ...pontos.slice(indice + 1)];
  return mudarCantos(evento, novos, portas);
}

/** Tira um canto e junta as duas paredes dele, acertando as portas. */
export function tirarCanto(evento: Evento, indice: number): Evento {
  const { pontos } = evento.sala;
  if (pontos.length <= 3 || !pontos[indice]) return evento;
  const anterior = (indice - 1 + pontos.length) % pontos.length;
  const antes = paredesDaSala(pontos)[anterior]!.comprimento;
  const portas = evento.portas.map((p) => {
    if (p.parede === indice) return { ...p, parede: indice === 0 ? pontos.length - 2 : indice - 1, posicao: p.posicao + antes };
    return p.parede > indice ? { ...p, parede: p.parede - 1 } : p;
  });
  // A parede que junta as duas fica reta.
  const novos = pontos.map((p, i) => (i === anterior ? { ...p, curva: 0 } : p)).filter((_, i) => i !== indice);
  return mudarCantos(evento, novos, portas);
}

/**
 * Muda o tamanho de uma peça (bancada, bar, palco, mesa retangular...) puxando
 * na planta. O tamanho novo fica guardado na própria peça; o cadastro do móvel
 * não muda. `centro` é o novo centro, quando um lado fica parado e o outro anda.
 * Mesa redonda e cadeira solta não mudam de tamanho assim.
 */
export function redimensionarItem(
  evento: Evento,
  itens: Item[],
  itemId: string,
  largura: number,
  profundidade: number,
  centro?: Ponto,
): Item[] | null {
  const item = itens.find((i) => i.id === itemId);
  const movel = item && evento.moveis.find((m) => m.id === item.movelId);
  if (!item || !movel || item.travado || !podeRedimensionar(movel)) return null;
  const l = Math.max(0.2, arredondar(largura));
  const p = Math.max(0.2, arredondar(profundidade));
  const atual = noTamanho(item, movel);
  const x = centro ? arredondar(centro.x, 0.01) : item.x;
  const y = centro ? arredondar(centro.y, 0.01) : item.y;
  if (l === atual.largura && p === atual.profundidade && x === item.x && y === item.y) return null;

  const { largura: _l, profundidade: _p, ...semTamanho } = item;
  // De volta ao tamanho do cadastro, a peça deixa de ser sob medida.
  const novo: Item = { ...semTamanho, x, y, ...(l !== movel.largura ? { largura: l } : {}), ...(p !== movel.profundidade ? { profundidade: p } : {}) };
  const mesa = movel.lugares > 0 ? { ...novo, cadeiras: Math.min(novo.cadeiras, maximoPorTamanho(novo, movel) || novo.cadeiras) } : novo;
  return itens.map((i) => (i.id === itemId ? mesa : i));
}

export const podeRedimensionar = (movel: Movel) => movel.categoria === 'estrutura' || movel.categoria === 'mesa_retangular';

const normalizar = (graus: number) => Math.round((((graus % 360) + 360) % 360) * 100) / 100;

/**
 * Gira os itens escolhidos em volta do centro comum (ou de `centro`).
 * Um item sozinho gira no lugar. Itens travados não mexem, e a mesa redonda
 * só muda de ângulo quando a meia-lua faz diferença.
 */
export function girarJuntos(evento: Evento, itens: Item[], ids: string[], graus: number, centro?: Ponto): Item[] {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const soltos = itens.filter((i) => ids.includes(i.id) && !i.travado);
  if (soltos.length === 0 || graus === 0) return itens;
  // Uma mesa redonda sozinha: girar não muda nada.
  if (soltos.length === 1 && !podeGirar(soltos[0]!, moveis.get(soltos[0]!.movelId))) return itens;
  const b = limites(soltos);
  const meio = centro ?? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  return itens.map((i) => {
    if (!soltos.includes(i)) return i;
    const p = girar({ x: i.x - meio.x, y: i.y - meio.y }, graus);
    const gira = podeGirar(i, moveis.get(i.movelId));
    return { ...i, x: arredondar(meio.x + p.x, 0.01), y: arredondar(meio.y + p.y, 0.01), rotacao: gira ? normalizar(i.rotacao + graus) : i.rotacao };
  });
}

/** Põe a peça num ângulo exato (campo de giro). */
export function definirGiro(itens: Item[], ids: string[], graus: number): Item[] {
  return itens.map((i) => (ids.includes(i.id) && !i.travado ? { ...i, rotacao: normalizar(graus) } : i));
}

/** Cópias dos itens pra colar, um pouco deslocadas e destravadas. */
export function colarItens(copiados: Item[], deslocamento: number): Item[] {
  return copiados.map((i) => ({
    ...i,
    id: `copia-${Math.random().toString(36).slice(2, 10)}`,
    rotulo: '',
    grupo: '',
    x: arredondar(i.x + deslocamento, 0.01),
    y: arredondar(i.y + deslocamento, 0.01),
    travado: false,
  }));
}

/** O que conta como "mexer" numa peça: onde está, pra onde aponta, o tamanho e as cadeiras. */
const mudouDeVerdade = (a: Item, b: Item) =>
  a.movelId !== b.movelId ||
  a.x !== b.x ||
  a.y !== b.y ||
  a.rotacao !== b.rotacao ||
  a.cadeiras !== b.cadeiras ||
  a.lado !== b.lado ||
  a.largura !== b.largura ||
  a.profundidade !== b.profundidade;

/**
 * Marca pra manter o que a pessoa colocou ou mexeu à mão. Ao gerar de novo,
 * essas peças ficam onde estão e o gerador completa em volta.
 */
export function marcarMexidos(antes: Item[], depois: Item[]): Item[] {
  const anteriores = new Map(antes.map((i) => [i.id, i]));
  return depois.map((i) => {
    if (i.manter || i.travado) return i;
    const anterior = anteriores.get(i.id);
    return !anterior || mudouDeVerdade(anterior, i) ? { ...i, manter: true } : i;
  });
}
