import { useEffect, useState } from 'react';
import type { Conferencia, Evento, Item, Plano } from '../../compartilhado/tipos.ts';
import { listaDeMoveis } from '../exportar.ts';

interface Props {
  evento: Evento;
  itens: Item[];
  plano: Plano | null;
  origem: string;
  conferencia: Conferencia | null;
  passos: string[];
  gerando: boolean;
  falha: string;
  aoMostrar: (ids: string[]) => void;
}

function Cronometro() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const inicio = Date.now();
    const relogio = setInterval(() => setSegundos(Math.round((Date.now() - inicio) / 1000)), 1000);
    return () => clearInterval(relogio);
  }, []);
  return <small>{segundos}s</small>;
}

export function Resultado({ evento, itens, plano, origem, conferencia, passos, gerando, falha, aoMostrar }: Props) {
  const erros = conferencia?.problemas.filter((p) => p.nivel === 'erro') ?? [];
  const avisos = conferencia?.problemas.filter((p) => p.nivel === 'aviso') ?? [];

  return (
    <aside className="resultado" aria-live="polite">
      {falha && <p className="faixa erro">{falha}</p>}

      {passos.length > 0 && (
        <section>
          <h2>
            O que a IA fez {gerando && <Cronometro />}
          </h2>
          <ol className="passos">
            {passos.map((p, i) => (
              <li key={i} className={gerando && i === passos.length - 1 ? 'atual' : ''}>
                {p}
              </li>
            ))}
          </ol>
        </section>
      )}

      {!conferencia && !gerando && !falha && (
        <section className="vazio">
          <h2>Nenhum layout ainda</h2>
          <p>Preencha o evento e clique em "Gerar com IA". Se quiser ver sem usar IA, abra um exemplo pronto.</p>
        </section>
      )}

      {conferencia && (
        <section>
          <h2>Conferência das medidas</h2>
          <p className={`faixa ${erros.length ? 'erro' : 'certo'}`}>
            {erros.length ? `${erros.length} erro(s) pra corrigir` : 'Passou em todas as checagens'}
          </p>
          <p>
            <strong>{conferencia.lugares}</strong> de {evento.lugaresSentados} lugares
          </p>
          {[...erros, ...avisos].slice(0, 30).map((p, i) => (
            <button
              type="button"
              key={i}
              className={`problema ${p.nivel}`}
              disabled={p.itens.length === 0 || gerando}
              onClick={() => aoMostrar(p.itens)}
            >
              {p.mensagem}
            </button>
          ))}
          {erros.length + avisos.length > 30 && <p className="dica">E mais {erros.length + avisos.length - 30}.</p>}
        </section>
      )}

      {plano && (
        <section>
          <h2>A ideia da IA</h2>
          <p>{plano.estrategia}</p>
          <ul>
            {plano.decisoes.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          {plano.avisos.length > 0 && (
            <>
              <h3>Avisos da IA</h3>
              <ul>
                {plano.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {origem && <p className="dica">{origem}</p>}
        </section>
      )}

      {itens.length > 0 && (
        <section>
          <h2>Separar para a montagem</h2>
          <ul className="lista-moveis">
            {listaDeMoveis(evento, itens).map((l) => (
              <li key={l.nome}>
                <span>{l.nome}</span>
                <strong>{l.quantidade}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
