import { z } from 'zod';
import { arrumar, type Arrumacao } from '../compartilhado/arrumar.ts';
import { montar } from '../compartilhado/montador.ts';
import { planoSchema, type Evento, type Plano, type Progresso } from '../compartilhado/tipos.ts';
import { montarPedido, type OpcoesDoPedido } from './pedido.ts';
import { ErroDoGerador, type Provedor } from './provedores/tipos.ts';

/** 1 ideia e, só se o ajuste automático não resolver, mais 1. Segura o tempo e o custo. */
export const MAX_TENTATIVAS = 2;

export const ESQUEMA_PLANO: object = (() => {
  const { $schema: _, ...esquema } = z.toJSONSchema(planoSchema, { io: 'input' }) as Record<string, unknown>;
  return esquema;
})();

const contarErros = (a: Arrumacao) => a.conferencia.problemas.filter((p) => p.nivel === 'erro').length;

/** Passado deste tempo, a primeira ideia já vai pra tela: esperar outra rodada cansa. */
export const TEMPO_PRA_REFAZER = 30_000;

/**
 * Vale chamar o gerador de novo? Não quando o único erro é faltar muito lugar:
 * aí o salão é que é pequeno, e outra divisão não resolve (só dobra a espera).
 */
export function valeRefazer(a: Arrumacao, evento: Evento, gastou: number): boolean {
  if (gastou > TEMPO_PRA_REFAZER) return false;
  const erros = a.conferencia.problemas.filter((p) => p.nivel === 'erro');
  if (erros.length === 0) return false;
  const faltaDeLugar = erros.map((p) => /^Faltam (\d+) lugares\.$/.exec(p.mensagem)).filter((m) => m !== null);
  if (faltaDeLugar.length < erros.length) return true;
  const faltam = faltaDeLugar.reduce((s, m) => s + Number(m[1]), 0);
  return faltam < evento.lugaresSentados * 0.25;
}

export async function planejarEvento(
  evento: Evento,
  opcoes: Omit<OpcoesDoPedido, 'anterior'>,
  provedor: Provedor,
  avisar: (p: Progresso) => void,
  sinal: AbortSignal,
): Promise<void> {
  const inicio = Date.now();
  const { travados = [] } = opcoes;
  avisar({ tipo: 'etapa', etapa: 'preparando' });
  await provedor.preparar(sinal);

  let melhor: (Arrumacao & { plano: Plano }) | undefined;
  let anterior: OpcoesDoPedido['anterior'];
  let tentativas = 0;

  while (tentativas < MAX_TENTATIVAS) {
    avisar({ tipo: 'etapa', etapa: tentativas > 0 ? 'refazendo' : 'planejando' });
    let resposta: unknown;
    try {
      resposta = await provedor.planejar(await montarPedido(evento, { ...opcoes, anterior }), ESQUEMA_PLANO, sinal);
    } catch (e) {
      // Se a segunda chamada falhar, ainda dá pra mostrar a primeira ideia.
      if (!melhor || sinal.aborted) throw e;
      break;
    }
    tentativas++;
    const lido = planoSchema.safeParse(resposta);
    if (!lido.success) continue;

    const plano = lido.data;
    const montados = montar(plano, evento, travados);
    avisar({ tipo: 'previa', itens: montados });
    avisar({ tipo: 'etapa', etapa: 'conferindo' });
    // Deixa a prévia sair antes das contas mais pesadas.
    await new Promise((r) => setTimeout(r, 0));
    const pronto = arrumar(evento, montados);
    if (pronto.ajustes.length > 0) avisar({ tipo: 'etapa', etapa: 'ajustando' });

    if (!melhor || contarErros(pronto) < contarErros(melhor)) melhor = { ...pronto, plano };
    if (!valeRefazer(pronto, evento, Date.now() - inicio)) break;
    anterior = { plano, problemas: pronto.conferencia.problemas };
  }

  if (!melhor) throw new ErroDoGerador('Não consegui montar o layout desta vez. Tente de novo.', 'Resposta fora do formato.');
  const { resumo, decisoes, avisos } = melhor.plano;
  avisar({
    tipo: 'fim',
    explicacao: { resumo, decisoes, avisos },
    itens: melhor.itens,
    conferencia: melhor.conferencia,
    ajustes: melhor.ajustes,
    tentativas,
    segundos: Math.round((Date.now() - inicio) / 1000),
  });
}
