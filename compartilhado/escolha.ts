import { ehMesa, lugaresDoItem, maximoDeCadeiras } from './cena.ts';
import type { AreaPlanejada, Escolha, Evento, Item, Lado, Movel, TipoEvento } from './tipos.ts';

const MAX_LUGARES = 3000;

type Arranjo = AreaPlanejada['arranjo'];

/** Móveis em que alguém senta: mesas com cadeiras e cadeiras soltas. */
export const temLugar = (movel: Movel) => movel.categoria === 'cadeira' || (ehMesa(movel) && movel.lugares > 0);

/** O arranjo natural de um móvel em cada tipo de evento. */
export function arranjoDoTipo(tipo: TipoEvento, movel: Movel): Arranjo {
  if (movel.categoria === 'cadeira') return 'fileiras';
  if (movel.categoria !== 'mesa_retangular') return 'mesas';
  const porTipo: Partial<Record<TipoEvento, Arranjo>> = {
    escolar: 'escolar',
    espinha_de_peixe: 'espinha',
    formato_u: 'u',
    mesa_unica: 'mesa_unica',
  };
  return porTipo[tipo] ?? 'mesas';
}

/** De que lado da mesa ficam as cadeiras em cada arranjo. */
export function ladoDoArranjo(arranjo: Arranjo, movel: Movel): Lado {
  if (!ehMesa(movel) || movel.lugares === 0) return 'nenhum';
  if (arranjo === 'escolar' || arranjo === 'espinha' || arranjo === 'u') return 'baixo';
  if (arranjo === 'mesa_unica') return movel.profundidade >= 0.9 ? 'cima_e_baixo' : 'baixo';
  if (movel.categoria === 'mesa_redonda') return 'volta';
  return movel.largura <= 1 ? 'volta' : 'cima_e_baixo';
}

export function ladoDoTipo(tipo: TipoEvento, movel: Movel): Lado {
  if (tipo === 'meia_lua' && movel.categoria === 'mesa_redonda' && movel.lugares > 0) return 'meia_lua';
  return ladoDoArranjo(arranjoDoTipo(tipo, movel), movel);
}

/** Quantas cadeiras cabem em cada mesa, neste tipo de evento. */
export const maximoPorMesa = (tipo: TipoEvento, movel: Movel) => maximoDeCadeiras({ lado: ladoDoTipo(tipo, movel) }, movel);

/** Quantos lugares a escolha dá. */
export function lugaresDaEscolha(escolha: Escolha[], moveis: Movel[]): number {
  return escolha.reduce((soma, e) => {
    const movel = moveis.find((m) => m.id === e.movelId);
    if (!movel || !temLugar(movel)) return soma;
    return soma + e.quantidade * (movel.categoria === 'cadeira' ? 1 : e.cadeiras);
  }, 0);
}

/** Guarda a escolha e acerta o total de lugares. `null` volta pro automático. */
export function escolher(evento: Evento, escolha: Escolha[] | null): Evento {
  if (!escolha) return { ...evento, escolha: null };
  const validas = escolha.filter((e) => evento.moveis.some((m) => m.id === e.movelId));
  return { ...evento, escolha: validas, lugaresSentados: Math.min(MAX_LUGARES, lugaresDaEscolha(validas, evento.moveis)) };
}

/** Um ponto de partida: o que o layout já usa ou, sem layout, o móvel mais comum pro evento. */
export function sugerirEscolha(evento: Evento, itens: Item[] = []): Escolha[] {
  const disponiveis = evento.moveis.filter((m) => temLugar(m) && m.estoque > 0);
  const doLayout = disponiveis.flatMap((movel) => {
    const usados = itens.filter((i) => i.movelId === movel.id);
    if (usados.length === 0) return [];
    if (movel.categoria === 'cadeira') return [{ movelId: movel.id, quantidade: usados.length, cadeiras: 0 }];
    const vezes = new Map<number, number>();
    for (const i of usados) {
      const n = lugaresDoItem(i, movel).length;
      vezes.set(n, (vezes.get(n) ?? 0) + 1);
    }
    const cadeiras = [...vezes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
    return [{ movelId: movel.id, quantidade: usados.length, cadeiras }];
  });
  if (doLayout.length > 0) return doLayout;
  if (evento.lugaresSentados === 0) return [];

  const categoria: Movel['categoria'] =
    evento.tipo === 'auditorio' ? 'cadeira'
    : ['escolar', 'espinha_de_peixe', 'formato_u', 'mesa_unica'].includes(evento.tipo) ? 'mesa_retangular'
    : 'mesa_redonda';
  const pequenas = evento.tipo === 'cafe' || evento.tipo === 'coquetel';
  const movel =
    (pequenas && disponiveis.find((m) => ehMesa(m) && m.largura <= 1)) ||
    disponiveis.find((m) => m.categoria === categoria) ||
    disponiveis[0];
  if (!movel) return [];
  if (movel.categoria === 'cadeira') {
    return [{ movelId: movel.id, quantidade: Math.min(movel.estoque, evento.lugaresSentados), cadeiras: 0 }];
  }
  const cadeiras = Math.max(1, Math.min(8, maximoPorMesa(evento.tipo, movel)));
  return [{ movelId: movel.id, quantidade: Math.min(movel.estoque, Math.ceil(evento.lugaresSentados / cadeiras)), cadeiras }];
}

/** O que está errado na escolha, antes de gerar. */
export function conferirEscolha(evento: Evento): string[] {
  if (!evento.escolha) return [];
  const erros: string[] = [];
  for (const { movelId, quantidade, cadeiras } of evento.escolha) {
    if (quantidade === 0) continue;
    const movel = evento.moveis.find((m) => m.id === movelId);
    if (!movel || !temLugar(movel)) {
      erros.push('Um dos móveis escolhidos saiu do cadastro ou não tem mais lugares. Escolha de novo.');
      continue;
    }
    const maximo = maximoPorMesa(evento.tipo, movel);
    if (ehMesa(movel) && cadeiras > maximo) {
      erros.push(`${movel.nome}: neste formato, cabem até ${maximo} cadeiras por mesa, e você escolheu ${cadeiras}.`);
    }
  }
  const total = lugaresDaEscolha(evento.escolha, evento.moveis);
  if (total > MAX_LUGARES) {
    erros.push(`A escolha dá ${total} lugares, e o limite desta versão é ${MAX_LUGARES}.`);
  } else if (erros.length === 0 && total !== evento.lugaresSentados) {
    erros.push('O total de lugares não bate com as mesas e cadeiras escolhidas. Altere uma das quantidades pra atualizar o total.');
  }
  return erros;
}

/** Quantos ainda faltam de cada móvel escolhido. */
export function faltamDaEscolha(evento: Evento, usados: (movelId: string) => number): (Escolha & { faltam: number })[] {
  return (evento.escolha ?? [])
    .map((e) => ({ ...e, faltam: e.quantidade - usados(e.movelId) }))
    .filter((e) => e.faltam > 0);
}
