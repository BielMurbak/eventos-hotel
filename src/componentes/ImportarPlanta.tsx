import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as EventoDePonteiro } from 'react';
import { detectarSalao } from '../../compartilhado/detectarSalao.ts';
import { cantoPerto, converterPlanta, endireitar, inserirCanto, metrosPorPixel } from '../../compartilhado/plantaBaixa.ts';
import type { Canto, Fundo, Ponto } from '../../compartilhado/tipos.ts';
import { arredondarEscala, encaixarNasParedes, escalaPelasCotas, juntarSegmentos, lerEscalaEscrita, type Segmento } from '../../compartilhado/vetoresDaPlanta.ts';
import { Icone } from '../icones.tsx';
import { girarVetores, lerVetores, type VetoresDaPagina } from '../vetoresDoPdf.ts';

/**
 * Importa uma planta baixa (imagem ou PDF) e tira dela o formato e o tamanho do salão.
 *
 * - Planta simples, com um salão só: o sistema acha o contorno sozinho.
 * - Prancha com o prédio inteiro: a pessoa arrasta um retângulo em volta do
 *   salão, e o sistema procura o contorno ali dentro (ou usa o retângulo).
 * - Contorno irregular: a pessoa clica nos cantos, com zoom, arrastar a
 *   planta, desfazer e refazer.
 * - O tamanho vem do próprio desenho do PDF (as cotas casadas com as linhas
 *   de cota, ou a escala escrita na prancha), da escala digitada, da leitura
 *   feita pelo servidor ou da largura digitada.
 * - No PDF, o contorno ainda é acertado em cima das paredes desenhadas, e
 *   cada parede mostra quanto mede.
 */

/** Lado maior da imagem em que se trabalha. Grande, pra dar zoom e clicar no canto certo. */
const LADO_DE_TRABALHO = 2400;
/** Lado maior da imagem guardada embaixo do salão. Menor, pra não pesar no navegador. */
const LADO_GUARDADO = 1600;
/** Lado maior da página do PDF ao virar imagem. Dá detalhe pra recortar um salão pequeno. */
const LADO_DA_FONTE = 6000;
const MAX_ARQUIVO = 60_000_000;
/** Metros de papel em 1 ponto de PDF (1/72 de polegada). */
const METROS_POR_PONTO = 0.0254 / 72;
const ZOOM_MAXIMO = 24;
/** Quanto o mouse pode andar, em pixels da tela, e ainda contar como clique. */
const FOLGA_DO_CLIQUE = 5;

export interface PlantaImportada {
  nome: string;
  cantos: Canto[];
  planta: Fundo;
}

interface Props {
  aoUsar: (p: PlantaImportada) => void;
  aoFechar: () => void;
}

/** A página inteira, em alta resolução. */
interface Fonte {
  tela: HTMLCanvasElement;
  /** Pontos de PDF por pixel da fonte. Só existe quando veio de PDF. */
  pontosPorPixel: number | null;
  /** Textos e linhas do desenho, em pixels da fonte. Só no PDF que não é foto escaneada. */
  vetores: VetoresDaPagina | null;
}

/** A imagem em que a pessoa trabalha: a página toda reduzida ou o recorte do salão. */
interface Trabalho {
  tela: HTMLCanvasElement;
  dataUrl: string;
  largura: number;
  altura: number;
  pixels: ImageData;
  /** Pixels desta imagem por pixel da fonte. */
  fator: number;
  /** Canto de cima à esquerda do recorte, em pixels da fonte. */
  origem: Ponto;
}

type Etapa = 'escolher' | 'marcar' | 'contorno';
type Medicao =
  | { estado: 'lendo' }
  | { estado: 'lida'; texto: string }
  | { estado: 'manual'; texto: string };

/** O que o desfazer guarda. */
interface Passo {
  pontos: Ponto[];
  fechado: boolean;
}

/** O que está acontecendo com o mouse apertado. */
type Arrasto =
  | { tipo: 'mover'; x: number; y: number; vista: Vista; clique: boolean }
  | { tipo: 'caixa' }
  | { tipo: 'canto'; indice: number; larguraAntes: number; antes: Passo; mexeu: boolean };

/** Zoom e posição da planta dentro do visor (em pixels da tela). */
interface Vista {
  zoom: number;
  x: number;
  y: number;
}

const formatar = (v: number) => v.toFixed(2).replace('.', ',');
const lerNumero = (t: string) => Number(t.trim().replace(',', '.'));
const esperar = () => new Promise((r) => setTimeout(r, 30));

function novaTela(largura: number, altura: number) {
  const tela = document.createElement('canvas');
  tela.width = Math.max(1, Math.round(largura));
  tela.height = Math.max(1, Math.round(altura));
  const ctx = tela.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tela.width, tela.height);
  return { tela, ctx };
}

async function lerPdf(arquivo: File): Promise<Fonte> {
  const pdfjs = await import('pdfjs-dist');
  const trabalhador = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = trabalhador.default;
  const carregamento = pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) });
  const documento = await carregamento.promise;
  try {
    const pagina = await documento.getPage(1);
    const base = pagina.getViewport({ scale: 1 });
    const escala = Math.min(4, LADO_DA_FONTE / Math.max(base.width, base.height));
    const vista = pagina.getViewport({ scale: escala });
    const { tela } = novaTela(vista.width, vista.height);
    await pagina.render({ canvas: tela, viewport: vista }).promise;
    // Se não der pra ler o desenho (PDF escaneado, arquivo estranho), segue só com a imagem.
    const vetores = await lerVetores(pagina, vista).catch(() => null);
    return { tela, pontosPorPixel: 1 / escala, vetores: vetores && (vetores.segmentos.length > 0 || vetores.textos.length > 0) ? vetores : null };
  } finally {
    void carregamento.destroy();
  }
}

async function lerImagem(arquivo: File): Promise<Fonte> {
  const bitmap = await createImageBitmap(arquivo);
  const reducao = Math.min(1, LADO_DA_FONTE / Math.max(bitmap.width, bitmap.height));
  const { tela, ctx } = novaTela(bitmap.width * reducao, bitmap.height * reducao);
  ctx.drawImage(bitmap, 0, 0, tela.width, tela.height);
  bitmap.close();
  return { tela, pontosPorPixel: null, vetores: null };
}

/** Gira a página 90° no sentido horário. */
function girar(fonte: Fonte): Fonte {
  const { tela, ctx } = novaTela(fonte.tela.height, fonte.tela.width);
  ctx.translate(tela.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(fonte.tela, 0, 0);
  return { ...fonte, tela, vetores: fonte.vetores && girarVetores(fonte.vetores, fonte.tela.height) };
}

/** Recorta (ou não) a fonte e reduz pro tamanho de trabalho. */
function trabalhar(fonte: Fonte, recorte?: { x: number; y: number; largura: number; altura: number }): Trabalho {
  const r = recorte ?? { x: 0, y: 0, largura: fonte.tela.width, altura: fonte.tela.height };
  const fator = Math.min(1, LADO_DE_TRABALHO / Math.max(r.largura, r.altura));
  const { tela, ctx } = novaTela(r.largura * fator, r.altura * fator);
  ctx.drawImage(fonte.tela, r.x, r.y, r.largura, r.altura, 0, 0, tela.width, tela.height);
  return {
    tela,
    dataUrl: tela.toDataURL('image/jpeg', 0.88),
    largura: tela.width,
    altura: tela.height,
    pixels: ctx.getImageData(0, 0, tela.width, tela.height),
    fator: tela.width / r.largura,
    origem: { x: r.x, y: r.y },
  };
}

interface EscalaDoDesenho {
  /** Metros por pixel da fonte. */
  metrosPorPixel: number;
  /** A escala 1:N, quando dá pra saber. */
  n: number | null;
  texto: string;
}

/**
 * Tira a escala do próprio PDF: primeiro pelas cotas (cada número casado com
 * a linha de cota dele), depois pela escala escrita na prancha.
 */
function escalaDoDesenho(fonte: Fonte): EscalaDoDesenho | null {
  if (!fonte.vetores || !fonte.pontosPorPixel) return null;
  const papel = METROS_POR_PONTO * fonte.pontosPorPixel;
  const cotas = escalaPelasCotas(fonte.vetores.textos, fonte.vetores.segmentos);
  if (cotas) {
    const metrosPorPixel = arredondarEscala(cotas.metrosPorUnidade, papel);
    const n = Math.round(metrosPorPixel / papel);
    const quantas = cotas.apoio === cotas.cotas ? `${cotas.apoio} medidas` : `${cotas.apoio} de ${cotas.cotas} medidas batem`;
    return { metrosPorPixel, n, texto: `Lido das cotas da planta (${quantas}, escala 1:${n}).` };
  }
  const escrita = lerEscalaEscrita(fonte.vetores.textos);
  if (escrita) return { metrosPorPixel: papel * escrita, n: escrita, texto: `Pela escala 1:${escrita} escrita na planta.` };
  return null;
}

/** As linhas do PDF perto do contorno, em pixels da imagem de trabalho, já emendadas. */
function paredesPerto(fonte: Fonte, t: Trabalho, contorno: Ponto[], folga: number): Segmento[] {
  if (!fonte.vetores) return [];
  const c = caixaDe(contorno);
  const lado = Math.min(c.x1 - c.x0, c.y1 - c.y0);
  const naImagem = (p: Ponto): Ponto => ({ x: (p.x - t.origem.x) * t.fator, y: (p.y - t.origem.y) * t.fator });
  const dentro = (p: Ponto) => p.x >= c.x0 - folga && p.x <= c.x1 + folga && p.y >= c.y0 - folga && p.y <= c.y1 + folga;
  const perto = fonte.vetores.segmentos
    .map((s) => ({ a: naImagem(s.a), b: naImagem(s.b) }))
    .filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > lado * 0.05 && (dentro(s.a) || dentro(s.b)));
  return perto.length <= 4000 ? juntarSegmentos(perto, 2) : perto;
}

/** A imagem que fica guardada embaixo do salão: a de trabalho, reduzida. */
function guardavel(t: Trabalho): string {
  const reducao = Math.min(1, LADO_GUARDADO / Math.max(t.largura, t.altura));
  if (reducao === 1) return t.dataUrl;
  const { tela, ctx } = novaTela(t.largura * reducao, t.altura * reducao);
  ctx.drawImage(t.tela, 0, 0, tela.width, tela.height);
  return tela.toDataURL('image/jpeg', 0.85);
}

const nomeDoArquivo = (nome: string) => {
  const limpo = nome.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (limpo.charAt(0).toUpperCase() + limpo.slice(1)).slice(0, 100);
};

function caixaDe(pontos: Ponto[]) {
  const xs = pontos.map((p) => p.x);
  const ys = pontos.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Mais cantos que isso quase sempre é o contorno pegando mesas e bancadas, não paredes. */
const MAX_CANTOS = 12;

/** Acha o salão e só confia num resultado "limpo": tamanho razoável e poucos cantos. */
function acharSalao(t: Trabalho, minimo: number) {
  const achado = detectarSalao({ largura: t.largura, altura: t.altura, dados: t.pixels.data });
  if (!achado || achado.ocupacao < minimo || achado.ocupacao > 0.85 || achado.pontos.length > MAX_CANTOS) return null;
  return achado.pontos;
}

export function ImportarPlanta({ aoUsar, aoFechar }: Props) {
  const janela = useRef<HTMLDialogElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const visor = useRef<HTMLDivElement>(null);
  const desenho = useRef<SVGSVGElement>(null);
  const pedidoDaMedida = useRef<AbortController | null>(null);
  const [fonte, setFonte] = useState<Fonte | null>(null);
  const [visao, setVisao] = useState<Trabalho | null>(null);
  const [trabalho, setTrabalho] = useState<Trabalho | null>(null);
  const [etapa, setEtapa] = useState<Etapa>('escolher');
  const [ocupado, setOcupado] = useState('');
  const [aviso, setAviso] = useState('');
  const [pontos, setPontos] = useState<Ponto[]>([]);
  const [aMao, setAMao] = useState(false);
  const [fechado, setFechado] = useState(false);
  const [caixaMarcada, setCaixaMarcada] = useState<{ de: Ponto; ate: Ponto } | null>(null);
  const [mouse, setMouse] = useState<Ponto | null>(null);
  const arrasto = useRef<Arrasto | null>(null);
  const espaco = useRef(false);
  const [medicao, setMedicao] = useState<Medicao | null>(null);
  const [largura, setLargura] = useState('');
  const [escalaDigitada, setEscalaDigitada] = useState('');
  const [nome, setNome] = useState('');
  const [tamanhoDoVisor, setTamanhoDoVisor] = useState({ largura: 800, altura: 500 });
  const [vista, setVista] = useState<Vista>({ zoom: 1, x: 0, y: 0 });
  const [historico, setHistorico] = useState<{ antes: Passo[]; depois: Passo[] }>({ antes: [], depois: [] });

  useEffect(() => {
    janela.current?.showModal();
    return () => pedidoDaMedida.current?.abort();
  }, []);

  const imagem = etapa === 'marcar' ? visao : trabalho;

  // O visor acompanha o tamanho da janela.
  useEffect(() => {
    const alvo = visor.current;
    if (!alvo) return;
    const observador = new ResizeObserver(([e]) => {
      if (e) setTamanhoDoVisor({ largura: e.contentRect.width, altura: e.contentRect.height });
    });
    observador.observe(alvo);
    return () => observador.disconnect();
  }, [imagem !== null]);

  /** Escala que faz a imagem caber inteira no visor (zoom 1). */
  const base = imagem ? Math.min(tamanhoDoVisor.largura / imagem.largura, tamanhoDoVisor.altura / imagem.altura) : 1;
  const enquadrar = () => {
    if (!imagem) return;
    const b = Math.min(tamanhoDoVisor.largura / imagem.largura, tamanhoDoVisor.altura / imagem.altura);
    setVista({ zoom: 1, x: (tamanhoDoVisor.largura - imagem.largura * b) / 2, y: (tamanhoDoVisor.altura - imagem.altura * b) / 2 });
  };
  // Imagem nova (ou girada, ou recortada): começa enquadrada.
  useEffect(enquadrar, [imagem, tamanhoDoVisor.largura, tamanhoDoVisor.altura]);

  /** Aproxima ou afasta mantendo parado o ponto embaixo do mouse. */
  const aproximar = (fator: number, alvo = { x: tamanhoDoVisor.largura / 2, y: tamanhoDoVisor.altura / 2 }) => {
    setVista((v) => {
      const zoom = Math.max(1, Math.min(ZOOM_MAXIMO, v.zoom * fator));
      const k = zoom / v.zoom;
      return { zoom, x: alvo.x - (alvo.x - v.x) * k, y: alvo.y - (alvo.y - v.y) * k };
    });
  };

  // A rodinha precisa de um ouvinte "não passivo" pra não rolar a janela junto.
  useEffect(() => {
    const alvo = visor.current;
    if (!alvo) return;
    const rodinha = (e: WheelEvent) => {
      e.preventDefault();
      const r = alvo.getBoundingClientRect();
      aproximar(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    alvo.addEventListener('wheel', rodinha, { passive: false });
    return () => alvo.removeEventListener('wheel', rodinha);
  });

  /** Tamanho de um pixel da tela em pixels da imagem. */
  const pixelDaTela = imagem ? 1 / (base * vista.zoom) : 1;

  const caixa = fechado && pontos.length >= 3 ? caixaDe(pontos) : null;
  const larguraPx = caixa ? caixa.x1 - caixa.x0 : 0;
  const metros = lerNumero(largura);
  const escala = caixa && metros > 0 ? metrosPorPixel(larguraPx, metros) : 0;
  const profundidade = caixa && escala ? (caixa.y1 - caixa.y0) * escala : 0;
  const pronto = etapa === 'contorno' && trabalho && caixa && escala > 0 && nome.trim().length > 0 && medicao?.estado !== 'lendo';

  /** Guarda o estado atual no desfazer antes de mudar. */
  const lembrar = (passo: Passo = { pontos, fechado }) => setHistorico((h) => ({ antes: [...h.antes, passo].slice(-200), depois: [] }));
  const desfazer = () => {
    const anterior = historico.antes.at(-1);
    if (!anterior) return;
    setHistorico({ antes: historico.antes.slice(0, -1), depois: [...historico.depois, { pontos, fechado }] });
    setPontos(anterior.pontos);
    setFechado(anterior.fechado);
  };
  const refazer = () => {
    const seguinte = historico.depois.at(-1);
    if (!seguinte) return;
    setHistorico({ antes: [...historico.antes, { pontos, fechado }], depois: historico.depois.slice(0, -1) });
    setPontos(seguinte.pontos);
    setFechado(seguinte.fechado);
  };

  /** Metros por pixel de trabalho a partir da escala do PDF (1:N). */
  const metrosPelaEscala = (n: number) =>
    fonte?.pontosPorPixel && trabalho && n > 0 ? (METROS_POR_PONTO * n * fonte.pontosPorPixel) / trabalho.fator : 0;

  const medir = async (f: Fonte, t: Trabalho, contorno: Ponto[]) => {
    pedidoDaMedida.current?.abort();
    const c = caixaDe(contorno);
    // Com a escala do PDF digitada, vale ela.
    const pelaEscala = metrosPelaEscala(lerNumero(escalaDigitada.replace(/^1\s*[:/]\s*/, '')));
    if (pelaEscala > 0) {
      setLargura(formatar((c.x1 - c.x0) * pelaEscala));
      return;
    }
    // Depois, o que o próprio desenho do PDF diz: sem esperar e sem internet.
    const doDesenho = escalaDoDesenho(f);
    if (doDesenho) {
      setLargura(formatar(((c.x1 - c.x0) * doDesenho.metrosPorPixel) / t.fator));
      if (doDesenho.n) setEscalaDigitada(String(doDesenho.n));
      setMedicao({ estado: 'lida', texto: `${doDesenho.texto} Confira e corrija se precisar.` });
      return;
    }
    const controle = new AbortController();
    pedidoDaMedida.current = controle;
    setMedicao({ estado: 'lendo' });
    try {
      const resposta = await fetch('/api/medir-planta', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imagem: t.dataUrl, largura: t.largura, altura: t.altura, caixa: caixaDe(contorno) }),
        signal: controle.signal,
      });
      const corpo = (await resposta.json().catch(() => null)) as
        | { largura?: number; fonte?: 'cotas' | 'estimativa'; explicacao?: string; erro?: string }
        | null;
      if (!resposta.ok || !corpo?.largura) throw new Error(corpo?.erro ?? 'Não consegui ler as medidas. Digite a largura do salão.');
      setLargura(formatar(corpo.largura));
      const origem = corpo.fonte === 'cotas' ? 'Lido das medidas da planta' : 'Estimado pelas portas e móveis';
      setMedicao({ estado: 'lida', texto: `${origem}${corpo.explicacao ? `: ${corpo.explicacao}` : '.'} Confira e corrija se precisar.` });
    } catch (e) {
      if (controle.signal.aborted) return;
      const motivo = e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Sem conexão com o servidor. Digite a largura do salão.';
      setMedicao({ estado: 'manual', texto: motivo });
    }
  };

  /** Mostra o contorno pronto (acertado nas paredes do PDF, se der) e já pede as medidas. */
  const mostrarContorno = (f: Fonte, t: Trabalho, achado: Ponto[], mensagem: string) => {
    let contorno = achado;
    if (f.vetores) {
      const c = caixaDe(achado);
      const tolerancia = Math.max(4, Math.max(c.x1 - c.x0, c.y1 - c.y0) * 0.012);
      const encaixe = encaixarNasParedes(achado, paredesPerto(f, t, achado, tolerancia * 2), tolerancia);
      if (encaixe.acertados >= 2) {
        contorno = encaixe.pontos;
        mensagem += ` ${encaixe.acertados === achado.length ? 'Todas as paredes' : `${encaixe.acertados} paredes`} ficaram em cima do desenho do PDF.`;
      }
    }
    setTrabalho(t);
    setPontos(contorno);
    setAMao(false);
    setFechado(true);
    setEtapa('contorno');
    setAviso(mensagem);
    setLargura('');
    setHistorico({ antes: [], depois: [] });
    void medir(f, t, contorno);
  };

  /** Primeira tentativa: a página toda. Se não confiar, pede o retângulo. */
  const comecar = async (f: Fonte) => {
    setOcupado('Procurando o salão...');
    await esperar();
    const inteira = trabalhar(f);
    setFonte(f);
    setVisao(inteira);
    const achado = acharSalao(inteira, 0.04);
    setOcupado('');
    if (achado) {
      mostrarContorno(f, inteira, achado, 'Achei o salão. Arraste os cantos pra acertar, ou contorne à mão.');
    } else {
      pedidoDaMedida.current?.abort();
      setEtapa('marcar');
      setCaixaMarcada(null);
      setAviso('Ache o salão (rodinha do mouse dá zoom) e arraste um retângulo em volta dele, com folga.');
    }
  };

  const escolher = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setAviso('');
    const pdf = arquivo.type === 'application/pdf' || arquivo.name.toLowerCase().endsWith('.pdf');
    if ((!pdf && !arquivo.type.startsWith('image/')) || arquivo.size > MAX_ARQUIVO) {
      setAviso('Escolha um PDF ou uma imagem (PNG ou JPG) da planta, com até 60 MB.');
      return;
    }
    setOcupado(pdf ? 'Abrindo o PDF...' : 'Abrindo a imagem...');
    try {
      const f = pdf ? await lerPdf(arquivo) : await lerImagem(arquivo);
      setNome((n) => n || nomeDoArquivo(arquivo.name));
      setEscalaDigitada('');
      await comecar(f);
    } catch {
      setOcupado('');
      setAviso(pdf ? 'Não deu pra abrir este PDF. Tente exportar a página da planta como imagem.' : 'Não deu pra abrir esta imagem. Tente salvar como PNG ou JPG.');
    }
  };

  /** Posição do mouse em pixels da imagem. */
  const noDesenho = (e: { clientX: number; clientY: number }): Ponto => {
    const r = desenho.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(imagem!.largura, ((e.clientX - r.left) / r.width) * imagem!.largura)),
      y: Math.max(0, Math.min(imagem!.altura, ((e.clientY - r.top) / r.height) * imagem!.altura)),
    };
  };

  /** Encaixa o ponto: parede reta em relação ao canto anterior e grudado nos outros cantos. */
  const encaixar = (p: Ponto, anterior: Ponto | undefined, livre: boolean): Ponto => {
    if (livre) return p;
    const perto = cantoPerto(pontos, p, 8 * pixelDaTela);
    if (perto >= 0) return pontos[perto]!;
    return anterior ? endireitar(anterior, p) : p;
  };

  const recortarMarcado = async (de: Ponto, ate: Ponto) => {
    if (!fonte || !visao) return;
    const x0 = Math.min(de.x, ate.x) / visao.fator;
    const y0 = Math.min(de.y, ate.y) / visao.fator;
    const w = Math.abs(ate.x - de.x) / visao.fator;
    const h = Math.abs(ate.y - de.y) / visao.fator;
    setOcupado('Procurando as paredes...');
    await esperar();
    // Uma folga em volta, pra pegar as paredes que ficaram na beira do retângulo.
    const folga = Math.max(w, h) * 0.04;
    const recorte = {
      x: Math.max(0, x0 - folga),
      y: Math.max(0, y0 - folga),
      largura: Math.min(fonte.tela.width - Math.max(0, x0 - folga), w + folga * 2),
      altura: Math.min(fonte.tela.height - Math.max(0, y0 - folga), h + folga * 2),
    };
    const t = trabalhar(fonte, recorte);
    const achado = acharSalao(t, 0.45);
    setOcupado('');
    if (achado) {
      mostrarContorno(fonte, t, achado, 'Achei as paredes. Arraste os cantos pra acertar; duplo clique numa parede cria um canto.');
    } else {
      // Sem paredes fechadas (salão aberto pro corredor ou deck): usa o retângulo marcado.
      const f = t.fator;
      const r = { x0: (x0 - recorte.x) * f, y0: (y0 - recorte.y) * f, x1: (x0 - recorte.x + w) * f, y1: (y0 - recorte.y + h) * f };
      mostrarContorno(
        fonte,
        t,
        [
          { x: r.x0, y: r.y0 },
          { x: r.x1, y: r.y0 },
          { x: r.x1, y: r.y1 },
          { x: r.x0, y: r.y1 },
        ],
        'Não achei paredes fechadas, então usei o retângulo. Arraste os cantos até as paredes, ou clique em Contornar à mão.',
      );
    }
  };

  const apertar = (e: EventoDePonteiro<SVGSVGElement>) => {
    if (!imagem) return;
    desenho.current?.setPointerCapture(e.pointerId);
    const naTela = { x: e.clientX, y: e.clientY };
    // Botão do meio, direito ou espaço apertado: sempre move a planta.
    if (e.button === 1 || e.button === 2 || espaco.current) {
      arrasto.current = { tipo: 'mover', ...naTela, vista, clique: false };
      return;
    }
    if (e.button !== 0) return;
    if (etapa === 'marcar') {
      const p = noDesenho(e);
      arrasto.current = { tipo: 'caixa' };
      setCaixaMarcada({ de: p, ate: p });
      return;
    }
    // Com o contorno: arrastar no vazio move a planta; soltar sem mexer conta como clique.
    arrasto.current = { tipo: 'mover', ...naTela, vista, clique: true };
  };

  const mover = (e: EventoDePonteiro<SVGSVGElement>) => {
    if (!imagem) return;
    const p = noDesenho(e);
    setMouse(p);
    const a = arrasto.current;
    if (!a) return;
    if (a.tipo === 'mover') {
      const dx = e.clientX - a.x;
      const dy = e.clientY - a.y;
      if (a.clique && Math.hypot(dx, dy) < FOLGA_DO_CLIQUE) return;
      a.clique = false;
      setVista({ ...a.vista, x: a.vista.x + dx, y: a.vista.y + dy });
    } else if (a.tipo === 'caixa') {
      setCaixaMarcada((c) => c && { ...c, ate: p });
    } else {
      a.mexeu = true;
      // O canto gruda na linha dos vizinhos, pra parede ficar reta.
      const tolerancia = 8 * pixelDaTela;
      setPontos((lista) => {
        const anterior = lista[(a.indice - 1 + lista.length) % lista.length]!;
        const seguinte = lista[(a.indice + 1) % lista.length]!;
        const q = { ...p };
        if (!e.shiftKey) {
          for (const v of [anterior, seguinte]) {
            if (Math.abs(q.x - v.x) < tolerancia) q.x = v.x;
            if (Math.abs(q.y - v.y) < tolerancia) q.y = v.y;
          }
        }
        return lista.map((x, i) => (i === a.indice ? q : x));
      });
    }
  };

  const soltar = (e: EventoDePonteiro<SVGSVGElement>) => {
    const a = arrasto.current;
    arrasto.current = null;
    if (!a || !imagem) return;
    if (a.tipo === 'caixa' && caixaMarcada) {
      const { de, ate } = caixaMarcada;
      if (Math.abs(ate.x - de.x) < 10 * pixelDaTela || Math.abs(ate.y - de.y) < 10 * pixelDaTela) {
        setCaixaMarcada(null);
        return;
      }
      void recortarMarcado(de, ate);
    } else if (a.tipo === 'canto') {
      if (!a.mexeu) return;
      lembrar(a.antes);
      // A escala não muda ao mexer num canto: só a largura acompanha o novo contorno.
      if (metros > 0 && a.larguraAntes > 0) setLargura(formatar(larguraPx * (metros / a.larguraAntes)));
    } else if (a.tipo === 'mover' && a.clique && aMao && !fechado) {
      // Clique sem arrastar, desenhando à mão: põe um canto.
      const p = noDesenho(e);
      if (pontos.length >= 3 && Math.hypot(p.x - pontos[0]!.x, p.y - pontos[0]!.y) < 12 * pixelDaTela) {
        fecharAMao();
        return;
      }
      lembrar();
      setPontos([...pontos, encaixar(p, pontos.at(-1), e.shiftKey)]);
    }
  };

  /** Duplo clique: no canto apaga, na parede cria um canto. */
  const duploClique = (e: MouseEvent<SVGSVGElement>) => {
    if (!imagem || !fechado || etapa !== 'contorno') return;
    const p = noDesenho(e);
    const indice = cantoPerto(pontos, p, 10 * pixelDaTela);
    if (indice >= 0) {
      if (pontos.length <= 3) return;
      lembrar();
      setPontos(pontos.filter((_, i) => i !== indice));
      return;
    }
    const novo = inserirCanto(pontos, p, 10 * pixelDaTela);
    if (novo) {
      lembrar();
      setPontos(novo.pontos);
    }
  };

  const fecharAMao = () => {
    if (pontos.length < 3 || !trabalho || !fonte) return;
    lembrar();
    const ultimo = endireitar(pontos[0]!, pontos.at(-1)!);
    const contorno = [...pontos.slice(0, -1), ultimo];
    setPontos(contorno);
    setFechado(true);
    setAviso('Contorno fechado. Arraste os cantos pra acertar; duplo clique numa parede cria um canto e num canto apaga.');
    void medir(fonte, trabalho, contorno);
  };

  const contornarAMao = () => {
    pedidoDaMedida.current?.abort();
    lembrar();
    setPontos([]);
    setAMao(true);
    setFechado(false);
    setMedicao(null);
    setAviso('Clique nos cantos do salão, um por um, na ordem. Arraste pra mover a planta e use a rodinha pra dar zoom. Clique no primeiro canto (ou Enter) pra fechar.');
  };

  const marcarArea = () => {
    pedidoDaMedida.current?.abort();
    setEtapa('marcar');
    setCaixaMarcada(null);
    setMedicao(null);
    setAviso('Arraste um retângulo em volta do salão, com folga.');
  };

  const girarPagina = async () => {
    if (!fonte) return;
    pedidoDaMedida.current?.abort();
    setOcupado('Girando...');
    await esperar();
    await comecar(girar(fonte));
  };

  const usarEscala = (texto: string) => {
    setEscalaDigitada(texto);
    const n = lerNumero(texto.replace(/^1\s*[:/]\s*/, ''));
    const m = metrosPelaEscala(n);
    if (m > 0 && larguraPx > 0) {
      pedidoDaMedida.current?.abort();
      setLargura(formatar(larguraPx * m));
      setMedicao({ estado: 'lida', texto: `Calculado pela escala 1:${n} do PDF.` });
    }
  };

  const usar = () => {
    if (!pronto || !trabalho) return;
    const { cantos, fundo } = converterPlanta(pontos, trabalho, escala);
    aoUsar({ nome: nome.trim(), cantos, planta: { imagem: guardavel(trabalho), ...fundo, opacidade: 0.55, visivel: true } });
    janela.current?.close();
  };

  /** Atalhos dentro da janela. Não deixa o Ctrl+Z chegar no editor do evento. */
  const teclar = (e: KeyboardEvent<HTMLDialogElement>) => {
    const digitando = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    e.stopPropagation();
    if (digitando) return;
    const tecla = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && tecla === 'z') {
      e.preventDefault();
      if (e.shiftKey) refazer();
      else desfazer();
    } else if ((e.ctrlKey || e.metaKey) && tecla === 'y') {
      e.preventDefault();
      refazer();
    } else if (tecla === 'enter' && aMao && !fechado) {
      e.preventDefault();
      fecharAMao();
    } else if ((tecla === 'backspace' || tecla === 'delete') && aMao && !fechado && pontos.length > 0) {
      e.preventDefault();
      lembrar();
      setPontos(pontos.slice(0, -1));
    } else if (tecla === ' ') {
      e.preventDefault();
      espaco.current = true;
    } else if (tecla === '+' || tecla === '=') {
      aproximar(1.4);
    } else if (tecla === '-') {
      aproximar(1 / 1.4);
    } else if (tecla === '0') {
      enquadrar();
    }
  };

  const tamanhoNaTela = (px: number) => px * pixelDaTela;
  const marcada = caixaMarcada && {
    x: Math.min(caixaMarcada.de.x, caixaMarcada.ate.x),
    y: Math.min(caixaMarcada.de.y, caixaMarcada.ate.y),
    w: Math.abs(caixaMarcada.ate.x - caixaMarcada.de.x),
    h: Math.abs(caixaMarcada.ate.y - caixaMarcada.de.y),
  };
  const desenhando = etapa === 'contorno' && aMao && !fechado;
  // Linha do último canto até o mouse, já encaixada.
  const proximo = desenhando && mouse && pontos.length > 0 ? encaixar(mouse, pontos.at(-1), false) : null;

  return (
    <dialog
      ref={janela}
      className="janela importar-planta"
      aria-labelledby="titulo-planta"
      onClose={aoFechar}
      onKeyDown={teclar}
      onKeyUp={(e) => {
        if (e.key === ' ') espaco.current = false;
      }}
      onClick={(e) => {
        if (e.target === janela.current) janela.current?.close();
      }}
    >
      <div className="janela-corpo">
        <header>
          <h2 id="titulo-planta">Importar planta baixa</h2>
          <button type="button" className="so-icone" aria-label="Fechar" onClick={() => janela.current?.close()}>
            <Icone nome="fechar" />
          </button>
        </header>

        <input
          ref={entrada}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            void escolher(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {etapa === 'escolher' || !imagem ? (
          <button
            type="button"
            className="soltar-planta"
            disabled={!!ocupado}
            onClick={() => entrada.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void escolher(e.dataTransfer.files[0]);
            }}
          >
            <Icone nome="abrir" tamanho={28} />
            <b>{ocupado || 'Escolha ou arraste a planta'}</b>
            <span>PDF, PNG ou JPG. O sistema acha o salão e lê as medidas.</span>
          </button>
        ) : (
          <>
            {aviso && (
              <p className="faixa aviso" role="status">
                {aviso}
              </p>
            )}
            <div className="planta-importada" ref={visor} aria-busy={!!ocupado} onContextMenu={(e) => e.preventDefault()}>
              <div
                className="planta-quadro"
                style={{ left: vista.x, top: vista.y, width: imagem.largura * base * vista.zoom, height: imagem.altura * base * vista.zoom }}
              >
                <img src={imagem.dataUrl} alt="Planta baixa enviada" draggable={false} />
                <svg
                  ref={desenho}
                  viewBox={`0 0 ${imagem.largura} ${imagem.altura}`}
                  preserveAspectRatio="none"
                  data-modo={etapa === 'marcar' ? 'marcar' : desenhando ? 'a-mao' : 'ajustar'}
                  onPointerDown={apertar}
                  onPointerMove={mover}
                  onPointerUp={soltar}
                  onPointerCancel={() => (arrasto.current = null)}
                  onPointerLeave={() => setMouse(null)}
                  onDoubleClick={duploClique}
                  role="img"
                  aria-label={etapa === 'marcar' ? 'Arraste um retângulo em volta do salão' : 'Contorno do salão'}
                >
                  {etapa === 'marcar' && marcada && (
                    <rect x={marcada.x} y={marcada.y} width={marcada.w} height={marcada.h} className="caixa-marcada" strokeWidth={tamanhoNaTela(2)} />
                  )}
                  {etapa === 'contorno' &&
                    pontos.length > 0 &&
                    (fechado ? (
                      <polygon points={pontos.map((p) => `${p.x},${p.y}`).join(' ')} className="contorno-fechado" strokeWidth={tamanhoNaTela(2.5)} />
                    ) : (
                      <polyline points={pontos.map((p) => `${p.x},${p.y}`).join(' ')} className="contorno-aberto" strokeWidth={tamanhoNaTela(2.5)} />
                    ))}
                  {etapa === 'contorno' && fechado && escala > 0 &&
                    pontos.map((p, i) => {
                      const q = pontos[(i + 1) % pontos.length]!;
                      const metrosDaParede = Math.hypot(q.x - p.x, q.y - p.y) * escala;
                      if (metrosDaParede < 0.5) return null;
                      return (
                        <text
                          key={`medida-${i}`}
                          x={(p.x + q.x) / 2}
                          y={(p.y + q.y) / 2}
                          className="medida-da-parede"
                          fontSize={tamanhoNaTela(12)}
                          strokeWidth={tamanhoNaTela(3.5)}
                        >
                          {formatar(metrosDaParede)} m
                        </text>
                      );
                    })}
                  {proximo && (
                    <line
                      x1={pontos.at(-1)!.x}
                      y1={pontos.at(-1)!.y}
                      x2={proximo.x}
                      y2={proximo.y}
                      className="linha-guia"
                      strokeWidth={tamanhoNaTela(1.5)}
                      strokeDasharray={`${tamanhoNaTela(6)} ${tamanhoNaTela(4)}`}
                    />
                  )}
                  {etapa === 'contorno' &&
                    pontos.map((p, i) => (
                      <circle
                        key={i}
                        cx={p.x}
                        cy={p.y}
                        r={tamanhoNaTela(i === 0 && desenhando ? 8 : 6)}
                        className={i === 0 && desenhando ? 'primeiro-canto' : 'canto-planta'}
                        onPointerDown={(e) => {
                          if (!fechado || e.button !== 0 || espaco.current) return;
                          e.stopPropagation();
                          desenho.current?.setPointerCapture(e.pointerId);
                          arrasto.current = { tipo: 'canto', indice: i, larguraAntes: larguraPx, antes: { pontos, fechado }, mexeu: false };
                        }}
                      />
                    ))}
                </svg>
              </div>
              <div className="zoom-da-planta" role="group" aria-label="Zoom da planta">
                <button type="button" className="so-icone" aria-label="Aproximar" onClick={() => aproximar(1.5)}>
                  <Icone nome="mais" tamanho={16} />
                </button>
                <span>{Math.round(vista.zoom * 100)}%</span>
                <button type="button" className="so-icone" aria-label="Afastar" onClick={() => aproximar(1 / 1.5)}>
                  <Icone nome="menos" tamanho={16} />
                </button>
                <button type="button" className="so-icone" aria-label="Ver a planta inteira" title="Ver a planta inteira (0)" onClick={enquadrar}>
                  <Icone nome="enquadrar" tamanho={16} />
                </button>
              </div>
              {ocupado && <div className="planta-ocupada">{ocupado}</div>}
            </div>

            <div className="planta-acoes">
              <button type="button" aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" className="so-icone" disabled={historico.antes.length === 0} onClick={desfazer}>
                <Icone nome="desfazer" />
              </button>
              <button type="button" aria-label="Refazer (Ctrl+Y)" title="Refazer (Ctrl+Y)" className="so-icone" disabled={historico.depois.length === 0} onClick={refazer}>
                <Icone nome="refazer" />
              </button>
              {desenhando ? (
                <>
                  <span className="dica">{pontos.length} cantos. Enter fecha, Backspace apaga o último, Shift solta a parede reta.</span>
                  <button type="button" className="principal" disabled={pontos.length < 3} onClick={fecharAMao}>
                    Fechar contorno
                  </button>
                </>
              ) : (
                etapa === 'contorno' && (
                  <>
                    <button type="button" onClick={contornarAMao}>
                      <Icone nome="planta" /> Contornar à mão
                    </button>
                    {fonte && visao && visao !== trabalho && (
                      <button type="button" onClick={marcarArea}>
                        <Icone nome="enquadrar" /> Marcar outra área
                      </button>
                    )}
                  </>
                )
              )}
              {etapa === 'marcar' && trabalho && (
                <button type="button" onClick={() => setEtapa('contorno')}>
                  Voltar ao contorno
                </button>
              )}
              <span className="planta-acoes-fim">
                <button type="button" onClick={() => void girarPagina()} disabled={!!ocupado}>
                  <Icone nome="girar" /> Girar
                </button>
                <button type="button" onClick={() => entrada.current?.click()} disabled={!!ocupado}>
                  <Icone nome="abrir" /> Outra planta
                </button>
              </span>
            </div>
            <p className="dica planta-ajuda">
              Rodinha: zoom · Arrastar: mover a planta · Duplo clique na parede: novo canto · Duplo clique no canto: apagar · Ctrl+Z: desfazer
            </p>
          </>
        )}

        {etapa === 'escolher' && aviso && (
          <p className="faixa aviso" role="status">
            {aviso}
          </p>
        )}

        {etapa === 'contorno' && fechado && (
          <div className="planta-dados">
            <div className="linha">
              <label className="campo">
                <span>Largura do salão</span>
                <div className="entrada">
                  <input
                    inputMode="decimal"
                    value={medicao?.estado === 'lendo' ? '' : largura}
                    placeholder={medicao?.estado === 'lendo' ? 'Lendo...' : 'Ex.: 18,40'}
                    disabled={medicao?.estado === 'lendo'}
                    aria-invalid={largura !== '' && !(metros > 0)}
                    onChange={(e) => setLargura(e.target.value)}
                  />
                  <i>m</i>
                </div>
              </label>
              <label className="campo">
                <span>Profundidade</span>
                <div className="entrada">
                  <input value={profundidade ? formatar(profundidade) : ''} readOnly tabIndex={-1} aria-describedby="como-mediu" />
                  <i>m</i>
                </div>
              </label>
              {fonte?.pontosPorPixel && (
                <label className="campo">
                  <span>Escala do PDF</span>
                  <div className="entrada">
                    <i className="antes">1:</i>
                    <input inputMode="numeric" value={escalaDigitada} placeholder="125" onChange={(e) => usarEscala(e.target.value)} />
                  </div>
                </label>
              )}
            </div>
            <p className="dica" id="como-mediu" role="status">
              {medicao?.estado === 'lendo' ? 'Lendo as medidas escritas na planta. Leva uns 20 segundos...' : medicao?.texto}
              {fonte?.pontosPorPixel && medicao?.estado !== 'lida' && ' Se souber a escala do PDF (ex.: 1:125, escrita perto do título), digite ao lado.'}
            </p>
            <label className="campo">
              <span>Nome do salão</span>
              <input
                value={nome}
                maxLength={100}
                placeholder="Ex.: Restaurante Allegro"
                onChange={(e) => setNome(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') usar();
                }}
              />
            </label>
          </div>
        )}

        {etapa !== 'escolher' && (
          <footer className="planta-rodape">
            <button type="button" onClick={() => janela.current?.close()}>
              Cancelar
            </button>
            <button type="button" className="principal" disabled={!pronto} onClick={usar}>
              <Icone nome="certo" /> Salvar e usar
            </button>
          </footer>
        )}
      </div>
    </dialog>
  );
}
