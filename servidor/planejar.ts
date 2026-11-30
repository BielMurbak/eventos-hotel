import { z } from 'zod';
import { conferir, expandirPlano } from '../compartilhado/conferencia.ts';
import {
  planoSchema,
  type Conferencia,
  type Evento,
  type Item,
  type Plano,
  type Progresso,
} from '../compartilhado/tipos.ts';
import { montarPedido, type TentativaAnterior } from './pedido.ts';
import { ErroDeIA, type Provedor } from './provedores/tipos.ts';

/** 1 ideia inicial + 2 correções. Segura o uso da assinatura e, depois, o custo da API. */
export const MAX_TENTATIVAS = 3;

const { $schema: _, ...ESQUEMA_PLANO } = z.toJSONSchema(planoSchema) as Record<string, unknown>;

const contarErros = (c: Conferencia) => c.problemas.filter((p) => p.nivel === 'erro').length;

export async function planejarEvento(
  evento: Evento,
  travados: Item[],
  provedor: Provedor,
  avisar: (p: Progresso) => void,
  sinal: AbortSignal,
): Promise<void> {
  const inicio = Date.now();
  avisar({ tipo: 'etapa', mensagem: `Preparando ${provedor.nome}...` });
  await provedor.preparar(sinal);

  let melhor: { plano: Plano; itens: Item[]; conferencia: Conferencia } | undefined;
  let anterior: TentativaAnterior | undefined;
  let tentativas = 0;

  while (tentativas < MAX_TENTATIVAS) {
    avisar({
      tipo: 'etapa',
      mensagem: anterior
        ? `A IA está corrigindo ${anterior.problemas.filter((p) => p.nivel === 'erro').length} erro(s)...`
        : 'A IA está analisando a sala e planejando...',
    });
    let resposta: unknown;
    try {
      resposta = await provedor.planejar(await montarPedido(evento, travados, anterior), ESQUEMA_PLANO, sinal);
    } catch (e) {
      // Se uma correção falhar, ainda dá pra mostrar o melhor layout até aqui.
      if (!melhor || sinal.aborted) throw e;
      avisar({ tipo: 'etapa', mensagem: `A correção parou: ${e instanceof Error ? e.message : 'erro desconhecido'}` });
      break;
    }
    tentativas++;
    const lido = planoSchema.safeParse(resposta);
    if (!lido.success) {
      if (tentativas < MAX_TENTATIVAS) {
        avisar({ tipo: 'etapa', mensagem: 'A resposta veio fora do formato. Pedindo de novo...' });
        continue;
      }
      break;
    }

    avisar({ tipo: 'etapa', mensagem: 'Conferindo medidas, portas, estoque e caminhos...' });
    const plano = lido.data;
    const { itens, problemas } = expandirPlano(plano, evento, travados);
    const medido = conferir(evento, itens);
    const conferencia: Conferencia = {
      ...medido,
      ok: medido.ok && problemas.length === 0,
      problemas: [...problemas, ...medido.problemas],
    };
    avisar({ tipo: 'tentativa', numero: tentativas, plano, itens, conferencia });

    if (!melhor || contarErros(conferencia) < contarErros(melhor.conferencia)) melhor = { plano, itens, conferencia };
    if (conferencia.ok) break;
    anterior = { plano, problemas: conferencia.problemas, lugares: conferencia.lugares };
  }

  if (!melhor) throw new ErroDeIA('A IA não respondeu no formato esperado.');
  avisar({
    tipo: 'fim',
    ...melhor,
    provedor: provedor.nome,
    tentativas,
    segundos: Math.round((Date.now() - inicio) / 1000),
  });
}
