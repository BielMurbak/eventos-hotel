import { z } from 'zod';
import { arrumar, type Arrumacao } from '../compartilhado/arrumar.ts';
import { conferirEscolha, escolher, temLugar } from '../compartilhado/escolha.ts';
import { faltasDeEstoque } from '../compartilhado/estoque.ts';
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

const NUMERO = /\d|\b(uma|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta|quarenta|cinquenta)\b/i;

/**
 * Usa as quantidades que vieram no plano, mas só se o texto falar mesmo de
 * números e de mesas ou cadeiras. No pedido inicial, o formulário tem prioridade.
 * Numa mudança, vale o que a pessoa acabou de pedir.
 */
export function aplicarQuantidades(evento: Evento, plano: Plano, instrucao?: string): Evento {
  const texto = instrucao ?? (evento.escolha ? '' : evento.pedido);
  if (!plano.escolha?.length || !NUMERO.test(texto) || !/mesa|cadeira/i.test(texto)) return evento;
  const escolha = plano.escolha
    .filter((e) => e.quantidade > 0 && evento.moveis.some((m) => m.id === e.movelId && temLugar(m)))
    .map((e) => ({ ...e, quantidade: Math.min(3000, e.quantidade), cadeiras: Math.max(0, Math.min(40, e.cadeiras)) }));
  if (escolha.length === 0) return evento;

  const novo = escolher(evento, escolha);
  const problemas = [...conferirEscolha(novo), ...faltasDeEstoque(novo)];
  if (problemas.length > 0) {
    throw new ErroDoGerador(`Não dá pra fazer do jeito que foi pedido:\n${problemas.join('\n')}\nMude o pedido ou ajuste o cadastro.`);
  }
  return novo;
}

export async function planejarEvento(
  original: Evento,
  opcoes: Omit<OpcoesDoPedido, 'anterior'>,
  provedor: Provedor,
  avisar: (p: Progresso) => void,
  sinal: AbortSignal,
): Promise<void> {
  const inicio = Date.now();
  const { travados = [] } = opcoes;
  let evento = original;
  avisar({ tipo: 'etapa', etapa: 'preparando' });
  await provedor.preparar(sinal);

  let melhor: (Arrumacao & { plano: Plano; evento: Evento }) | undefined;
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
    // As quantidades são lidas uma vez só. A segunda tentativa muda apenas a divisão do salão.
    if (!melhor) evento = aplicarQuantidades(original, plano, opcoes.ajuste?.instrucao);
    const montados = montar(plano, evento, travados);
    avisar({ tipo: 'previa', itens: montados });
    avisar({ tipo: 'etapa', etapa: 'conferindo' });
    // Deixa a prévia sair antes das contas mais pesadas.
    await new Promise((r) => setTimeout(r, 0));
    const pronto = arrumar(evento, montados);
    if (pronto.ajustes.length > 0) avisar({ tipo: 'etapa', etapa: 'ajustando' });

    if (!melhor || contarErros(pronto) < contarErros(melhor)) melhor = { ...pronto, plano, evento };
    if (pronto.conferencia.ok) break;
    anterior = { plano, problemas: pronto.conferencia.problemas };
  }

  if (!melhor) throw new ErroDoGerador('Não consegui montar o layout desta vez. Tente de novo.', 'Resposta fora do formato.');
  const { resumo, decisoes, avisos } = melhor.plano;
  avisar({
    tipo: 'fim',
    evento: melhor.evento,
    explicacao: { resumo, decisoes, avisos },
    itens: melhor.itens,
    conferencia: melhor.conferencia,
    ajustes: melhor.ajustes,
    tentativas,
    segundos: Math.round((Date.now() - inicio) / 1000),
  });
}
