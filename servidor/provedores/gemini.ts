import { GoogleGenAI } from '@google/genai';
import { configuracao } from '../configuracao.ts';
import { DEMOROU, ErroDoGerador, extrairJson, FORA_DO_AR, NAO_CONFIGURADO, type Provedor } from './tipos.ts';

/**
 * Gemini com a chave de cada pessoa. Só é grátis se o projeto da chave estiver
 * SEM faturamento. No plano grátis, o Google pode usar os dados enviados:
 * use só eventos inventados.
 */

const MODELO = 'gemini-3.8-flash';
const TEMPO_MAXIMO = 2 * 60_000;

/** Explica o erro sem repetir a resposta do Google, que pode ter dados da conta. */
export function explicarErroGemini(erro: unknown): ErroDoGerador {
  const e = erro as { status?: unknown; statusCode?: unknown; name?: unknown } | null;
  const codigo = Number(e?.status ?? e?.statusCode);
  if (codigo === 429) {
    return new ErroDoGerador('O limite de gerações acabou por enquanto. Espere um pouco ou tente amanhã.', 'Gemini: 429, limite atingido.');
  }
  if (codigo === 400 || codigo === 401 || codigo === 403) {
    return new ErroDoGerador(NAO_CONFIGURADO, `Gemini: erro ${codigo}. Confira se a chave do .env está certa e liberada pra Gemini API.`);
  }
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return new ErroDoGerador(DEMOROU);
  return new ErroDoGerador(FORA_DO_AR, `Gemini: ${codigo ? `erro ${codigo}` : 'sem conexão'}.`);
}

export function provedorGemini(): Provedor {
  const provedor: Provedor = {
    nome: 'Gemini 3.8 Flash',
    uso: { entrada: 0, saida: 0 },
    preparar: async () => {
      if (!configuracao().chaveGemini) throw new ErroDoGerador(NAO_CONFIGURADO, 'Falta GEMINI_API_KEY no arquivo .env.');
    },
    async planejar(pedido, esquema, sinal) {
      // enterprise: false impede o uso do Google Cloud pago, mesmo se o computador estiver configurado pra isso.
      const cliente = new GoogleGenAI({ apiKey: configuracao().chaveGemini, enterprise: false });
      try {
        const resposta = await cliente.interactions.create(
          {
            model: MODELO,
            input: pedido,
            store: false,
            response_format: { type: 'text', mime_type: 'application/json', schema: esquema },
            generation_config: { thinking_level: 'low' },
          },
          { signal: AbortSignal.any([sinal, AbortSignal.timeout(TEMPO_MAXIMO)]) },
        );
        return extrairJson(resposta.output_text ?? '');
      } catch (e) {
        throw sinal.aborted ? new ErroDoGerador('Geração cancelada.') : explicarErroGemini(e);
      }
    },
  };
  return provedor;
}
