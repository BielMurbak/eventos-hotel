import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { MensagemDaConversa } from '../api.ts';
import { Icone } from '../icones.tsx';
import { juntarFala, Microfone } from './Microfone.tsx';

const EXEMPLOS = [
  'Show de DJ pra 400 pessoas, palco no meio, backstage e 2 camarotes. Me recomenda o tamanho do salão.',
  'Casamento pra 150 convidados com pista de dança e mesa dos noivos.',
  'Leve o buffet pra perto da entrada e aumente a pista.',
];

interface Props {
  mensagens: MensagemDaConversa[];
  /** O assistente está pensando. */
  ocupado: boolean;
  /** Motivo pra não deixar enviar (ex.: cadastro com erro). */
  bloqueio?: string;
  aoEnviar: (texto: string) => void;
  aoLimpar: () => void;
}

/** Conversa com o assistente, no pé da planta. Dá pra escrever ou falar. */
export function Conversa({ mensagens, ocupado, bloqueio, aoEnviar, aoLimpar }: Props) {
  const [texto, setTexto] = useState('');
  const [aberta, setAberta] = useState(mensagens.length > 0);
  const [erroDoMicrofone, setErroDoMicrofone] = useState('');
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  // Abre e desce até a última mensagem quando chega uma nova.
  useEffect(() => {
    if (mensagens.length > 0) setAberta(true);
  }, [mensagens.length]);
  useEffect(() => {
    lista.current?.scrollTo({ top: lista.current.scrollHeight });
  }, [mensagens.length, ocupado, aberta]);

  const enviar = (e?: FormEvent) => {
    e?.preventDefault();
    const limpo = texto.trim();
    if (limpo.length < 2 || ocupado || bloqueio) return;
    aoEnviar(limpo);
    setTexto('');
  };

  return (
    <section className="conversa" data-aberta={aberta} aria-label="Conversa com o assistente">
      <header className="conversa-topo">
        <button type="button" className="conversa-titulo" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          <Icone nome="corrigir" tamanho={16} />
          <b>Assistente</b>
          <span>{aberta ? 'Esconder conversa' : mensagens.length > 0 ? `Ver conversa (${mensagens.length})` : 'Peça o que quiser'}</span>
        </button>
        {aberta && mensagens.length > 0 && (
          <button type="button" className="conversa-limpar" disabled={ocupado} onClick={aoLimpar}>
            Nova conversa
          </button>
        )}
      </header>

      {aberta && (
        <div className="conversa-lista" ref={lista} role="log" aria-live="polite">
          {mensagens.length === 0 && (
            <div className="conversa-vazia">
              <p>Descreva o evento, peça estruturas que o hotel não tem (palco de show, mesa de DJ, backstage, camarote) ou peça mudanças. Se faltar alguma informação, o assistente pergunta.</p>
              <div className="conversa-exemplos">
                {EXEMPLOS.map((exemplo) => (
                  <button
                    key={exemplo}
                    type="button"
                    onClick={() => {
                      setTexto(exemplo);
                      campo.current?.focus();
                    }}
                  >
                    {exemplo}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mensagens.map((m, i) => (
            <div key={i} className={`balao ${m.papel}${m.erro ? ' erro' : ''}`}>
              <p>{m.texto}</p>
              {m.perguntas && m.perguntas.length > 0 && (
                <ul>
                  {m.perguntas.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              {m.mudancas && m.mudancas.length > 0 && (
                <ul className="mudancas" aria-label="Mudei no cadastro">
                  {m.mudancas.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
              {m.montou ? (
                <small>Layout atualizado na planta. Ctrl+Z desfaz.</small>
              ) : (
                m.mudancas && m.mudancas.length > 0 && <small>Mudei no cadastro ao lado. Ctrl+Z desfaz.</small>
              )}
            </div>
          ))}
          {ocupado && (
            <div className="balao assistente pensando" aria-label="O assistente está pensando">
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
      )}

      <form className="conversa-campo" onSubmit={enviar}>
        <textarea
          ref={campo}
          rows={1}
          maxLength={2000}
          value={texto}
          disabled={ocupado}
          aria-label="Mensagem pro assistente"
          placeholder={bloqueio || 'Fale ou escreva o que você precisa. Ex.: "show de DJ com palco no meio e backstage"'}
          onFocus={() => mensagens.length === 0 && setAberta(true)}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Enter envia; Shift+Enter pula linha.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              enviar();
            }
          }}
        />
        <Microfone
          rotulo="Falar com o assistente"
          desativado={ocupado}
          aoFalar={(falado) => {
            setErroDoMicrofone('');
            setTexto((atual) => juntarFala(atual, falado, 2000));
          }}
          aoErrar={setErroDoMicrofone}
        />
        <button type="submit" className="so-icone principal" aria-label="Enviar" disabled={ocupado || !!bloqueio || texto.trim().length < 2}>
          <Icone nome="enviar" />
        </button>
      </form>
      {(erroDoMicrofone || bloqueio) && <p className="conversa-aviso">{erroDoMicrofone || bloqueio}</p>}
    </section>
  );
}
