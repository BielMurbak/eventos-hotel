import type { Evento, Movel, TipoEvento } from './tipos.ts';

export const NOMES_TIPO: Record<TipoEvento, string> = {
  banquete: 'Banquete / jantar',
  auditorio: 'Auditório / palestra',
  escolar: 'Escolar / curso',
  formato_u: 'Formato em U / reunião',
  coquetel: 'Coquetel',
};

/** Medidas de exemplo. Troque pelas do hotel. */
export const MOVEIS_PADRAO: Movel[] = [
  { id: 'redonda', nome: 'Mesa redonda 1,80', categoria: 'mesa_redonda', largura: 1.8, profundidade: 1.8, lugares: 10, estoque: 20, circulavel: false, obrigatorio: 0 },
  { id: 'retangular', nome: 'Mesa retangular 1,80 x 0,60', categoria: 'mesa_retangular', largura: 1.8, profundidade: 0.6, lugares: 6, estoque: 40, circulavel: false, obrigatorio: 0 },
  { id: 'cadeira', nome: 'Cadeira', categoria: 'cadeira', largura: 0.5, profundidade: 0.5, lugares: 0, estoque: 250, circulavel: false, obrigatorio: 0 },
  { id: 'palco', nome: 'Palco', categoria: 'estrutura', largura: 4, profundidade: 2, lugares: 0, estoque: 1, circulavel: false, obrigatorio: 1 },
  { id: 'buffet', nome: 'Buffet', categoria: 'estrutura', largura: 3, profundidade: 0.8, lugares: 0, estoque: 2, circulavel: false, obrigatorio: 0 },
  { id: 'pista', nome: 'Pista de dança', categoria: 'estrutura', largura: 4, profundidade: 3, lugares: 0, estoque: 1, circulavel: true, obrigatorio: 0 },
];

export function eventoExemplo(): Evento {
  return {
    nome: 'Jantar de confraternização',
    tipo: 'banquete',
    pessoas: 80,
    lugaresSentados: 80,
    pedido:
      'Jantar com palco pra uma banda pequena. Quero um corredor bom pros garçons e que a maioria consiga ver o palco.',
    sala: {
      nome: 'Salão em L',
      pontos: [
        { x: 0, y: 0 },
        { x: 18, y: 0 },
        { x: 18, y: 9 },
        { x: 12, y: 9 },
        { x: 12, y: 15 },
        { x: 0, y: 15 },
      ],
    },
    portas: [
      { id: 'porta-1', nome: 'Entrada principal', parede: 4, posicao: 6, largura: 1.8, livre: 1.5 },
      { id: 'porta-2', nome: 'Serviço / cozinha', parede: 1, posicao: 6.5, largura: 1, livre: 1.2 },
    ],
    fixos: [{ id: 'fixo-1', nome: 'Pilar', x: 12, y: 5, largura: 0.5, profundidade: 0.5 }],
    moveis: structuredClone(MOVEIS_PADRAO),
    regras: { corredor: 0.6, corredorPrincipal: 1.2, espacoCadeira: 0.5 },
  };
}
