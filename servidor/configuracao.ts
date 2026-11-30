import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { provedorClaude, temClaude } from './provedores/claude.ts';
import { provedorConversa } from './provedores/conversa.ts';
import { provedorGemini } from './provedores/gemini.ts';
import { ErroDoGerador, NAO_CONFIGURADO, type Provedor } from './provedores/tipos.ts';

const ARQUIVO_ENV = fileURLToPath(new URL('../.env', import.meta.url));

export const GERADORES = ['haiku', 'sonnet', 'gemini', 'conversa'] as const;
export type Gerador = (typeof GERADORES)[number];

/** Lê o .env na hora, então dá pra mudar sem reiniciar. */
export function configuracao(): { chaveGemini: string; gerador: string } {
  const env = existsSync(ARQUIVO_ENV) ? parseEnv(readFileSync(ARQUIVO_ENV, 'utf8')) : {};
  return { chaveGemini: env.GEMINI_API_KEY?.trim() ?? '', gerador: env.GERADOR?.trim().toLowerCase() ?? '' };
}

/** O gerador escolhido no .env. Sem escolha, usa o que estiver pronto neste computador. */
export function geradorAtual(): Gerador | null {
  const { chaveGemini, gerador } = configuracao();
  const escolhido = GERADORES.find((g) => g === gerador);
  if (escolhido) return escolhido;
  if (chaveGemini) return 'gemini';
  return temClaude() ? 'haiku' : null;
}

export function criarProvedor(gerador: Gerador | null): Provedor {
  if (gerador === 'gemini') return provedorGemini();
  if (gerador === 'conversa') return provedorConversa();
  if (gerador) return provedorClaude(gerador);
  throw new ErroDoGerador(NAO_CONFIGURADO, 'Nenhum gerador pronto. Coloque a GEMINI_API_KEY no .env.');
}
