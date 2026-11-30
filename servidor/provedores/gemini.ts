import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import { ErroDeIA, type Provedor } from './tipos.ts';

/**
 * Gemini com a chave de cada pessoa. Só é grátis se o projeto da chave estiver
 * SEM faturamento. No plano grátis, o Google pode usar os dados enviados:
 * use só eventos inventados.
 */

const ARQUIVO_ENV = fileURLToPath(new URL('../../.env', import.meta.url));
const MODELO = 'gemini-3.8-flash';
const TEMPO_MAXIMO = 3 * 60_000;

/** Lê o .env na hora, então dá pra colar a chave sem reiniciar. */
export function chaveGemini(): string {
  if (!existsSync(ARQUIVO_ENV)) return '';
  return parseEnv(readFileSync(ARQUIVO_ENV, 'utf8')).GEMINI_API_KEY?.trim() ?? '';
}

/** Explica o erro sem repetir a resposta do Google, que pode ter dados da conta. */
export function explicarErroGemini(erro: unknown): string {
  const e = erro as { status?: unknown; statusCode?: unknown; name?: unknown };
  const codigo = Number(e?.status ?? e?.statusCode);
  if (codigo === 429) return 'O limite do Gemini acabou por enquanto. Espere um pouco ou tente amanhã.';
  if (codigo === 400 || codigo === 401 || codigo === 403) {
    return `O Gemini recusou o pedido (erro ${codigo}). Confira se a chave do arquivo .env está certa e liberada pra Gemini API.`;
  }
  if (codigo === 404) return `O modelo ${MODELO} não está disponível pra esta chave.`;
  if (codigo >= 500) return 'O Gemini está fora do ar ou ocupado. Tente de novo daqui a pouco.';
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return 'O Gemini demorou mais de 3 minutos e foi interrompido.';
  return 'Não consegui falar com o Gemini. Confira a internet e tente de novo.';
}

export function provedorGemini(): Provedor {
  return {
    nome: 'Gemini 3.8 Flash',
    preparar: async () => {
      if (!chaveGemini()) {
        throw new ErroDeIA(
          'Falta a chave do Gemini. Copie o arquivo .env.example pra .env e cole sua chave grátis (o README explica). Sem chave, dá pra usar os exemplos prontos.',
        );
      }
    },
    async planejar(pedido, esquema, sinal) {
      // enterprise: false impede o uso do Google Cloud pago, mesmo se o computador estiver configurado pra isso.
      const cliente = new GoogleGenAI({ apiKey: chaveGemini(), enterprise: false });
      let texto: string | undefined;
      try {
        const resposta = await cliente.interactions.create(
          {
            model: MODELO,
            input: pedido,
            store: false,
            response_format: { type: 'text', mime_type: 'application/json', schema: esquema },
            generation_config: { thinking_level: 'medium' },
          },
          { signal: AbortSignal.any([sinal, AbortSignal.timeout(TEMPO_MAXIMO)]) },
        );
        texto = resposta.output_text;
      } catch (e) {
        throw new ErroDeIA(sinal.aborted ? 'Geração cancelada.' : explicarErroGemini(e));
      }
      try {
        return JSON.parse(texto ?? '') as unknown;
      } catch {
        // Fica fora do formato, e o planejador pede de novo.
        return null;
      }
    },
  };
}
