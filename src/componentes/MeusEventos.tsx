import { useEffect, useRef, useState } from 'react';
import { area, contorno } from '../../compartilhado/geometria.ts';
import { dataPorExtenso, desenhoDaSala } from '../../compartilhado/montagem.ts';
import { NOMES_TIPO } from '../../compartilhado/padroes.ts';
import type { Evento, Item, Layout } from '../../compartilhado/tipos.ts';
import { CORES } from '../cores.ts';
import { doLayout, lerArquivo, type Conteudo, type Documento } from '../estado.ts';
import { Icone } from '../icones.tsx';

/** Desenho pequeno do salão com os móveis. */
export function Miniatura({ evento, itens }: { evento: Evento; itens: Item[] }) {
  const { caminho, caixa } = desenhoDaSala(evento.sala.pontos);
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  return (
    <svg className="miniatura" viewBox={caixa} aria-hidden="true">
      <path d={caminho} fill={CORES.piso} stroke={CORES.parede} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {itens.map((i) => {
        const m = moveis.get(i.movelId);
        if (!m) return null;
        const fundo = m.categoria !== 'estrutura' ? CORES.mesaBorda : m.circulavel ? CORES.pista : CORES.foco;
        if (m.categoria === 'mesa_redonda') return <circle key={i.id} cx={i.x} cy={i.y} r={m.largura / 2} fill={fundo} />;
        return (
          <rect
            key={i.id}
            x={i.x - m.largura / 2}
            y={i.y - m.profundidade / 2}
            width={m.largura}
            height={m.profundidade}
            fill={fundo}
            transform={`rotate(${i.rotacao} ${i.x} ${i.y})`}
          />
        );
      })}
    </svg>
  );
}

interface Props {
  documentos: Documento[];
  aberto: string;
  modelos: Layout[];
  /** Pode criar, duplicar e apagar. Sem isto, só abre. */
  podeCriar: boolean;
  aoAbrir: (id: string) => void;
  aoCriar: (conteudo: Conteudo | null) => void;
  aoApagar: (id: string) => void;
  aoFechar: () => void;
}

export function MeusEventos({ documentos, aberto, modelos, podeCriar, aoAbrir, aoCriar, aoApagar, aoFechar }: Props) {
  const janela = useRef<HTMLDialogElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const [apagando, setApagando] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    janela.current?.showModal();
  }, []);

  const importar = async (escolhido: File | undefined) => {
    if (!escolhido) return;
    try {
      aoCriar(await lerArquivo(escolhido));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não deu pra abrir este arquivo.');
    }
  };

  const ordenados = [...documentos].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  return (
    <dialog
      ref={janela}
      className="janela"
      aria-labelledby="titulo-eventos"
      onClose={aoFechar}
      onClick={(e) => {
        if (e.target === janela.current) janela.current?.close();
      }}
    >
      <div className="janela-corpo">
        <header>
          <h2 id="titulo-eventos">Meus eventos</h2>
          <button type="button" className="so-icone" aria-label="Fechar" onClick={() => janela.current?.close()}>
            <Icone nome="fechar" />
          </button>
        </header>
        <div className="botoes">
          {podeCriar && (
            <button type="button" className="principal" onClick={() => aoCriar(null)}>
              <Icone nome="mais" /> Novo evento
            </button>
          )}
          <button type="button" onClick={() => arquivo.current?.click()}>
            <Icone nome="abrir" /> Abrir arquivo
          </button>
          <input
            ref={arquivo}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void importar(e.target.files?.[0]);
              // Deixa escolher o mesmo arquivo de novo.
              e.target.value = '';
            }}
          />
        </div>
        {erro && <p className="faixa erro" role="alert"><span>{erro}</span></p>}

        <div className="cartoes">
          {ordenados.map((d) => (
            <div className="evento-cartao" key={d.id} data-aberto={d.id === aberto}>
              <button type="button" className="evento-abrir" onClick={() => aoAbrir(d.id)}>
                <Miniatura evento={d.evento} itens={d.itens} />
                <strong>{d.evento.nome || 'Sem nome'}</strong>
                <small>{dataPorExtenso(d.evento.data) || NOMES_TIPO[d.evento.tipo]}</small>
              </button>
              {!podeCriar ? null : apagando === d.id ? (
                <div className="confirmar">
                  <span>Apagar de vez?</span>
                  <button type="button" className="perigo" onClick={() => aoApagar(d.id)}>
                    Apagar
                  </button>
                  <button type="button" onClick={() => setApagando('')}>
                    Manter
                  </button>
                </div>
              ) : (
                <div className="evento-acoes">
                  <button
                    type="button"
                    className="so-icone"
                    aria-label={`Duplicar ${d.evento.nome}`}
                    title="Duplicar"
                    onClick={() => aoCriar({ evento: { ...d.evento, nome: `${d.evento.nome} (cópia)`.slice(0, 100) }, itens: d.itens, explicacao: d.explicacao })}
                  >
                    <Icone nome="copiar" tamanho={16} />
                  </button>
                  <button type="button" className="so-icone" aria-label={`Apagar ${d.evento.nome}`} title="Apagar" onClick={() => setApagando(d.id)}>
                    <Icone nome="remover" tamanho={16} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {podeCriar && modelos.length > 0 && (
          <>
            <h3>Começar por um modelo pronto</h3>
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
          </>
        )}
        <p className="dica">Os eventos ficam salvos só neste navegador. Pra levar pra outro computador, use Salvar arquivo.</p>
      </div>
    </dialog>
  );
}
