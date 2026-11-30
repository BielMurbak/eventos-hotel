import type Konva from 'konva';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Arc, Circle, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import { arestas, cadeirasDaMesa, dentroDoPoligono, limites, localizarPorta } from '../../compartilhado/geometria.ts';
import type { Evento, Item, Movel, Ponto } from '../../compartilhado/tipos.ts';

const MARGEM = 46;
const COR = {
  tinta: '#17262b',
  suave: '#6b7f85',
  grade: '#e3e9ea',
  parede: '#22363c',
  porta: '#c77700',
  portaLivre: 'rgba(199, 119, 0, 0.13)',
  fixo: '#8a999d',
  mesa: '#cfe5df',
  mesaBorda: '#2f6f62',
  cadeira: '#ffffff',
  estrutura: '#35505a',
  pista: '#e6ddf3',
  erro: '#d92d20',
  erroFundo: '#fbd9d5',
  selecao: '#1f5fd6',
};

/** Arredonda pra 5 cm, pra ficar fácil de medir na montagem. */
const encaixar = (valor: number) => Math.round(valor * 20) / 20;

interface Props {
  evento: Evento;
  itens: Item[];
  comErro: Set<string>;
  selecionados: string[];
  bloqueado: boolean;
  editandoSala: boolean;
  palcoRef: RefObject<Konva.Stage | null>;
  aoSelecionar: (ids: string[]) => void;
  aoMover: (ids: string[], dx: number, dy: number) => void;
  aoMoverCanto: (indice: number, ponto: Ponto) => void;
}

export function Salao(props: Props) {
  const { evento, itens, comErro, selecionados, bloqueado, editandoSala, palcoRef } = props;
  const caixa = useRef<HTMLDivElement>(null);
  const [tamanho, setTamanho] = useState({ largura: 800, altura: 600 });

  useEffect(() => {
    if (!caixa.current) return;
    const observador = new ResizeObserver(([entrada]) => {
      if (entrada) setTamanho({ largura: entrada.contentRect.width, altura: entrada.contentRect.height });
    });
    observador.observe(caixa.current);
    return () => observador.disconnect();
  }, []);

  const sala = evento.sala.pontos;
  const b = limites(sala);
  const larguraSala = Math.max(1, b.x1 - b.x0);
  const alturaSala = Math.max(1, b.y1 - b.y0);
  const escala = Math.max(
    4,
    Math.min((tamanho.largura - MARGEM * 2) / larguraSala, (tamanho.altura - MARGEM * 2) / alturaSala),
  );
  const origem = {
    x: (tamanho.largura - larguraSala * escala) / 2 - b.x0 * escala,
    y: (tamanho.altura - alturaSala * escala) / 2 - b.y0 * escala,
  };
  const px = (x: number) => origem.x + x * escala;
  const py = (y: number) => origem.y + y * escala;
  const achatar = (pontos: Ponto[]) => pontos.flatMap((p) => [px(p.x), py(p.y)]);

  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const grade: number[][] = [];
  for (let x = Math.ceil(b.x0); x <= b.x1; x++) grade.push([px(x), py(b.y0), px(x), py(b.y1)]);
  for (let y = Math.ceil(b.y0); y <= b.y1; y++) grade.push([px(b.x0), py(y), px(b.x1), py(y)]);

  // Estruturas embaixo, pra nunca esconder mesas.
  const ordenados = [...itens].sort(
    (p, q) => Number(moveis.get(p.movelId)?.categoria !== 'estrutura') - Number(moveis.get(q.movelId)?.categoria !== 'estrutura'),
  );

  const clicar = (item: Item, shift: boolean) => {
    if (bloqueado || editandoSala) return;
    if (!shift) props.aoSelecionar([item.id]);
    else if (selecionados.includes(item.id)) props.aoSelecionar(selecionados.filter((id) => id !== item.id));
    else props.aoSelecionar([...selecionados, item.id]);
  };

  const soltar = (item: Item, no: Konva.Node) => {
    const dx = encaixar((no.x() - origem.x) / escala) - item.x;
    const dy = encaixar((no.y() - origem.y) / escala) - item.y;
    // O React só redesenha se o valor mudar, então o encaixe é aplicado aqui também.
    no.position({ x: px(item.x + dx), y: py(item.y + dy) });
    props.aoMover(selecionados.includes(item.id) ? selecionados : [item.id], dx, dy);
  };

  return (
    <div className="salao" ref={caixa}>
      <Stage
        ref={palcoRef}
        width={tamanho.largura}
        height={tamanho.altura}
        onMouseDown={(e) => {
          if (e.target === e.target.getStage()) props.aoSelecionar([]);
        }}
      >
        <Layer listening={false}>
          <Line points={achatar(sala)} closed fill="#ffffff" />
          <Group
            clipFunc={(ctx) => {
              ctx.beginPath();
              sala.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p.x), py(p.y)) : ctx.lineTo(px(p.x), py(p.y))));
              ctx.closePath();
            }}
          >
            {grade.map((pontos) => (
              <Line key={pontos.join()} points={pontos} stroke={COR.grade} strokeWidth={1} />
            ))}
          </Group>
          {evento.portas.map((porta) => {
            const local = localizarPorta(porta, sala);
            return local && <Line key={porta.id} points={achatar(local.areaLivre.pontos)} closed fill={COR.portaLivre} />;
          })}
          <Line points={achatar(sala)} closed stroke={COR.parede} strokeWidth={5} lineJoin="round" />
          {arestas(sala).map(([p, q], i) => (
            <MedidaDaParede key={i} numero={i + 1} p={p} q={q} sala={sala} px={px} py={py} />
          ))}
          {evento.portas.map((porta) => {
            const local = localizarPorta(porta, sala);
            if (!local) return null;
            const { inicio, fim, centro, paraDentro } = local;
            return (
              <Group key={porta.id}>
                <Line points={achatar([inicio, fim])} stroke={COR.porta} strokeWidth={8} />
                <Text
                  x={px(centro.x) + paraDentro.x * 16}
                  y={py(centro.y) + paraDentro.y * 16}
                  rotation={anguloDeLeitura(inicio, fim)}
                  width={140}
                  offsetX={70}
                  offsetY={6}
                  align="center"
                  text={porta.nome}
                  fontSize={11}
                  fontStyle="bold"
                  fill={COR.porta}
                />
              </Group>
            );
          })}
          {evento.fixos.map((f) => (
            <Group key={f.id} x={px(f.x)} y={py(f.y)}>
              <Rect
                x={(-f.largura * escala) / 2}
                y={(-f.profundidade * escala) / 2}
                width={f.largura * escala}
                height={f.profundidade * escala}
                fill={COR.fixo}
                stroke={COR.parede}
                strokeWidth={1}
              />
              <Text x={-50} y={(f.profundidade * escala) / 2 + 3} width={100} align="center" text={f.nome} fontSize={10} fill={COR.suave} />
            </Group>
          ))}
        </Layer>

        <Layer>
          {ordenados.map((item) => {
            const movel = moveis.get(item.movelId);
            if (!movel) return null;
            return (
              <Group
                key={item.id}
                x={px(item.x)}
                y={py(item.y)}
                rotation={item.rotacao}
                draggable={!bloqueado && !editandoSala && !item.travado}
                onClick={(e) => clicar(item, e.evt.shiftKey)}
                onTap={() => clicar(item, false)}
                onDragStart={() => {
                  if (!selecionados.includes(item.id)) props.aoSelecionar([item.id]);
                }}
                onDragEnd={(e) => soltar(item, e.target)}
              >
                <DesenhoDoItem
                  item={item}
                  movel={movel}
                  escala={escala}
                  erro={comErro.has(item.id)}
                  selecionado={selecionados.includes(item.id)}
                />
              </Group>
            );
          })}
          {editandoSala &&
            sala.map((p, i) => (
              <Circle
                key={i}
                x={px(p.x)}
                y={py(p.y)}
                radius={9}
                fill="#ffffff"
                stroke={COR.selecao}
                strokeWidth={3}
                draggable={!bloqueado}
                onDragEnd={(e) => {
                  const ponto = {
                    x: Math.round(((e.target.x() - origem.x) / escala) * 10) / 10,
                    y: Math.round(((e.target.y() - origem.y) / escala) * 10) / 10,
                  };
                  e.target.position({ x: px(ponto.x), y: py(ponto.y) });
                  props.aoMoverCanto(i, ponto);
                }}
              />
            ))}
        </Layer>
      </Stage>
    </div>
  );
}

/** Ângulo da parede, sem deixar o texto de cabeça pra baixo. */
function anguloDeLeitura(p: Ponto, q: Ponto): number {
  const graus = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  if (graus > 90) return graus - 180;
  return graus <= -90 ? graus + 180 : graus;
}

interface MedidaProps {
  numero: number;
  p: Ponto;
  q: Ponto;
  sala: Ponto[];
  px: (x: number) => number;
  py: (y: number) => number;
}

function MedidaDaParede({ numero, p, q, sala, px, py }: MedidaProps) {
  const comprimento = Math.hypot(q.x - p.x, q.y - p.y);
  if (comprimento === 0) return null;
  const meio = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  // O texto vai pro lado de fora da sala.
  let normal = { x: -(q.y - p.y) / comprimento, y: (q.x - p.x) / comprimento };
  if (dentroDoPoligono({ x: meio.x + normal.x * 0.01, y: meio.y + normal.y * 0.01 }, sala)) normal = { x: -normal.x, y: -normal.y };
  return (
    <Text
      x={px(meio.x) + normal.x * 16}
      y={py(meio.y) + normal.y * 16}
      rotation={anguloDeLeitura(p, q)}
      width={100}
      offsetX={50}
      offsetY={6}
      align="center"
      text={`${numero}: ${comprimento.toFixed(2).replace('.', ',')} m`}
      fontSize={11}
      fill={COR.suave}
    />
  );
}

interface DesenhoProps {
  item: Item;
  movel: Movel;
  escala: number;
  erro: boolean;
  selecionado: boolean;
}

function DesenhoDoItem({ item, movel, escala, erro, selecionado }: DesenhoProps) {
  const largura = movel.largura * escala;
  const profundidade = movel.profundidade * escala;
  const borda = selecionado ? COR.selecao : erro ? COR.erro : COR.mesaBorda;
  const grossura = selecionado || erro ? 2.5 : 1.2;
  const lado = 0.45 * escala;

  if (movel.categoria === 'cadeira') {
    return (
      <>
        <Rect x={-lado / 2} y={-lado / 2} width={lado} height={lado} cornerRadius={lado / 5} fill={erro ? COR.erroFundo : item.travado ? '#dfe5e6' : COR.mesa} stroke={borda} strokeWidth={grossura} />
        {/* Encosto: fica do lado oposto ao que a pessoa olha. */}
        <Line points={[-lado / 2, lado / 2, lado / 2, lado / 2]} stroke={borda} strokeWidth={Math.max(2, lado / 6)} />
      </>
    );
  }

  const estrutura = movel.categoria === 'estrutura';
  const fundo = erro ? COR.erroFundo : estrutura ? (movel.circulavel ? COR.pista : COR.estrutura) : COR.mesa;
  const corTexto = estrutura && !movel.circulavel && !erro ? '#ffffff' : COR.tinta;
  // As cadeiras da mesa são desenhadas nas posições locais; o grupo já está girado.
  const cadeiras = cadeirasDaMesa({ ...item, x: 0, y: 0, rotacao: 0 }, movel);
  const texto = estrutura ? item.rotulo : `${item.rotulo}\n${cadeiras.length} lug.`;
  const fonte = Math.max(9, Math.min(14, escala * 0.34));
  const alturaTexto = fonte * (estrutura ? 1 : 2);

  return (
    <>
      {cadeiras.map((c, i) => (
        <Rect key={i} x={c.x * escala} y={c.y * escala} offsetX={lado / 2} offsetY={lado / 2} width={lado} height={lado} rotation={c.rotacao} cornerRadius={lado / 5} fill={COR.cadeira} stroke={borda} strokeWidth={1} />
      ))}
      {movel.categoria === 'mesa_redonda' ? (
        <Circle radius={largura / 2} fill={fundo} stroke={borda} strokeWidth={grossura} />
      ) : (
        <Rect x={-largura / 2} y={-profundidade / 2} width={largura} height={profundidade} cornerRadius={2} fill={fundo} stroke={borda} strokeWidth={grossura} />
      )}
      <Text
        text={texto}
        width={120}
        offsetX={60}
        offsetY={alturaTexto / 2}
        rotation={-item.rotacao}
        align="center"
        fontSize={fonte}
        fontStyle="bold"
        fill={corTexto}
        listening={false}
      />
      {item.travado && <Cadeado x={largura / 2 - 6} y={-profundidade / 2 + 2} rotacao={-item.rotacao} />}
    </>
  );
}

function Cadeado({ x, y, rotacao }: { x: number; y: number; rotacao: number }) {
  return (
    <Group x={x} y={y} rotation={rotacao} listening={false}>
      <Circle radius={9} fill={COR.tinta} />
      <Arc x={0} y={-1} innerRadius={2.2} outerRadius={3.6} angle={180} rotation={180} fill="#ffffff" />
      <Rect x={-4} y={-1} width={8} height={5.5} cornerRadius={1} fill="#ffffff" />
    </Group>
  );
}
