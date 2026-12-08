import type Konva from 'konva';
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Circle, Group, Image as KonvaImage, Layer, Line, Rect, Stage, Text } from 'react-konva';
import { arredondar, mudarCantos, podeRedimensionar } from '../../compartilhado/edicao.ts';
import {
  alturaDoFixo,
  alturasDaAbertura,
  cadeirasDaMesa,
  contorno,
  corpo,
  corrimaoDoFixo,
  degrausDaEscada,
  desceDoFixo,
  escadaDoDesnivel,
  ehPorta,
  dentroDoPoligono,
  encaixarNaParede,
  girar,
  limites,
  localizarPorta,
  noTamanho,
  paredesDaSala,
  podeGirar,
} from '../../compartilhado/geometria.ts';
import { distanciasAteParedes, emMetros } from '../../compartilhado/montagem.ts';
import type { Canto, Evento, Fixo, Item, Movel, Ponto, Porta, Setor } from '../../compartilhado/tipos.ts';
import { CORES, CORES_DO_VISUAL } from '../cores.ts';

/** Espaço em volta do salão pros textos. No celular, eles são mais curtos. */
const MARGEM = 54;
const MARGEM_CELULAR = 30;
/** Distância em que um item gruda no alinhamento de outro, em metros. */
const IMA = 0.12;
const FONTE = '"Segoe UI", system-ui, sans-serif';

export type Selecao =
  | { tipo: 'itens'; ids: string[] }
  | { tipo: 'porta'; id: string }
  | { tipo: 'fixo'; id: string };
export const NADA: Selecao = { tipo: 'itens', ids: [] };

interface Props {
  evento: Evento;
  itens: Item[];
  palcoRef?: Ref<Konva.Stage>;
  comErro?: Set<string>;
  comAviso?: Set<string>;
  selecao?: Selecao;
  /** Sem edição: usada na folha da equipe e durante a geração. */
  somenteVer?: boolean;
  editandoSala?: boolean;
  children?: ReactNode;
  aoSelecionar?: (s: Selecao) => void;
  aoMover?: (ids: string[], dx: number, dy: number) => void;
  aoMudarEvento?: (evento: Evento) => void;
  aoDividirParede?: (indice: number) => void;
  aoTirarCanto?: (indice: number) => void;
  /** Mudou o tamanho de uma peça puxando as alças (em metros). `centro` é onde o centro foi parar. */
  aoRedimensionar?: (id: string, largura: number, profundidade: number, centro: Ponto) => void;
  /** Girou itens pela bolinha: `graus` a mais, em volta do centro comum (ou de cada um, se for um só). */
  aoGirar?: (ids: string[], graus: number, centro?: Ponto) => void;
}

export function Planta({
  evento,
  itens,
  palcoRef,
  comErro = new Set(),
  comAviso = new Set(),
  selecao = NADA,
  somenteVer = false,
  editandoSala = false,
  children,
  ...acoes
}: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const [tamanho, setTamanho] = useState({ largura: 0, altura: 0 });
  const [vista, setVista] = useState({ zoom: 1, x: 0, y: 0 });
  const [guias, setGuias] = useState<{ x?: number; y?: number }>({});
  const [portaSolta, setPortaSolta] = useState<Porta | null>(null);
  const portaSoltaRef = useRef<Porta | null>(null);
  const [cantosSoltos, setCantosSoltos] = useState<Canto[] | null>(null);
  // Setor sendo arrastado ou redimensionado: só vai pro evento quando solta.
  const [setorSolto, setSetorSolto] = useState<Setor | null>(null);
  // Item fixo sendo redimensionado pelas alças.
  const [fixoSolto, setFixoSolto] = useState<Fixo | null>(null);
  // Peça sendo redimensionada: só o desenho muda até soltar.
  const [tamanhoSolto, setTamanhoSolto] = useState<{ id: string; largura: number; profundidade: number; x: number; y: number } | null>(null);
  // Itens sendo girados pela bolinha: só o desenho gira até soltar.
  const [giroSolto, setGiroSolto] = useState<{ ids: string[]; centro: Ponto; graus: number } | null>(null);
  const [laco, setLaco] = useState<{ de: Ponto; ate: Ponto } | null>(null);
  // Os eventos do mouse podem chegar antes de a tela atualizar, então leem daqui.
  const lacoRef = useRef<{ de: Ponto; ate: Ponto } | null>(null);
  const mudarLaco = (novo: typeof laco) => {
    lacoRef.current = novo;
    setLaco(novo);
  };
  const puxando = useRef<Ponto | null>(null);
  const arrasto = useRef<{ inicio: Ponto; outros: { no: Konva.Node; x: number; y: number }[] } | null>(null);

  useEffect(() => {
    if (!caixa.current) return;
    const observador = new ResizeObserver(([entrada]) => {
      if (entrada) setTamanho({ largura: entrada.contentRect.width, altura: entrada.contentRect.height });
    });
    observador.observe(caixa.current);
    return () => observador.disconnect();
  }, []);

  const fundo = evento.sala.planta?.visivel ? evento.sala.planta : null;
  const imagemDoFundo = useImagem(fundo?.imagem);

  const cantos = cantosSoltos ?? evento.sala.pontos;
  const setores = evento.setores.map((st) => (setorSolto?.id === st.id ? setorSolto : st));
  const sala = useMemo(() => contorno(cantos), [cantos]);
  const paredes = useMemo(() => paredesDaSala(cantos), [cantos]);
  const b = limites(sala);

  // O enquadramento usa o salão salvo. Assim, a tela não se mexe enquanto alguém arrasta um canto.
  const enquadro = useMemo(() => limites(contorno(evento.sala.pontos)), [evento.sala.pontos]);
  const larguraSala = Math.max(1, enquadro.x1 - enquadro.x0);
  const alturaSala = Math.max(1, enquadro.y1 - enquadro.y0);
  const margem = tamanho.largura < 520 ? MARGEM_CELULAR : MARGEM;
  const ajuste = Math.max(
    3,
    Math.min((tamanho.largura - margem * 2) / larguraSala, (tamanho.altura - margem * 2) / alturaSala),
  );
  const escala = ajuste * vista.zoom;
  const origem = {
    x: tamanho.largura / 2 - ((enquadro.x0 + enquadro.x1) / 2) * escala + vista.x,
    y: tamanho.altura / 2 - ((enquadro.y0 + enquadro.y1) / 2) * escala + vista.y,
  };
  const px = (x: number) => origem.x + x * escala;
  const py = (y: number) => origem.y + y * escala;
  const naSala = (p: Ponto): Ponto => ({ x: (p.x - origem.x) / escala, y: (p.y - origem.y) / escala });
  const achatar = (pontos: Ponto[]) => pontos.flatMap((p) => [px(p.x), py(p.y)]);

  const aproximar = (fator: number, alvo: Ponto = { x: tamanho.largura / 2, y: tamanho.altura / 2 }) => {
    setVista((v) => {
      const zoom = Math.max(0.6, Math.min(6, v.zoom * fator));
      const real = zoom / v.zoom;
      const cx = tamanho.largura / 2;
      const cy = tamanho.altura / 2;
      // Mantém parado o ponto que está embaixo do mouse.
      return { zoom, x: (alvo.x - cx) * (1 - real) + v.x * real, y: (alvo.y - cy) * (1 - real) + v.y * real };
    });
  };

  const moveis = useMemo(() => new Map(evento.moveis.map((m) => [m.id, m])), [evento.moveis]);
  const idsSelecionados = selecao.tipo === 'itens' ? selecao.ids : [];
  const portas = evento.portas.map((p) => (portaSolta?.id === p.id ? portaSolta : p));
  const podeMexer = !somenteVer && !editandoSala;

  // Estruturas embaixo, pra nunca esconder mesas. A pista fica embaixo de tudo.
  const camada = (i: Item) => {
    const movel = moveis.get(i.movelId);
    return movel?.categoria !== 'estrutura' ? 2 : movel.circulavel ? 0 : 1;
  };
  const ordenados = [...itens].sort((p, q) => camada(p) - camada(q));

  const cursor = (no: Konva.Node, nome: string) => {
    const palco = no.getStage();
    if (palco && !somenteVer) palco.container().style.cursor = nome;
  };

  const clicarItem = (item: Item, shift: boolean) => {
    if (!podeMexer) return;
    if (!shift) acoes.aoSelecionar?.({ tipo: 'itens', ids: [item.id] });
    else if (idsSelecionados.includes(item.id)) acoes.aoSelecionar?.({ tipo: 'itens', ids: idsSelecionados.filter((x) => x !== item.id) });
    else acoes.aoSelecionar?.({ tipo: 'itens', ids: [...idsSelecionados, item.id] });
  };

  const clicarDuasVezes = (item: Item) => {
    if (!podeMexer || !item.grupo) return;
    acoes.aoSelecionar?.({ tipo: 'itens', ids: itens.filter((i) => i.grupo === item.grupo).map((i) => i.id) });
  };

  /** Arredonda pra 5 cm e gruda no alinhamento dos vizinhos. */
  const encaixar = (p: Ponto, movendo: string[]): { ponto: Ponto; guias: { x?: number; y?: number } } => {
    const outros = itens.filter((i) => !movendo.includes(i.id));
    const grudar = (eixo: 'x' | 'y') => {
      let melhor: number | undefined;
      for (const o of outros) {
        const d = Math.abs(o[eixo] - p[eixo]);
        if (d < IMA && (melhor === undefined || d < Math.abs(melhor - p[eixo]))) melhor = o[eixo];
      }
      return melhor;
    };
    const gx = grudar('x');
    const gy = grudar('y');
    return { ponto: { x: gx ?? arredondar(p.x), y: gy ?? arredondar(p.y) }, guias: { x: gx, y: gy } };
  };

  /** O item como aparece agora: com o tamanho ou o giro que ainda está sendo puxado. */
  const exibir = (item: Item, movel: Movel): Item => {
    let i = item;
    if (tamanhoSolto?.id === item.id) {
      const { id: _, ...tamanho } = tamanhoSolto;
      i = { ...i, ...tamanho };
    }
    if (giroSolto && giroSolto.ids.includes(item.id) && !item.travado) {
      const p = girar({ x: i.x - giroSolto.centro.x, y: i.y - giroSolto.centro.y }, giroSolto.graus);
      i = {
        ...i,
        x: giroSolto.centro.x + p.x,
        y: giroSolto.centro.y + p.y,
        rotacao: podeGirar(i, movel) ? i.rotacao + giroSolto.graus : i.rotacao,
      };
    }
    return i;
  };

  /** Onde o centro vai parar quando um lado anda e o outro fica parado. */
  const centroDepois = (item: Item, m: MudancaDeTamanho): Ponto => {
    const d = girar(m.deslocamento, item.rotacao);
    return { x: item.x + d.x, y: item.y + d.y };
  };

  const fixoMudado = (f: Fixo, m: MudancaDeTamanho): Fixo => {
    const d = girar(m.deslocamento, f.rotacao);
    return { ...f, largura: m.largura, profundidade: m.profundidade, x: arredondar(f.x + d.x, 0.01), y: arredondar(f.y + d.y, 0.01) };
  };

  // Vários itens escolhidos: moldura com a bolinha de girar todos juntos.
  const doGrupo = idsSelecionados.length > 1 && podeMexer && acoes.aoGirar ? itens.filter((i) => idsSelecionados.includes(i.id) && !i.travado) : [];
  const centroDoGrupo = doGrupo.length > 1 ? (() => {
    const b = limites(doGrupo);
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  })() : null;
  const caixaDoGrupo = (() => {
    if (!centroDoGrupo) return null;
    const pontos = doGrupo.flatMap((i) => {
      const m = moveis.get(i.movelId);
      if (!m) return [];
      // A moldura fica parada enquanto gira: só os itens mostram o giro.
      const forma = corpo(i, m);
      return forma.pontos.flatMap((p) => [
        { x: p.x - forma.raio, y: p.y - forma.raio },
        { x: p.x + forma.raio, y: p.y + forma.raio },
      ]);
    });
    if (pontos.length === 0) return null;
    const b = limites(pontos);
    const folga = 8;
    return { x0: px(b.x0) - folga, y0: py(b.y0) - folga, x1: px(b.x1) + folga, y1: py(b.y1) + folga };
  })();

  const idsDoArrasto = (item: Item) => (idsSelecionados.includes(item.id) ? idsSelecionados : [item.id]);

  const comecarArrasto = (item: Item, no: Konva.Node) => {
    if (!idsSelecionados.includes(item.id)) acoes.aoSelecionar?.({ tipo: 'itens', ids: [item.id] });
    const outros = itens
      .filter((i) => i.id !== item.id && !i.travado && idsSelecionados.includes(item.id) && idsSelecionados.includes(i.id))
      .flatMap((i) => {
        const outro = no.getLayer()?.findOne(`#${i.id}`);
        return outro ? [{ no: outro, x: outro.x(), y: outro.y() }] : [];
      });
    arrasto.current = { inicio: { x: px(item.x), y: py(item.y) }, outros };
  };

  const arrastarItem = (item: Item, no: Konva.Node) => {
    const { ponto, guias: novas } = encaixar(naSala(no.position()), idsDoArrasto(item));
    no.position({ x: px(ponto.x), y: py(ponto.y) });
    setGuias(novas);
    const { inicio, outros } = arrasto.current ?? { inicio: no.position(), outros: [] };
    for (const o of outros) o.no.position({ x: o.x + no.x() - inicio.x, y: o.y + no.y() - inicio.y });
  };

  const soltarItem = (item: Item, no: Konva.Node) => {
    const { ponto } = encaixar(naSala(no.position()), idsDoArrasto(item));
    setGuias({});
    arrasto.current = null;
    if (ponto.x !== item.x || ponto.y !== item.y) acoes.aoMover?.(idsDoArrasto(item), ponto.x - item.x, ponto.y - item.y);
  };

  const portaNoMouse = (porta: Porta, no: Konva.Node): Porta => {
    const mouse = no.getStage()?.getPointerPosition();
    const lugar = mouse && encaixarNaParede(naSala(mouse), evento.sala.pontos, porta.largura, portaSoltaRef.current?.parede ?? porta.parede);
    if (!lugar) return porta;
    const { comprimento } = paredes[lugar.parede]!;
    const posicao = Math.max(porta.largura / 2, Math.min(comprimento - porta.largura / 2, arredondar(lugar.posicao)));
    return { ...porta, parede: lugar.parede, posicao };
  };

  /** Arredonda pra 10 cm e gruda no x ou y dos outros cantos, pra paredes saírem retas. */
  const encaixarCanto = (p: Ponto, indice: number): Ponto => {
    const eixo = (nome: 'x' | 'y') => {
      const igual = evento.sala.pontos.find((c, k) => k !== indice && Math.abs(c[nome] - p[nome]) < 0.25);
      return igual ? igual[nome] : arredondar(p[nome], 0.1);
    };
    return { x: eixo('x'), y: eixo('y') };
  };

  const curvaNoMouse = (indice: number, no: Konva.Node): Canto[] => {
    const pontos = evento.sala.pontos;
    const a = pontos[indice]!;
    const c = pontos[(indice + 1) % pontos.length]!;
    const corda = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    let fora = { x: (c.y - a.y) / corda, y: -(c.x - a.x) / corda };
    const reta = pontos.map((p) => ({ ...p, curva: 0 }));
    const meio = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
    if (dentroDoPoligono({ x: meio.x + fora.x * 0.01, y: meio.y + fora.y * 0.01 }, reta)) fora = { x: -fora.x, y: -fora.y };
    const p = naSala(no.position());
    const flecha = (p.x - meio.x) * fora.x + (p.y - meio.y) * fora.y;
    const limitada = Math.max(-corda / 2, Math.min(corda / 2, arredondar(flecha, 0.1)));
    return pontos.map((q, k) => (k === indice ? { ...q, curva: Math.abs(limitada) < 0.25 ? 0 : limitada } : q));
  };

  const mouseDesce = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const palco = e.target.getStage();
    const mouse = palco?.getPointerPosition();
    if (!palco || !mouse) return;
    const noVazio = e.target === palco;
    if (e.evt.button === 1 || e.evt.button === 2 || (noVazio && (somenteVer || editandoSala || e.evt.altKey))) {
      puxando.current = { x: mouse.x - vista.x, y: mouse.y - vista.y };
      cursor(palco, 'grabbing');
    } else if (noVazio) {
      if (!e.evt.shiftKey) acoes.aoSelecionar?.(NADA);
      mudarLaco({ de: mouse, ate: mouse });
    }
  };

  const mouseMexe = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const mouse = e.target.getStage()?.getPointerPosition();
    if (!mouse) return;
    if (puxando.current) {
      const { x, y } = puxando.current;
      setVista((v) => ({ ...v, x: mouse.x - x, y: mouse.y - y }));
    } else if (lacoRef.current) {
      mudarLaco({ ...lacoRef.current, ate: mouse });
    }
  };

  const mouseSobe = (e: MouseEvent) => {
    if (puxando.current) {
      puxando.current = null;
      const tela = caixa.current?.querySelector<HTMLElement>('.konvajs-content');
      if (tela) tela.style.cursor = 'default';
    }
    const atual = lacoRef.current;
    if (!atual) return;
    const area = limites([naSala(atual.de), naSala(atual.ate)]);
    if (Math.hypot(atual.ate.x - atual.de.x, atual.ate.y - atual.de.y) > 5) {
      const dentro = itens.filter((i) => i.x >= area.x0 && i.x <= area.x1 && i.y >= area.y0 && i.y <= area.y1).map((i) => i.id);
      const antes = e.shiftKey ? idsSelecionados : [];
      acoes.aoSelecionar?.({ tipo: 'itens', ids: [...new Set([...antes, ...dentro])] });
    }
    mudarLaco(null);
  };

  // Escuta na página toda, porque o mouse pode ser solto em cima de um botão ou fora da planta.
  useEffect(() => {
    window.addEventListener('mouseup', mouseSobe);
    return () => window.removeEventListener('mouseup', mouseSobe);
  });

  const unico = idsSelecionados.length === 1 ? itens.find((i) => i.id === idsSelecionados[0]) : undefined;
  const medidas = unico && !somenteVer && !guias.x && !guias.y ? distanciasAteParedes(unico, evento.sala.pontos) : [];

  const grade: number[][] = [];
  for (let x = Math.ceil(b.x0); x <= b.x1; x++) grade.push([px(x), py(b.y0), px(x), py(b.y1)]);
  for (let y = Math.ceil(b.y0); y <= b.y1; y++) grade.push([px(b.x0), py(y), px(b.x1), py(y)]);

  return (
    <div className="planta" ref={caixa} onContextMenu={(e) => e.preventDefault()}>
      {tamanho.largura > 0 && (
        <Stage
          ref={palcoRef}
          width={tamanho.largura}
          height={tamanho.altura}
          onWheel={(e) => {
            // Na folha da equipe, a rodinha continua rolando a página.
            if (somenteVer) return;
            e.evt.preventDefault();
            aproximar(e.evt.deltaY < 0 ? 1.12 : 1 / 1.12, e.target.getStage()?.getPointerPosition() ?? undefined);
          }}
          onMouseDown={mouseDesce}
          onMouseMove={mouseMexe}
        >
          <Layer listening={false}>
            <Line points={achatar(sala)} closed fill={CORES.piso} shadowColor="#17262b" shadowBlur={18} shadowOpacity={0.1} shadowOffsetY={5} />
            <Group
              clipFunc={(ctx) => {
                ctx.beginPath();
                sala.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
                ctx.closePath();
              }}
            >
              {grade.map((pontos, i) => (
                <Line key={i} points={pontos} stroke={CORES.grade} strokeWidth={1} />
              ))}
            </Group>
            {/* A planta baixa aparece só dentro do salão: o resto do PDF em volta não interessa. */}
            {fundo && imagemDoFundo && (
              <Group
                clipFunc={(ctx) => {
                  ctx.beginPath();
                  sala.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
                  ctx.closePath();
                }}
              >
                <KonvaImage
                  image={imagemDoFundo}
                  x={px(fundo.x)}
                  y={py(fundo.y)}
                  width={fundo.largura * escala}
                  height={fundo.altura * escala}
                  opacity={fundo.opacidade}
                />
              </Group>
            )}
            {setores.map((st) => (
              <Rect
                key={st.id}
                x={px(st.x - st.largura / 2)}
                y={py(st.y - st.profundidade / 2)}
                width={st.largura * escala}
                height={st.profundidade * escala}
                fill={`${st.cor}26`}
                stroke={st.cor}
                strokeWidth={2}
                dash={[10, 6]}
                cornerRadius={4}
              />
            ))}
            {portas.map((porta) => {
              const local = localizarPorta(porta, cantos);
              return local && <Line key={porta.id} points={achatar(local.areaLivre.pontos)} closed fill={CORES.portaLivre} />;
            })}
            {/* Ao ar livre não tem parede: só o limite da área, tracejado. */}
            <Line
              points={achatar(sala)}
              closed
              stroke={evento.sala.aberto ? '#4f7a32' : CORES.parede}
              strokeWidth={evento.sala.aberto ? 2.5 : 6}
              dash={evento.sala.aberto ? [14, 8] : undefined}
              lineJoin="round"
            />
            {paredes.map((parede, i) => (
              <MedidaDaParede key={i} numero={i + 1} pontos={parede.pontos} comprimento={parede.comprimento} escala={escala} sala={sala} px={px} py={py} />
            ))}
          </Layer>

          <Layer>
            {evento.fixos.map((original) => {
              const f = fixoSolto?.id === original.id ? fixoSolto : original;
              const largura = f.largura * escala;
              const profundidade = (f.redondo ? f.largura : f.profundidade) * escala;
              const marcado = selecao.tipo === 'fixo' && selecao.id === f.id;
              const estilo = { fill: desceDoFixo(f) ? COR_DO_REBAIXO : COR_DO_FIXO[f.tipo], stroke: marcado ? CORES.selecao : CORES.parede, strokeWidth: marcado ? 3 : 1 };
              const salvarFixo = (novo: Fixo) => {
                setFixoSolto(null);
                acoes.aoMudarEvento?.({ ...evento, fixos: evento.fixos.map((x) => (x.id === novo.id ? novo : x)) });
              };
              return (
                <Group
                  key={f.id}
                  x={px(f.x)}
                  y={py(f.y)}
                  draggable={podeMexer}
                  onClick={() => podeMexer && acoes.aoSelecionar?.({ tipo: 'fixo', id: f.id })}
                  onTap={() => podeMexer && acoes.aoSelecionar?.({ tipo: 'fixo', id: f.id })}
                  onMouseEnter={(e) => podeMexer && cursor(e.target, 'move')}
                  onMouseLeave={(e) => cursor(e.target, 'default')}
                  onDragStart={() => acoes.aoSelecionar?.({ tipo: 'fixo', id: f.id })}
                  onDragEnd={(e) => {
                    const p = naSala(e.target.position());
                    const novo = { x: arredondar(p.x), y: arredondar(p.y) };
                    e.target.position({ x: px(novo.x), y: py(novo.y) });
                    acoes.aoMudarEvento?.({ ...evento, fixos: evento.fixos.map((x) => (x.id === f.id ? { ...x, ...novo } : x)) });
                  }}
                >
                  <Group rotation={f.redondo ? 0 : f.rotacao}>
                    {f.redondo ? (
                      <Circle radius={largura / 2} {...estilo} hitStrokeWidth={14} />
                    ) : (
                      <Rect x={-largura / 2} y={-profundidade / 2} width={largura} height={profundidade} {...estilo} hitStrokeWidth={14} />
                    )}
                    {!f.redondo && <DesenhoDoFixo fixo={f} largura={largura} profundidade={profundidade} />}
                    {marcado && podeMexer && !f.redondo && (
                      <AlcasDeTamanho
                        largura={largura}
                        profundidade={profundidade}
                        escala={escala}
                        rotacao={f.rotacao}
                        gira
                        aoMexer={(m) => setFixoSolto(fixoMudado(f, m))}
                        aoSoltar={(m) => salvarFixo(fixoMudado(f, m))}
                        aoGirar={(graus) => setFixoSolto({ ...f, rotacao: graus })}
                        aoSoltarGiro={(graus) => salvarFixo({ ...f, rotacao: graus })}
                      />
                    )}
                  </Group>
                  <Text x={-60} y={profundidade / 2 + 4} width={120} align="center" text={f.nome} fontSize={10.5} fontFamily={FONTE} fill={CORES.suave} listening={false} />
                </Group>
              );
            })}

            {ordenados.map((salvo) => {
              const original = moveis.get(salvo.movelId);
              if (!original) return null;
              const item = exibir(salvo, original);
              const movel = noTamanho(item, original);
              const sozinho = podeMexer && !item.travado && idsSelecionados.length === 1 && idsSelecionados[0] === item.id;
              // Só uma peça escolhida ganha as alças. Mesa redonda e cadeira não mudam de tamanho.
              const redimensionavel = sozinho && !!acoes.aoRedimensionar && podeRedimensionar(movel);
              const giravel = sozinho && !!acoes.aoGirar && podeGirar(item, movel);
              return (
                <Group
                  key={item.id}
                  id={item.id}
                  x={px(item.x)}
                  y={py(item.y)}
                  rotation={item.rotacao}
                  draggable={podeMexer && !item.travado}
                  onClick={(e) => clicarItem(item, e.evt.shiftKey)}
                  onTap={() => clicarItem(item, false)}
                  onDblClick={() => clicarDuasVezes(item)}
                  onMouseEnter={(e) => podeMexer && cursor(e.target, item.travado ? 'pointer' : 'move')}
                  onMouseLeave={(e) => cursor(e.target, 'default')}
                  onDragStart={(e) => comecarArrasto(salvo, e.target)}
                  onDragMove={(e) => arrastarItem(salvo, e.target)}
                  onDragEnd={(e) => soltarItem(salvo, e.target)}
                >
                  <DesenhoDoItem
                    item={item}
                    movel={movel}
                    escala={escala}
                    situacao={idsSelecionados.includes(item.id) ? 'selecionado' : comErro.has(item.id) ? 'erro' : comAviso.has(item.id) ? 'aviso' : 'normal'}
                    erro={comErro.has(item.id)}
                  />
                  {(redimensionavel || giravel) && (
                    <AlcasDeTamanho
                      largura={movel.largura * escala}
                      profundidade={movel.profundidade * escala}
                      escala={escala}
                      rotacao={item.rotacao}
                      redimensiona={redimensionavel}
                      gira={giravel}
                      aoMexer={(m) => setTamanhoSolto({ id: item.id, ...m, ...centroDepois(item, m) })}
                      aoSoltar={(m) => {
                        setTamanhoSolto(null);
                        acoes.aoRedimensionar?.(item.id, m.largura, m.profundidade, centroDepois(item, m));
                      }}
                      aoGirar={(graus) => setGiroSolto({ ids: [item.id], centro: item, graus: graus - salvo.rotacao })}
                      aoSoltarGiro={(graus) => {
                        setGiroSolto(null);
                        if (graus !== salvo.rotacao) acoes.aoGirar?.([item.id], graus - salvo.rotacao);
                      }}
                    />
                  )}
                </Group>
              );
            })}

            {caixaDoGrupo && (
              <GiroDoGrupo
                caixa={caixaDoGrupo}
                centro={{ x: px(centroDoGrupo!.x), y: py(centroDoGrupo!.y) }}
                aoGirar={(graus) => setGiroSolto({ ids: idsSelecionados, centro: centroDoGrupo!, graus })}
                aoSoltar={(graus) => {
                  setGiroSolto(null);
                  if (graus !== 0) acoes.aoGirar?.(idsSelecionados, graus, centroDoGrupo!);
                }}
              />
            )}

            {portas.map((porta) => {
              const local = localizarPorta(porta, cantos);
              if (!local) return null;
              const marcada = selecao.tipo === 'porta' && selecao.id === porta.id;
              const { inicio, fim, centro, paraDentro } = local;
              const angulo = anguloDeLeitura(inicio, fim);
              const entrada = ehPorta(porta);
              // Janela e vidro: traço azul com um fio branco no meio, como na planta de arquiteto.
              const cor = entrada ? CORES.porta : COR_DO_VIDRO;
              const pontosDaPorta = [
                (inicio.x - centro.x) * escala,
                (inicio.y - centro.y) * escala,
                (fim.x - centro.x) * escala,
                (fim.y - centro.y) * escala,
              ];
              return (
                <Group key={porta.id}>
                  <Text
                    x={px(centro.x) + paraDentro.x * 17}
                    y={py(centro.y) + paraDentro.y * 17}
                    rotation={angulo}
                    width={170}
                    offsetX={85}
                    offsetY={6}
                    align="center"
                    text={entrada ? porta.nome : `${porta.nome} · ${porta.tipo === 'janela' ? `peitoril ${metrosCurtos(alturasDaAbertura(porta).peitoril)}` : 'vidro'}`}
                    fontSize={entrada ? 11.5 : 10.5}
                    fontFamily={FONTE}
                    fontStyle={entrada ? 'bold' : 'normal'}
                    fill={cor}
                    listening={false}
                  />
                  {/* A porta é arrastada pelo centro e só anda pela linha das paredes. */}
                  <Line
                    x={px(centro.x)}
                    y={py(centro.y)}
                    points={pontosDaPorta}
                    stroke={marcada ? CORES.selecao : cor}
                    strokeWidth={marcada ? 11 : entrada ? 9 : 8}
                    hitStrokeWidth={26}
                    draggable={podeMexer}
                    onClick={() => podeMexer && acoes.aoSelecionar?.({ tipo: 'porta', id: porta.id })}
                    onTap={() => podeMexer && acoes.aoSelecionar?.({ tipo: 'porta', id: porta.id })}
                    onMouseEnter={(e) => podeMexer && cursor(e.target, 'grab')}
                    onMouseLeave={(e) => cursor(e.target, 'default')}
                    onDragStart={() => acoes.aoSelecionar?.({ tipo: 'porta', id: porta.id })}
                    onDragMove={(e) => {
                      const nova = portaNoMouse(porta, e.target);
                      const lugar = localizarPorta(nova, evento.sala.pontos);
                      if (lugar) e.target.position({ x: px(lugar.centro.x), y: py(lugar.centro.y) });
                      portaSoltaRef.current = nova;
                      setPortaSolta(nova);
                    }}
                    onDragEnd={(e) => {
                      const nova = portaNoMouse(porta, e.target);
                      portaSoltaRef.current = null;
                      setPortaSolta(null);
                      acoes.aoMudarEvento?.({ ...evento, portas: evento.portas.map((p) => (p.id === nova.id ? nova : p)) });
                    }}
                  />
                  {!entrada && (
                    <Line x={px(centro.x)} y={py(centro.y)} points={pontosDaPorta} stroke="#ffffff" strokeWidth={porta.tipo === 'vidro' ? 1.5 : 2.5} listening={false} />
                  )}
                </Group>
              );
            })}

            {medidas.map((d) => (
              <Group key={`${d.parede}-${d.ponto.x}-${d.ponto.y}`} listening={false}>
                <Line points={achatar([unico!, d.ponto])} stroke={CORES.selecao} strokeWidth={1.2} dash={[5, 4]} />
                <Etiqueta x={px((unico!.x + d.ponto.x) / 2)} y={py((unico!.y + d.ponto.y) / 2)} texto={emMetros(d.metros)} />
              </Group>
            ))}
            {guias.x !== undefined && <Line points={[px(guias.x), 0, px(guias.x), tamanho.altura]} stroke={CORES.guia} strokeWidth={1} dash={[6, 4]} listening={false} />}
            {guias.y !== undefined && <Line points={[0, py(guias.y), tamanho.largura, py(guias.y)]} stroke={CORES.guia} strokeWidth={1} dash={[6, 4]} listening={false} />}
            {laco && (
              <Rect
                x={Math.min(laco.de.x, laco.ate.x)}
                y={Math.min(laco.de.y, laco.ate.y)}
                width={Math.abs(laco.ate.x - laco.de.x)}
                height={Math.abs(laco.ate.y - laco.de.y)}
                fill="rgba(37, 99, 235, 0.08)"
                stroke={CORES.selecao}
                strokeWidth={1}
                listening={false}
              />
            )}

            {editandoSala && !somenteVer && (
              <>
                {paredes.map((parede, i) => (
                  <PontoDaCurva
                    key={`curva-${i}`}
                    pontos={parede.pontos}
                    px={px}
                    py={py}
                    aoEntrar={(no) => cursor(no, 'ns-resize')}
                    aoSair={(no) => cursor(no, 'default')}
                    aoPuxar={(no) => setCantosSoltos(curvaNoMouse(i, no))}
                    aoSoltar={(no) => {
                      const novos = curvaNoMouse(i, no);
                      setCantosSoltos(null);
                      acoes.aoMudarEvento?.(mudarCantos(evento, novos));
                    }}
                    aoDividir={() => acoes.aoDividirParede?.(i)}
                  />
                ))}
                {evento.sala.pontos.map((p, i) => (
                  <Circle
                    key={`canto-${i}`}
                    x={px(p.x)}
                    y={py(p.y)}
                    radius={9}
                    fill="#ffffff"
                    stroke={CORES.selecao}
                    strokeWidth={3}
                    hitStrokeWidth={16}
                    draggable
                    onMouseEnter={(e) => cursor(e.target, 'move')}
                    onMouseLeave={(e) => cursor(e.target, 'default')}
                    onDblClick={() => acoes.aoTirarCanto?.(i)}
                    onDragMove={(e) => {
                      const novo = encaixarCanto(naSala(e.target.position()), i);
                      e.target.position({ x: px(novo.x), y: py(novo.y) });
                      setCantosSoltos(evento.sala.pontos.map((q, k) => (k === i ? { ...q, ...novo } : q)));
                    }}
                    onDragEnd={(e) => {
                      const novo = encaixarCanto(naSala(e.target.position()), i);
                      setCantosSoltos(null);
                      acoes.aoMudarEvento?.(mudarCantos(evento, evento.sala.pontos.map((q, k) => (k === i ? { ...q, ...novo } : q))));
                    }}
                  />
                ))}
              </>
            )}
          </Layer>
          {/* Nomes dos setores por cima dos móveis, pra nunca ficarem escondidos. */}
          <Layer>
            {posicionarEtiquetas(setores, escala, px, py).map(({ setor, x, y, largura }) => (
              <EtiquetaDoSetor
                key={setor.id}
                setor={setor}
                x={x}
                y={y}
                largura={largura}
                escala={escala}
                px={px}
                py={py}
                podeMexer={podeMexer}
                naSala={naSala}
                aoMexer={setSetorSolto}
                aoSoltar={(novo) => {
                  setSetorSolto(null);
                  acoes.aoMudarEvento?.({ ...evento, setores: evento.setores.map((x) => (x.id === novo.id ? novo : x)) });
                }}
              />
            ))}
          </Layer>
        </Stage>
      )}
      {children}
      {!somenteVer && (
        <div className="zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Afastar" onClick={() => aproximar(1 / 1.25)}>
            −
          </button>
          <button type="button" className="zoom-valor" title="Mostrar o salão inteiro" onClick={() => setVista({ zoom: 1, x: 0, y: 0 })}>
            {Math.round(vista.zoom * 100)}%
          </button>
          <button type="button" aria-label="Aproximar" onClick={() => aproximar(1.25)}>
            +
          </button>
        </div>
      )}
    </div>
  );
}

/** Ângulo de leitura, sem deixar o texto de cabeça pra baixo. */
function anguloDeLeitura(p: Ponto, q: Ponto): number {
  const graus = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  if (graus > 90) return graus - 180;
  return graus <= -90 ? graus + 180 : graus;
}

function Etiqueta({ x, y, texto }: { x: number; y: number; texto: string }) {
  const largura = texto.length * 6.4 + 10;
  return (
    <Group x={x} y={y}>
      <Rect x={-largura / 2} y={-9} width={largura} height={18} cornerRadius={4} fill="#ffffff" stroke={CORES.selecao} strokeWidth={1} />
      <Text x={-largura / 2} y={-5.5} width={largura} align="center" text={texto} fontSize={11} fontFamily={FONTE} fontStyle="bold" fill={CORES.selecao} />
    </Group>
  );
}

interface TrechoProps {
  pontos: Ponto[];
  px: (x: number) => number;
  py: (y: number) => number;
}

interface MedidaProps extends TrechoProps {
  numero: number;
  comprimento: number;
  escala: number;
  sala: Ponto[];
}

function MedidaDaParede({ numero, pontos, comprimento, escala, sala, px, py }: MedidaProps) {
  const k = Math.max(1, Math.round((pontos.length - 1) / 2));
  const p = pontos[k - 1]!;
  const q = pontos[k]!;
  const tamanho = Math.hypot(q.x - p.x, q.y - p.y);
  if (tamanho === 0) return null;
  const meio = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  // O texto vai pro lado de fora do salão.
  const espaco = comprimento * escala;
  const texto = espaco > 105 ? `Parede ${numero} · ${emMetros(comprimento)}` : espaco > 60 ? `${numero} · ${emMetros(comprimento)}` : String(numero);
  let fora = { x: -(q.y - p.y) / tamanho, y: (q.x - p.x) / tamanho };
  if (dentroDoPoligono({ x: meio.x + fora.x * 0.02, y: meio.y + fora.y * 0.02 }, sala)) fora = { x: -fora.x, y: -fora.y };
  return (
    <Text
      x={px(meio.x) + fora.x * 18}
      y={py(meio.y) + fora.y * 18}
      rotation={anguloDeLeitura(p, q)}
      width={140}
      offsetX={70}
      offsetY={6}
      align="center"
      text={texto}
      fontSize={11}
      fontFamily={FONTE}
      fill={CORES.suave}
    />
  );
}

interface CurvaProps extends TrechoProps {
  aoEntrar: (no: Konva.Node) => void;
  aoSair: (no: Konva.Node) => void;
  aoPuxar: (no: Konva.Node) => void;
  aoSoltar: (no: Konva.Node) => void;
  aoDividir: () => void;
}

/** O losango no meio da parede: puxe pra curvar, clique duas vezes pra criar um canto. */
function PontoDaCurva({ pontos, px, py, ...acoes }: CurvaProps) {
  const meio = (pontos.length - 1) / 2;
  const p = pontos[Math.floor(meio)]!;
  const q = pontos[Math.ceil(meio)]!;
  return (
    <Rect
      x={px((p.x + q.x) / 2)}
      y={py((p.y + q.y) / 2)}
      width={13}
      height={13}
      offsetX={6.5}
      offsetY={6.5}
      rotation={45}
      fill={CORES.porta}
      stroke="#ffffff"
      strokeWidth={2}
      hitStrokeWidth={14}
      draggable
      onMouseEnter={(e) => acoes.aoEntrar(e.target)}
      onMouseLeave={(e) => acoes.aoSair(e.target)}
      onDblClick={acoes.aoDividir}
      onDragMove={(e) => acoes.aoPuxar(e.target)}
      onDragEnd={(e) => acoes.aoSoltar(e.target)}
    />
  );
}

interface DesenhoProps {
  item: Item;
  movel: Movel;
  escala: number;
  situacao: 'normal' | 'aviso' | 'erro' | 'selecionado';
  erro: boolean;
}

function DesenhoDoItem({ item, movel, escala, situacao, erro }: DesenhoProps) {
  const largura = movel.largura * escala;
  const profundidade = movel.profundidade * escala;
  const borda = { normal: CORES.mesaBorda, aviso: CORES.aviso, erro: CORES.erro, selecionado: CORES.selecao }[situacao];
  const grossura = situacao === 'normal' ? 1.2 : 2.5;
  const lado = 0.45 * escala;

  if (movel.categoria === 'cadeira') {
    return (
      <>
        <Rect x={-lado / 2} y={-lado / 2} width={lado} height={lado} cornerRadius={lado / 5} fill={erro ? CORES.erroFundo : item.travado ? CORES.travado : CORES.mesa} stroke={borda} strokeWidth={grossura} />
        {/* Encosto: fica do lado oposto ao que a pessoa olha. */}
        <Line points={[-lado / 2, lado / 2, lado / 2, lado / 2]} stroke={borda} strokeWidth={Math.max(2, lado / 6)} listening={false} />
      </>
    );
  }

  const estrutura = movel.categoria === 'estrutura';
  const doVisual = CORES_DO_VISUAL[movel.visual];
  const corEstrutura =
    doVisual?.fundo ?? (movel.circulavel ? CORES.pista : movel.papel === 'foco' ? CORES.foco : movel.papel === 'comida' ? CORES.comida : CORES.estrutura);
  const fundo = erro ? CORES.erroFundo : estrutura ? corEstrutura : CORES.mesa;
  const corTexto = erro ? CORES.tinta : estrutura ? (doVisual?.texto ?? (movel.circulavel ? CORES.tinta : '#ffffff')) : CORES.tinta;
  // As cadeiras são desenhadas nas posições locais, porque o grupo já está girado.
  const cadeiras = cadeirasDaMesa({ ...item, x: 0, y: 0, rotacao: 0 }, movel);
  const fonte = Math.max(8, Math.min(15, escala * 0.32));
  const cabemDuasLinhas = Math.min(largura, profundidade) > fonte * 2.6;
  const texto =
    !estrutura && cadeiras.length > 0 && cabemDuasLinhas
      ? `${item.rotulo}\n${cadeiras.length} lug.`
      : estrutura && movel.foraDoEstoque && cabemDuasLinhas
        ? `${item.rotulo}\nalugar`
        : item.rotulo;
  const linhas = texto.split('\n').length;
  // Texto na horizontal, limitado ao espaço que o móvel ocupa na tela.
  const deitado = Math.abs(Math.sin((item.rotacao * Math.PI) / 180)) > 0.7;
  const larguraTexto = Math.max(34, deitado ? profundidade : largura);

  return (
    <>
      {cadeiras.map((c, i) => (
        <Rect key={i} x={c.x * escala} y={c.y * escala} offsetX={lado / 2} offsetY={lado / 2} width={lado} height={lado} rotation={c.rotacao} cornerRadius={lado / 4} fill={CORES.cadeira} stroke={borda} strokeWidth={1} />
      ))}
      {movel.categoria === 'mesa_redonda' ? (
        <Circle radius={largura / 2} fill={fundo} stroke={borda} strokeWidth={grossura} hitStrokeWidth={10} />
      ) : (
        <Rect
          x={-largura / 2}
          y={-profundidade / 2}
          width={largura}
          height={profundidade}
          cornerRadius={3}
          fill={fundo}
          stroke={borda}
          strokeWidth={grossura}
          dash={movel.circulavel ? [8, 5] : undefined}
          hitStrokeWidth={10}
        />
      )}
      <Text
        text={texto}
        width={larguraTexto}
        offsetX={larguraTexto / 2}
        offsetY={(fonte * linhas) / 2}
        rotation={-item.rotacao}
        align="center"
        wrap="none"
        ellipsis
        fontSize={fonte}
        fontFamily={FONTE}
        fontStyle="bold"
        fill={corTexto}
        listening={false}
      />
      {item.manter && !item.travado && (
        // Alfinete: colocado ou mexido à mão, fica no lugar ao gerar de novo.
        <Group x={largura / 2 - 4} y={-profundidade / 2 + 4} rotation={-item.rotacao} listening={false}>
          <Circle radius={8} fill={CORES.selecao} />
          <Line points={[-3, -4.5, 3, -4.5]} stroke="#ffffff" strokeWidth={1.4} lineCap="round" />
          <Line points={[-2, -4.5, -2, -1, -4, 1.5, 4, 1.5, 2, -1, 2, -4.5]} stroke="#ffffff" strokeWidth={1.3} lineJoin="round" />
          <Line points={[0, 1.5, 0, 5]} stroke="#ffffff" strokeWidth={1.4} lineCap="round" />
        </Group>
      )}
      {item.travado && (
        <Group x={largura / 2 - 4} y={-profundidade / 2 + 4} rotation={-item.rotacao} listening={false}>
          <Circle radius={9} fill={CORES.tinta} />
          <Rect x={-4} y={-1} width={8} height={5.5} cornerRadius={1} fill="#ffffff" />
          <Line points={[-2.4, -1, -2.4, -3.2, 0, -4.8, 2.4, -3.2, 2.4, -1]} stroke="#ffffff" strokeWidth={1.4} />
        </Group>
      )}
    </>
  );
}

/** Carrega a imagem da planta baixa pra desenhar no fundo. */
function useImagem(src: string | undefined): HTMLImageElement | null {
  const [imagem, setImagem] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) {
      setImagem(null);
      return;
    }
    const nova = new window.Image();
    let ativo = true;
    nova.onload = () => ativo && setImagem(nova);
    nova.src = src;
    return () => {
      ativo = false;
    };
  }, [src]);
  return imagem;
}

const area = (st: Setor) => Math.round(st.largura * st.profundidade);
const ALTURA_DA_ETIQUETA = 22;
const textoDaEtiqueta = (st: Setor) => `${st.nome} · ${area(st)} m²`;

/**
 * Onde fica o nome de cada setor: como uma aba em cima do canto esquerdo do
 * setor, com o texto inteiro. Se bater no nome de outro setor, desce até achar
 * espaço (no máximo umas vezes; depois aceita encostar).
 */
function posicionarEtiquetas(setores: Setor[], escala: number, px: (x: number) => number, py: (y: number) => number) {
  const postas: { setor: Setor; x: number; y: number; largura: number }[] = [];
  const bate = (a: { x: number; y: number; largura: number }, b: { x: number; y: number; largura: number }) =>
    a.x < b.x + b.largura + 4 && b.x < a.x + a.largura + 4 && a.y < b.y + ALTURA_DA_ETIQUETA + 2 && b.y < a.y + ALTURA_DA_ETIQUETA + 2;
  // De cima pra baixo e da esquerda pra direita: quem está em cima fica no lugar.
  const ordem = [...setores].sort((a, b) => a.y - a.profundidade / 2 - (b.y - b.profundidade / 2) || a.x - b.x);
  for (const setor of ordem) {
    const largura = textoDaEtiqueta(setor).length * 6.9 + 20;
    const x0 = px(setor.x - setor.largura / 2);
    const y0 = py(setor.y - setor.profundidade / 2);
    const alturaDoSetor = setor.profundidade * escala;
    const candidata = { x: x0, y: y0 - ALTURA_DA_ETIQUETA - 2, largura };
    for (let tentativa = 0; tentativa < 6 && postas.some((o) => bate(candidata, o)); tentativa++) {
      // Primeiro tenta dentro do setor, logo abaixo da borda; depois vai descendo.
      candidata.y = y0 + 4 + tentativa * (ALTURA_DA_ETIQUETA + 3);
      if (candidata.y > y0 + alturaDoSetor - ALTURA_DA_ETIQUETA) break;
    }
    postas.push({ setor, ...candidata });
  }
  return postas;
}

/**
 * Nome do setor (arrasta pra mover) e o canto de baixo (arrasta pra mudar o
 * tamanho). O retângulo em si fica no fundo e não pega clique.
 */
function EtiquetaDoSetor({
  setor,
  x,
  y,
  largura,
  escala,
  px,
  py,
  podeMexer,
  naSala,
  aoMexer,
  aoSoltar,
}: {
  setor: Setor;
  x: number;
  y: number;
  largura: number;
  escala: number;
  px: (x: number) => number;
  py: (y: number) => number;
  podeMexer: boolean;
  naSala: (p: Ponto) => Ponto;
  aoMexer: (s: Setor) => void;
  aoSoltar: (s: Setor) => void;
}) {
  const x0 = px(setor.x - setor.largura / 2);
  const y0 = py(setor.y - setor.profundidade / 2);
  // Quanto a etiqueta está deslocada do canto do setor, pra mover o setor junto.
  const dx = x - x0;
  const dy = y - y0;
  const texto = textoDaEtiqueta(setor);
  const fonte = 12;
  const arredondar = (v: number) => Math.round(v * 20) / 20;
  const cursor = (e: Konva.KonvaEventObject<MouseEvent>, nome: string) => {
    const palco = e.target.getStage();
    if (palco && podeMexer) palco.container().style.cursor = nome;
  };
  // Canto de cima à esquerda do setor, em metros, a partir da etiqueta arrastada.
  const ondeEsta = (no: Konva.Node) => naSala({ x: no.x() - dx, y: no.y() - dy });

  return (
    <>
      <Group
        x={x}
        y={y}
        draggable={podeMexer}
        onMouseEnter={(e) => cursor(e, 'move')}
        onMouseLeave={(e) => cursor(e, 'default')}
        onDragMove={(e) => {
          const p = ondeEsta(e.target);
          aoMexer({ ...setor, x: arredondar(p.x + setor.largura / 2), y: arredondar(p.y + setor.profundidade / 2) });
        }}
        onDragEnd={(e) => {
          const p = ondeEsta(e.target);
          aoSoltar({ ...setor, x: arredondar(p.x + setor.largura / 2), y: arredondar(p.y + setor.profundidade / 2) });
        }}
      >
        <Rect
          width={largura}
          height={ALTURA_DA_ETIQUETA}
          fill={setor.cor}
          cornerRadius={ALTURA_DA_ETIQUETA / 2}
          shadowColor="#17262b"
          shadowBlur={4}
          shadowOpacity={0.18}
          shadowOffsetY={1}
        />
        <Text x={10} y={5} width={largura - 20} text={texto} fontSize={fonte} fontStyle="bold" fill="#ffffff" wrap="none" listening={false} />
      </Group>
      {podeMexer && (
        <Rect
          x={x0 + setor.largura * escala - 7}
          y={y0 + setor.profundidade * escala - 7}
          width={14}
          height={14}
          cornerRadius={3}
          fill="#ffffff"
          stroke={setor.cor}
          strokeWidth={2}
          draggable
          onMouseEnter={(e) => cursor(e, 'nwse-resize')}
          onMouseLeave={(e) => cursor(e, 'default')}
          onDragMove={(e) => {
            const p = naSala({ x: e.target.x() + 7, y: e.target.y() + 7 });
            const x1 = setor.x - setor.largura / 2;
            const y1 = setor.y - setor.profundidade / 2;
            const largura = Math.max(1, arredondar(p.x - x1));
            const profundidade = Math.max(1, arredondar(p.y - y1));
            aoMexer({ ...setor, largura, profundidade, x: x1 + largura / 2, y: y1 + profundidade / 2 });
          }}
          onDragEnd={(e) => {
            const p = naSala({ x: e.target.x() + 7, y: e.target.y() + 7 });
            const x1 = setor.x - setor.largura / 2;
            const y1 = setor.y - setor.profundidade / 2;
            const largura = Math.max(1, arredondar(p.x - x1));
            const profundidade = Math.max(1, arredondar(p.y - y1));
            aoSoltar({ ...setor, largura, profundidade, x: x1 + largura / 2, y: y1 + profundidade / 2 });
          }}
        />
      )}
    </>
  );
}

const COR_DO_FIXO: Record<Fixo['tipo'], string> = {
  pilar: CORES.fixo,
  escada: '#e4e7e9',
  desnivel: '#fbe8c8',
  divisoria: CORES.parede,
  vidro: '#cfe7f1',
  balcao: '#8a6242',
  outro: CORES.fixo,
};

const COR_DO_REBAIXO = '#d6e1ea';
const COR_DO_VIDRO = '#4f9cc4';
const COR_DO_CORRIMAO = '#3b4a52';

const metrosCurtos = (v: number) => `${v.toFixed(2).replace('.', ',')} m`;

/** Os detalhes de cada tipo: degraus e corrimão da escada, hachura e guarda-corpo do desnível, vidro. */
function DesenhoDoFixo({ fixo, largura, profundidade }: { fixo: Fixo; largura: number; profundidade: number }) {
  const { tipo } = fixo;
  const corrimao = corrimaoDoFixo(fixo);
  if (tipo === 'escada') {
    const degraus = degrausDaEscada(fixo);
    const meiaL = largura / 2;
    const meiaP = profundidade / 2;
    // Corrimão: uma linha grossa rente à borda, de um lado (o esquerdo) ou dos dois.
    const lados = corrimao === 'dois_lados' ? [-1, 1] : corrimao === 'um_lado' ? [-1] : [];
    return (
      <Group listening={false}>
        {Array.from({ length: degraus - 1 }, (_, k) => {
          const y = -meiaP + (profundidade / degraus) * (k + 1);
          return <Line key={k} points={[-meiaL, y, meiaL, y]} stroke={CORES.parede} strokeWidth={1} />;
        })}
        {lados.map((lado) => (
          <Line key={lado} points={[lado * (meiaL - 3), meiaP, lado * (meiaL - 3), -meiaP]} stroke={COR_DO_CORRIMAO} strokeWidth={2.5} lineCap="round" />
        ))}
        {/* Seta subindo a escada. */}
        <Line points={[0, meiaP - 4, 0, -meiaP + 6]} stroke={CORES.parede} strokeWidth={1.2} />
        <Line points={[-4, -meiaP + 11, 0, -meiaP + 5, 4, -meiaP + 11]} stroke={CORES.parede} strokeWidth={1.2} />
      </Group>
    );
  }
  if (tipo === 'desnivel') {
    const passo = 9;
    const linhas: number[][] = [];
    for (let d = -profundidade; d < largura; d += passo) {
      linhas.push([-largura / 2 + d, profundidade / 2, -largura / 2 + d + profundidade, -profundidade / 2]);
    }
    const meiaL = largura / 2;
    const meiaP = profundidade / 2;
    const desce = desceDoFixo(fixo);
    const escada = escadaDoDesnivel(fixo);
    // A escadinha fica no meio da frente (o lado de baixo da peça), entrando no desnível.
    const porMetro = profundidade / fixo.profundidade;
    const escL = escada ? (escada.largura / fixo.largura) * largura : 0;
    const escP = escada ? escada.profundidade * porMetro : 0;
    const pisoP = escada ? escada.piso * porMetro : 0;
    const vaoL = escada ? escL / 2 : 0;
    const cor = desce ? '#5b7a91' : '#c98a12';
    return (
      <Group listening={false}>
        <Group
          clipFunc={(ctx) => {
            ctx.rect(-meiaL, -meiaP, largura, profundidade);
          }}
        >
          {linhas.map((pontos, k) => (
            <Line key={k} points={pontos} stroke={cor} strokeWidth={1} opacity={0.6} />
          ))}
        </Group>
        {escada && escP > 0 && (
          <>
            <Rect x={-escL / 2} y={meiaP - escP} width={escL} height={escP} fill="#f3f5f6" stroke={CORES.parede} strokeWidth={1} />
            {Array.from({ length: escada.degraus - 2 }, (_, k) => {
              const y = meiaP - pisoP * (k + 1);
              return <Line key={k} points={[-escL / 2, y, escL / 2, y]} stroke={CORES.parede} strokeWidth={1} />;
            })}
            {/* Seta: pra onde a escada vai, entrando no desnível. */}
            <Line points={[0, meiaP - 3, 0, meiaP - escP + 5]} stroke={CORES.parede} strokeWidth={1.2} />
            <Line points={[-4, meiaP - escP + 10, 0, meiaP - escP + 4, 4, meiaP - escP + 10]} stroke={CORES.parede} strokeWidth={1.2} />
          </>
        )}
        {/* Guarda-corpo no fundo, nos lados e na frente, com o vão da escada aberto. */}
        {corrimao === 'volta' && (
          <>
            <Line points={[-vaoL, meiaP - 2, -meiaL + 2, meiaP - 2, -meiaL + 2, -meiaP + 2, meiaL - 2, -meiaP + 2, meiaL - 2, meiaP - 2, vaoL, meiaP - 2]} stroke={COR_DO_VIDRO} strokeWidth={3} />
          </>
        )}
        {largura > 50 && profundidade > 22 && (
          // Em pé, mesmo com a peça girada.
          <Text
            width={80}
            offsetX={40}
            offsetY={escP > 0 ? 6 + Math.min(escP / 2, meiaP / 2) : 6}
            rotation={-fixo.rotacao}
            align="center"
            text={`${desce ? '−' : '+'}${metrosCurtos(alturaDoFixo(fixo))}`}
            fontSize={11}
            fontStyle="bold"
            fontFamily={FONTE}
            fill={desce ? '#34566e' : '#8a5a00'}
          />
        )}
      </Group>
    );
  }
  if (tipo === 'vidro') {
    return (
      <Group listening={false}>
        <Line points={[-largura / 2, 0, largura / 2, 0]} stroke={COR_DO_VIDRO} strokeWidth={Math.max(1.5, profundidade * 0.35)} />
      </Group>
    );
  }
  return null;
}

/** Novo tamanho de uma peça. `deslocamento` é quanto o centro andou, em metros, no sentido da própria peça. */
export interface MudancaDeTamanho {
  largura: number;
  profundidade: number;
  deslocamento: Ponto;
}

const ALCA = 11;
const DISTANCIA_DO_GIRO = 30;

/** Ângulo do ponteiro em volta de um centro, em graus (0 = pra cima, crescendo no sentido horário). */
function anguloDoPonteiro(no: Konva.Node, centro: Ponto): number | null {
  const ponteiro = no.getStage()?.getPointerPosition();
  if (!ponteiro) return null;
  return (Math.atan2(ponteiro.x - centro.x, -(ponteiro.y - centro.y)) * 180) / Math.PI;
}

/** Encaixa de 15 em 15 graus. Com Shift, de 1 em 1. */
const encaixarGiro = (graus: number, livre: boolean) => {
  const passo = livre ? 1 : 15;
  return (((Math.round(graus / passo) * passo) % 360) + 360) % 360;
};

const textoDeGraus = (graus: number) => `${Math.round(((graus % 360) + 360) % 360)}°`;

function mudarCursor(no: Konva.Node, nome: string) {
  const palco = no.getStage();
  if (palco) palco.container().style.cursor = nome;
}

/** Cursor de redimensionar que acompanha o giro da peça. */
function cursorDaAlca(sx: number, sy: number, rotacao: number): string {
  const angulo = ((Math.atan2(sy, sx) * 180) / Math.PI + rotacao + 360) % 180;
  if (angulo < 22.5 || angulo >= 157.5) return 'ew-resize';
  if (angulo < 67.5) return 'nwse-resize';
  if (angulo < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/**
 * Alças de edição, como no AutoCAD: oito quadradinhos (lados e cantos) pra
 * mudar o tamanho com o lado oposto parado, e uma bolinha em cima pra girar,
 * encaixando de 15 em 15 graus. Com Alt, o tamanho muda pelos dois lados; com
 * Shift no canto, mantém a proporção; com Shift no giro, gira grau a grau.
 * Fica dentro do grupo da peça, que já está girado.
 */
function AlcasDeTamanho({
  largura,
  profundidade,
  escala,
  rotacao,
  redimensiona = true,
  gira = false,
  aoMexer,
  aoSoltar,
  aoGirar,
  aoSoltarGiro,
}: {
  largura: number;
  profundidade: number;
  escala: number;
  rotacao: number;
  redimensiona?: boolean;
  gira?: boolean;
  aoMexer: (m: MudancaDeTamanho) => void;
  aoSoltar: (m: MudancaDeTamanho) => void;
  aoGirar?: (graus: number) => void;
  aoSoltarGiro?: (graus: number) => void;
}) {
  const [medida, setMedida] = useState<string | null>(null);
  const passo = (pixels: number) => Math.max(0.2, Math.round(pixels / escala / 0.05) * 0.05);

  const calcular = (sx: number, sy: number, no: Konva.Node, evento: MouseEvent): MudancaDeTamanho => {
    const pelosDois = evento.altKey;
    let l = largura;
    let p = profundidade;
    if (sx !== 0) l = pelosDois ? 2 * Math.abs(no.x()) : sx * no.x() + largura / 2;
    if (sy !== 0) p = pelosDois ? 2 * Math.abs(no.y()) : sy * no.y() + profundidade / 2;
    if (evento.shiftKey && sx !== 0 && sy !== 0) {
      const fator = Math.max(l / largura, p / profundidade);
      l = largura * fator;
      p = profundidade * fator;
    }
    const lm = sx !== 0 ? passo(l) : largura / escala;
    const pm = sy !== 0 ? passo(p) : profundidade / escala;
    const deslocamento = pelosDois
      ? { x: 0, y: 0 }
      : { x: (sx * (lm - largura / escala)) / 2, y: (sy * (pm - profundidade / escala)) / 2 };
    return { largura: lm, profundidade: pm, deslocamento };
  };

  const alca = (sx: number, sy: number) => {
    const lugar = { x: (sx * largura) / 2, y: (sy * profundidade) / 2 };
    return (
      <Rect
        key={`${sx}/${sy}`}
        {...lugar}
        offsetX={ALCA / 2}
        offsetY={ALCA / 2}
        width={ALCA}
        height={ALCA}
        cornerRadius={2}
        fill="#ffffff"
        stroke={CORES.selecao}
        strokeWidth={2}
        hitStrokeWidth={8}
        draggable
        onMouseEnter={(e) => mudarCursor(e.target, cursorDaAlca(sx, sy, rotacao))}
        onMouseLeave={(e) => mudarCursor(e.target, 'default')}
        // O arrasto da alça não pode subir pra peça: senão a peça "anda" junto pro lugar da alça.
        onDragStart={(e) => {
          e.cancelBubble = true;
        }}
        onDragMove={(e) => {
          e.cancelBubble = true;
          // A alça do lado só anda no próprio eixo.
          if (sx === 0) e.target.x(0);
          if (sy === 0) e.target.y(0);
          const m = calcular(sx, sy, e.target, e.evt as MouseEvent);
          setMedida(`${m.largura.toFixed(2).replace('.', ',')} × ${m.profundidade.toFixed(2).replace('.', ',')} m`);
          aoMexer(m);
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          const m = calcular(sx, sy, e.target, e.evt as MouseEvent);
          e.target.position(lugar);
          setMedida(null);
          aoSoltar(m);
        }}
      />
    );
  };

  const giro = { x: 0, y: -profundidade / 2 - DISTANCIA_DO_GIRO };
  const girar = (no: Konva.Node, evento: MouseEvent) => {
    const centro = no.getParent()?.getAbsolutePosition();
    const angulo = centro && anguloDoPonteiro(no, centro);
    return angulo === null || angulo === undefined ? null : encaixarGiro(angulo, evento.shiftKey);
  };

  const direcoes = redimensiona
    ? ([[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const)
    : [];
  return (
    <>
      {gira && (
        <>
          <Line points={[0, -profundidade / 2, giro.x, giro.y]} stroke={CORES.selecao} strokeWidth={1.5} dash={[3, 3]} listening={false} />
          <Circle
            {...giro}
            radius={7}
            fill={CORES.selecao}
            stroke="#ffffff"
            strokeWidth={2}
            hitStrokeWidth={10}
            draggable
            onMouseEnter={(e) => mudarCursor(e.target, 'grab')}
            onMouseLeave={(e) => mudarCursor(e.target, 'default')}
            onDragStart={(e) => {
              e.cancelBubble = true;
              mudarCursor(e.target, 'grabbing');
            }}
            onDragMove={(e) => {
              e.cancelBubble = true;
              const graus = girar(e.target, e.evt as MouseEvent);
              e.target.position(giro);
              if (graus === null) return;
              setMedida(textoDeGraus(graus));
              aoGirar?.(graus);
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true;
              const graus = girar(e.target, e.evt as MouseEvent);
              e.target.position(giro);
              setMedida(null);
              if (graus !== null) aoSoltarGiro?.(graus);
            }}
          />
        </>
      )}
      {direcoes.map(([sx, sy]) => alca(sx, sy))}
      {medida && (
        <Group rotation={-rotacao} listening={false}>
          <Rect x={-46} y={-profundidade / 2 - DISTANCIA_DO_GIRO - 34} width={92} height={20} cornerRadius={4} fill={CORES.selecao} opacity={0.92} />
          <Text
            x={-46}
            y={-profundidade / 2 - DISTANCIA_DO_GIRO - 30}
            width={92}
            align="center"
            text={medida}
            fontSize={11.5}
            fontStyle="bold"
            fontFamily={FONTE}
            fill="#ffffff"
          />
        </Group>
      )}
    </>
  );
}

/**
 * Moldura em volta de vários itens escolhidos, com a bolinha pra girar todos
 * juntos em volta do centro comum.
 */
function GiroDoGrupo({
  caixa,
  centro,
  aoGirar,
  aoSoltar,
}: {
  caixa: { x0: number; y0: number; x1: number; y1: number };
  /** Centro do giro, na tela. */
  centro: Ponto;
  aoGirar: (graus: number) => void;
  aoSoltar: (graus: number) => void;
}) {
  const inicio = useRef<number | null>(null);
  const [graus, setGraus] = useState<number | null>(null);
  // Se a moldura encosta no alto da tela, a bolinha vai pra baixo dela.
  const emCima = caixa.y0 - DISTANCIA_DO_GIRO > 14;
  const borda = emCima ? caixa.y0 : caixa.y1;
  const giro = { x: centro.x, y: emCima ? caixa.y0 - DISTANCIA_DO_GIRO : caixa.y1 + DISTANCIA_DO_GIRO };
  const medir = (no: Konva.Node, evento: MouseEvent) => {
    const angulo = anguloDoPonteiro(no, centro);
    if (angulo === null || inicio.current === null) return null;
    return encaixarGiro(angulo - inicio.current, evento.shiftKey);
  };
  return (
    <>
      <Rect
        x={caixa.x0}
        y={caixa.y0}
        width={caixa.x1 - caixa.x0}
        height={caixa.y1 - caixa.y0}
        stroke={CORES.selecao}
        strokeWidth={1.2}
        dash={[6, 4]}
        listening={false}
      />
      <Line points={[centro.x, borda, giro.x, giro.y]} stroke={CORES.selecao} strokeWidth={1.5} dash={[3, 3]} listening={false} />
      <Circle
        {...giro}
        radius={7}
        fill={CORES.selecao}
        stroke="#ffffff"
        strokeWidth={2}
        hitStrokeWidth={10}
        draggable
        onMouseEnter={(e) => mudarCursor(e.target, 'grab')}
        onMouseLeave={(e) => mudarCursor(e.target, 'default')}
        onDragStart={(e) => {
          e.cancelBubble = true;
          // O ângulo de partida é o da própria bolinha (em cima = 0°, embaixo = 180°).
          inicio.current = emCima ? 0 : 180;
        }}
        onDragMove={(e) => {
          e.cancelBubble = true;
          const g = medir(e.target, e.evt as MouseEvent);
          e.target.position(giro);
          if (g === null) return;
          setGraus(g);
          aoGirar(g);
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          const g = medir(e.target, e.evt as MouseEvent);
          e.target.position(giro);
          inicio.current = null;
          setGraus(null);
          if (g !== null) aoSoltar(g);
        }}
      />
      <Circle {...centro} radius={3} fill={CORES.selecao} listening={false} />
      {graus !== null && (
        <Group listening={false}>
          <Rect x={giro.x - 26} y={giro.y - 34} width={52} height={20} cornerRadius={4} fill={CORES.selecao} opacity={0.92} />
          <Text x={giro.x - 26} y={giro.y - 30} width={52} align="center" text={textoDeGraus(graus)} fontSize={11.5} fontStyle="bold" fontFamily={FONTE} fill="#ffffff" />
        </Group>
      )}
    </>
  );
}
