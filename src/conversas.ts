import { useState } from 'react';
import type { MensagemDaConversa } from './api.ts';

/** As conversas de cada evento, guardadas neste navegador. */

const CHAVE = 'eventos-hotel:conversas';
const MAXIMO_DE_MENSAGENS = 60;
type Conversas = Record<string, MensagemDaConversa[]>;

function lerConversas(): Conversas {
  try {
    const lido = JSON.parse(localStorage.getItem(CHAVE) ?? '{}') as unknown;
    return lido && typeof lido === 'object' && !Array.isArray(lido) ? (lido as Conversas) : {};
  } catch {
    return {};
  }
}

export function useConversas() {
  const [conversas, setConversas] = useState<Conversas>(lerConversas);

  /** Troca a conversa de um evento. Lista vazia apaga. */
  const mudar = (documento: string, mensagens: MensagemDaConversa[]) => {
    setConversas((atual) => {
      const nova = { ...atual, [documento]: mensagens.slice(-MAXIMO_DE_MENSAGENS) };
      if (mensagens.length === 0) delete nova[documento];
      try {
        localStorage.setItem(CHAVE, JSON.stringify(nova));
      } catch {
        // Sem espaço: a conversa continua na tela, só não fica salva.
      }
      return nova;
    });
  };

  return { de: (documento: string) => conversas[documento] ?? [], mudar };
}
