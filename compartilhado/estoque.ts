import { ehMesa } from './cena.ts';
import { lugaresDaEscolha, maximoPorMesa, temLugar } from './escolha.ts';
import type { Evento, Movel, TipoEvento } from './tipos.ts';

/** Formatos em que dá pra sentar sem mesa. */
const SEM_MESA: TipoEvento[] = ['auditorio', 'coquetel', 'feira'];

const mesas = (n: number) => (n === 1 ? '1 mesa' : `${n} mesas`);
const cadeiras = (n: number) => (n === 1 ? '1 cadeira' : `${n} cadeiras`);
const falta = (n: number) => (n === 1 ? 'Falta' : 'Faltam');

/** A mesa que o hotel mais tem. Serve pra dizer quantas a mais resolveriam. */
function mesaPrincipal(evento: Evento): Movel | undefined {
  return evento.moveis
    .filter((m) => ehMesa(m) && maximoPorMesa(evento.tipo, m) > 0)
    .sort((a, b) => b.estoque * maximoPorMesa(evento.tipo, b) - a.estoque * maximoPorMesa(evento.tipo, a))[0];
}

/**
 * O que falta no estoque pra fazer o evento. Vazio = dá pra fazer com o que tem.
 * O espaço do salão só é conferido na geração.
 */
export function faltasDeEstoque(evento: Evento): string[] {
  const faltas: string[] = [];
  const temCadeiras = evento.moveis.filter((m) => m.categoria === 'cadeira').reduce((s, m) => s + m.estoque, 0);
  const precisa = evento.escolha ? lugaresDaEscolha(evento.escolha, evento.moveis) : evento.lugaresSentados;

  if (evento.escolha) {
    for (const { movelId, quantidade } of evento.escolha) {
      const movel = evento.moveis.find((m) => m.id === movelId);
      // As cadeiras soltas entram na conta de todas as cadeiras, logo abaixo.
      if (!movel || !ehMesa(movel) || quantidade <= movel.estoque) continue;
      const n = quantidade - movel.estoque;
      faltas.push(`${falta(n)} ${mesas(n)} do tipo "${movel.nome}": você quer usar ${quantidade} e tem ${movel.estoque}.`);
    }
  } else if (!SEM_MESA.includes(evento.tipo) && precisa > 0) {
    const capacidade = evento.moveis
      .filter((m) => ehMesa(m) && temLugar(m))
      .reduce((s, m) => s + m.estoque * maximoPorMesa(evento.tipo, m), 0);
    if (capacidade < precisa) {
      const principal = mesaPrincipal(evento);
      if (principal) {
        const porMesa = maximoPorMesa(evento.tipo, principal);
        const n = Math.ceil((precisa - capacidade) / porMesa);
        faltas.push(
          `${falta(n)} ${mesas(n)} do tipo "${principal.nome}" (até ${porMesa} lugares): com as mesas que você tem, cabem ${capacidade} de ${precisa} pessoas sentadas.`,
        );
      } else {
        faltas.push('Cadastre uma mesa com cadeiras pra fazer este formato.');
      }
    }
  }
  if (temCadeiras < precisa) {
    const n = precisa - temCadeiras;
    faltas.push(`${falta(n)} ${cadeiras(n)}: o evento precisa de ${precisa} e você tem ${temCadeiras}.`);
  }
  return faltas;
}

/** Quando a escolha dá menos lugares do que pessoas, diz quantas mesas a mais resolvem. */
export function sugestaoDeLugares(evento: Evento): string {
  if (!evento.escolha || evento.tipo === 'coquetel' || evento.tipo === 'feira') return '';
  const faltam = evento.pessoas - lugaresDaEscolha(evento.escolha, evento.moveis);
  if (faltam <= 0) return '';
  const usada = evento.escolha
    .filter((e) => e.quantidade > 0 && e.cadeiras > 0 && evento.moveis.some((m) => m.id === e.movelId && ehMesa(m)))
    .sort((a, b) => b.quantidade - a.quantidade)[0];
  const lugares = `${falta(faltam)} ${faltam === 1 ? '1 lugar' : `${faltam} lugares`} pra sentar todo mundo`;
  if (!usada) return `${lugares}.`;
  const n = Math.ceil(faltam / usada.cadeiras);
  return `${lugares}. Pra resolver, use mais ${mesas(n)} com ${cadeiras(usada.cadeiras)} em cada.`;
}
