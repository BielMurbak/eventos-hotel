import { useMemo, useRef, useState } from 'react';
import { conferir } from '../../compartilhado/conferencia.ts';
import { etapasDoEvento, proximaEtapa, type IdDaEtapa } from '../../compartilhado/etapas.ts';
import { area, conferirCadastro, contorno } from '../../compartilhado/geometria.ts';
import { dataPorExtenso } from '../../compartilhado/montagem.ts';
import { NOMES_TIPO } from '../../compartilhado/padroes.ts';
import type { Layout } from '../../compartilhado/tipos.ts';
import { doLayout, lerArquivo, type Conteudo, type Documento } from '../estado.ts';
import { Icone, type NomeDoIcone } from '../icones.tsx';
import type { Permissoes } from '../perfil.ts';
import { useSaloes } from '../saloes.ts';
import { Etapas } from './Etapas.tsx';
import { Miniatura } from './MeusEventos.tsx';

/** Pra onde abrir o evento: uma etapa, ou direto no estoque de móveis. */
export type Destino = IdDaEtapa | 'estoque';

interface Props {
  nomeDoPerfil: string;
  descricaoDoPerfil: string;
  permissoes: Permissoes;
  documentos: Documento[];
  aberto: string;
  modelos: Layout[];
  /** Abre o evento numa etapa. */
  aoAbrir: (id: string, destino: Destino) => void;
  /** Cria um evento (do zero, de um modelo ou de um arquivo) e abre no cadastro. */
  aoCriar: (conteudo: Conteudo | null) => void;
  aoVerTodos: () => void;
}

/** Quantos eventos aparecem na tela inicial. O resto fica em "Todos os eventos". */
const RECENTES = 6;

/** A primeira tela: o que fazer agora, o evento em andamento, os outros eventos e os módulos. */
export function Inicio({ nomeDoPerfil, descricaoDoPerfil, permissoes, documentos, aberto, modelos, aoAbrir, aoCriar, aoVerTodos }: Props) {
  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState('');
  const { saloes } = useSaloes();
  const soVer = !permissoes.editarLayout;

  const recentes = useMemo(() => {
    const ordem = [...documentos].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
    // O evento aberto vem primeiro, mesmo que outro tenha sido mexido depois.
    const atual = ordem.find((d) => d.id === aberto);
    return (atual ? [atual, ...ordem.filter((d) => d !== atual)] : ordem).slice(0, RECENTES).map((d) => {
      const etapas = etapasDoEvento(d.evento, d.itens, d.itens.length > 0 ? conferir(d.evento, d.itens) : null, conferirCadastro(d.evento));
      return { documento: d, etapas, proxima: proximaEtapa(etapas) };
    });
  }, [documentos, aberto]);
  const destaque = recentes[0];
  const outros = recentes.slice(1);

  const abrirArquivo = async (escolhido: File | undefined) => {
    if (!escolhido) return;
    try {
      setErro('');
      aoCriar(await lerArquivo(escolhido));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não deu pra abrir este arquivo.');
    }
  };

  // A equipe de montagem vai direto pra folha; quem edita, pra próxima etapa que falta.
  const etapaAoAbrir = (proxima: IdDaEtapa): IdDaEtapa => (soVer ? 'conferencia' : proxima);
  const totalDeMoveis = destaque?.documento.evento.moveis.length ?? 0;

  const modulos: { id: string; icone: NomeDoIcone; titulo: string; texto: string; fazer: () => void; mostrar: boolean }[] = [
    {
      id: 'eventos',
      icone: 'pasta',
      titulo: 'Eventos',
      texto: `${documentos.length} ${documentos.length === 1 ? 'evento salvo' : 'eventos salvos'}`,
      fazer: aoVerTodos,
      mostrar: true,
    },
    {
      id: 'saloes',
      icone: 'salao',
      titulo: 'Salões',
      texto: saloes.length > 0 ? `${saloes.length} em Meus salões` : 'Importe a planta ou desenhe o salão',
      fazer: () => destaque && aoAbrir(destaque.documento.id, 'salao'),
      mostrar: permissoes.editarSalao,
    },
    {
      id: 'estoque',
      icone: 'caixa',
      titulo: 'Estoque de móveis',
      texto: permissoes.editarEstoque ? `${totalDeMoveis} tipos de móveis cadastrados` : `${totalDeMoveis} tipos (só o gerente muda)`,
      fazer: () => destaque && aoAbrir(destaque.documento.id, 'estoque'),
      mostrar: permissoes.editarEvento,
    },
    {
      id: 'folhas',
      icone: 'lista',
      titulo: 'Folhas de montagem',
      texto: 'Imprimir, baixar a imagem ou mandar no WhatsApp',
      fazer: () => destaque && aoAbrir(destaque.documento.id, 'conferencia'),
      mostrar: true,
    },
  ];

  return (
    <main className="inicio">
      <div className="inicio-conteudo">
        <section className="inicio-abertura">
          <div>
            <small>Você está como {nomeDoPerfil}</small>
            <h1>{soVer ? 'Qual evento vamos montar?' : 'O que vamos organizar hoje?'}</h1>
            <p>{descricaoDoPerfil}</p>
          </div>
          <div className="botoes">
            {permissoes.criarEventos && (
              <button type="button" className="principal" onClick={() => aoCriar(null)}>
                <Icone nome="mais" /> Novo evento
              </button>
            )}
            <button type="button" onClick={() => arquivo.current?.click()}>
              <Icone nome="abrir" /> Abrir arquivo
            </button>
            <button type="button" onClick={aoVerTodos}>
              <Icone nome="pasta" /> Todos os eventos
            </button>
            <input
              ref={arquivo}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                void abrirArquivo(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </section>
        {erro && (
          <p className="faixa erro" role="alert">
            <span>{erro}</span>
          </p>
        )}

        {destaque && (
          <section className="inicio-destaque" aria-labelledby="titulo-destaque">
            <button type="button" className="inicio-miniatura" aria-label={`Abrir ${destaque.documento.evento.nome}`} onClick={() => aoAbrir(destaque.documento.id, etapaAoAbrir(destaque.proxima.id))}>
              <Miniatura evento={destaque.documento.evento} itens={destaque.documento.itens} />
            </button>
            <div className="inicio-destaque-texto">
              <small>Continuar de onde parou</small>
              <h2 id="titulo-destaque">{destaque.documento.evento.nome || 'Sem nome'}</h2>
              <p>
                {[
                  dataPorExtenso(destaque.documento.evento.data),
                  NOMES_TIPO[destaque.documento.evento.tipo],
                  destaque.documento.evento.sala.nome,
                  `${destaque.documento.evento.pessoas} pessoas`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <Etapas grande etapas={destaque.etapas} atual={soVer ? 'conferencia' : destaque.proxima.id} aoEscolher={(e) => aoAbrir(destaque.documento.id, soVer ? 'conferencia' : e)} />
              <button type="button" className="principal" onClick={() => aoAbrir(destaque.documento.id, etapaAoAbrir(destaque.proxima.id))}>
                {soVer ? 'Ver a folha de montagem' : destaque.proxima.situacao === 'feita' ? 'Exportar a folha de montagem' : `Continuar: ${destaque.proxima.nome}`}
                <Icone nome="seta" />
              </button>
            </div>
          </section>
        )}

        <section aria-labelledby="titulo-modulos">
          <h2 id="titulo-modulos">Módulos</h2>
          <div className="modulos">
            {modulos
              .filter((m) => m.mostrar)
              .map((m) => (
                <button key={m.id} type="button" className="modulo" onClick={m.fazer}>
                  <Icone nome={m.icone} tamanho={22} />
                  <b>{m.titulo}</b>
                  <small>{m.texto}</small>
                </button>
              ))}
          </div>
        </section>

        {outros.length > 0 && (
          <section aria-labelledby="titulo-outros">
            <h2 id="titulo-outros">Outros eventos</h2>
            <div className="cartoes">
              {outros.map(({ documento: d, etapas, proxima }) => (
                <div className="evento-cartao" key={d.id}>
                  <button type="button" className="evento-abrir" onClick={() => aoAbrir(d.id, etapaAoAbrir(proxima.id))}>
                    <Miniatura evento={d.evento} itens={d.itens} />
                    <strong>{d.evento.nome || 'Sem nome'}</strong>
                    <small>{dataPorExtenso(d.evento.data) || NOMES_TIPO[d.evento.tipo]}</small>
                    <span className="pontos-das-etapas" aria-label={etapas.map((e) => `${e.nome}: ${e.detalhe}`).join('. ')}>
                      {etapas.map((e) => (
                        <i key={e.id} data-situacao={e.situacao} />
                      ))}
                      <em>{proxima.situacao === 'feita' ? 'Pronto' : `Falta: ${proxima.nome}`}</em>
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {permissoes.criarEventos && modelos.length > 0 && (
          <section aria-labelledby="titulo-modelos">
            <h2 id="titulo-modelos">Começar por um modelo pronto</h2>
            <div className="cartoes">
              {modelos.map((m) => (
                <div className="evento-cartao" key={m.nome}>
                  <button type="button" className="evento-abrir" onClick={() => aoCriar(doLayout(m))}>
                    <Miniatura evento={m.evento} itens={m.itens} />
                    <strong>{m.nome}</strong>
                    <small>
                      {NOMES_TIPO[m.evento.tipo]}, {m.evento.pessoas} pessoas, {Math.round(area(contorno(m.evento.sala.pontos)))} m²
                    </small>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        <p className="dica">Os eventos ficam salvos só neste navegador. Pra levar pra outro computador, use Salvar arquivo.</p>
      </div>
    </main>
  );
}
