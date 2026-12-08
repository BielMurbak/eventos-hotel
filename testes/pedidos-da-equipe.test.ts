import { describe, expect, it } from 'vitest';
import { arrumar } from '../compartilhado/arrumar.ts';
import { marcarMexidos } from '../compartilhado/edicao.ts';
import { avisosDoCadastro, conferirCadastro, corrimaoDoFixo, escadaDoDesnivel } from '../compartilhado/geometria.ts';
import { montar } from '../compartilhado/montador.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import type { Fixo, Item, Plano } from '../compartilhado/tipos.ts';
import { lerNumero } from '../src/componentes/Campos.tsx';

const peca = (id: string, movelId: string, x: number, y: number, extra: Partial<Item> = {}): Item => ({
  id,
  rotulo: '',
  grupo: '',
  movelId,
  x,
  y,
  rotacao: 0,
  cadeiras: 0,
  lado: 'nenhum',
  travado: false,
  ...extra,
});

describe('o que a pessoa coloca fica no lugar', () => {
  it('marca o que foi colocado ou mexido à mão, e não o resto', () => {
    const antes = [peca('a', 'buffet', 2, 2), peca('b', 'redonda', 5, 5)];
    const depois = [peca('a', 'buffet', 3, 2), antes[1]!, peca('manual-1', 'bar', 8, 8)];
    const marcados = marcarMexidos(antes, depois);
    expect(marcados.map((i) => [i.id, i.manter ?? false])).toEqual([
      ['a', true],
      ['b', false],
      ['manual-1', true],
    ]);
  });

  it('ao gerar, não mexe no buffet que a pessoa pôs nem cria outro igual', () => {
    const e = eventoExemplo();
    e.moveis = e.moveis.map((m) => (m.id === 'buffet' ? { ...m, obrigatorio: 1 } : m));
    const buffet = peca('manual-buffet', 'buffet', 3, 1.5, { manter: true });
    const plano: Plano = {
      resumo: '',
      decisoes: [],
      avisos: [],
      estruturas: [{ movelId: 'buffet', onde: 'parede' }],
      areas: [{ nome: 'Mesas', arranjo: 'mesas', movelId: 'redonda', x0: 0, y0: 4, x1: 12, y1: 15, lugares: 40 }],
    };
    const { itens } = arrumar(e, montar(plano, e, [buffet]));
    const buffets = itens.filter((i) => i.movelId === 'buffet');
    expect(buffets).toHaveLength(1);
    expect(buffets[0]).toMatchObject({ x: 3, y: 1.5 });
  });
});

describe('desnível', () => {
  const desnivel = (extra: Partial<Fixo>): Fixo => ({
    id: 'd',
    nome: 'Rebaixo',
    x: 6,
    y: 6,
    largura: 4,
    profundidade: 3,
    rotacao: 0,
    redondo: false,
    tapaVisao: false,
    tipo: 'desnivel',
    ...extra,
  });

  it('1 m pra baixo vira 6 degraus de quase 17 cm, com guarda-corpo', () => {
    const f = desnivel({ altura: 1, sentido: 'desce' });
    const escada = escadaDoDesnivel(f)!;
    expect(escada.degraus).toBe(6);
    expect(escada.espelho).toBeCloseTo(1 / 6);
    expect(escada.profundidade).toBeCloseTo(5 * 0.28);
    expect(corrimaoDoFixo(f)).toBe('volta');
  });

  it('dá pra tirar a escada e escolher sem guarda-corpo', () => {
    expect(escadaDoDesnivel(desnivel({ altura: 1, escada: false }))).toBeNull();
    expect(corrimaoDoFixo(desnivel({ altura: 1, sentido: 'desce', corrimao: 'nenhum' }))).toBe('nenhum');
  });

  it('a escada cabe no desnível mesmo se ele for raso', () => {
    const escada = escadaDoDesnivel(desnivel({ altura: 1.5, profundidade: 1 }))!;
    expect(escada.profundidade).toBeLessThanOrEqual(0.7 + 1e-9);
  });
});

describe('campos de medida', () => {
  it('entende centímetros num campo em metros', () => {
    const campo = { minimo: 0.05, maximo: 4, unidade: 'm' };
    expect(lerNumero('0,5', campo)).toBe(0.5);
    expect(lerNumero('50', campo)).toBe(0.5);
    expect(lerNumero('50 cm', campo)).toBe(0.5);
    expect(lerNumero('1,2m', campo)).toBe(1.2);
    expect(lerNumero('9', campo)).toBeNull();
    expect(lerNumero('', campo)).toBeNull();
  });

  it('num campo comum, 50 continua 50', () => {
    expect(lerNumero('50', { maximo: 100, unidade: 'm' })).toBe(50);
    expect(lerNumero('50', { maximo: 3000 })).toBe(50);
  });
});

describe('estoque', () => {
  it('faltar móvel não impede de gerar', () => {
    const e = eventoExemplo();
    e.lugaresSentados = e.pessoas = 400;
    expect(conferirCadastro(e)).toEqual([]);
    expect(avisosDoCadastro(e).join()).toContain('Faltam 150 cadeiras');
  });
});
