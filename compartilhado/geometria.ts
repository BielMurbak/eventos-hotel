import type { Evento, Item, Movel, Ponto, Porta } from './tipos.ts';

/** Forma convexa: um contorno (1 ponto = círculo) engordado por um raio. */
export interface Forma {
  pontos: Ponto[];
  raio: number;
}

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

/** Só o móvel, sem as cadeiras em volta. */
export function corpo(item: Item, movel: Movel): Forma {
  if (movel.categoria === 'mesa_redonda') return { pontos: [{ x: item.x, y: item.y }], raio: movel.largura / 2 };
  return formaRetangular(item.x, item.y, movel.largura, movel.profundidade, item.rotacao);
}

function ladosComCadeira(item: Item): { cima: boolean; baixo: boolean } {
  if (item.cadeiras === 0 || item.lado === 'nenhum') return { cima: false, baixo: false };
  const dois = item.lado === 'cima_e_baixo' || item.lado === 'volta';
  return { cima: dois || item.lado === 'cima', baixo: dois || item.lado === 'baixo' };
}

/** O móvel mais o espaço das cadeiras com gente sentada. */
export function ocupacao(item: Item, movel: Movel, espacoCadeira: number): Forma {
  if (movel.categoria === 'mesa_redonda') {
    const extra = item.cadeiras > 0 && item.lado !== 'nenhum' ? espacoCadeira : 0;
    return { pontos: [{ x: item.x, y: item.y }], raio: movel.largura / 2 + extra };
  }
  if (movel.categoria !== 'mesa_retangular') return corpo(item, movel);
  const { cima, baixo } = ladosComCadeira(item);
  const l = movel.largura / 2;
  const p = movel.profundidade / 2;
  return retangulo(item, -l, -p - (cima ? espacoCadeira : 0), l, p + (baixo ? espacoCadeira : 0), item.rotacao);
}

/** Onde fica cada cadeira da mesa. A rotação segue a das cadeiras soltas (0 = olhando pra cima). */
export function cadeirasDaMesa(item: Item, movel: Movel): { x: number; y: number; rotacao: number }[] {
  if (item.cadeiras === 0 || item.lado === 'nenhum') return [];
  const afastamento = LARGURA_CADEIRA / 2;
  const locais: { x: number; y: number; rotacao: number }[] = [];

  if (movel.categoria === 'mesa_redonda') {
    const raio = movel.largura / 2 + afastamento;
    for (let i = 0; i < item.cadeiras; i++) {
      const graus = (360 / item.cadeiras) * i;
      const p = girar({ x: 0, y: -raio }, graus);
      locais.push({ ...p, rotacao: graus + 180 });
    }
  } else if (movel.categoria === 'mesa_retangular') {
    const { cima, baixo } = ladosComCadeira(item);
    const emCima = cima && baixo ? Math.ceil(item.cadeiras / 2) : cima ? item.cadeiras : 0;
    const distancia = movel.profundidade / 2 + afastamento;
    const fileira = (quantas: number, y: number, rotacao: number) => {
      for (let i = 0; i < quantas; i++) {
        locais.push({ x: -movel.largura / 2 + (movel.largura / quantas) * (i + 0.5), y, rotacao });
      }
    };
    fileira(emCima, -distancia, 180);
    fileira(item.cadeiras - emCima, distancia, 0);
  }

  return locais.map((cadeira) => {
    const p = girar(cadeira, item.rotacao);
    return { x: item.x + p.x, y: item.y + p.y, rotacao: cadeira.rotacao + item.rotacao };
  });
}

/** Quantas cadeiras cabem de verdade na mesa, pelo tamanho dela. */
export function maximoPorTamanho(item: Pick<Item, 'lado'>, movel: Movel): number {
  if (item.lado === 'nenhum') return 0;
  if (movel.categoria === 'mesa_redonda') {
    return Math.floor((Math.PI * (movel.largura + LARGURA_CADEIRA)) / LARGURA_POR_PESSOA + 1e-6);
  }
  if (movel.categoria !== 'mesa_retangular') return 0;
  const porLado = Math.floor(movel.largura / LARGURA_POR_PESSOA + 1e-6);
  return item.lado === 'cima_e_baixo' || item.lado === 'volta' ? porLado * 2 : porLado;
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
  for (const [a, b] of arestas(poligono)) {
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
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
    const borda = Math.min(...arestas(outra).map(([p, q]) => distanciaPontoSegmento(ponto, p, q)));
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
  let pior = 0;
  for (const ponto of forma.pontos) {
    const borda = Math.min(...arestas(sala).map(([a, b]) => distanciaPontoSegmento(ponto, a, b)));
    const folga = dentroDoPoligono(ponto, sala) ? borda : -borda;
    pior = Math.max(pior, forma.raio - folga);
  }
  // Pega também quinas da sala que entram no meio do móvel (sala em L, por exemplo).
  for (const [a, b] of arestas(sala)) pior = Math.max(pior, -distancia(forma, { pontos: [a, b], raio: 0 }));
  return pior;
}

export function area(poligono: Ponto[]): number {
  return Math.abs(arestas(poligono).reduce((soma, [a, b]) => soma + a.x * b.y - b.x * a.y, 0)) / 2;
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

export function localizarPorta(porta: Porta, sala: Ponto[]): PortaNaSala | null {
  const a = sala[porta.parede];
  const b = sala[(porta.parede + 1) % sala.length];
  if (!a || !b) return null;
  const comprimento = Math.hypot(b.x - a.x, b.y - a.y);
  if (comprimento === 0) return null;
  const direcao = { x: (b.x - a.x) / comprimento, y: (b.y - a.y) / comprimento };
  const em = (d: number): Ponto => ({ x: a.x + direcao.x * d, y: a.y + direcao.y * d });
  const centro = em(porta.posicao);
  let paraDentro = { x: -direcao.y, y: direcao.x };
  if (!dentroDoPoligono({ x: centro.x + paraDentro.x * 0.01, y: centro.y + paraDentro.y * 0.01 }, sala)) {
    paraDentro = { x: -paraDentro.x, y: -paraDentro.y };
  }
  const inicio = em(porta.posicao - porta.largura / 2);
  const fim = em(porta.posicao + porta.largura / 2);
  const avancar = (p: Ponto): Ponto => ({ x: p.x + paraDentro.x * porta.livre, y: p.y + paraDentro.y * porta.livre });
  return {
    centro,
    inicio,
    fim,
    paraDentro,
    areaLivre: { pontos: [inicio, fim, avancar(fim), avancar(inicio)], raio: 0 },
    comprimentoParede: comprimento,
  };
}

/** Problemas no cadastro. Se houver algum, nem vale a pena chamar a IA. */
export function conferirCadastro(evento: Evento): string[] {
  const erros: string[] = [];
  const { pontos } = evento.sala;
  if (area(pontos) < 1) erros.push('A sala está com menos de 1 m². Confira as medidas.');
  if (area(pontos) > 5000) erros.push('A sala passa de 5.000 m², o limite desta versão.');
  const paredes = arestas(pontos);
  for (let i = 0; i < paredes.length; i++) {
    const [a, b] = paredes[i]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.05) erros.push(`A parede ${i + 1} tem menos de 5 cm.`);
    for (let j = i + 2; j < paredes.length; j++) {
      if (i === 0 && j === paredes.length - 1) continue;
      const [c, d] = paredes[j]!;
      if (distancia({ pontos: [a, b], raio: 0 }, { pontos: [c, d], raio: 0 }) < 0.001) {
        erros.push(`As paredes ${i + 1} e ${j + 1} se cruzam ou se encostam.`);
      }
    }
  }
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, pontos);
    if (!local) {
      erros.push(`A porta "${porta.nome}" está numa parede que não existe.`);
    } else if (porta.posicao - porta.largura / 2 < -0.001 || porta.posicao + porta.largura / 2 > local.comprimentoParede + 0.001) {
      erros.push(`A porta "${porta.nome}" não cabe na parede ${porta.parede + 1}, que tem ${local.comprimentoParede.toFixed(2)} m.`);
    }
  }
  for (const movel of evento.moveis) {
    if (movel.obrigatorio > movel.estoque) erros.push(`"${movel.nome}": o evento exige ${movel.obrigatorio}, mas há ${movel.estoque} no estoque.`);
  }
  const cadeiras = evento.moveis.filter((m) => m.categoria === 'cadeira').reduce((soma, m) => soma + m.estoque, 0);
  if (cadeiras < evento.lugaresSentados) {
    erros.push(`São ${evento.lugaresSentados} lugares sentados, mas há só ${cadeiras} cadeiras no estoque.`);
  }
  return erros;
}
