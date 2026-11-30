import { useEffect, useRef, useState, type PointerEvent as EventoDePonteiro } from 'react';
import { detectarSalao } from '../../compartilhado/detectarSalao.ts';
import { converterPlanta, endireitar, metrosPorPixel } from '../../compartilhado/plantaBaixa.ts';
import type { Canto, Fundo, Ponto } from '../../compartilhado/tipos.ts';
import { Icone } from '../icones.tsx';

/**
 * Importa uma planta baixa (imagem ou PDF) e tira dela o formato e o tamanho do salão.
 *
 * - Planta simples, com um salão só: o sistema acha o contorno sozinho.
 * - Prancha com o prédio inteiro: a pessoa arrasta um retângulo em volta do
 *   salão, e o sistema procura o contorno ali dentro (ou usa o retângulo).
 * - Os cantos dá pra arrastar. O tamanho vem da IA (lendo as cotas), da
 *   escala do PDF (1:125, por exemplo) ou da largura digitada.
 */

/** Lado maior da imagem guardada e mostrada. Mais que isso pesa sem ajudar. */
const LADO_DE_TRABALHO = 1600;
/** Lado maior da página do PDF ao virar imagem. Dá detalhe pra recortar um salão pequeno. */
const LADO_DA_FONTE = 5000;
const MAX_ARQUIVO = 60_000_000;
/** Metros de papel em 1 ponto de PDF (1/72 de polegada). */
const METROS_POR_PONTO = 0.0254 / 72;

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
}

/** A imagem em que a pessoa trabalha: a página toda reduzida ou o recorte do salão. */
interface Trabalho {
  dataUrl: string;
  largura: number;
  altura: number;
  pixels: ImageData;
  /** Pixels desta imagem por pixel da fonte. */
  fator: number;
}

type Etapa = 'escolher' | 'marcar' | 'contorno';
type Medicao =
  | { estado: 'lendo' }
  | { estado: 'lida'; texto: string }
  | { estado: 'manual'; texto: string };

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
    const escala = Math.min(3, LADO_DA_FONTE / Math.max(base.width, base.height));
    const vista = pagina.getViewport({ scale: escala });
    const { tela } = novaTela(vista.width, vista.height);
    await pagina.render({ canvas: tela, viewport: vista }).promise;
    return { tela, pontosPorPixel: 1 / escala };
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
  return { tela, pontosPorPixel: null };
}

/** Gira a página 90° no sentido horário. */
function girar(fonte: Fonte): Fonte {
  const { tela, ctx } = novaTela(fonte.tela.height, fonte.tela.width);
  ctx.translate(tela.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(fonte.tela, 0, 0);
  return { ...fonte, tela };
}

/** Recorta (ou não) a fonte e reduz pro tamanho de trabalho. */
function trabalhar(fonte: Fonte, recorte?: { x: number; y: number; largura: number; altura: number }): Trabalho {
  const r = recorte ?? { x: 0, y: 0, largura: fonte.tela.width, altura: fonte.tela.height };
  const fator = Math.min(1, LADO_DE_TRABALHO / Math.max(r.largura, r.altura));
  const { tela, ctx } = novaTela(r.largura * fator, r.altura * fator);
  ctx.drawImage(fonte.tela, r.x, r.y, r.largura, r.altura, 0, 0, tela.width, tela.height);
  return {
    dataUrl: tela.toDataURL('image/jpeg', 0.85),
    largura: tela.width,
    altura: tela.height,
    pixels: ctx.getImageData(0, 0, tela.width, tela.height),
    fator: tela.width / r.largura,
  };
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

/**
 * Acha o salão e só confia num resultado "limpo": que ocupe uma parte
 * razoável da imagem e não tenha cantos demais.
 */
function acharSalao(t: Trabalho, minimo: number) {
  const achado = detectarSalao({ largura: t.largura, altura: t.altura, dados: t.pixels.data });
  if (!achado || achado.ocupacao < minimo || achado.ocupacao > 0.85 || achado.pontos.length > MAX_CANTOS) return null;
  return achado.pontos;
}

export function ImportarPlanta({ aoUsar, aoFechar }: Props) {
  const janela = useRef<HTMLDialogElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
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
  const arrastando = useRef<{ tipo: 'caixa' } | { tipo: 'canto'; indice: number; larguraAntes: number } | null>(null);
  const [medicao, setMedicao] = useState<Medicao | null>(null);
  const [largura, setLargura] = useState('');
  const [escalaDoDesenho, setEscalaDoDesenho] = useState('');
  const [nome, setNome] = useState('');

  useEffect(() => {
    janela.current?.showModal();
    return () => pedidoDaMedida.current?.abort();
  }, []);

  const imagem = etapa === 'marcar' ? visao : trabalho;
  const caixa = fechado && pontos.length >= 3 ? caixaDe(pontos) : null;
  const larguraPx = caixa ? caixa.x1 - caixa.x0 : 0;
  const metros = lerNumero(largura);
  const escala = caixa && metros > 0 ? metrosPorPixel(larguraPx, metros) : 0;
  const profundidade = caixa && escala ? (caixa.y1 - caixa.y0) * escala : 0;
  const pronto = etapa === 'contorno' && trabalho && caixa && escala > 0 && nome.trim().length > 0 && medicao?.estado !== 'lendo';

  /** Metros por pixel de trabalho a partir da escala do PDF (1:N). */
  const metrosPelaEscala = (n: number) =>
    fonte?.pontosPorPixel && trabalho && n > 0 ? (METROS_POR_PONTO * n * fonte.pontosPorPixel) / trabalho.fator : 0;

  const medir = async (t: Trabalho, contorno: Ponto[]) => {
    pedidoDaMedida.current?.abort();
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

  /** Mostra o contorno pronto e já pede as medidas. */
  const mostrarContorno = (t: Trabalho, contorno: Ponto[], mensagem: string) => {
    setTrabalho(t);
    setPontos(contorno);
    setAMao(false);
    setFechado(true);
    setEtapa('contorno');
    setAviso(mensagem);
    setLargura('');
    setEscalaDoDesenho('');
    void medir(t, contorno);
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
      mostrarContorno(inteira, achado, 'Achei o salão. Se o contorno estiver errado, arraste os cantos ou marque a área.');
    } else {
      pedidoDaMedida.current?.abort();
      setEtapa('marcar');
      setCaixaMarcada(null);
      setAviso('Arraste um retângulo em volta do salão. O sistema procura as paredes ali dentro.');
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
      await comecar(f);
    } catch {
      setOcupado('');
      setAviso(pdf ? 'Não deu pra abrir este PDF. Tente exportar a página da planta como imagem.' : 'Não deu pra abrir esta imagem. Tente salvar como PNG ou JPG.');
    }
  };

  const noDesenho = (e: { clientX: number; clientY: number }): Ponto => {
    const r = desenho.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(imagem!.largura, ((e.clientX - r.left) / r.width) * imagem!.largura)),
      y: Math.max(0, Math.min(imagem!.altura, ((e.clientY - r.top) / r.height) * imagem!.altura)),
    };
  };
  /** Tamanho de um pixel da tela em pixels da imagem. */
  const pixelDaTela = () => (imagem ? imagem.largura / desenho.current!.getBoundingClientRect().width : 1);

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
    // A área marcada ocupa uns 85% do recorte (por causa da folga). O contorno precisa cobrir boa parte dela.
    const achado = acharSalao(t, 0.45);
    setOcupado('');
    if (achado) {
      mostrarContorno(t, achado, 'Achei as paredes dentro do retângulo. Arraste os cantos se precisar acertar.');
    } else {
      // Sem paredes fechadas (salão aberto pro corredor ou deck): usa o retângulo marcado.
      const f = t.fator;
      const r = { x0: (x0 - recorte.x) * f, y0: (y0 - recorte.y) * f, x1: (x0 - recorte.x + w) * f, y1: (y0 - recorte.y + h) * f };
      mostrarContorno(
        t,
        [
          { x: r.x0, y: r.y0 },
          { x: r.x1, y: r.y0 },
          { x: r.x1, y: r.y1 },
          { x: r.x0, y: r.y1 },
        ],
        'Não achei paredes fechadas, então usei o retângulo. Arraste os cantos até as paredes, ou contorne à mão.',
      );
    }
  };

  const apertar = (e: EventoDePonteiro<SVGSVGElement>) => {
    if (!imagem || e.button !== 0) return;
    const p = noDesenho(e);
    if (etapa === 'marcar') {
      arrastando.current = { tipo: 'caixa' };
      setCaixaMarcada({ de: p, ate: p });
      desenho.current?.setPointerCapture(e.pointerId);
      return;
    }
    if (aMao && !fechado) {
      const pertoDoPrimeiro = pontos.length >= 3 && Math.hypot(p.x - pontos[0]!.x, p.y - pontos[0]!.y) < 14 * pixelDaTela();
      if (pertoDoPrimeiro) fecharAMao();
      else {
        const anterior = pontos.at(-1);
        setPontos([...pontos, anterior && !e.shiftKey ? endireitar(anterior, p) : p]);
      }
    }
  };

  const mover = (e: EventoDePonteiro<SVGSVGElement>) => {
    const a = arrastando.current;
    if (!a || !imagem) return;
    const p = noDesenho(e);
    if (a.tipo === 'caixa') {
      setCaixaMarcada((c) => c && { ...c, ate: p });
      return;
    }
    // O canto gruda na linha dos vizinhos, pra parede ficar reta.
    const tolerancia = 10 * pixelDaTela();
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
  };

  const soltar = () => {
    const a = arrastando.current;
    arrastando.current = null;
    if (a?.tipo === 'caixa' && caixaMarcada) {
      const { de, ate } = caixaMarcada;
      if (Math.abs(ate.x - de.x) < 8 * pixelDaTela() || Math.abs(ate.y - de.y) < 8 * pixelDaTela()) {
        setCaixaMarcada(null);
        return;
      }
      void recortarMarcado(de, ate);
    } else if (a?.tipo === 'canto' && metros > 0 && a.larguraAntes > 0) {
      // A escala não muda ao mexer num canto: só a largura acompanha o novo contorno.
      setLargura(formatar(larguraPx * (metros / a.larguraAntes)));
    }
  };

  const fecharAMao = () => {
    if (pontos.length < 3 || !trabalho) return;
    const ultimo = endireitar(pontos[0]!, pontos.at(-1)!);
    const contorno = [...pontos.slice(0, -1), ultimo];
    setPontos(contorno);
    setFechado(true);
    setAviso('');
    void medir(trabalho, contorno);
  };

  const contornarAMao = () => {
    pedidoDaMedida.current?.abort();
    setPontos([]);
    setAMao(true);
    setFechado(false);
    setMedicao(null);
    setAviso('Clique nos cantos do salão, um por um, na ordem. Clique no primeiro de novo pra fechar.');
  };

  const marcarArea = () => {
    pedidoDaMedida.current?.abort();
    setEtapa('marcar');
    setCaixaMarcada(null);
    setMedicao(null);
    setAviso('Arraste um retângulo em volta do salão.');
  };

  const girarPagina = async () => {
    if (!fonte) return;
    pedidoDaMedida.current?.abort();
    setOcupado('Girando...');
    await esperar();
    await comecar(girar(fonte));
  };

  const usarEscala = (texto: string) => {
    setEscalaDoDesenho(texto);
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
    aoUsar({ nome: nome.trim(), cantos, planta: { imagem: trabalho.dataUrl, ...fundo, opacidade: 0.55, visivel: true } });
    janela.current?.close();
  };

  const espessura = imagem ? Math.max(imagem.largura, imagem.altura) / 300 : 2;
  const marcada = caixaMarcada && {
    x: Math.min(caixaMarcada.de.x, caixaMarcada.ate.x),
    y: Math.min(caixaMarcada.de.y, caixaMarcada.ate.y),
    w: Math.abs(caixaMarcada.ate.x - caixaMarcada.de.x),
    h: Math.abs(caixaMarcada.ate.y - caixaMarcada.de.y),
  };

  return (
    <dialog
      ref={janela}
      className="janela importar-planta"
      aria-labelledby="titulo-planta"
      onClose={aoFechar}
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
            <div className="planta-importada" aria-busy={!!ocupado}>
              {/* A camada do desenho acompanha a imagem inteira, não só a parte visível da rolagem. */}
              <div className="planta-quadro">
                <img src={imagem.dataUrl} alt="Planta baixa enviada" draggable={false} />
                <svg
                  ref={desenho}
                  viewBox={`0 0 ${imagem.largura} ${imagem.altura}`}
                  preserveAspectRatio="none"
                  data-modo={etapa === 'marcar' ? 'marcar' : aMao && !fechado ? 'a-mao' : 'ajustar'}
                  onPointerDown={apertar}
                  onPointerMove={mover}
                  onPointerUp={soltar}
                  onPointerCancel={soltar}
                  role="img"
                  aria-label={etapa === 'marcar' ? 'Arraste um retângulo em volta do salão' : 'Contorno do salão'}
                >
                  {etapa === 'marcar' && marcada && (
                    <rect x={marcada.x} y={marcada.y} width={marcada.w} height={marcada.h} className="caixa-marcada" strokeWidth={espessura} />
                  )}
                  {etapa === 'contorno' && pontos.length > 0 && (
                    <polygon
                      points={pontos.map((p) => `${p.x},${p.y}`).join(' ')}
                      className={fechado ? 'contorno-fechado' : 'contorno-aberto'}
                      strokeWidth={espessura}
                    />
                  )}
                  {etapa === 'contorno' &&
                    pontos.map((p, i) => (
                      <circle
                        key={i}
                        cx={p.x}
                        cy={p.y}
                        r={espessura * 3}
                        className={i === 0 && !fechado ? 'primeiro-canto' : 'canto-planta'}
                        onPointerDown={(e) => {
                          if (!fechado || e.button !== 0) return;
                          e.stopPropagation();
                          arrastando.current = { tipo: 'canto', indice: i, larguraAntes: larguraPx };
                          desenho.current?.setPointerCapture(e.pointerId);
                        }}
                      />
                    ))}
                </svg>
              </div>
              {ocupado && <div className="planta-ocupada">{ocupado}</div>}
            </div>

            <div className="planta-acoes">
              {etapa === 'contorno' && aMao && !fechado ? (
                <>
                  <button type="button" disabled={pontos.length === 0} onClick={() => setPontos(pontos.slice(0, -1))}>
                    <Icone nome="desfazer" /> Desfazer canto
                  </button>
                  <button type="button" className="principal" disabled={pontos.length < 3} onClick={fecharAMao}>
                    Fechar contorno
                  </button>
                </>
              ) : (
                etapa === 'contorno' && (
                  <>
                    <button type="button" onClick={marcarArea}>
                      <Icone nome="enquadrar" /> Marcar outra área
                    </button>
                    <button type="button" onClick={contornarAMao}>
                      <Icone nome="planta" /> Contornar à mão
                    </button>
                  </>
                )
              )}
              <button type="button" onClick={() => void girarPagina()} disabled={!!ocupado}>
                <Icone nome="girar" /> Girar
              </button>
              <button type="button" onClick={() => entrada.current?.click()} disabled={!!ocupado}>
                <Icone nome="abrir" /> Outra planta
              </button>
            </div>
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
                    <input inputMode="numeric" value={escalaDoDesenho} placeholder="125" onChange={(e) => usarEscala(e.target.value)} />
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
