import type { Ponto } from './tipos.ts';

/**
 * Lê as medidas de uma planta em PDF sem precisar de ninguém de fora:
 * - a escala escrita na prancha ("ESCALA 1:100");
 * - as cotas (os números das medidas), casando cada uma com a linha de cota
 *   desenhada perto dela: metros da cota ÷ comprimento da linha = escala;
 * - as paredes desenhadas, pra acertar o contorno do salão em cima delas.
 *
 * Tudo aqui trabalha numa unidade só (os pixels da página), então serve pra
 * qualquer zoom: quem chama converte.
 */

export interface Segmento {
  a: Ponto;
  b: Ponto;
}

export interface TextoNaPlanta {
  texto: string;
  /** Centro do texto. */
  x: number;
  y: number;
  /** Direção do texto, em graus (0 = deitado, lendo da esquerda pra direita). */
  angulo: number;
  /** Altura da letra, na mesma unidade dos pontos. */
  altura: number;
  /** Comprimento do texto, na mesma unidade. */
  largura: number;
}

/** Escalas que os arquitetos usam. Uma escala lida perto de uma destas vira ela. */
const ESCALAS_COMUNS = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];

/** "ESCALA 1:100", "Esc. 1/50", "1:125". Devolve o N, ou null. */
export function lerEscalaEscrita(textos: Pick<TextoNaPlanta, 'texto'>[]): number | null {
  const achadas: { n: number; comNome: boolean }[] = [];
  const junto = textos.map((t) => t.texto).join(' ');
  // O PDF às vezes quebra "ESCALA" e "1:100" em pedaços; por isso, procura no texto todo também.
  for (const fonte of [...textos.map((t) => t.texto), junto]) {
    for (const m of fonte.matchAll(/(esc(?:ala)?\.?\s*[:-]?\s*)?\b1\s*[:/]\s*(\d{2,4})\b/gi)) {
      const n = Number(m[2]);
      if (n >= 10 && n <= 2000) achadas.push({ n, comNome: !!m[1] });
    }
  }
  if (achadas.length === 0) return null;
  // Com a palavra "escala" na frente vale mais; depois, a que mais aparece.
  const pontos = new Map<number, number>();
  for (const a of achadas) pontos.set(a.n, (pontos.get(a.n) ?? 0) + (a.comNome ? 10 : 1));
  return [...pontos.entries()].sort((x, y) => y[1] - x[1])[0]![0];
}

/**
 * O valor de uma cota, em metros. "12,40" e "12.40 m" são metros; "1240" e
 * "450" (inteiros) são centímetros. Textos que não parecem medida dão null.
 */
export function valorDaCota(texto: string): number | null {
  const limpo = texto.trim().replace(/\s+/g, '').replace(/m$/i, '');
  if (/^\d{1,3}[.,]\d{1,3}$/.test(limpo)) {
    const v = Number(limpo.replace(',', '.'));
    return v >= 0.3 && v <= 300 ? v : null;
  }
  if (/^\d{2,5}$/.test(limpo)) {
    const v = Number(limpo) / 100;
    return v >= 0.3 && v <= 300 ? v : null;
  }
  return null;
}

const comprimento = (s: Segmento) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
/** Direção da linha, de 0 a 180 graus. */
const direcao = (s: Segmento) => {
  const g = (Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) * 180) / Math.PI;
  return ((g % 180) + 180) % 180;
};
const diferencaDeAngulo = (a: number, b: number) => {
  const d = Math.abs((((a - b) % 180) + 180) % 180);
  return Math.min(d, 180 - d);
};

/** Distância do ponto à reta do segmento, e onde ele cai ao longo dela (0 a 1 = dentro). */
function projetar(p: Ponto, s: Segmento): { distancia: number; t: number } {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2;
  const px = s.a.x + dx * t;
  const py = s.a.y + dy * t;
  return { distancia: Math.hypot(p.x - px, p.y - py), t };
}

export interface EscalaLida {
  /** Metros por unidade da planta (pixel da página). */
  metrosPorUnidade: number;
  /** Quantas cotas concordam com essa escala. */
  apoio: number;
  /** Quantas cotas foram lidas. */
  cotas: number;
}

/**
 * Casa cada cota com a linha de cota logo ao lado (paralela ao texto, um
 * pouco maior que ele e com o texto no meio dela). Cada par dá uma escala;
 * vence o grupo de escalas que mais concorda (diferença de até 3%).
 */
export function escalaPelasCotas(textos: TextoNaPlanta[], segmentos: Segmento[]): EscalaLida | null {
  const candidatas: number[] = [];
  let cotas = 0;
  for (const texto of textos) {
    const valor = valorDaCota(texto.texto);
    if (valor === null) continue;
    cotas++;
    const centro = { x: texto.x, y: texto.y };
    let melhor: { s: Segmento; nota: number } | null = null;
    for (const s of segmentos) {
      const l = comprimento(s);
      if (l < texto.largura * 1.2 || l < texto.altura * 3) continue;
      if (diferencaDeAngulo(direcao(s), texto.angulo) > 4) continue;
      const { distancia, t } = projetar(centro, s);
      // O texto fica em cima (ou embaixo) da linha, perto do meio dela.
      if (distancia > texto.altura * 2.2 || t < 0.2 || t > 0.8) continue;
      const nota = distancia / texto.altura + Math.abs(t - 0.5);
      if (!melhor || nota < melhor.nota) melhor = { s, nota };
    }
    if (melhor) candidatas.push(valor / comprimento(melhor.s));
  }
  if (candidatas.length === 0) return null;

  // O maior grupo de escalas parecidas.
  let escolhido: number[] = [];
  for (const c of candidatas) {
    const grupo = candidatas.filter((x) => Math.abs(x / c - 1) <= 0.03);
    if (grupo.length > escolhido.length) escolhido = grupo;
  }
  // Uma cota só pode ser engano; com duas ou mais concordando, dá pra confiar.
  if (escolhido.length < Math.min(2, candidatas.length)) return null;
  const ordem = [...escolhido].sort((a, b) => a - b);
  const mediana = ordem[Math.floor(ordem.length / 2)]!;
  return { metrosPorUnidade: mediana, apoio: escolhido.length, cotas };
}

/** Se a escala calculada estiver a menos de 2% de uma escala comum, usa a comum (mais exata). */
export function arredondarEscala(metrosPorUnidade: number, metrosDePapelPorUnidade: number): number {
  const n = metrosPorUnidade / metrosDePapelPorUnidade;
  const comum = ESCALAS_COMUNS.find((c) => Math.abs(n / c - 1) < 0.02);
  return comum ? comum * metrosDePapelPorUnidade : metrosPorUnidade;
}

/** Junta pedaços colineares que se tocam: parede desenhada em vários traços vira um só. */
export function juntarSegmentos(segmentos: Segmento[], folga: number): Segmento[] {
  const restantes = segmentos.filter((s) => comprimento(s) > folga);
  const juntos: Segmento[] = [];
  const usado = new Array(restantes.length).fill(false);
  for (let i = 0; i < restantes.length; i++) {
    if (usado[i]) continue;
    let atual = restantes[i]!;
    usado[i] = true;
    let mudou = true;
    while (mudou) {
      mudou = false;
      for (let j = 0; j < restantes.length; j++) {
        if (usado[j]) continue;
        const outro = restantes[j]!;
        if (diferencaDeAngulo(direcao(atual), direcao(outro)) > 1.5) continue;
        if (projetar(outro.a, atual).distancia > folga || projetar(outro.b, atual).distancia > folga) continue;
        const ta = projetar(outro.a, atual).t;
        const tb = projetar(outro.b, atual).t;
        const margem = folga / comprimento(atual);
        if (Math.max(ta, tb) < -margem || Math.min(ta, tb) > 1 + margem) continue;
        // Estica o atual pra cobrir os dois.
        const ts = [0, 1, ta, tb];
        const t0 = Math.min(...ts);
        const t1 = Math.max(...ts);
        const em = (t: number): Ponto => ({ x: atual.a.x + (atual.b.x - atual.a.x) * t, y: atual.a.y + (atual.b.y - atual.a.y) * t });
        atual = { a: em(t0), b: em(t1) };
        usado[j] = true;
        mudou = true;
      }
    }
    juntos.push(atual);
  }
  return juntos;
}

function cruzamento(p1: Ponto, d1: Ponto, p2: Ponto, d2: Ponto): Ponto | null {
  const det = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / det;
  return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
}

/**
 * Acerta o contorno achado na imagem em cima das paredes desenhadas no PDF:
 * cada lado do contorno vai pra linha de parede paralela mais perto (até
 * `tolerancia`), e os cantos viram os cruzamentos dessas linhas. Lado sem
 * parede perto fica onde estava. Devolve também quantos lados foram acertados.
 */
export function encaixarNasParedes(contorno: Ponto[], segmentos: Segmento[], tolerancia: number): { pontos: Ponto[]; acertados: number } {
  const n = contorno.length;
  if (n < 3) return { pontos: contorno, acertados: 0 };
  let acertados = 0;
  const linhas = contorno.map((a, i) => {
    const b = contorno[(i + 1) % n]!;
    const lado: Segmento = { a, b };
    const tamanho = comprimento(lado);
    const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let melhor: { s: Segmento; distancia: number } | null = null;
    for (const s of segmentos) {
      // Só linhas compridas (parede, não móvel) e paralelas ao lado.
      if (comprimento(s) < tamanho * 0.4 || diferencaDeAngulo(direcao(s), direcao(lado)) > 3) continue;
      const { distancia, t } = projetar(meio, s);
      if (distancia > tolerancia || t < -0.1 || t > 1.1) continue;
      if (!melhor || distancia < melhor.distancia) melhor = { s, distancia };
    }
    if (melhor) acertados++;
    const base = melhor?.s ?? lado;
    const d = { x: base.b.x - base.a.x, y: base.b.y - base.a.y };
    return { ponto: base.a, direcao: d };
  });
  const pontos = contorno.map((original, i) => {
    const antes = linhas[(i - 1 + n) % n]!;
    const depois = linhas[i]!;
    const p = cruzamento(antes.ponto, antes.direcao, depois.ponto, depois.direcao);
    // Cruzamento longe demais (linhas quase paralelas): fica o canto original.
    return p && Math.hypot(p.x - original.x, p.y - original.y) <= tolerancia * 2 ? p : original;
  });
  return { pontos, acertados };
}
