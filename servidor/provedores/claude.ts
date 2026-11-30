import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { DEMOROU, ErroDoGerador, extrairJson, FORA_DO_AR, NAO_CONFIGURADO, type Provedor } from './tipos.ts';

/**
 * Usa o Claude Code instalado neste computador, com a assinatura de quem está logado.
 *
 * Só pra teste pessoal e local. A Anthropic não permite usar a assinatura pra
 * atender clientes: na versão vendida, troque por um provedor com chave de API.
 */

/** Só modelos liberados pro teste. O Fable usa créditos pagos no Pro. */
export const MODELOS = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
} as const;
export type NomeModelo = keyof typeof MODELOS;

const TEMPO_MAXIMO = 3 * 60_000;
const MAX_SAIDA = 5_000_000;
/** Por quanto tempo vale a checagem de que o login é da assinatura. */
const VALIDADE_DO_LOGIN = 60_000;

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

/** Pasta vazia onde o Claude Code roda, pra não carregar nada do projeto. */
export function pastaDoClaude(): string {
  const pasta = join(tmpdir(), 'eventos-hotel');
  mkdirSync(pasta, { recursive: true });
  return pasta;
}

function rodar(argumentos: string[], entrada: string, sinal: AbortSignal): Promise<string> {
  const executavel = procurarClaude();
  if (!executavel) throw new ErroDoGerador(NAO_CONFIGURADO, 'Claude Code não encontrado no PATH.');
  const pasta = pastaDoClaude();
  return new Promise((resolver, rejeitar) => {
    const processo = spawn(executavel, argumentos, {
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
      if (e.name !== 'AbortError') rejeitar(new ErroDoGerador(FORA_DO_AR, `Não abriu o Claude Code: ${e.message}`));
      else rejeitar(sinal.aborted ? new ErroDoGerador('Geração cancelada.') : new ErroDoGerador(DEMOROU));
    });
    // Com erro, o Claude Code ainda pode explicar o motivo na saída normal.
    processo.on('close', () => {
      if (saida.trim()) resolver(saida);
      else rejeitar(new ErroDoGerador(FORA_DO_AR, `O Claude Code não respondeu. ${erros.trim()}`));
    });
    processo.stdin.on('error', () => {});
    processo.stdin.end(entrada);
  });
}

function lerObjeto(texto: string): Record<string, unknown> {
  const valor = extrairJson(texto);
  if (valor && typeof valor === 'object') return valor as Record<string, unknown>;
  throw new ErroDoGerador(FORA_DO_AR, 'O Claude Code respondeu num formato inesperado.');
}

let loginConferidoEm = 0;

/** Só deixa passar login de assinatura. Com chave de API, para antes de gastar. */
export async function exigirAssinatura(sinal: AbortSignal): Promise<void> {
  if (Date.now() - loginConferidoEm < VALIDADE_DO_LOGIN) return;
  const status = lerObjeto(await rodar(['auth', 'status'], '', sinal));
  if (status.loggedIn !== true) throw new ErroDoGerador(NAO_CONFIGURADO, 'Claude Code sem login. Rode: claude auth login');
  if (status.authMethod !== 'claude.ai' || status.apiProvider !== 'firstParty') {
    throw new ErroDoGerador(NAO_CONFIGURADO, 'Bloqueado pra não gerar cobrança: o Claude Code não está com o login da assinatura.');
  }
  loginConferidoEm = Date.now();
}

/**
 * Lê as medidas de uma planta baixa. A imagem fica num arquivo dentro da
 * pasta do Claude Code, e ele só pode usar a leitura de arquivos.
 */
export async function lerPlantaComClaude(nome: NomeModelo, arquivo: string, pedido: string, sinal: AbortSignal): Promise<unknown> {
  await exigirAssinatura(sinal);
  const resposta = lerObjeto(
    await rodar(
      [
        '-p',
        '--model', MODELOS[nome],
        '--effort', 'low',
        '--tools', 'Read', // só ler a imagem; sem terminal, sem internet, sem escrever
        '--allowedTools', `Read(./${arquivo})`,
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--setting-sources', '',
        '--no-session-persistence',
        '--system-prompt', 'Você lê plantas baixas de salões de eventos e responde só com o JSON pedido.',
        '--output-format', 'json',
      ],
      pedido,
      sinal,
    ),
  );
  const resultado = typeof resposta.result === 'string' ? resposta.result : '';
  if (resposta.is_error === true) throw new ErroDoGerador(FORA_DO_AR, `Claude Code: ${resultado.slice(0, 300)}`);
  return extrairJson(resultado);
}

export function provedorClaude(nome: NomeModelo): Provedor {
  const provedor: Provedor = {
    nome: nome === 'haiku' ? 'Claude Haiku 5.5 (assinatura)' : 'Claude Sonnet 5.5 (assinatura)',
    uso: { entrada: 0, saida: 0 },
    preparar: exigirAssinatura,
    async planejar(pedido, esquema, sinal) {
      // O formato vai no próprio pedido. A opção --json-schema faz uma rodada a mais e demora.
      const texto = `${pedido}\n\n# Formato\nResponda só com um JSON que siga este esquema, sem nada antes ou depois:\n${JSON.stringify(esquema)}`;
      const resposta = lerObjeto(
        await rodar(
          [
            '-p',
            '--model', MODELOS[nome],
            '--effort', 'low',
            '--tools', '', // sem acesso a arquivos, terminal ou internet
            '--strict-mcp-config',
            '--disable-slash-commands',
            '--setting-sources', '',
            '--no-session-persistence',
            '--system-prompt', 'Você planeja salões de eventos. Decida rápido, sem fazer contas de centímetro, e responda só com o JSON pedido.',
            '--output-format', 'json',
          ],
          texto,
          sinal,
        ),
      );
      const uso = resposta.usage as Record<string, unknown> | undefined;
      const somar = (...nomes: string[]) => nomes.reduce((s, campo) => s + (Number(uso?.[campo]) || 0), 0);
      provedor.uso!.entrada += somar('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens');
      provedor.uso!.saida += somar('output_tokens');

      const resultado = typeof resposta.result === 'string' ? resposta.result : '';
      if (resposta.is_error === true) throw new ErroDoGerador(FORA_DO_AR, `Claude Code: ${resultado.slice(0, 300)}`);
      return extrairJson(resultado);
    },
  };
  return provedor;
}
