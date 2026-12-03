import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { arrumar } from '../compartilhado/arrumar.ts';
import { maximoDeCadeiras } from '../compartilhado/cena.ts';
import { conferir } from '../compartilhado/conferencia.ts';
import { arredondar, colarItens, definirGiro, dividirParede, girarJuntos, mudarCantos, redimensionarItem, tirarCanto } from '../compartilhado/edicao.ts';
import { conferirCadastro, contorno, limites } from '../compartilhado/geometria.ts';
import { planoSemGerador } from '../compartilhado/mesas.ts';
import { montar, numerar } from '../compartilhado/montador.ts';
import type { Etapa, Explicacao, Fixo, Item, Lado, Layout, Progresso } from '../compartilhado/tipos.ts';
import { buscarModelos, conversar, planejar, type MensagemDaConversa } from './api.ts';
import { Cadastro } from './componentes/Cadastro.tsx';
import { Conversa } from './componentes/Conversa.tsx';
import { Ferramentas, type AcoesDoLayout } from './componentes/Ferramentas.tsx';
import { Gerando } from './componentes/Gerando.tsx';
import { MeusEventos } from './componentes/MeusEventos.tsx';
import { Montagem } from './componentes/Montagem.tsx';
import { NADA, Planta, type Selecao } from './componentes/Planta.tsx';
import { Resumo } from './componentes/Resumo.tsx';
import { eventoNovo, useEditor, type Conteudo } from './estado.ts';
import { baixar, nomeDeArquivo } from './exportar.ts';
import { Icone, Marca, type NomeDoIcone } from './icones.tsx';

// O 3D é pesado, então só carrega quando alguém abre.
const Vista3D = lazy(() => import('./componentes/Vista3D.tsx'));

type Visao = 'planta' | '3d' | 'montagem';
const VISOES: { id: Visao; nome: string; icone: NomeDoIcone }[] = [
  { id: 'planta', nome: 'Planta', icone: 'planta' },
  { id: '3d', nome: '3D', icone: 'cubo' },
  { id: 'montagem', nome: 'Montagem', icone: 'lista' },
];

interface Proposta {
  itens: Item[];
  explicacao: Explicacao | null;
}
type Modo = { tipo: 'novo' } | { tipo: 'outra' } | { tipo: 'conversa' };
const TITULOS: Record<Modo['tipo'], string> = {
  novo: 'Montando o seu layout',
  outra: 'Criando outra proposta',
  conversa: 'Montando o que você pediu',
};

const CHAVE_CONVERSAS = 'eventos-hotel:conversas';
type Conversas = Record<string, MensagemDaConversa[]>;
function lerConversas(): Conversas {
  try {
    const lido = JSON.parse(localStorage.getItem(CHAVE_CONVERSAS) ?? '{}') as unknown;
    return lido && typeof lido === 'object' && !Array.isArray(lido) ? (lido as Conversas) : {};
  } catch {
    return {};
  }
}
const MAX_PROPOSTAS = 5;
/** As contas finais levam milésimos. Sem esta pausa, não daria pra ver o layout aparecer e ser conferido. */
const pausa = () => new Promise((r) => setTimeout(r, 1100));

export function App() {
  const editor = useEditor();
  const { evento, itens, explicacao, id } = editor.atual;
  const [visao, setVisao] = useState<Visao>('planta');
  const [selecao, setSelecao] = useState<Selecao>(NADA);
  const [editandoSala, setEditandoSala] = useState(false);
  const [mostrandoEventos, setMostrandoEventos] = useState(false);
  const [modelos, setModelos] = useState<Layout[]>([]);
  const [geracao, setGeracao] = useState<{ modo: Modo; etapa: Etapa; previa: Item[] | null } | null>(null);
  const [falha, setFalha] = useState('');
  const [ajustes, setAjustes] = useState<string[]>([]);
  const [conversas, setConversas] = useState<Conversas>(lerConversas);
  const [propostas, setPropostas] = useState<{ base: unknown; lista: Proposta[]; atual: number }>({ base: null, lista: [], atual: 0 });
  const cancelar = useRef<AbortController | null>(null);
  // Ctrl+C / Ctrl+V: o que foi copiado e quantas vezes já colou (cada colagem desloca mais um pouco).
  const copiados = useRef<{ itens: Item[]; vezes: number }>({ itens: [], vezes: 0 });

  useEffect(() => {
    // A tela pode abrir um instante antes do servidor terminar de subir. Tenta de novo por uns segundos.
    let parar = false;
    const tentar = (restam: number) => {
      buscarModelos().then(
        (lista) => {
          if (parar) return;
          setModelos(lista);
          setFalha((f) => (f.startsWith('Sem conexão') ? '' : f));
        },
        () => {
          if (parar) return;
          if (restam > 0) setTimeout(() => tentar(restam - 1), 1500);
          else setFalha('Sem conexão com o servidor. Dá pra editar, mas não pra gerar layouts.');
        },
      );
    };
    tentar(8);
    return () => {
      parar = true;
    };
  }, []);
  useEffect(() => () => cancelar.current?.abort(), []);

  // As contas só refazem quando muda algo que interfere nelas. Digitar o nome, por exemplo, não interfere.
  const base = useMemo(
    () => evento,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [evento.sala, evento.portas, evento.fixos, evento.moveis, evento.regras, evento.tipo, evento.pessoas, evento.lugaresSentados, evento.mesasEscolhidas, evento.espacamento],
  );
  const conferencia = useMemo(() => (itens.length > 0 ? conferir(base, itens) : null), [base, itens]);
  const problemasDoCadastro = useMemo(() => conferirCadastro(base), [base]);
  const [comErro, comAviso] = useMemo(() => {
    const ids = (nivel: string) => new Set(conferencia?.problemas.filter((p) => p.nivel === nivel).flatMap((p) => p.itens));
    return [ids('erro'), ids('aviso')];
  }, [conferencia]);
  const erros = conferencia?.problemas.filter((p) => p.nivel === 'erro').length ?? 0;

  const gerando = geracao !== null;
  const ids = selecao.tipo === 'itens' ? selecao.ids : [];
  const escolhidos = itens.filter((i) => ids.includes(i.id));
  const travados = itens.filter((i) => i.travado);
  // Propostas feitas pra outro salão ou outra quantidade de pessoas não valem mais.
  const listaDePropostas = propostas.base === base ? propostas.lista : [];

  const mudarItens = (novos: Item[], grupo = '') => {
    setAjustes([]);
    editor.mudar({ itens: novos }, grupo);
  };
  const mudarEscolhidos = (mudar: (i: Item) => Item, grupo = '') => mudarItens(itens.map((i) => (ids.includes(i.id) ? mudar(i) : i)), grupo);
  const mexer = (dx: number, dy: number) => {
    const mover = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: arredondar(p.x + dx, 0.01), y: arredondar(p.y + dy, 0.01) });
    if (selecao.tipo === 'itens') mudarEscolhidos((i) => (i.travado ? i : mover(i)), 'setas');
    else if (selecao.tipo === 'fixo') editor.mudarEvento({ ...evento, fixos: evento.fixos.map((f) => (f.id === selecao.id ? mover(f) : f)) }, 'setas');
    else {
      const portas = evento.portas.map((p) => (p.id === selecao.id ? { ...p, posicao: Math.max(0, p.posicao + dx + dy) } : p));
      editor.mudarEvento(mudarCantos(evento, evento.sala.pontos, portas), 'setas');
    }
  };

  const acoes: AcoesDoLayout = {
    girar(graus = 15) {
      // Vários itens giram juntos, em volta do centro comum. Mesa redonda não muda de ângulo.
      if (selecao.tipo === 'itens') mudarItens(girarJuntos(evento, itens, ids, graus), 'girar');
      if (selecao.tipo === 'fixo') {
        const girar = (f: Fixo): Fixo => (f.redondo ? f : { ...f, rotacao: (((f.rotacao + graus) % 360) + 360) % 360 });
        editor.mudarEvento({ ...evento, fixos: evento.fixos.map((f) => (f.id === selecao.id ? girar(f) : f)) }, 'girar');
      }
    },
    mudarTamanho(largura, profundidade) {
      const item = escolhidos[0];
      if (!item) return;
      const novos = redimensionarItem(evento, itens, item.id, largura, profundidade);
      if (novos) mudarItens(novos);
    },
    mudarGiro(graus) {
      if (selecao.tipo === 'itens') mudarItens(definirGiro(itens, ids, graus));
      else if (selecao.tipo === 'fixo') editor.mudarEvento({ ...evento, fixos: evento.fixos.map((f) => (f.id === selecao.id ? { ...f, rotacao: (((graus % 360) + 360) % 360) } : f)) });
    },
    travar() {
      const travar = !escolhidos.every((i) => i.travado);
      mudarEscolhidos((i) => ({ ...i, travado: travar }));
    },
    duplicar() {
      if (escolhidos.length === 0) return;
      const copias = escolhidos.map((i) => ({ ...i, id: `manual-${crypto.randomUUID()}`, rotulo: '', grupo: '', x: i.x + 0.5, y: i.y + 0.5, travado: false }));
      mudarItens(numerar([...itens, ...copias], evento));
      setSelecao({ tipo: 'itens', ids: copias.map((c) => c.id) });
    },
    remover() {
      if (selecao.tipo === 'itens') mudarItens(itens.filter((i) => i.travado || !ids.includes(i.id)));
      else if (selecao.tipo === 'porta') editor.mudarEvento({ ...evento, portas: evento.portas.filter((p) => p.id !== selecao.id) });
      else editor.mudarEvento({ ...evento, fixos: evento.fixos.filter((f) => f.id !== selecao.id) });
      setSelecao(NADA);
    },
    mudarCadeiras(quantas) {
      mudarEscolhidos((i) => {
        const movel = evento.moveis.find((m) => m.id === i.movelId);
        if (!movel || movel.lugares === 0) return i;
        // Uma mesa que estava sem cadeiras precisa de um lado pra recebê-las.
        const lado: Lado = i.lado === 'nenhum' ? 'volta' : i.lado;
        return { ...i, lado, cadeiras: Math.max(0, Math.min(maximoDeCadeiras({ ...i, lado }, movel), i.cadeiras + quantas)) };
      }, 'cadeiras');
    },
    mudarLado(lado) {
      mudarEscolhidos((i) => {
        const movel = evento.moveis.find((m) => m.id === i.movelId);
        return movel && movel.lugares > 0 ? { ...i, lado, cadeiras: Math.min(i.cadeiras, maximoDeCadeiras({ ...i, lado }, movel)) } : i;
      });
    },
    alinhar(eixo) {
      const media = escolhidos.reduce((s, i) => s + i[eixo], 0) / escolhidos.length;
      mudarEscolhidos((i) => (i.travado ? i : { ...i, [eixo]: arredondar(media) }));
    },
    distribuir() {
      const b = limites(escolhidos);
      const eixo = b.x1 - b.x0 >= b.y1 - b.y0 ? 'x' : 'y';
      const ordem = [...escolhidos].sort((p, q) => p[eixo] - q[eixo]);
      const primeiro = ordem[0]![eixo];
      const passo = (ordem.at(-1)![eixo] - primeiro) / (ordem.length - 1);
      mudarEscolhidos((i) => (i.travado ? i : { ...i, [eixo]: arredondar(primeiro + passo * ordem.indexOf(i), 0.01) }));
    },
  };

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (gerando || mostrandoEventos || visao !== 'planta') return;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      const tecla = e.key.toLowerCase();
      const atalho = (fazer: () => void) => {
        e.preventDefault();
        fazer();
      };
      if (e.ctrlKey || e.metaKey) {
        if (tecla === 'z') atalho(e.shiftKey ? editor.refazer : editor.desfazer);
        else if (tecla === 'y') atalho(editor.refazer);
        else if (editandoSala) return;
        else if (tecla === 'd') atalho(acoes.duplicar);
        else if (tecla === 'c' && escolhidos.length > 0) atalho(() => (copiados.current = { itens: escolhidos, vezes: 0 }));
        else if (tecla === 'v' && copiados.current.itens.length > 0)
          atalho(() => {
            copiados.current.vezes++;
            const novos = colarItens(copiados.current.itens, 0.5 * copiados.current.vezes);
            mudarItens(numerar([...itens, ...novos], evento));
            setSelecao({ tipo: 'itens', ids: novos.map((n) => n.id) });
          });
        else if (tecla === 'a') atalho(() => setSelecao({ tipo: 'itens', ids: itens.map((i) => i.id) }));
        return;
      }
      if (tecla === 'escape') {
        setSelecao(NADA);
        setEditandoSala(false);
        return;
      }
      const temAlgo = selecao.tipo !== 'itens' || escolhidos.length > 0;
      if (e.altKey || editandoSala || !temAlgo) return;
      const passo = e.shiftKey ? 0.5 : 0.05;
      if (tecla === 'r') acoes.girar(e.shiftKey ? -15 : 15);
      else if (tecla === 'delete') acoes.remover();
      else if (tecla === 'arrowleft') atalho(() => mexer(-passo, 0));
      else if (tecla === 'arrowright') atalho(() => mexer(passo, 0));
      else if (tecla === 'arrowup') atalho(() => mexer(0, -passo));
      else if (tecla === 'arrowdown') atalho(() => mexer(0, passo));
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  });

  async function gerar(modo: Modo) {
    const controle = new AbortController();
    cancelar.current = controle;
    const anteriores = modo.tipo === 'outra' ? guardarProposta() : [];
    setGeracao({ modo, etapa: 'preparando', previa: null });
    setVisao('planta');
    setEditandoSala(false);
    setSelecao(NADA);
    setFalha('');

    const aoReceber = async (p: Progresso) => {
      if (p.tipo === 'etapa' && p.etapa === 'refazendo') setGeracao((g) => g && { ...g, etapa: p.etapa, previa: null });
      // O retoque aparece no final, depois da pausa da conferência.
      else if (p.tipo === 'etapa' && p.etapa !== 'ajustando') setGeracao((g) => g && { ...g, etapa: p.etapa });
      if (p.tipo === 'previa') {
        setGeracao((g) => g && { ...g, etapa: 'conferindo', previa: p.itens });
        await pausa();
      }
      if (p.tipo === 'fim') {
        setGeracao((g) => g && { ...g, etapa: 'ajustando', previa: p.itens });
        await pausa();
        // A pessoa pode ter cancelado durante a pausa.
        if (controle.signal.aborted) return;
      }
      if (p.tipo === 'falha') setFalha(p.mensagem);
      if (p.tipo === 'fim') {
        editor.mudar({ itens: p.itens, explicacao: p.explicacao });
        setAjustes(p.ajustes);
        const nova = { itens: p.itens, explicacao: p.explicacao };
        const lista = [...anteriores, nova].slice(-MAX_PROPOSTAS);
        setPropostas({ base, lista, atual: lista.length - 1 });
        if (!p.conferencia.ok) setFalha('Este é o melhor layout que encontrei, mas ainda há pontos pra corrigir. Veja a lista abaixo.');
      }
    };
    try {
      await planejar(
        {
          evento,
          travados,
          evitar: anteriores.flatMap((p) => (p.explicacao ? [p.explicacao.resumo.slice(0, 1000)] : [])),
        },
        aoReceber,
        controle.signal,
      );
    } catch (e) {
      if (!controle.signal.aborted) setFalha(e instanceof Error ? e.message : 'Não deu pra gerar. Tente de novo.');
    } finally {
      setGeracao(null);
      cancelar.current = null;
    }
  }

  /** Guarda o que foi editado na proposta atual antes de sair dela. */
  function guardarProposta(): Proposta[] {
    return listaDePropostas.map((p, i) => (i === propostas.atual ? { itens, explicacao } : p));
  }

  function verProposta(indice: number) {
    const lista = guardarProposta();
    const escolhida = lista[indice];
    if (!escolhida || indice === propostas.atual) return;
    setPropostas({ base, lista, atual: indice });
    setSelecao(NADA);
    setAjustes([]);
    editor.mudar(escolhida);
  }

  function corrigir() {
    const r = arrumar(evento, itens, true);
    if (r.ajustes.length > 0) editor.mudar({ itens: r.itens });
    setAjustes(r.ajustes);
    setSelecao(NADA);
    setFalha(
      r.conferencia.ok
        ? ''
        : r.ajustes.length > 0
          ? 'Corrigi uma parte. O resto precisa de mais espaço, menos lugares ou um ajuste seu.'
          : 'Não achei uma correção automática. Tente mover os itens destacados, usar menos lugares ou gerar outra proposta.',
    );
  }

  /** Monta as mesas escolhidas aqui mesmo, sem o gerador. Mantém o que está travado. */
  function montarSemGerador() {
    const plano = planoSemGerador(evento);
    if (!plano) return;
    const r = arrumar(evento, montar(plano, evento, travados));
    editor.mudar({ itens: r.itens, explicacao: { resumo: plano.resumo, decisoes: plano.decisoes, avisos: [] } });
    setAjustes(r.ajustes);
    setSelecao(NADA);
    setVisao((v) => (v === 'montagem' ? 'planta' : v));
    setFalha(r.conferencia.ok ? '' : 'Montei o que coube. Veja ao lado o que falta: menos mesas, mesas menores ou mais espaço resolvem.');
  }

  function adicionar(movelId: string) {
    const movel = evento.moveis.find((m) => m.id === movelId);
    if (!movel) return;
    const b = limites(contorno(evento.sala.pontos));
    const lado: Lado = movel.lugares === 0 ? 'nenhum' : movel.categoria === 'mesa_redonda' || movel.largura <= 1 ? 'volta' : 'cima_e_baixo';
    const novo: Item = {
      id: `manual-${crypto.randomUUID()}`,
      rotulo: '',
      grupo: '',
      movelId,
      x: arredondar((b.x0 + b.x1) / 2),
      y: arredondar((b.y0 + b.y1) / 2),
      rotacao: 0,
      cadeiras: lado === 'nenhum' ? 0 : maximoDeCadeiras({ lado }, movel),
      lado,
      travado: false,
    };
    mudarItens(numerar([...itens, novo], evento));
    setSelecao({ tipo: 'itens', ids: [novo.id] });
  }

  /** Começa limpo ao trocar de evento. */
  function trocarEvento(fazer: () => void) {
    fazer();
    setSelecao(NADA);
    setEditandoSala(false);
    setAjustes([]);
    setFalha('');
    setPropostas({ base: null, lista: [], atual: 0 });
    setMostrandoEventos(false);
  }

  function salvarArquivo() {
    const layout: Layout = { nome: evento.nome || 'Evento', evento, explicacao, itens };
    const url = URL.createObjectURL(new Blob([JSON.stringify(layout, null, 1)], { type: 'application/json' }));
    baixar(url, `${nomeDeArquivo(evento.nome)}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Guarda a conversa de um evento, neste navegador. */
  function mudarConversa(documento: string, mensagens: MensagemDaConversa[]) {
    setConversas((atual) => {
      const nova = { ...atual, [documento]: mensagens.slice(-60) };
      if (mensagens.length === 0) delete nova[documento];
      try {
        localStorage.setItem(CHAVE_CONVERSAS, JSON.stringify(nova));
      } catch {
        // Sem espaço: a conversa continua na tela, só não fica salva.
      }
      return nova;
    });
  }

  /** Manda a mensagem pro assistente. Ele responde, pergunta ou monta o layout. */
  async function falarComAssistente(texto: string) {
    const documento = id;
    const historico = conversas[documento] ?? [];
    const comPergunta: MensagemDaConversa[] = [...historico, { papel: 'pessoa', texto }];
    mudarConversa(documento, comPergunta);
    const controle = new AbortController();
    cancelar.current = controle;
    setGeracao({ modo: { tipo: 'conversa' }, etapa: 'preparando', previa: null });
    setVisao((v) => (v === 'montagem' ? 'planta' : v));
    setEditandoSala(false);
    setSelecao(NADA);
    setFalha('');
    let resposta = null as MensagemDaConversa | null;
    try {
      await conversar(
        { evento, itens, historico, mensagem: texto },
        (l) => {
          if (l.tipo === 'etapa') setGeracao((g) => g && { ...g, etapa: l.etapa });
          else if (l.tipo === 'previa') setGeracao((g) => g && { ...g, previa: l.itens });
          else if (l.tipo === 'falha') resposta = { papel: 'assistente', texto: l.mensagem, erro: true };
          else if (l.tipo === 'conversa') {
            const r = l.resultado;
            if (r.tipo === 'layout') {
              // Mesmo salão: a planta baixa de fundo continua.
              const mesmoSalao = JSON.stringify(r.evento.sala.pontos) === JSON.stringify(evento.sala.pontos);
              const novoEvento = mesmoSalao ? { ...r.evento, sala: { ...r.evento.sala, planta: evento.sala.planta } } : r.evento;
              editor.mudar({ evento: novoEvento, itens: r.itens, explicacao: r.explicacao });
              setAjustes(r.ajustes);
            }
            resposta = { papel: 'assistente', texto: r.mensagem, perguntas: r.perguntas, montou: r.tipo === 'layout' };
          }
        },
        controle.signal,
      );
    } catch (e) {
      resposta = controle.signal.aborted
        ? { papel: 'assistente', texto: 'Cancelado.', erro: true }
        : { papel: 'assistente', texto: e instanceof Error ? e.message : 'Não deu pra responder. Tente de novo.', erro: true };
    } finally {
      setGeracao(null);
      cancelar.current = null;
    }
    if (resposta) mudarConversa(documento, [...comPergunta, resposta]);
  }

  return (
    <div className="app" data-visao={visao}>
      <header className="topo">
        <div className="identidade">
          <Marca />
          <b>Eventos Hotel</b>
          <button type="button" className="trocar-evento" disabled={gerando} onClick={() => setMostrandoEventos(true)}>
            <Icone nome="pasta" />
            <span>{evento.nome || 'Sem nome'}</span>
          </button>
        </div>
        <nav className="alternar" aria-label="Formas de ver o evento">
          {VISOES.map((v) => (
            <button key={v.id} type="button" aria-pressed={visao === v.id} disabled={gerando} onClick={() => setVisao(v.id)}>
              <Icone nome={v.icone} /> {v.nome}
            </button>
          ))}
        </nav>
        <div className="topo-acoes">
          <button type="button" className="so-icone" aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" disabled={gerando || !editor.podeDesfazer} onClick={editor.desfazer}>
            <Icone nome="desfazer" />
          </button>
          <button type="button" className="so-icone" aria-label="Refazer (Ctrl+Y)" title="Refazer (Ctrl+Y)" disabled={gerando || !editor.podeRefazer} onClick={editor.refazer}>
            <Icone nome="refazer" />
          </button>
          <button type="button" className="so-icone" aria-label="Salvar arquivo" title="Salvar arquivo" disabled={gerando} onClick={salvarArquivo}>
            <Icone nome="baixar" />
          </button>
          <button type="button" className="principal" disabled={gerando || problemasDoCadastro.length > 0} onClick={() => void gerar({ tipo: 'novo' })}>
            {itens.length === 0 ? 'Gerar layout' : travados.length > 0 ? `Gerar (mantém ${travados.length})` : 'Gerar de novo'}
          </button>
        </div>
      </header>
      {editor.semEspaco && (
        <p className="faixa erro sem-espaco" role="alert">
          <span>O navegador ficou sem espaço pra salvar. Use Salvar arquivo pra não perder o evento e apague os eventos antigos.</span>
        </p>
      )}

      {visao === 'montagem' ? (
        <main className="centro">
          <Montagem key={id} id={id} evento={evento} itens={itens} erros={erros} />
        </main>
      ) : (
        <>
          <Cadastro
            key={id}
            evento={evento}
            bloqueado={gerando}
            editandoSala={editandoSala}
            selecao={selecao}
            aoMudar={editor.mudarEvento}
            aoMontarSemGerador={montarSemGerador}
            aoTrocarSalao={(novo) => {
              // Salão novo: o layout antigo não cabe nele, então começa vazio.
              editor.mudar({ evento: novo, itens: [], explicacao: null });
              setSelecao(NADA);
              setAjustes([]);
            }}
            aoEditarSala={(editando) => {
              setEditandoSala(editando);
              setSelecao(NADA);
              if (editando) setVisao('planta');
            }}
            aoSelecionar={setSelecao}
          />
          <main className="centro">
            {visao === '3d' ? (
              <Suspense fallback={<p className="aviso-3d">Abrindo o salão em 3D...</p>}>
                <Vista3D evento={base} itens={itens} aoMudarPiso={(piso) => editor.mudarEvento({ ...evento, sala: { ...evento.sala, piso } })} />
              </Suspense>
            ) : (
              <>
                <Ferramentas
                  evento={evento}
                  escolhidos={escolhidos}
                  selecao={selecao}
                  bloqueado={gerando}
                  editandoSala={editandoSala}
                  acoes={acoes}
                  aoAdicionar={adicionar}
                  aoTerminarSala={() => setEditandoSala(false)}
                />
                <Planta
                  key={id}
                  evento={evento}
                  itens={geracao?.previa ?? (geracao?.modo.tipo === 'novo' ? travados : itens)}
                  comErro={gerando ? undefined : comErro}
                  comAviso={gerando ? undefined : comAviso}
                  selecao={selecao}
                  somenteVer={gerando}
                  editandoSala={editandoSala}
                  aoSelecionar={setSelecao}
                  aoMover={(movidos, dx, dy) =>
                    mudarItens(itens.map((i) => (movidos.includes(i.id) && !i.travado ? { ...i, x: arredondar(i.x + dx, 0.01), y: arredondar(i.y + dy, 0.01) } : i)))
                  }
                  aoMudarEvento={editor.mudarEvento}
                  aoDividirParede={(i) => editor.mudarEvento(dividirParede(evento, i))}
                  aoTirarCanto={(i) => editor.mudarEvento(tirarCanto(evento, i))}
                  aoRedimensionar={(itemId, largura, profundidade, centro) => {
                    const novos = redimensionarItem(evento, itens, itemId, largura, profundidade, centro);
                    if (novos) mudarItens(novos);
                  }}
                  aoGirar={(girados, graus, centro) => mudarItens(girarJuntos(evento, itens, girados, graus, centro))}
                >
                  {geracao && <Gerando etapa={geracao.etapa} titulo={TITULOS[geracao.modo.tipo]} comPrevia={geracao.previa !== null} aoCancelar={() => cancelar.current?.abort()} />}
                </Planta>
                {!editandoSala && (
                  <div className="rodape">
                    {itens.length > 0 && listaDePropostas.length > 0 && (
                      <div className="propostas" role="group" aria-label="Propostas">
                        {listaDePropostas.map((_, i) => (
                          <button key={i} type="button" aria-pressed={i === propostas.atual} disabled={gerando} onClick={() => verProposta(i)}>
                            Proposta {i + 1}
                          </button>
                        ))}
                        <button type="button" disabled={gerando || problemasDoCadastro.length > 0} onClick={() => void gerar({ tipo: 'outra' })}>
                          <Icone nome="outra" tamanho={16} /> Ver outra
                        </button>
                      </div>
                    )}
                    <Conversa
                      key={id}
                      mensagens={conversas[id] ?? []}
                      ocupado={geracao?.modo.tipo === 'conversa'}
                      bloqueio={
                        gerando && geracao?.modo.tipo !== 'conversa'
                          ? 'Espere o layout terminar de gerar.'
                          : problemasDoCadastro.length > 0
                            ? `Antes, corrija no cadastro: ${problemasDoCadastro[0]}`
                            : undefined
                      }
                      aoEnviar={(texto) => void falarComAssistente(texto)}
                      aoLimpar={() => mudarConversa(id, [])}
                    />
                  </div>
                )}
              </>
            )}
          </main>
          <Resumo
            evento={evento}
            itens={itens}
            explicacao={explicacao}
            conferencia={conferencia}
            problemasDoCadastro={problemasDoCadastro}
            ajustes={ajustes}
            falha={falha}
            ocupado={gerando}
            aoMostrar={(mostrar) => {
              setVisao('planta');
              setSelecao({ tipo: 'itens', ids: mostrar });
            }}
            aoCorrigir={corrigir}
            aoFecharFalha={() => setFalha('')}
          />
        </>
      )}

      {mostrandoEventos && (
        <MeusEventos
          documentos={editor.documentos}
          aberto={id}
          modelos={modelos}
          aoAbrir={(escolhido) => trocarEvento(() => editor.abrir(escolhido))}
          // Um evento novo aproveita o salão, as regras e o estoque do evento aberto.
          aoCriar={(conteudo: Conteudo | null) => trocarEvento(() => editor.criar(conteudo ?? eventoNovo(evento)))}
          aoApagar={(escolhido) => {
            if (escolhido === id) trocarEvento(() => editor.apagar(escolhido));
            else editor.apagar(escolhido);
          }}
          aoFechar={() => setMostrandoEventos(false)}
        />
      )}
    </div>
  );
}
