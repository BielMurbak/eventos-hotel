import type { Evento, Explicacao, Item, Layout, Progresso } from '../compartilhado/tipos.ts';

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
    // A imagem da planta baixa só serve pra desenhar; o gerador não precisa dela.
    body: JSON.stringify({ ...pedido, evento: { ...pedido.evento, sala: { ...pedido.evento.sala, planta: null } } }),
    signal: sinal,
  });
  await lerLinhas<Progresso>(resposta, aoReceber, (p) => p.tipo === 'fim' || p.tipo === 'falha');
}

/** Lê a resposta linha a linha (um JSON por linha) até a última mensagem. */
async function lerLinhas<T>(resposta: Response, aoReceber: (linha: T) => void | Promise<void>, ehFim: (linha: T) => boolean): Promise<void> {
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
      const lida = JSON.parse(linha) as T;
      if (ehFim(lida)) terminou = true;
      await aoReceber(lida);
    }
  }
  if (!terminou) throw new Error('A conexão caiu antes de terminar. Tente de novo.');
}

export interface MensagemDaConversa {
  papel: 'pessoa' | 'assistente';
  texto: string;
  perguntas?: string[];
  /** O que a conversa mudou no cadastro ao lado. */
  mudancas?: string[];
  /** A resposta trouxe um layout novo. */
  montou?: boolean;
  erro?: boolean;
}

export type ResultadoDaConversa =
  | { tipo: 'resposta'; mensagem: string; perguntas: string[]; mudancas?: string[]; evento?: Evento }
  | {
      tipo: 'layout';
      mensagem: string;
      perguntas: string[];
      mudancas?: string[];
      evento: Evento;
      itens: Item[];
      explicacao: Explicacao;
      ajustes: string[];
    };

export type LinhaDaConversa = Progresso | { tipo: 'conversa'; resultado: ResultadoDaConversa };

/** Manda uma mensagem pro assistente e avisa a cada passo. */
export async function conversar(
  pedido: { evento: Evento; itens: Item[]; historico: MensagemDaConversa[]; mensagem: string },
  aoReceber: (linha: LinhaDaConversa) => void,
  sinal: AbortSignal,
): Promise<void> {
  const historico = pedido.historico
    .filter((m) => !m.erro)
    .map((m) => ({ papel: m.papel, texto: [m.texto, ...(m.perguntas ?? [])].join('\n').slice(0, 4000) }))
    .slice(-30);
  const resposta = await fetch('/api/conversar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Sem a imagem da planta baixa: o assistente não precisa dela.
    body: JSON.stringify({ ...pedido, historico, evento: { ...pedido.evento, sala: { ...pedido.evento.sala, planta: null } } }),
    signal: sinal,
  });
  await lerLinhas<LinhaDaConversa>(resposta, aoReceber, (l) => l.tipo === 'conversa' || l.tipo === 'falha');
}
