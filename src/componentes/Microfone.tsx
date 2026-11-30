import { useEffect, useRef, useState } from 'react';
import { Icone } from '../icones.tsx';

/**
 * Ditado pelo microfone, usando o reconhecimento de voz do próprio navegador.
 * Não precisa de chave nem gasta tokens. Funciona no Chrome e no Edge; no
 * Firefox o botão não aparece. Atenção: o navegador manda o áudio pro serviço
 * dele (Google no Chrome, Microsoft no Edge) pra transformar em texto.
 */

// Tipos mínimos: nem todo TypeScript traz o reconhecimento de voz.
interface Resultado {
  isFinal: boolean;
  0: { transcript: string };
}
interface EventoDeFala {
  resultIndex: number;
  results: ArrayLike<Resultado>;
}
interface Reconhecimento {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: EventoDeFala) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Construtor = new () => Reconhecimento;

const Reconhecedor: Construtor | undefined =
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as { SpeechRecognition?: Construtor; webkitSpeechRecognition?: Construtor }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: Construtor }).webkitSpeechRecognition);

export const temMicrofone = () => Reconhecedor !== undefined;

const ERROS: Record<string, string> = {
  'not-allowed': 'O navegador bloqueou o microfone. Libere no cadeado ao lado do endereço.',
  'service-not-allowed': 'O navegador bloqueou o microfone. Libere no cadeado ao lado do endereço.',
  'audio-capture': 'Não achei um microfone neste computador.',
  network: 'O ditado precisa de internet pra funcionar.',
};

interface Props {
  /** Recebe cada trecho já reconhecido, pra juntar ao que está escrito. */
  aoFalar: (texto: string) => void;
  /** Mostra o que está sendo ouvido, antes de confirmar. */
  aoOuvir?: (parcial: string) => void;
  aoErrar?: (mensagem: string) => void;
  desativado?: boolean;
  rotulo?: string;
}

export function Microfone({ aoFalar, aoOuvir, aoErrar, desativado = false, rotulo = 'Falar em vez de digitar' }: Props) {
  const [ouvindo, setOuvindo] = useState(false);
  const atual = useRef<Reconhecimento | null>(null);
  // Guarda as funções mais novas sem recriar o reconhecimento.
  const avisos = useRef({ aoFalar, aoOuvir, aoErrar });
  avisos.current = { aoFalar, aoOuvir, aoErrar };

  useEffect(() => () => atual.current?.abort(), []);
  useEffect(() => {
    if (desativado) atual.current?.stop();
  }, [desativado]);

  if (!Reconhecedor) return null;

  const alternar = () => {
    if (atual.current) {
      atual.current.stop();
      return;
    }
    const r = new Reconhecedor();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let parcial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const resultado = e.results[i]!;
        const texto = resultado[0].transcript.trim();
        if (!texto) continue;
        if (resultado.isFinal) avisos.current.aoFalar(texto);
        else parcial += `${texto} `;
      }
      avisos.current.aoOuvir?.(parcial.trim());
    };
    r.onerror = (e) => {
      // Silêncio e cancelamento não são erro de verdade.
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      avisos.current.aoErrar?.(ERROS[e.error] ?? 'Não consegui ouvir. Tente de novo.');
    };
    r.onend = () => {
      atual.current = null;
      setOuvindo(false);
      avisos.current.aoOuvir?.('');
    };
    try {
      r.start();
      atual.current = r;
      setOuvindo(true);
    } catch {
      avisos.current.aoErrar?.('Não consegui ligar o microfone. Tente de novo.');
    }
  };

  return (
    <button
      type="button"
      className="so-icone microfone"
      aria-pressed={ouvindo}
      aria-label={ouvindo ? 'Parar de ouvir' : rotulo}
      title={ouvindo ? 'Ouvindo... clique pra parar' : rotulo}
      disabled={desativado}
      onClick={alternar}
    >
      <Icone nome={ouvindo ? 'parar' : 'microfone'} />
    </button>
  );
}

/** Junta um trecho falado ao texto que já existe, com espaço e sem passar do limite. */
export function juntarFala(atual: string, falado: string, maximo: number): string {
  const base = atual.trimEnd();
  // Começo de frase ganha maiúscula: texto vazio ou depois de ponto.
  const comeco = !base || /[.!?]$/.test(base);
  const trecho = comeco ? falado.charAt(0).toUpperCase() + falado.slice(1) : falado;
  const junto = base ? `${base} ${trecho}` : trecho;
  return junto.slice(0, maximo);
}
