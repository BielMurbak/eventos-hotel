import type { Corrimao, Evento, Fixo, Item, Movel, Ponto, Porta } from './tipos.ts';

/** Forma convexa: um contorno (1 ponto = círculo) engordado por um raio. */
export interface Forma {
  pontos: Ponto[];
  raio: number;
}

/** "Falta 1 mesa", "Faltam 3 mesas". */
export const faltam = (n: number, nome: string) => (n === 1 ? `Falta 1 ${nome}` : `Faltam ${n} ${nome}s`);

export const LARGURA_CADEIRA = 0.45;
/** Largura mínima de mesa que cada pessoa precisa. */
export const LARGURA_POR_PESSOA = 0.5;

export function girar(ponto: Ponto, graus: number): Ponto {
  const a = (graus * Math.PI) / 180;
  return { x: ponto.x * Math.cos(a) - ponto.y * Math.sin(a), y: ponto.x * Math.sin(a) + ponto.y * Math.cos(a) };
}

/** Retângulo em volta de um centro, com limites locais (antes de girar). */
function retangulo(centro: Ponto, x0: number, y0: number, x1: number, y1: number, rotacao: number): Forma {
  const cantos = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return {
    raio: 0,
    pontos: cantos.map((canto) => {
      const p = girar(canto, rotacao);
      return { x: centro.x + p.x, y: centro.y + p.y };
    }),
  };
}

export function formaRetangular(x: number, y: number, largura: number, profundidade: number, rotacao = 0): Forma {
  return retangulo({ x, y }, -largura / 2, -profundidade / 2, largura / 2, profundidade / 2, rotacao);
}

type ComTamanho = Partial<Pick<Item, 'largura' | 'profundidade'>>;

/** O móvel com o tamanho desta peça (que pode ter sido puxada sob medida na planta). */
export function noTamanho(item: ComTamanho, movel: Movel): Movel {
  if (item.largura === undefined && item.profundidade === undefined) return movel;
  return { ...movel, largura: item.largura ?? movel.largura, profundidade: item.profundidade ?? movel.profundidade };
}

/** Se a peça está com tamanho diferente do cadastro. */
export const sobMedida = (item: ComTamanho) => item.largura !== undefined || item.profundidade !== undefined;

/** Se girar a peça muda alguma coisa. Mesa redonda só muda na meia-lua (as cadeiras ficam de um lado). */
export function podeGirar(item: Pick<Item, 'lado'>, movel: Movel | undefined): boolean {
  return !movel || movel.categoria !== 'mesa_redonda' || item.lado === 'meia_lua';
}

/** Só o móvel, sem as cadeiras em volta. */
export function corpo(item: Item, original: Movel): Forma {
  const movel = noTamanho(item, original);
  if (movel.categoria === 'mesa_redonda') return { pontos: [{ x: item.x, y: item.y }], raio: movel.largura / 2 };
  return formaRetangular(item.x, item.y, movel.largura, movel.profundidade, item.rotacao);
}

/** Um pilar, balcão ou outra coisa que não sai do lugar. */
export function formaDoFixo(f: Fixo): Forma {
  if (f.redondo) return { pontos: [{ x: f.x, y: f.y }], raio: f.largura / 2 };
  return formaRetangular(f.x, f.y, f.largura, f.profundidade, f.rotacao);
}

function ladosComCadeira(item: Pick<Item, 'cadeiras' | 'lado'>): { cima: boolean; baixo: boolean; pontas: boolean } {
  if (item.cadeiras === 0 || item.lado === 'nenhum') return { cima: false, baixo: false, pontas: false };
  const dois = item.lado === 'cima_e_baixo' || item.lado === 'volta';
  return {
    cima: dois || item.lado === 'cima',
    baixo: dois || item.lado === 'baixo' || item.lado === 'meia_lua',
    pontas: item.lado === 'volta',
  };
}

/** O móvel mais o espaço das cadeiras com gente sentada. */
export function ocupacao(item: Item, original: Movel, espacoCadeira: number): Forma {
  const movel = noTamanho(item, original);
  if (movel.categoria === 'mesa_redonda') {
    const extra = item.cadeiras > 0 && item.lado !== 'nenhum' ? espacoCadeira : 0;
    return { pontos: [{ x: item.x, y: item.y }], raio: movel.largura / 2 + extra };
  }
  if (movel.categoria !== 'mesa_retangular') return corpo(item, movel);
  const { cima, baixo, pontas } = ladosComCadeira(item);
  const l = movel.largura / 2 + (pontas ? espacoCadeira : 0);
  const p = movel.profundidade / 2;
  return retangulo(item, -l, -p - (cima ? espacoCadeira : 0), l, p + (baixo ? espacoCadeira : 0), item.rotacao);
}

/** Onde fica cada cadeira da mesa. A rotação segue a das cadeiras soltas (0 = olhando pra cima). */
export function cadeirasDaMesa(item: Item, original: Movel): { x: number; y: number; rotacao: number }[] {
  if (item.cadeiras === 0 || item.lado === 'nenhum') return [];
  const movel = noTamanho(item, original);
  const afastamento = LARGURA_CADEIRA / 2;
  const locais: { x: number; y: number; rotacao: number }[] = [];

  if (movel.categoria === 'mesa_redonda') {
    const raio = movel.largura / 2 + afastamento;
    for (let i = 0; i < item.cadeiras; i++) {
      // Na meia-lua, as cadeiras ficam na metade de baixo, e todo mundo olha pra cima.
      const graus = item.lado === 'meia_lua' ? 90 + (180 / item.cadeiras) * (i + 0.5) : (360 / item.cadeiras) * i;
      const p = girar({ x: 0, y: -raio }, graus);
      locais.push({ ...p, rotacao: graus + 180 });
    }
  } else if (movel.categoria === 'mesa_retangular') {
    const { cima, baixo, pontas } = ladosComCadeira(item);
    const cabemPorLado = Math.max(1, Math.floor(movel.largura / LARGURA_POR_PESSOA + 1e-6));
    // Com cadeiras em volta, primeiro enche os lados compridos e depois as pontas.
    const nosLados = pontas ? Math.min(item.cadeiras, cabemPorLado * 2) : item.cadeiras;
    const emCima = cima && baixo ? Math.ceil(nosLados / 2) : cima ? nosLados : 0;
    const nasPontas = item.cadeiras - nosLados;
    const naEsquerda = Math.ceil(nasPontas / 2);
    const distancia = movel.profundidade / 2 + afastamento;
    const fileira = (quantas: number, y: number, rotacao: number) => {
      for (let i = 0; i < quantas; i++) {
        locais.push({ x: -movel.largura / 2 + (movel.largura / quantas) * (i + 0.5), y, rotacao });
      }
    };
    fileira(emCima, -distancia, 180);
    fileira(nosLados - emCima, distancia, 0);
    const ponta = (quantas: number, x: number, rotacao: number) => {
      for (let i = 0; i < quantas; i++) {
        locais.push({ x, y: -movel.profundidade / 2 + (movel.profundidade / quantas) * (i + 0.5), rotacao });
      }
    };
    ponta(naEsquerda, -movel.largura / 2 - afastamento, 90);
    ponta(nasPontas - naEsquerda, movel.largura / 2 + afastamento, 270);
  }

  return locais.map((cadeira) => {
    const p = girar(cadeira, item.rotacao);
    return { x: item.x + p.x, y: item.y + p.y, rotacao: cadeira.rotacao + item.rotacao };
  });
}

/** Quantas cadeiras cabem de verdade na mesa, pelo tamanho dela. */
export function maximoPorTamanho(item: Pick<Item, 'lado'> & ComTamanho, original: Movel): number {
  if (item.lado === 'nenhum') return 0;
  const movel = noTamanho(item, original);
  if (movel.categoria === 'mesa_redonda') {
    const volta = (Math.PI * (movel.largura + LARGURA_CADEIRA)) / LARGURA_POR_PESSOA;
    return Math.floor((item.lado === 'meia_lua' ? volta / 2 : volta) + 1e-6);
  }
  if (movel.categoria !== 'mesa_retangular') return 0;
  const porLado = Math.floor(movel.largura / LARGURA_POR_PESSOA + 1e-6);
  if (item.lado === 'volta') {
    return porLado * 2 + Math.floor(movel.profundidade / LARGURA_POR_PESSOA + 1e-6) * 2;
  }
  return item.lado === 'cima_e_baixo' ? porLado * 2 : porLado;
}

function distanciaPontoSegmento(p: Ponto, a: Ponto, b: Ponto): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const comprimento2 = dx * dx + dy * dy;
  const t = comprimento2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / comprimento2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function arestas(pontos: Ponto[]): [Ponto, Ponto][] {
  if (pontos.length < 2) return [];
  if (pontos.length === 2) return [[pontos[0]!, pontos[1]!]];
  return pontos.map((p, i) => [p, pontos[(i + 1) % pontos.length]!]);
}

export function dentroDoPoligono(p: Ponto, poligono: Ponto[]): boolean {
  let dentro = false;
  const n = poligono.length;
  if (n < 3) return false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poligono[j]!;
    const b = poligono[i]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

/** Menor distância de um ponto até as bordas do contorno (sem criar listas: isto roda milhares de vezes). */
function distanciaAteBorda(p: Ponto, pontos: Ponto[]): number {
  const n = pontos.length;
  if (n === 2) return distanciaPontoSegmento(p, pontos[0]!, pontos[1]!);
  let menor = Infinity;
  for (let i = 0; i < n; i++) {
    const d = distanciaPontoSegmento(p, pontos[i]!, pontos[(i + 1) % n]!);
    if (d < menor) menor = d;
  }
  return menor;
}

/** Se os contornos se sobrepõem, devolve quanto (positivo). Senão, 0. */
function sobreposicao(a: Ponto[], b: Ponto[]): number {
  let menor = Infinity;
  for (const pontos of [a, b]) {
    for (const [p, q] of arestas(pontos)) {
      const tamanho = Math.hypot(q.x - p.x, q.y - p.y);
      if (tamanho === 0) continue;
      const eixos = [{ x: -(q.y - p.y) / tamanho, y: (q.x - p.x) / tamanho }];
      if (pontos.length === 2) eixos.push({ x: (q.x - p.x) / tamanho, y: (q.y - p.y) / tamanho });
      for (const eixo of eixos) {
        const pa = a.map((v) => v.x * eixo.x + v.y * eixo.y);
        const pb = b.map((v) => v.x * eixo.x + v.y * eixo.y);
        const s = Math.min(Math.max(...pa) - Math.min(...pb), Math.max(...pb) - Math.min(...pa));
        if (s <= 0) return 0;
        menor = Math.min(menor, s);
      }
    }
  }
  return menor === Infinity ? 0 : menor;
}

/** Distância entre duas formas. Negativa quando uma entra na outra. */
export function distancia(a: Forma, b: Forma): number {
  const raios = a.raio + b.raio;
  if (a.pontos.length === 1 && b.pontos.length === 1) {
    const [pa, pb] = [a.pontos[0]!, b.pontos[0]!];
    return Math.hypot(pa.x - pb.x, pa.y - pb.y) - raios;
  }
  if (a.pontos.length === 1 || b.pontos.length === 1) {
    const [ponto, outra] = a.pontos.length === 1 ? [a.pontos[0]!, b.pontos] : [b.pontos[0]!, a.pontos];
    const borda = distanciaAteBorda(ponto, outra);
    return (outra.length > 2 && dentroDoPoligono(ponto, outra) ? -borda : borda) - raios;
  }
  const dentro = sobreposicao(a.pontos, b.pontos);
  if (dentro > 0) return -dentro - raios;
  let menor = Infinity;
  for (const [pontos, outra] of [
    [a.pontos, b.pontos],
    [b.pontos, a.pontos],
  ] as const) {
    for (const ponto of pontos) {
      for (const [p, q] of arestas(outra)) menor = Math.min(menor, distanciaPontoSegmento(ponto, p, q));
    }
  }
  return menor - raios;
}

/** Quanto a forma passa da parede (0 = está toda dentro da sala). */
export function quantoSaiDaSala(forma: Forma, sala: Ponto[]): number {
  // Atalho: se o centro está longe de todas as paredes, nem precisa olhar os cantos.
  const meio = centroide(forma.pontos);
  let alcance = 0;
  for (const p of forma.pontos) alcance = Math.max(alcance, Math.hypot(p.x - meio.x, p.y - meio.y));
  alcance += forma.raio;
  const meioDentro = dentroDoPoligono(meio, sala);
  if (meioDentro && distanciaAteBorda(meio, sala) >= alcance) return 0;
  let pior = 0;
  for (const ponto of forma.pontos) {
    const borda = distanciaAteBorda(ponto, sala);
    const folga = dentroDoPoligono(ponto, sala) ? borda : -borda;
    pior = Math.max(pior, forma.raio - folga);
  }
  // Pega também quinas da sala que entram no meio do móvel (sala em L, por exemplo).
  // Só as paredes perto do móvel podem entrar nele.
  const n = sala.length;
  for (let i = 0; i < n; i++) {
    const a = sala[i]!;
    const b = sala[(i + 1) % n]!;
    if (distanciaPontoSegmento(meio, a, b) >= alcance) continue;
    pior = Math.max(pior, -distancia(forma, { pontos: [a, b], raio: 0 }));
  }
  return pior;
}

function centroide(pontos: Ponto[]): Ponto {
  return {
    x: pontos.reduce((s, p) => s + p.x, 0) / pontos.length,
    y: pontos.reduce((s, p) => s + p.y, 0) / pontos.length,
  };
}

/** Positiva quando os cantos seguem o sentido horário na tela. */
function areaComSinal(poligono: Ponto[]): number {
  return arestas(poligono).reduce((soma, [a, b]) => soma + a.x * b.y - b.x * a.y, 0) / 2;
}

type CantoDaSala = Ponto & { curva?: number };

export interface Parede {
  /** Uma parede reta tem 2 pontos. Uma curva tem vários trechos curtos. */
  pontos: Ponto[];
  comprimento: number;
}

/** Transforma os cantos em paredes, abrindo as curvas em trechos retos. */
export function paredesDaSala(cantos: CantoDaSala[]): Parede[] {
  const sentido = areaComSinal(cantos) >= 0 ? 1 : -1;
  return cantos.map((a, i) => {
    const b = cantos[(i + 1) % cantos.length]!;
    const corda = Math.hypot(b.x - a.x, b.y - a.y);
    // Passar da metade da corda faria a curva dar a volta nela mesma.
    const flecha = Math.max(-corda / 2, Math.min(corda / 2, a.curva ?? 0));
    if (corda === 0 || Math.abs(flecha) < 0.01) return { pontos: [a, b], comprimento: corda };

    const direcao = { x: (b.x - a.x) / corda, y: (b.y - a.y) / corda };
    const fora = { x: direcao.y * sentido, y: -direcao.x * sentido };
    const altura = Math.abs(flecha);
    const raio = (corda * corda) / (8 * altura) + altura / 2;
    const abertura = 4 * Math.atan((2 * altura) / corda);
    const trechos = Math.max(6, Math.min(24, Math.ceil((raio * abertura) / 0.5)));
    const pontos: Ponto[] = [];
    for (let k = 0; k <= trechos; k++) {
      const angulo = -abertura / 2 + (abertura * k) / trechos;
      const aoLongo = corda / 2 + raio * Math.sin(angulo);
      const estufa = (raio * Math.cos(angulo) - (raio - altura)) * Math.sign(flecha);
      pontos.push({
        x: a.x + direcao.x * aoLongo + fora.x * estufa,
        y: a.y + direcao.y * aoLongo + fora.y * estufa,
      });
    }
    pontos[0] = { x: a.x, y: a.y };
    pontos[trechos] = { x: b.x, y: b.y };
    const comprimento = pontos.slice(1).reduce((s, p, k) => s + Math.hypot(p.x - pontos[k]!.x, p.y - pontos[k]!.y), 0);
    return { pontos, comprimento };
  });
}

/** O desenho da sala só com trechos retos, que é o que as contas usam. */
export function contorno(cantos: CantoDaSala[]): Ponto[] {
  return paredesDaSala(cantos).flatMap((p) => p.pontos.slice(0, -1).map(({ x, y }) => ({ x, y })));
}

/** O ponto que fica a essa distância do começo da parede. */
export function pontoNaParede(parede: Parede, distanciaDoInicio: number): Ponto {
  let resto = Math.max(0, distanciaDoInicio);
  const ultimo = parede.pontos.length - 1;
  for (let k = 1; k <= ultimo; k++) {
    const p = parede.pontos[k - 1]!;
    const q = parede.pontos[k]!;
    const tamanho = Math.hypot(q.x - p.x, q.y - p.y);
    if (resto <= tamanho || k === ultimo) {
      const t = tamanho === 0 ? 0 : resto / tamanho;
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    }
    resto -= tamanho;
  }
  return parede.pontos[0]!;
}

/**
 * O lugar da parede mais perto de um ponto, com espaço pra porta inteira.
 * É o que prende a porta na linha da parede quando alguém arrasta.
 * A parede preferida ganha 1 m de vantagem, pra porta não ficar pulando.
 */
export function encaixarNaParede(
  ponto: Ponto,
  cantos: CantoDaSala[],
  largura: number,
  preferida = -1,
): { parede: number; posicao: number } | null {
  let melhor: { parede: number; posicao: number } | null = null;
  let menor = Infinity;
  for (const [indice, parede] of paredesDaSala(cantos).entries()) {
    if (parede.comprimento < largura) continue;
    let andou = 0;
    let perto = { posicao: 0, d: Infinity };
    for (let k = 1; k < parede.pontos.length; k++) {
      const p = parede.pontos[k - 1]!;
      const q = parede.pontos[k]!;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const tamanho = Math.hypot(dx, dy);
      const t = tamanho === 0 ? 0 : Math.max(0, Math.min(1, ((ponto.x - p.x) * dx + (ponto.y - p.y) * dy) / tamanho ** 2));
      const d = Math.hypot(ponto.x - (p.x + dx * t), ponto.y - (p.y + dy * t));
      if (d < perto.d) perto = { posicao: andou + tamanho * t, d };
      andou += tamanho;
    }
    const posicao = Math.max(largura / 2, Math.min(parede.comprimento - largura / 2, perto.posicao));
    const centro = pontoNaParede(parede, posicao);
    const d = Math.hypot(ponto.x - centro.x, ponto.y - centro.y) - (indice === preferida ? 1 : 0);
    if (d < menor) {
      menor = d;
      melhor = { parede: indice, posicao };
    }
  }
  return melhor;
}

export function area(poligono: Ponto[]): number {
  return Math.abs(areaComSinal(poligono));
}

export function limites(pontos: Ponto[]): { x0: number; y0: number; x1: number; y1: number } {
  const xs = pontos.map((p) => p.x);
  const ys = pontos.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export interface PortaNaSala {
  centro: Ponto;
  inicio: Ponto;
  fim: Ponto;
  /** Direção que aponta pra dentro da sala. */
  paraDentro: Ponto;
  /** Área na frente da porta que precisa ficar vazia. */
  areaLivre: Forma;
  comprimentoParede: number;
}

/** Altura das paredes do salão, no 3D e na conferência das janelas. */
export const ALTURA_DA_PAREDE = 2.8;

export const NOME_DA_ABERTURA = { porta: 'A porta', janela: 'A janela', vidro: 'O vidro' } as const;

/** Altura comum de cada item fixo, quando não foi digitada. */
const ALTURA_DO_FIXO: Record<Fixo['tipo'], number> = {
  pilar: ALTURA_DA_PAREDE,
  escada: 0.6,
  desnivel: 0.2,
  divisoria: 2.2,
  vidro: 2.2,
  balcao: 1.05,
  outro: 1,
};

export const alturaDoFixo = (f: Pick<Fixo, 'tipo' | 'altura'>) => f.altura ?? ALTURA_DO_FIXO[f.tipo];

/** Desnível que afunda o piso (piso rebaixado), em vez de subir. */
export const desceDoFixo = (f: Pick<Fixo, 'tipo' | 'sentido'>) => f.tipo === 'desnivel' && f.sentido === 'desce';

/**
 * Escada já vem com corrimão dos dois lados. Piso rebaixado de 40 cm ou mais já vem
 * com guarda-corpo em volta, porque dá pra cair dentro. O resto, sem.
 */
export const corrimaoDoFixo = (f: Pick<Fixo, 'tipo' | 'corrimao' | 'sentido' | 'altura'>): Corrimao =>
  f.corrimao ?? (f.tipo === 'escada' ? 'dois_lados' : desceDoFixo(f) && alturaDoFixo(f) >= 0.4 ? 'volta' : 'nenhum');

/** Espelho máximo e piso de cada degrau, em metros. */
export const ESPELHO_MAXIMO = 0.18;
export const PISO_DO_DEGRAU = 0.28;

export interface EscadaDoDesnivel {
  degraus: number;
  /** Altura de cada degrau. */
  espelho: number;
  /** Fundo de cada degrau. */
  piso: number;
  /** Largura da escada, no meio da frente do desnível. */
  largura: number;
  /** Quanto a escada entra no desnível, a partir da frente. */
  profundidade: number;
}

/**
 * A escadinha que o desnível ganha sozinho, no meio da frente, pra subir ou descer.
 * Degraus de até 18 cm: 1 m pede 6 degraus de quase 17 cm. Ela fica dentro do
 * desnível, então nenhuma mesa vai em cima dela.
 */
export function escadaDoDesnivel(f: Pick<Fixo, 'tipo' | 'altura' | 'escada' | 'redondo' | 'largura' | 'profundidade'>): EscadaDoDesnivel | null {
  if (f.tipo !== 'desnivel' || f.redondo || f.escada === false) return null;
  const altura = alturaDoFixo(f);
  const degraus = Math.max(1, Math.ceil(altura / ESPELHO_MAXIMO - 1e-6));
  // O último degrau é o próprio piso do desnível, então a escada tem um piso a menos.
  const pisos = degraus - 1;
  if (pisos === 0) return { degraus, espelho: altura, piso: 0, largura: Math.min(f.largura, 1.2), profundidade: 0 };
  const piso = Math.min(PISO_DO_DEGRAU, (f.profundidade * 0.7) / pisos);
  return { degraus, espelho: altura / degraus, piso, largura: Math.min(f.largura, Math.max(0.9, Math.min(1.5, f.largura * 0.35))), profundidade: piso * pisos };
}

/** Degraus de uns 17 cm. */
export const degrausDaEscada = (f: Pick<Fixo, 'tipo' | 'altura'>) => Math.max(2, Math.ceil(alturaDoFixo(f) / 0.18 - 1e-6));

/** Só porta conta como entrada; janela e vidro ficam na parede, mas ninguém passa. */
export const ehPorta = (p: Pick<Porta, 'tipo'>) => (p.tipo ?? 'porta') === 'porta';

/** Altura comum de cada abertura, quando não foi digitada. */
const ABERTURA_PADRAO = { porta: { peitoril: 0, altura: 2.2 }, janela: { peitoril: 1, altura: 1.2 }, vidro: { peitoril: 0, altura: 2.4 } } as const;

/** De onde até onde vai a abertura, em altura (metros do chão). */
export function alturasDaAbertura(p: Pick<Porta, 'tipo' | 'peitoril' | 'altura'>): { peitoril: number; altura: number } {
  const padrao = ABERTURA_PADRAO[p.tipo ?? 'porta'];
  return { peitoril: p.tipo === 'porta' || !p.tipo ? 0 : (p.peitoril ?? padrao.peitoril), altura: p.altura ?? padrao.altura };
}

export function localizarPorta(porta: Porta, cantos: CantoDaSala[]): PortaNaSala | null {
  const parede = paredesDaSala(cantos)[porta.parede];
  if (!parede || parede.comprimento === 0) return null;
  const inicio = pontoNaParede(parede, porta.posicao - porta.largura / 2);
  const fim = pontoNaParede(parede, porta.posicao + porta.largura / 2);
  const vao = Math.hypot(fim.x - inicio.x, fim.y - inicio.y);
  if (vao === 0) return null;
  const sentido = areaComSinal(cantos) >= 0 ? 1 : -1;
  const paraDentro = { x: (-(fim.y - inicio.y) / vao) * sentido, y: ((fim.x - inicio.x) / vao) * sentido };
  const avancar = (p: Ponto): Ponto => ({ x: p.x + paraDentro.x * porta.livre, y: p.y + paraDentro.y * porta.livre });
  return {
    centro: { x: (inicio.x + fim.x) / 2, y: (inicio.y + fim.y) / 2 },
    inicio,
    fim,
    paraDentro,
    areaLivre: { pontos: [inicio, fim, avancar(fim), avancar(inicio)], raio: 0 },
    comprimentoParede: parede.comprimento,
  };
}

/** Problemas no desenho do salão. Se houver algum, nem vale a pena gerar. A falta de estoque fica em avisosDoCadastro. */
export function conferirCadastro(evento: Evento): string[] {
  const erros: string[] = [];
  const cantos = evento.sala.pontos;
  const sala = contorno(cantos);
  const paredes = paredesDaSala(cantos);
  if (area(sala) < 1) erros.push('O salão está com menos de 1 m². Confira as medidas.');
  if (area(sala) > 5000) erros.push('O salão passa de 5.000 m², o limite desta versão.');
  paredes.forEach((p, i) => {
    if (p.comprimento < 0.05) erros.push(`A parede ${i + 1} tem menos de 5 cm.`);
  });

  // Em parede curva, vários trechos seguidos pertencem à mesma parede.
  const dono = paredes.flatMap((p, i) => p.pontos.slice(1).map(() => i + 1));
  const trechos = arestas(sala);
  const cruzadas = new Set<string>();
  const separados = (a: number, b: number, c: number, d: number) =>
    Math.max(a, b) < Math.min(c, d) - 0.01 || Math.max(c, d) < Math.min(a, b) - 0.01;
  for (let i = 0; i < trechos.length; i++) {
    const [a, b] = trechos[i]!;
    for (let j = i + 2; j < trechos.length; j++) {
      if (i === 0 && j === trechos.length - 1) continue;
      const [c, d] = trechos[j]!;
      if (separados(a.x, b.x, c.x, d.x) || separados(a.y, b.y, c.y, d.y)) continue;
      const entre = distancia({ pontos: [a, b], raio: 0 }, { pontos: [c, d], raio: 0 });
      if (entre < 0.001) cruzadas.add(`${dono[i]} e ${dono[j]}`);
    }
  }
  for (const par of cruzadas) erros.push(`As paredes ${par} se cruzam ou se encostam.`);

  const nomeDe = (p: Porta) => `${NOME_DA_ABERTURA[p.tipo ?? 'porta']} "${p.nome}"`;
  const portas = evento.portas.flatMap((porta) => {
    const local = localizarPorta(porta, cantos);
    if (!local) {
      erros.push(`${nomeDe(porta)} está numa parede que não existe.`);
      return [];
    }
    const sobra = porta.posicao + porta.largura / 2 - local.comprimentoParede;
    if (porta.posicao - porta.largura / 2 < -0.001 || sobra > 0.001) {
      erros.push(`${nomeDe(porta)} não cabe na parede ${porta.parede + 1}, que tem ${local.comprimentoParede.toFixed(2)} m.`);
    }
    const { peitoril, altura } = alturasDaAbertura(porta);
    if (peitoril + altura > ALTURA_DA_PAREDE + 0.001) {
      erros.push(`${nomeDe(porta)} passa da altura da parede (${ALTURA_DA_PAREDE.toFixed(2).replace('.', ',')} m).`);
    }
    return [{ porta, local }];
  });
  portas.forEach(({ porta: a }, i) => {
    for (const { porta: b } of portas.slice(i + 1)) {
      const minimo = (a.largura + b.largura) / 2 - 0.001;
      if (a.parede === b.parede && Math.abs(a.posicao - b.posicao) < minimo) {
        erros.push(`${nomeDe(a)} e ${nomeDe(b).replace(/^./, (c) => c.toLowerCase())} estão uma em cima da outra.`);
      }
    }
  });
  for (const fixo of evento.fixos) {
    const forma = formaDoFixo(fixo);
    if (!dentroDoPoligono(fixo, sala)) erros.push(`"${fixo.nome}" está fora do salão.`);
    for (const { porta, local } of portas.filter(({ porta }) => ehPorta(porta))) {
      if (distancia(forma, local.areaLivre) < -0.01) {
        erros.push(`"${fixo.nome}" está na frente da porta "${porta.nome}".`);
      }
    }
  }

  return erros;
}

/**
 * O que falta no estoque pro que foi pedido. Não impede de gerar: o layout sai
 * com o que foi pedido e o que faltar fica avisado, pra alugar ou emprestar.
 */
export function avisosDoCadastro(evento: Evento): string[] {
  const avisos: string[] = [];
  for (const movel of evento.moveis) {
    if (movel.obrigatorio > movel.estoque) {
      avisos.push(`"${movel.nome}": o evento pede ${movel.obrigatorio} e há ${movel.estoque} no estoque. A diferença fica pra alugar.`);
    }
  }
  const escolha = evento.mesasEscolhidas;
  const mesa = escolha && evento.moveis.find((m) => m.id === escolha.movelId);
  if (escolha && mesa) {
    if (escolha.quantidade > mesa.estoque) {
      avisos.push(`${faltam(escolha.quantidade - mesa.estoque, 'mesa')} "${mesa.nome}" no estoque (pedido: ${escolha.quantidade}, estoque: ${mesa.estoque}). O layout sai com ${escolha.quantidade}; as outras ficam pra alugar.`);
    }
    if (escolha.cadeiras > mesa.lugares) {
      avisos.push(`A mesa "${mesa.nome}" costuma levar até ${mesa.lugares} cadeiras, e você escolheu ${escolha.cadeiras}. Vai ficar apertado.`);
    }
  }
  const cadeiras = evento.moveis.filter((m) => m.categoria === 'cadeira').reduce((soma, m) => soma + m.estoque, 0);
  if (cadeiras < evento.lugaresSentados) {
    avisos.push(`${faltam(evento.lugaresSentados - cadeiras, 'cadeira')} no estoque (${evento.lugaresSentados} lugares, ${cadeiras} cadeiras). A diferença fica pra alugar.`);
  }
  const { lotacao } = evento.sala;
  if (lotacao > 0 && evento.pessoas > lotacao) {
    avisos.push(`São ${evento.pessoas} pessoas, mas a lotação cadastrada do salão é ${lotacao}. Confira com os bombeiros.`);
  }
  return avisos;
}
