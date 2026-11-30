import type { Evento, Item, Plano, Progresso } from '../compartilhado/tipos.ts';

export type EscolhaIA = 'gemini' | 'haiku' | 'sonnet' | 'conversa';

/** Um evento com o layout pronto, pra abrir sem usar IA. */
export interface LayoutSalvo {
  nome: string;
  origem: string;
  evento: Evento;
  plano: Plano | null;
  itens: Item[];
}

/** Busca do servidor. Tenta por uns segundos, porque a tela pode abrir antes dele. */
async function buscar<T>(caminho: string): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    const resposta = await fetch(caminho).catch(() => null);
    if (resposta?.ok) return (await resposta.json()) as T;
    if (tentativa === 8) throw new Error('O servidor não respondeu.');
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export const buscarExemplos = () => buscar<LayoutSalvo[]>('/api/exemplos');
export const buscarIAs = () => buscar<{ gemini: boolean; claude: boolean }>('/api/ias');

/** Pede o layout e avisa a cada passo, enquanto a IA trabalha. */
export async function planejar(
  evento: Evento,
  travados: Item[],
  ia: EscolhaIA,
  aoReceber: (p: Progresso) => void,
  sinal: AbortSignal,
): Promise<void> {
  const resposta = await fetch('/api/planejar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ evento, travados, ia }),
    signal: sinal,
  });
  if (!resposta.ok || !resposta.body) {
    const corpo = (await resposta.json().catch(() => null)) as { erro?: string; detalhes?: string[] } | null;
    throw new Error(
      corpo?.erro ? [corpo.erro, ...(corpo.detalhes ?? [])].join('\n') : 'O servidor não respondeu. Confira se o "npm run dev" está rodando.',
    );
  }

  const leitor = resposta.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  let terminou = false;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    const linhas = (resto + value).split('\n');
    resto = linhas.pop() ?? '';
    for (const linha of linhas.filter(Boolean)) {
      const p = JSON.parse(linha) as Progresso;
      if (p.tipo === 'fim' || p.tipo === 'falha') terminou = true;
      aoReceber(p);
    }
  }
  if (!terminou) throw new Error('A conexão com o servidor caiu antes de terminar.');
}
