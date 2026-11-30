import type Konva from 'konva';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { z } from 'zod';
import { conferir } from '../compartilhado/conferencia.ts';
import { limites, maximoPorTamanho } from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, itemSchema, planoSchema, type Evento, type Item, type Plano, type Progresso } from '../compartilhado/tipos.ts';
import { buscarExemplos, buscarIAs, planejar, type EscolhaIA, type LayoutSalvo } from './api.ts';
import { Cadastro } from './componentes/Cadastro.tsx';
import { Resultado } from './componentes/Resultado.tsx';
import { Salao } from './componentes/Salao.tsx';
import { baixar, exportarImagem, nomeDeArquivo } from './exportar.ts';

const CHAVE = 'salao-ia';
const salvoSchema = z.object({
  evento: eventoSchema,
  itens: z.array(itemSchema),
  plano: planoSchema.nullable(),
  origem: z.string(),
});
type Salvo = z.infer<typeof salvoSchema>;

/** Abre o último trabalho deste navegador. Se estiver inválido, começa pelo exemplo. */
function carregar(): Salvo {
  try {
    const lido = salvoSchema.safeParse(JSON.parse(localStorage.getItem(CHAVE) ?? 'null'));
    if (lido.success) return lido.data;
  } catch {
    // Começa do exemplo.
  }
  return { evento: eventoExemplo(), itens: [], plano: null, origem: '' };
}

export function App() {
  const [inicial] = useState(carregar);
  const [evento, setEvento] = useState<Evento>(inicial.evento);
  const [itens, setItens] = useState<Item[]>(inicial.itens);
  const [plano, setPlano] = useState<Plano | null>(inicial.plano);
  const [origem, setOrigem] = useState(inicial.origem);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [editandoSala, setEditandoSala] = useState(false);
  const [ia, setIa] = useState<EscolhaIA>('gemini');
  const [prontas, setProntas] = useState({ gemini: false, claude: false });
  const [gerando, setGerando] = useState(false);
  const [passos, setPassos] = useState<string[]>([]);
  const [falha, setFalha] = useState('');
  const [exemplos, setExemplos] = useState<LayoutSalvo[]>([]);
  const palco = useRef<Konva.Stage>(null);
  const cancelar = useRef<AbortController | null>(null);

  useEffect(() => {
    buscarExemplos().then(setExemplos, () => setFalha('O servidor não respondeu. Confira se o "npm run dev" está rodando.'));
    buscarIAs().then(
      (r) => {
        setProntas(r);
        // Começa pela IA que já funciona neste computador.
        if (!r.gemini && r.claude) setIa('haiku');
      },
      () => {},
    );
  }, []);

  useEffect(() => {
    if (!gerando) localStorage.setItem(CHAVE, JSON.stringify({ evento, itens, plano, origem } satisfies Salvo));
  }, [evento, itens, plano, origem, gerando]);

  const conferencia = useMemo(() => (itens.length > 0 ? conferir(evento, itens) : null), [evento, itens]);
  const errosAtuais = conferencia?.problemas.filter((p) => p.nivel === 'erro') ?? [];
  const comErro = new Set(errosAtuais.flatMap((p) => p.itens));
  const escolhidos = itens.filter((i) => selecionados.includes(i.id));
  const travados = itens.filter((i) => i.travado);

  const mudarEscolhidos = (mudar: (item: Item) => Item) =>
    setItens((atuais) => atuais.map((i) => (selecionados.includes(i.id) ? mudar(i) : i)));
  const girar = () => mudarEscolhidos((i) => (i.travado ? i : { ...i, rotacao: (i.rotacao + 15) % 360 }));
  const mesas = escolhidos.filter((i) => i.lado !== 'nenhum');
  const mudarCadeiras = (quantas: number) =>
    mudarEscolhidos((i) => {
      const movel = evento.moveis.find((m) => m.id === i.movelId);
      if (!movel || i.lado === 'nenhum') return i;
      const maximo = Math.min(movel.lugares, maximoPorTamanho(i, movel));
      return { ...i, cadeiras: Math.max(0, Math.min(maximo, i.cadeiras + quantas)) };
    });
  const remover = () => {
    setItens((atuais) => atuais.filter((i) => i.travado || !selecionados.includes(i.id)));
    setSelecionados([]);
  };

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (gerando || selecionados.length === 0 || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'r' || e.key === 'R') girar();
      else if (e.key === 'Delete') remover();
      else if (e.key === 'Escape') setSelecionados([]);
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  });

  async function gerar() {
    const antes = { itens, plano, origem };
    let recebeuLayout = false;
    const controle = new AbortController();
    cancelar.current = controle;
    setGerando(true);
    setEditandoSala(false);
    setSelecionados([]);
    setFalha('');
    setPassos([]);
    const anotar = (texto: string) => setPassos((p) => [...p, texto]);

    const aoReceber = (p: Progresso) => {
      if (p.tipo === 'etapa') anotar(p.mensagem);
      if (p.tipo === 'falha') setFalha(p.mensagem);
      if (p.tipo === 'tentativa') {
        const erros = p.conferencia.problemas.filter((x) => x.nivel === 'erro').length;
        anotar(`Tentativa ${p.numero}: ${p.conferencia.lugares} lugares, ${erros ? `${erros} erro(s)` : 'passou na conferência'}.`);
        setItens(p.itens);
        setPlano(p.plano);
      }
      if (p.tipo === 'fim') {
        recebeuLayout = true;
        setItens(p.itens);
        setPlano(p.plano);
        setOrigem(`${p.provedor}, ${p.tentativas} tentativa(s), ${p.segundos}s`);
        anotar(p.conferencia.ok ? 'Pronto.' : 'Parei no limite de tentativas. Este é o melhor layout, mas ainda precisa de ajuste.');
      }
    };

    try {
      await planejar(evento, travados, ia, aoReceber, controle.signal);
    } catch (e) {
      setFalha(controle.signal.aborted ? 'Geração cancelada.' : e instanceof Error ? e.message : 'Não deu pra gerar.');
    } finally {
      // Se não chegou ao fim, volta pro layout que estava na tela.
      if (!recebeuLayout) {
        setItens(antes.itens);
        setPlano(antes.plano);
        setOrigem(antes.origem);
      }
      setGerando(false);
      cancelar.current = null;
    }
  }

  function abrirExemplo(indice: number) {
    const exemplo = exemplos[indice];
    if (!exemplo) return;
    setEvento(exemplo.evento);
    setItens(exemplo.itens);
    setPlano(exemplo.plano);
    setOrigem(`Exemplo salvo. Feito com: ${exemplo.origem}`);
    setSelecionados([]);
    setPassos([]);
    setFalha('');
  }

  function adicionar(movelId: string) {
    const movel = evento.moveis.find((m) => m.id === movelId);
    if (!movel) return;
    const b = limites(evento.sala.pontos);
    const prefixo = movel.categoria === 'cadeira' ? 'C' : movel.categoria === 'estrutura' ? `${movel.nome} ` : 'M';
    const rotulos = new Set(itens.map((i) => i.rotulo));
    let n = 1;
    while (rotulos.has(`${prefixo}${n}`)) n++;
    const novo: Item = {
      id: `manual-${crypto.randomUUID()}`,
      rotulo: `${prefixo}${n}`,
      movelId,
      x: (b.x0 + b.x1) / 2,
      y: (b.y0 + b.y1) / 2,
      rotacao: 0,
      cadeiras: movel.lugares,
      lado: movel.categoria === 'mesa_redonda' ? 'volta' : movel.categoria === 'mesa_retangular' ? 'cima_e_baixo' : 'nenhum',
      travado: false,
    };
    setItens([...itens, novo]);
    setSelecionados([novo.id]);
  }

  function exportar() {
    // Tira as marcas de edição antes de desenhar a imagem.
    flushSync(() => {
      setSelecionados([]);
      setEditandoSala(false);
    });
    if (palco.current) exportarImagem(palco.current, evento, itens, errosAtuais.length);
  }

  function salvarArquivo() {
    const layout: LayoutSalvo = { nome: evento.nome, origem: origem || 'montado à mão', evento, plano, itens };
    const url = URL.createObjectURL(new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' }));
    baixar(url, `${nomeDeArquivo(evento.nome)}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="app">
      <header className="topo">
        <div>
          <h1>Salão IA</h1>
          <small>{ia === 'gemini' ? 'Gemini grátis: use só dados inventados' : 'protótipo de teste'}</small>
        </div>
        <div className="acoes">
          <select aria-label="Abrir um exemplo" value="" disabled={gerando || exemplos.length === 0} onChange={(e) => abrirExemplo(Number(e.target.value))}>
            <option value="" disabled>
              Exemplos prontos
            </option>
            {exemplos.map((x, i) => (
              <option key={x.nome} value={i}>
                {x.nome}
              </option>
            ))}
          </select>
          <button type="button" disabled={gerando || itens.length === 0} onClick={salvarArquivo}>
            Salvar arquivo
          </button>
          <button
            type="button"
            disabled={gerando || itens.length === 0}
            onClick={exportar}
          >
            Imagem pra montagem
          </button>
          <select aria-label="Qual IA usar" value={ia} disabled={gerando} onChange={(e) => setIa(e.target.value as EscolhaIA)}>
            <option value="gemini">Gemini 3.8 Flash{prontas.gemini ? '' : ' (falta a chave)'}</option>
            <option value="haiku">Haiku 5.5{prontas.claude ? ' (assinatura)' : ' (sem Claude Code)'}</option>
            <option value="sonnet">Sonnet 5.5{prontas.claude ? ' (assinatura)' : ' (sem Claude Code)'}</option>
            <option value="conversa">Conversa com o Claude</option>
          </select>
          {gerando ? (
            <button type="button" onClick={() => cancelar.current?.abort()}>
              Cancelar
            </button>
          ) : (
            <button type="button" className="principal" onClick={() => void gerar()}>
              {travados.length > 0 ? `Gerar (mantém ${travados.length} travado${travados.length > 1 ? 's' : ''})` : 'Gerar com IA'}
            </button>
          )}
        </div>
      </header>

      <Cadastro evento={evento} bloqueado={gerando} editandoSala={editandoSala} aoMudar={setEvento} aoEditarSala={setEditandoSala} />

      <main className="centro">
        <div className="ferramentas">
          <select aria-label="Adicionar móvel ao salão" value="" disabled={gerando} onChange={(e) => adicionar(e.target.value)}>
            <option value="" disabled>
              + Colocar móvel
            </option>
            {evento.moveis.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
          {escolhidos.length > 0 ? (
            <>
              <strong>{escolhidos.length === 1 ? escolhidos[0]!.rotulo : `${escolhidos.length} itens`}</strong>
              {mesas.length > 0 && (
                <span className="botoes">
                  <button type="button" aria-label="Tirar uma cadeira" disabled={gerando} onClick={() => mudarCadeiras(-1)}>
                    −
                  </button>
                  cadeiras
                  <button type="button" aria-label="Colocar uma cadeira" disabled={gerando} onClick={() => mudarCadeiras(1)}>
                    +
                  </button>
                </span>
              )}
              <button type="button" disabled={gerando} onClick={girar}>
                Girar (R)
              </button>
              <button
                type="button"
                disabled={gerando}
                onClick={() => {
                  const travar = !escolhidos.every((i) => i.travado);
                  mudarEscolhidos((i) => ({ ...i, travado: travar }));
                }}
              >
                {escolhidos.every((i) => i.travado) ? 'Destravar' : 'Travar'}
              </button>
              <button type="button" disabled={gerando || escolhidos.every((i) => i.travado)} onClick={remover}>
                Remover (Del)
              </button>
            </>
          ) : (
            <span className="dica">
              {editandoSala ? 'Arraste os círculos azuis pra mudar a sala.' : 'Arraste pra mover. Use Shift + clique pra escolher vários.'}
            </span>
          )}
        </div>
        <Salao
          evento={evento}
          itens={itens}
          comErro={comErro}
          selecionados={selecionados}
          bloqueado={gerando}
          editandoSala={editandoSala}
          palcoRef={palco}
          aoSelecionar={setSelecionados}
          aoMover={(ids, dx, dy) =>
            setItens((atuais) => atuais.map((i) => (ids.includes(i.id) && !i.travado ? { ...i, x: i.x + dx, y: i.y + dy } : i)))
          }
          aoMoverCanto={(indice, ponto) =>
            setEvento((e) => ({ ...e, sala: { ...e.sala, pontos: e.sala.pontos.map((p, i) => (i === indice ? ponto : p)) } }))
          }
        />
      </main>

      <Resultado
        evento={evento}
        itens={itens}
        plano={plano}
        origem={origem}
        conferencia={conferencia}
        passos={passos}
        gerando={gerando}
        falha={falha}
        aoMostrar={setSelecionados}
      />
    </div>
  );
}
