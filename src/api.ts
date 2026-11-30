import type { Evento, Item, Layout, Progresso } from '../compartilhado/tipos.ts';

/** Busca do servidor. Tenta por uns segundos, porque a tela pode abrir antes dele. */
async function buscar<T>(caminho: string): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    const resposta = await fetch(caminho).catch(() => null);
    if (resposta?.ok) return (await resposta.json()) as T;
    if (tentativa === 8) throw new Error('O servidor não respondeu.');
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export const buscarModelos = () => buscar<Layout[]>('/api/exemplos');

export interface PedidoDeGeracao {
  evento: Evento;
  travados: Item[];
  ajuste?: { instrucao: string; itens: Item[] };
  evitar?: string[];
}

/** Pede o layout e avisa a cada passo. */
export async function planejar(
  pedido: PedidoDeGeracao,
  /** Se devolver uma promessa, a próxima mensagem espera por ela. */
  aoReceber: (p: Progresso) => void | Promise<void>,
  sinal: AbortSignal,
): Promise<void> {
  const resposta = await fetch('/api/planejar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(pedido),
    signal: sinal,
  });
  if (!resposta.ok || !resposta.body) {
    const corpo = (await resposta.json().catch(() => null)) as { erro?: string; detalhes?: string[] } | null;
    throw new Error(corpo?.erro ? [corpo.erro, ...(corpo.detalhes ?? [])].join('\n') : 'Sem conexão com o servidor. Tente de novo.');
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
      await aoReceber(p);
    }
  }
  if (!terminou) throw new Error('A conexão caiu antes de terminar. Tente de novo.');
}
