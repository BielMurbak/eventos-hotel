import { contorno, encaixarNaParede, limites, localizarPorta, paredesDaSala, pontoNaParede } from './geometria.ts';
import type { Canto, Evento, Item, Movel, Porta } from './tipos.ts';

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

const metros = (v: number) => v.toFixed(2).replace('.', ',');

/**
 * Muda o tamanho de uma peça (bancada, bar, palco, mesa retangular...) puxando
 * na planta. O tamanho vem do tipo de móvel, então:
 * - peça criada só pra este evento e usada uma vez: o próprio móvel muda;
 * - senão, a peça passa pra uma variante com o tamanho novo (ex.: "Bar 8,00 × 1,50 m"),
 *   marcada como fora do estoque, porque o hotel não tem esse tamanho.
 * Mesa redonda e cadeira solta não mudam de tamanho assim.
 */
export function redimensionarItem(
  evento: Evento,
  itens: Item[],
  itemId: string,
  largura: number,
  profundidade: number,
): { evento: Evento; itens: Item[] } | null {
  const item = itens.find((i) => i.id === itemId);
  const movel = item && evento.moveis.find((m) => m.id === item.movelId);
  if (!item || !movel || movel.categoria === 'cadeira' || movel.categoria === 'mesa_redonda') return null;
  const l = Math.max(0.2, arredondar(largura));
  const p = Math.max(0.2, arredondar(profundidade));
  if (l === movel.largura && p === movel.profundidade) return null;

  const usados = itens.filter((i) => i.movelId === movel.id).length;
  if (usados === 1 && movel.foraDoEstoque) {
    return { evento: { ...evento, moveis: evento.moveis.map((m) => (m.id === movel.id ? { ...m, largura: l, profundidade: p } : m)) }, itens };
  }

  const base = movel.id.replace(/-\d+x\d+$/, '');
  const id = `${base}-${Math.round(l * 100)}x${Math.round(p * 100)}`.slice(0, 60);
  const existente = evento.moveis.find((m) => m.id === id);
  if (!existente && evento.moveis.length >= 40) return null;
  const nomeBase = movel.nome.replace(/ \d+,\d+ × \d+,\d+ m$/, '');
  const variante: Movel = existente ?? {
    ...movel,
    id,
    nome: `${nomeBase} ${metros(l)} × ${metros(p)} m`.slice(0, 60),
    largura: l,
    profundidade: p,
    estoque: 0,
    obrigatorio: 0,
    foraDoEstoque: true,
  };
  const novosItens = itens.map((i) => (i.id === itemId ? { ...i, movelId: id } : i));
  const naVariante = novosItens.filter((i) => i.movelId === id).length;
  // Se a peça era obrigatória (ex.: o palco), a obrigação vai junto pra variante.
  const levaObrigacao = movel.obrigatorio > 0 ? 1 : 0;
  const moveis = [
    ...evento.moveis
      .filter((m) => m.id !== id)
      .map((m) => (m.id === movel.id ? { ...m, obrigatorio: Math.max(0, m.obrigatorio - levaObrigacao) } : m)),
    { ...variante, estoque: Math.max(variante.estoque, naVariante), obrigatorio: Math.min(naVariante, variante.obrigatorio + levaObrigacao) },
  ];
  return { evento: { ...evento, moveis }, itens: novosItens };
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
