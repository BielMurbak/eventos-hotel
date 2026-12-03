import type { Conferencia, Evento, Item } from './tipos.ts';

/**
 * As etapas de um evento, na ordem em que a equipe trabalha:
 * cadastro → salão → montagem → conferência e exportar.
 * Cada etapa diz se está feita, se falta algo ou se precisa de atenção.
 */

export type IdDaEtapa = 'cadastro' | 'salao' | 'montagem' | 'conferencia';
export type SituacaoDaEtapa = 'feita' | 'falta' | 'atencao';

export interface EtapaDoEvento {
  id: IdDaEtapa;
  numero: number;
  nome: string;
  situacao: SituacaoDaEtapa;
  /** Uma frase curta: o que já tem ou o que falta. */
  detalhe: string;
}

export const NOMES_DAS_ETAPAS: Record<IdDaEtapa, string> = {
  cadastro: 'Cadastro',
  salao: 'Salão',
  montagem: 'Montagem',
  conferencia: 'Conferência',
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function etapasDoEvento(evento: Evento, itens: Item[], conferencia: Conferencia | null, problemasDoCadastro: string[]): EtapaDoEvento[] {
  const faltaNoCadastro = [
    !evento.nome.trim() || evento.nome.trim() === 'Novo evento' ? 'o nome' : '',
    evento.pessoas > 0 ? '' : 'quantas pessoas',
    evento.data ? '' : 'a data',
  ].filter(Boolean);
  // Sem data dá pra seguir; sem nome ou sem pessoas, não.
  const cadastroOk = faltaNoCadastro.every((f) => f === 'a data');

  const salaoOk = evento.sala.pontos.length >= 3 && problemasDoCadastro.length === 0;
  const erros = conferencia?.problemas.filter((p) => p.nivel === 'erro').length ?? 0;
  const avisos = (conferencia?.problemas.length ?? 0) - erros;
  const cadeiras = itens.reduce((s, i) => s + i.cadeiras, 0);

  return [
    {
      id: 'cadastro',
      numero: 1,
      nome: NOMES_DAS_ETAPAS.cadastro,
      situacao: cadastroOk ? 'feita' : 'falta',
      detalhe: cadastroOk ? `${evento.pessoas} pessoas${evento.data ? '' : ', sem data'}` : `Falta ${faltaNoCadastro.join(', ')}`,
    },
    {
      id: 'salao',
      numero: 2,
      nome: NOMES_DAS_ETAPAS.salao,
      situacao: salaoOk ? 'feita' : 'atencao',
      detalhe: salaoOk ? evento.sala.nome || 'Salão definido' : (problemasDoCadastro[0] ?? 'Desenhe o salão'),
    },
    {
      id: 'montagem',
      numero: 3,
      nome: NOMES_DAS_ETAPAS.montagem,
      situacao: itens.length > 0 ? 'feita' : 'falta',
      detalhe: itens.length > 0 ? `${plural(itens.length, 'peça', 'peças')}, ${plural(cadeiras, 'cadeira', 'cadeiras')}` : 'Gere ou monte o layout',
    },
    {
      id: 'conferencia',
      numero: 4,
      nome: NOMES_DAS_ETAPAS.conferencia,
      situacao: itens.length === 0 ? 'falta' : erros > 0 ? 'atencao' : 'feita',
      detalhe:
        itens.length === 0
          ? 'Depois da montagem'
          : erros > 0
            ? `${plural(erros, 'ponto', 'pontos')} pra corrigir`
            : avisos > 0
              ? `Pronto, com ${plural(avisos, 'aviso', 'avisos')}`
              : 'Pronto pra exportar',
    },
  ];
}

/** A primeira etapa que ainda não está feita (ou a última, se tudo estiver pronto). */
export function proximaEtapa(etapas: EtapaDoEvento[]): EtapaDoEvento {
  return etapas.find((e) => e.situacao !== 'feita') ?? etapas.at(-1)!;
}
