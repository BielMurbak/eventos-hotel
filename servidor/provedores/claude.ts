import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { ErroDeIA, type Provedor } from './tipos.ts';

/**
 * Usa o Claude Code instalado neste computador, com a assinatura de quem está logado.
 *
 * Só pra teste pessoal e local. A Anthropic não permite usar a assinatura pra
 * atender clientes: na versão vendida, troque por um provedor com chave de API.
 */

/** Só modelos incluídos no plano. O Fable usa créditos pagos no Pro. */
export const MODELOS = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
} as const;
export type NomeModelo = keyof typeof MODELOS;

const TEMPO_MAXIMO = 5 * 60_000;
const MAX_SAIDA = 5_000_000;

/** Tira chaves e configurações de API. Sem isso, o Claude Code poderia cobrar numa conta paga. */
export function ambienteSemApi(origem: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(origem).filter(([nome]) => nome.toUpperCase() === 'CLAUDE_CONFIG_DIR' || !/^(ANTHROPIC|CLAUDE)/i.test(nome)),
  );
}

/** Acha o executável direto, sem passar pelo terminal (assim nenhum texto vira comando). */
function procurarClaude(): string | undefined {
  const candidatos: string[] = [];
  for (const pasta of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    if (process.platform === 'win32') {
      candidatos.push(join(pasta, 'claude.exe'), join(pasta, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
    } else {
      candidatos.push(join(pasta, 'claude'));
    }
  }
  return candidatos.find((c) => existsSync(c));
}

export const temClaude = () => procurarClaude() !== undefined;

function acharClaude(): string {
  const achado = procurarClaude();
  if (!achado) throw new ErroDeIA('Não achei o Claude Code neste computador. Instale e entre com a sua conta, ou escolha outra IA.');
  return achado;
}

function rodar(argumentos: string[], entrada: string, sinal: AbortSignal): Promise<string> {
  // Pasta vazia, pra IA não carregar nada do projeto.
  const pasta = join(tmpdir(), 'salao-ia');
  mkdirSync(pasta, { recursive: true });
  return new Promise((resolver, rejeitar) => {
    const processo = spawn(acharClaude(), argumentos, {
      cwd: pasta,
      env: ambienteSemApi(),
      signal: AbortSignal.any([sinal, AbortSignal.timeout(TEMPO_MAXIMO)]),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let saida = '';
    let erros = '';
    processo.stdout.setEncoding('utf8').on('data', (t: string) => {
      saida += t;
      if (saida.length > MAX_SAIDA) processo.kill();
    });
    processo.stderr.setEncoding('utf8').on('data', (t: string) => {
      erros = (erros + t).slice(-2000);
    });
    processo.on('error', (e) => {
      if (e.name !== 'AbortError') rejeitar(new ErroDeIA(`Não consegui abrir o Claude Code: ${e.message}`));
      else rejeitar(new ErroDeIA(sinal.aborted ? 'Geração cancelada.' : 'A IA passou de 5 minutos e foi interrompida.'));
    });
    // Com erro, o Claude Code ainda pode explicar o motivo na saída normal.
    processo.on('close', () => {
      if (saida.trim()) resolver(saida);
      else rejeitar(new ErroDeIA(`O Claude Code não respondeu. ${erros.trim()}`));
    });
    processo.stdin.on('error', () => {});
    processo.stdin.end(entrada);
  });
}

function lerJson(texto: string): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(texto);
    if (valor && typeof valor === 'object' && !Array.isArray(valor)) return valor as Record<string, unknown>;
  } catch {
    // Cai no erro abaixo.
  }
  throw new ErroDeIA('O Claude Code respondeu num formato inesperado.');
}

/** Só deixa passar login de assinatura. Com chave de API, para antes de gastar. */
export async function exigirAssinatura(sinal: AbortSignal): Promise<void> {
  const status = lerJson(await rodar(['auth', 'status'], '', sinal));
  if (status.loggedIn !== true) throw new ErroDeIA('O Claude Code está sem login. Rode "claude auth login" e entre com a sua assinatura.');
  if (status.authMethod !== 'claude.ai' || status.apiProvider !== 'firstParty') {
    throw new ErroDeIA('Bloqueado pra não gerar cobrança: o Claude Code não está usando o login da assinatura.');
  }
}

export function provedorClaude(nome: NomeModelo): Provedor {
  return {
    nome: nome === 'haiku' ? 'Claude Haiku 5.5 (assinatura)' : 'Claude Sonnet 5.5 (assinatura)',
    preparar: exigirAssinatura,
    async planejar(pedido, esquema, sinal) {
      const resposta = lerJson(
        await rodar(
          [
            '-p',
            '--model', MODELOS[nome],
            '--effort', 'medium',
            '--tools', '', // sem acesso a arquivos, terminal ou internet
            '--strict-mcp-config',
            '--disable-slash-commands',
            '--setting-sources', '',
            '--no-session-persistence',
            '--system-prompt', 'Você planeja salões de eventos. Siga as instruções do pedido e responda só no formato definido.',
            '--output-format', 'json',
            '--json-schema', JSON.stringify(esquema),
          ],
          pedido,
          sinal,
        ),
      );
      if (resposta.is_error === true || !resposta.structured_output) {
        const motivo = typeof resposta.result === 'string' ? resposta.result.slice(0, 500) : 'sem detalhes';
        throw new ErroDeIA(`A IA não conseguiu responder: ${motivo}`);
      }
      return resposta.structured_output;
    },
  };
}
