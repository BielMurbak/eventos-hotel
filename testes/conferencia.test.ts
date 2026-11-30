import { describe, expect, it } from 'vitest';
import { conferir, expandirPlano } from '../compartilhado/conferencia.ts';
import {
  area,
  cadeirasDaMesa,
  conferirCadastro,
  distancia,
  formaRetangular,
  localizarPorta,
  quantoSaiDaSala,
} from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, type Evento, type Item, type Plano } from '../compartilhado/tipos.ts';

/** Sala vazia 10 x 8, com uma porta embaixo e nada obrigatório. */
function salaSimples(lugares = 0): Evento {
  const e = eventoExemplo();
  e.lugaresSentados = lugares;
  e.sala.pontos = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 8 },
    { x: 0, y: 8 },
  ];
  e.portas = [{ id: 'p', nome: 'Entrada', parede: 2, posicao: 5, largura: 1.5, livre: 1.2 }];
  e.fixos = [];
  e.moveis.forEach((m) => {
    m.obrigatorio = 0;
  });
  return e;
}

let n = 0;
function item(movelId: string, x: number, y: number, extra: Partial<Item> = {}): Item {
  n++;
  return { id: `i${n}`, rotulo: `I${n}`, movelId, x, y, rotacao: 0, cadeiras: 0, lado: 'nenhum', travado: false, ...extra };
}
const redonda = (x: number, y: number) => item('redonda', x, y, { cadeiras: 10, lado: 'volta' });
const erros = (e: Evento, itens: Item[]) =>
  conferir(e, itens)
    .problemas.filter((p) => p.nivel === 'erro')
    .map((p) => p.mensagem);

describe('geometria', () => {
  it('mede distância entre formas e mostra sobreposição como negativa', () => {
    expect(distancia(formaRetangular(0, 0, 2, 2), formaRetangular(5, 0, 2, 2))).toBeCloseTo(3);
    expect(distancia(formaRetangular(0, 0, 2, 2), formaRetangular(1.5, 0, 2, 2))).toBeCloseTo(-0.5);
    const circulo = (x: number) => ({ pontos: [{ x, y: 0 }], raio: 1 });
    expect(distancia(circulo(0), circulo(3))).toBeCloseTo(1);
    expect(distancia(circulo(0), formaRetangular(2, 0, 1, 1))).toBeCloseTo(0.5);
    expect(distancia(circulo(0), formaRetangular(0, 0, 4, 4))).toBeCloseTo(-3);
  });

  it('aceita móvel encostado na parede e calcula a área da sala em L', () => {
    const sala = eventoExemplo().sala.pontos;
    expect(area(sala)).toBeCloseTo(18 * 9 + 12 * 6);
    expect(quantoSaiDaSala(formaRetangular(2, 1, 4, 2), sala)).toBeCloseTo(0);
    expect(quantoSaiDaSala(formaRetangular(15, 12, 1, 1), sala)).toBeGreaterThan(1);
  });

  it('percebe a quina do L entrando no meio de um móvel', () => {
    // Os cantos ficam dentro da sala, mas a quina reentrante (4,4) fura o móvel girado.
    const sala = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 8 },
      { x: 0, y: 8 },
    ];
    expect(quantoSaiDaSala(formaRetangular(3.9, 3.9, 5, 0.6, -45), sala)).toBeGreaterThan(0.1);
  });

  it('a área livre da porta aponta pra dentro, seja qual for o sentido do desenho', () => {
    const e = salaSimples();
    expect(localizarPorta(e.portas[0]!, e.sala.pontos)!.paraDentro.y).toBeCloseTo(-1);
    const invertida = [...e.sala.pontos].reverse();
    expect(localizarPorta({ ...e.portas[0]!, parede: 0 }, invertida)!.paraDentro.y).toBeCloseTo(-1);
  });

  it('gira as cadeiras junto com a mesa (90 graus: baixo vira esquerda)', () => {
    const e = salaSimples();
    const mesa = item('retangular', 5, 4, { cadeiras: 3, lado: 'baixo', rotacao: 90 });
    const cadeiras = cadeirasDaMesa(mesa, e.moveis.find((m) => m.id === 'retangular')!);
    expect(cadeiras).toHaveLength(3);
    expect(cadeiras.every((c) => c.x < 5 - 0.3)).toBe(true);
  });
});

describe('conferência', () => {
  it('aprova um layout simples que cabe', () => {
    const r = conferir(salaSimples(20), [redonda(2, 2), redonda(7, 2)]);
    expect(r.problemas).toEqual([]);
    expect(r).toMatchObject({ ok: true, lugares: 20 });
  });

  it('acusa parede, porta, item fixo e mesas coladas', () => {
    const e = salaSimples();
    e.fixos = [{ id: 'f', nome: 'Pilar', x: 8, y: 4, largura: 0.5, profundidade: 0.5 }];
    expect(erros(e, [redonda(1, 3)]).join()).toContain('parede');
    expect(erros(e, [redonda(5, 6)]).join()).toContain('porta "Entrada"');
    expect(erros(e, [redonda(7, 4)]).join()).toContain('Pilar');
    expect(erros(e, [redonda(2, 2), redonda(5.2, 2)]).join()).toContain('afaste mais 0,20 m');
    expect(erros(e, [redonda(2, 2), redonda(2.5, 2)]).join()).toContain('em cima do outro');
  });

  it('deixa encostar mesas retangulares que formam uma fileira', () => {
    const mesa = (x: number) => item('retangular', x, 3, { cadeiras: 3, lado: 'baixo' });
    expect(erros(salaSimples(6), [mesa(3), mesa(4.8)])).toEqual([]);
  });

  it('aceita o U montado do jeito que a skill ensina', () => {
    // Abertura pra cima. Cada braço ocupa 0,6 m de largura, e a base vai de fora a fora.
    const e = salaSimples(12);
    e.sala.pontos = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 9 },
      { x: 0, y: 9 },
    ];
    const braco = (x: number, lado: 'cima' | 'baixo') => item('retangular', x, 3.8, { rotacao: 90, cadeiras: 3, lado });
    const base = (x: number) => item('retangular', x, 5, { cadeiras: 3, lado: 'baixo' });
    expect(erros(e, [braco(3.3, 'baixo'), braco(6.3, 'cima'), base(3.9), base(5.7)])).toEqual([]);
  });

  it('acusa cadeiras demais, estoque, obrigatório e falta de lugares', () => {
    const e = salaSimples(30);
    expect(erros(e, [item('retangular', 3, 3, { cadeiras: 5, lado: 'baixo' })]).join()).toContain('cabem 3');
    expect(erros(e, [redonda(2, 2)]).join()).toContain('Faltam 20');
    e.moveis.find((m) => m.id === 'cadeira')!.estoque = 5;
    expect(erros(e, [redonda(2, 2)]).join()).toContain('10 cadeiras no total');
    e.moveis.find((m) => m.id === 'palco')!.obrigatorio = 1;
    expect(erros(e, [redonda(2, 2)]).join()).toContain('Faltam 1 de "Palco"');
  });

  it('acusa lugares sem caminho até a porta', () => {
    const e = salaSimples(1);
    e.fixos = [{ id: 'f', nome: 'Divisória', x: 5, y: 3, largura: 10, profundidade: 0.1 }];
    expect(erros(e, [item('cadeira', 5, 1)]).join()).toContain('sem caminho');
    e.fixos[0]!.largura = 8;
    expect(erros(e, [item('cadeira', 5, 1)])).toEqual([]);
  });

  it('exige o corredor largo entre as portas, mas deixa passar pela pista', () => {
    const e = salaSimples();
    e.portas.push({ id: 'q', nome: 'Serviço', parede: 0, posicao: 5, largura: 1, livre: 1 });
    e.moveis.find((m) => m.id === 'pista')!.largura = 10;
    expect(erros(e, [item('pista', 5, 4)])).toEqual([]);
    e.fixos = [{ id: 'f', nome: 'Divisória', x: 4.5, y: 4, largura: 9, profundidade: 0.1 }];
    expect(erros(e, []).join()).toContain('Falta um corredor de 1,20 m');
  });

  it('aceita fileiras de auditório com 0,95 m entre elas', () => {
    const cadeiras: Item[] = [];
    for (let l = 0; l < 4; l++) for (let c = 0; c < 10; c++) cadeiras.push(item('cadeira', 2.5 + c * 0.55, 2 + l * 0.95));
    expect(erros(salaSimples(40), cadeiras)).toEqual([]);
  });
});

describe('plano da IA', () => {
  const plano = (conjuntos: Plano['conjuntos']): Plano => ({ estrategia: '', decisoes: [], avisos: [], conjuntos });
  const conjunto = {
    nome: 'Mesas',
    movelId: 'redonda',
    x: 2,
    y: 2,
    rotacao: 0,
    colunas: 2,
    linhas: 1,
    espacoX: 4,
    espacoY: 0,
    cadeiras: 10,
    lado: 'volta' as const,
  };

  it('abre a grade, numera as mesas e preserva as travadas', () => {
    const travada: Item = { ...redonda(2, 6), rotulo: 'M1', travado: true };
    const { itens, problemas } = expandirPlano(plano([conjunto]), salaSimples(), [travada]);
    expect(problemas).toEqual([]);
    expect(itens.map((i) => i.rotulo)).toEqual(['M1', 'M2', 'M3']);
    expect(itens[0]).toEqual(travada);
    expect(itens[2]).toMatchObject({ x: 6, y: 2 });
    expect(new Set(itens.map((i) => i.id)).size).toBe(3);
  });

  it('recusa móvel inventado e grade gigante', () => {
    const { itens, problemas } = expandirPlano(
      plano([{ ...conjunto, movelId: 'sofa' }, { ...conjunto, colunas: 9999, linhas: 9999 }, { ...conjunto, colunas: 0 }]),
      salaSimples(),
    );
    expect(itens).toEqual([]);
    expect(problemas).toHaveLength(3);
  });
});

describe('cadastro', () => {
  it('o exemplo inicial é válido', () => {
    expect(eventoSchema.safeParse(eventoExemplo()).success).toBe(true);
    expect(conferirCadastro(eventoExemplo())).toEqual([]);
  });

  it('acusa paredes cruzadas, porta que não cabe e poucas cadeiras', () => {
    const e = salaSimples(500);
    e.portas[0]!.posicao = 9.9;
    expect(conferirCadastro(e).join()).toContain('não cabe na parede');
    expect(conferirCadastro(e).join()).toContain('250 cadeiras');
    e.sala.pontos = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 5, y: 0 },
      { x: 0, y: 5 },
    ];
    expect(conferirCadastro(e).join()).toContain('se cruzam');
  });
});
