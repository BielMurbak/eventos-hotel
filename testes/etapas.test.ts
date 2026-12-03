import { describe, expect, it } from 'vitest';
import { conferir } from '../compartilhado/conferencia.ts';
import { etapasDoEvento, proximaEtapa } from '../compartilhado/etapas.ts';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import type { Evento, Item } from '../compartilhado/tipos.ts';
import { dadosDoPerfil, PERFIS } from '../src/perfil.ts';

const etapas = (evento: Evento, itens: Item[] = []) =>
  etapasDoEvento(evento, itens, itens.length > 0 ? conferir(evento, itens) : null, conferirCadastro(evento));

const mesa = (id: string, x: number, y: number): Item => ({
  id,
  rotulo: '',
  grupo: '',
  movelId: 'redonda',
  x,
  y,
  rotacao: 0,
  cadeiras: 10,
  lado: 'volta',
  travado: false,
});

describe('etapas do evento', () => {
  it('evento novo: falta o nome e a montagem', () => {
    const lista = etapas({ ...eventoExemplo(), nome: 'Novo evento' });
    expect(lista.map((e) => e.id)).toEqual(['cadastro', 'salao', 'montagem', 'conferencia']);
    expect(lista[0]).toMatchObject({ situacao: 'falta', detalhe: 'Falta o nome, a data' });
    expect(lista[1]!.situacao).toBe('feita');
    expect(lista[2]!.situacao).toBe('falta');
    expect(proximaEtapa(lista).id).toBe('cadastro');
  });

  it('sem data dá pra seguir, mas avisa', () => {
    const lista = etapas(eventoExemplo());
    expect(lista[0]).toMatchObject({ situacao: 'feita', detalhe: '80 pessoas, sem data' });
    expect(proximaEtapa(lista).id).toBe('montagem');
  });

  it('salão com problema pede atenção', () => {
    const evento = eventoExemplo();
    const porta = evento.portas[0]!;
    const lista = etapas({ ...evento, portas: [porta, { ...porta, id: 'outra', nome: 'Outra' }] });
    expect(lista[1]!.situacao).toBe('atencao');
    expect(lista[1]!.detalhe).toMatch(/uma em cima da outra/);
  });

  it('conferência: pronta quando não há erro, atenção quando há', () => {
    const evento = { ...eventoExemplo(), data: '2026-12-20', pessoas: 10, lugaresSentados: 10 };
    const bom = etapas(evento, [mesa('a', 4, 4)]);
    expect(bom[2]).toMatchObject({ situacao: 'feita', detalhe: '1 peça, 10 cadeiras' });
    expect(bom[3]!.situacao).toBe(conferir(evento, [mesa('a', 4, 4)]).problemas.some((p) => p.nivel === 'erro') ? 'atencao' : 'feita');
    // Duas mesas no mesmo lugar: erro.
    const ruim = etapas(evento, [mesa('a', 4, 4), mesa('b', 4, 4)]);
    expect(ruim[3]!.situacao).toBe('atencao');
    expect(ruim[3]!.detalhe).toMatch(/pra corrigir/);
  });
});

describe('perfis', () => {
  it('só o gerente mexe no estoque', () => {
    expect(PERFIS.filter((p) => p.permissoes.editarEstoque).map((p) => p.id)).toEqual(['gerente']);
  });

  it('a equipe de montagem não muda nada', () => {
    expect(Object.values(dadosDoPerfil('montagem').permissoes).every((pode) => !pode)).toBe(true);
  });
});
