import type { PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { Segmento, TextoNaPlanta } from '../compartilhado/vetoresDaPlanta.ts';

/** O que dá pra ler do desenho do PDF, já em pixels da página renderizada. */
export interface VetoresDaPagina {
  segmentos: Segmento[];
  textos: TextoNaPlanta[];
}

type Matriz = [number, number, number, number, number, number];

const multiplicar = (m: Matriz, n: Matriz): Matriz => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const aplicar = (m: Matriz, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

/** Códigos das operações do PDF que interessam (os mesmos do pdf.js). */
const OP = { save: 10, restore: 11, transform: 12, formInicio: 74, formFim: 75, caminho: 91, endPath: 28 } as const;
const DESENHO = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 } as const;

/** Linhas muito curtas são letra, hachura ou símbolo; não servem pra medir. */
const MENOR_LINHA = 4;
/** Prancha muito pesada: guarda só as linhas mais compridas. */
const MAXIMO_DE_LINHAS = 60_000;

/** Lê os textos e as linhas retas da página, no mesmo sistema da imagem renderizada com `vista`. */
export async function lerVetores(pagina: PDFPageProxy, vista: PageViewport): Promise<VetoresDaPagina> {
  const [conteudo, operacoes] = await Promise.all([pagina.getTextContent(), pagina.getOperatorList()]);
  const base = vista.transform as Matriz;

  const textos: TextoNaPlanta[] = [];
  for (const item of conteudo.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const m = multiplicar(base, item.transform as Matriz);
    const tamanho = Math.hypot(m[0], m[1]) || 1;
    const dir = { x: m[0] / tamanho, y: m[1] / tamanho };
    const altura = Math.hypot(m[2], m[3]);
    const largura = item.width * vista.scale;
    // "Pra cima" do texto, na tela (y cresce pra baixo).
    const cima = { x: dir.y, y: -dir.x };
    const angulo = (((Math.atan2(dir.y, dir.x) * 180) / Math.PI) % 180 + 180) % 180;
    textos.push({
      texto: item.str,
      x: m[4] + (dir.x * largura) / 2 + (cima.x * altura) / 2,
      y: m[5] + (dir.y * largura) / 2 + (cima.y * altura) / 2,
      angulo,
      altura,
      largura,
    });
  }

  const segmentos: Segmento[] = [];
  const pilha: Matriz[] = [];
  let atual = base;
  const { fnArray, argsArray } = operacoes;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[];
    if (fn === OP.save) pilha.push(atual);
    else if (fn === OP.restore) atual = pilha.pop() ?? base;
    else if (fn === OP.transform) atual = multiplicar(atual, args as Matriz);
    else if (fn === OP.formInicio) {
      pilha.push(atual);
      const matriz = args[0] as Matriz | null;
      if (matriz) atual = multiplicar(atual, matriz);
    } else if (fn === OP.formFim) atual = pilha.pop() ?? base;
    else if (fn === OP.caminho) {
      // Caminho que só recorta (endPath) não aparece no desenho.
      if (args[0] === OP.endPath) continue;
      const dados = (args[1] as ArrayLike<number>[] | undefined)?.[0];
      if (!dados) continue;
      let inicio: { x: number; y: number } | null = null;
      let ponto: { x: number; y: number } | null = null;
      for (let k = 0; k < dados.length; ) {
        const tipo = dados[k++];
        if (tipo === DESENHO.moveTo) {
          ponto = aplicar(atual, dados[k++]!, dados[k++]!);
          inicio = ponto;
        } else if (tipo === DESENHO.lineTo) {
          const novo = aplicar(atual, dados[k++]!, dados[k++]!);
          if (ponto && Math.hypot(novo.x - ponto.x, novo.y - ponto.y) >= MENOR_LINHA) segmentos.push({ a: ponto, b: novo });
          ponto = novo;
        } else if (tipo === DESENHO.curveTo) {
          // Curva (porta abrindo, mesa redonda): não é parede reta; só anda até o fim dela.
          k += 4;
          ponto = aplicar(atual, dados[k++]!, dados[k++]!);
        } else if (tipo === DESENHO.quadraticCurveTo) {
          k += 2;
          ponto = aplicar(atual, dados[k++]!, dados[k++]!);
        } else if (tipo === DESENHO.closePath) {
          if (ponto && inicio && Math.hypot(inicio.x - ponto.x, inicio.y - ponto.y) >= MENOR_LINHA) segmentos.push({ a: ponto, b: inicio });
          ponto = inicio;
        } else break;
      }
    }
  }

  if (segmentos.length > MAXIMO_DE_LINHAS) {
    const tamanho = (s: Segmento) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    segmentos.sort((p, q) => tamanho(q) - tamanho(p));
    segmentos.length = MAXIMO_DE_LINHAS;
  }
  return { segmentos, textos };
}

/** Gira os vetores junto com a página (90° no sentido horário), numa página de `altura` pixels. */
export function girarVetores(v: VetoresDaPagina, altura: number): VetoresDaPagina {
  const g = (p: { x: number; y: number }) => ({ x: altura - p.y, y: p.x });
  return {
    segmentos: v.segmentos.map((s) => ({ a: g(s.a), b: g(s.b) })),
    textos: v.textos.map((t) => ({ ...t, ...g(t), angulo: (t.angulo + 90) % 180 })),
  };
}
