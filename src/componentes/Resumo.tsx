import type { Conferencia, Evento, Explicacao, Item } from '../../compartilhado/tipos.ts';
import { montarFolha } from '../../compartilhado/montagem.ts';
import { Icone } from '../icones.tsx';

interface Props {
  evento: Evento;
  itens: Item[];
  explicacao: Explicacao | null;
  conferencia: Conferencia | null;
  problemasDoCadastro: string[];
  /** Falta de estoque e lotação: não impedem de gerar. */
  avisosDoCadastro: string[];
  ajustes: string[];
  falha: string;
  ocupado: boolean;
  aoMostrar: (ids: string[]) => void;
  /** Sem isto, o botão de corrigir não aparece (perfil que só vê). */
  aoCorrigir?: () => void;
  aoFecharFalha: () => void;
}

const MAX_PROBLEMAS = 20;

export function Resumo(props: Props) {
  const { evento, itens, explicacao, conferencia, problemasDoCadastro, avisosDoCadastro, ajustes, falha, ocupado } = props;
  const erros = conferencia?.problemas.filter((p) => p.nivel === 'erro').length ?? 0;
  const avisos = (conferencia?.problemas.length ?? 0) - erros;
  const passaram = conferencia?.checagens.filter((c) => c.situacao === 'ok').length ?? 0;

  if (ocupado) {
    return (
      <aside className="resumo" aria-label="Resumo do layout">
        <section className="vazio">
          <h2>Quase lá</h2>
          <p>O resumo e as checagens aparecem assim que o layout ficar pronto.</p>
        </section>
      </aside>
    );
  }

  return (
    <aside className="resumo" aria-label="Resumo do layout">
      {falha && (
        <div className="faixa erro" role="alert">
          <p>{falha}</p>
          <button type="button" className="so-icone" aria-label="Fechar mensagem" onClick={props.aoFecharFalha}>
            <Icone nome="fechar" tamanho={15} />
          </button>
        </div>
      )}
      {problemasDoCadastro.length > 0 && (
        <div className="faixa aviso">
          <div>
            <strong>Ajuste o cadastro</strong>
            {problemasDoCadastro.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </div>
      )}

      {avisosDoCadastro.length > 0 && (
        <div className="faixa aviso">
          <div>
            <strong>Dá pra gerar assim</strong>
            {avisosDoCadastro.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </div>
      )}

      {!conferencia && (
        <section className="vazio">
          <h2>Vamos montar o salão?</h2>
          <ol>
            <li>Preencha os dados do evento.</li>
            <li>Escolha o formato do salão e ajuste as portas.</li>
            <li>
              Clique em <b>Gerar layout</b>.
            </li>
          </ol>
          <p>Se preferir, abra um modelo pronto em Meus eventos.</p>
        </section>
      )}

      {conferencia && (
        <>
          <section>
            <div className="placar">
              <div>
                <strong>{conferencia.lugares}</strong>
                <small>de {evento.lugaresSentados} lugares</small>
              </div>
              <span className={`selo ${erros ? 'erro' : avisos ? 'aviso' : 'certo'}`}>
                <Icone nome={erros || avisos ? 'alerta' : 'certo'} tamanho={16} />
                {erros ? `${erros} pra corrigir` : avisos ? `${avisos} pra conferir` : 'Tudo certo'}
              </span>
            </div>
            {erros > 0 && props.aoCorrigir && (
              <button type="button" className="principal largo" onClick={props.aoCorrigir}>
                <Icone nome="corrigir" /> Corrigir pra mim
              </button>
            )}
            {conferencia.problemas.slice(0, MAX_PROBLEMAS).map((p, i) => (
              <button
                type="button"
                key={i}
                className={`problema ${p.nivel}`}
                disabled={p.itens.length === 0}
                title={p.itens.length > 0 ? 'Mostrar na planta' : undefined}
                onClick={() => props.aoMostrar(p.itens)}
              >
                {p.mensagem}
              </button>
            ))}
            {conferencia.problemas.length > MAX_PROBLEMAS && <p className="dica">E mais {conferencia.problemas.length - MAX_PROBLEMAS}.</p>}
            {ajustes.length > 0 && (
              <details className="detalhe">
                <summary>Ajustes feitos ({ajustes.length})</summary>
                <ul>
                  {ajustes.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </details>
            )}
            <details className="detalhe">
              <summary>
                {passaram} de {conferencia.checagens.length} checagens ok
              </summary>
              <ul className="checagens">
                {conferencia.checagens.map((c) => (
                  <li key={c.nome} className={c.situacao}>
                    <Icone nome={c.situacao === 'ok' ? 'certo' : 'alerta'} tamanho={15} />
                    {c.nome}
                    <span className="so-leitor">: {c.situacao === 'ok' ? 'certo' : c.situacao}</span>
                  </li>
                ))}
              </ul>
            </details>
          </section>

          {explicacao && (
            <section>
              <h2>Por que ficou assim</h2>
              <p>{explicacao.resumo}</p>
              <ul className="motivos">
                {explicacao.decisoes.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
              {explicacao.avisos.length > 0 && (
                <div className="lembrete">
                  <strong>Fique de olho</strong>
                  {explicacao.avisos.map((a, i) => (
                    <p key={i}>{a}</p>
                  ))}
                </div>
              )}
            </section>
          )}

          <section>
            <h2>O que vai ser usado</h2>
            <ul className="usados">
              {montarFolha(evento, itens).separar.map((s) => (
                <li key={s.nome}>
                  <span>{s.nome}</span>
                  <strong>{s.quantidade}</strong>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </aside>
  );
}
