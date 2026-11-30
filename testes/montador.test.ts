import { describe, expect, it } from 'vitest';
import { arrumar } from '../compartilhado/arrumar.ts';
import { espacosLivres } from '../compartilhado/caminhos.ts';
import { Cena, lugaresDoItem } from '../compartilhado/cena.ts';
import { conferir } from '../compartilhado/conferencia.ts';
import { area, contorno, dentroDoPoligono, limites } from '../compartilhado/geometria.ts';
import { aplicarSugestoes, eventoExemplo } from '../compartilhado/padroes.ts';
import { medidasIniciais, MODELOS_DE_SALA } from '../compartilhado/salas.ts';
import { montar } from '../compartilhado/montador.ts';
import type { AreaPlanejada, Evento, Item, Plano, TipoEvento } from '../compartilhado/tipos.ts';

function evento(sala: string, tipo: TipoEvento, lugares: number, medidas: Record<string, number> = {}): Evento {
  const modelo = MODELOS_DE_SALA.find((m) => m.id === sala)!;
  const e = eventoExemplo();
  e.tipo = tipo;
  e.pessoas = Math.max(1, lugares);
  e.lugaresSentados = lugares;
  e.sala.pontos = modelo.desenhar({ ...medidasIniciais(modelo), ...medidas });
  e.portas = [{ id: 'p1', nome: 'Entrada', parede: e.sala.pontos.length - 1, posicao: 2, largura: 1.2, livre: 1.2 }];
  e.fixos = [];
  e.moveis = aplicarSugestoes(e.moveis, tipo).map((m) => ({ ...m, obrigatorio: 0 }));
  return e;
}

function planoDeUmaArea(e: Evento, resto: Partial<AreaPlanejada>, foco?: string): Plano {
  const b = limites(contorno(e.sala.pontos));
  return {
    resumo: '',
    decisoes: [],
    avisos: [],
    estruturas: foco ? [{ movelId: foco, onde: 'parede', parede: 1, posicao: 0.5 }] : [],
    areas: [
      { nome: 'Público', arranjo: 'mesas', movelId: 'redonda', lugares: e.lugaresSentados, ...b, y0: b.y0 + (foco ? 3 : 0), ...resto },
    ],
  };
}

const erros = (e: Evento, itens: Item[]) =>
  conferir(e, itens)
    .problemas.filter((p) => p.nivel === 'erro')
    .map((p) => p.mensagem);

describe('montador', () => {
  const casos: [string, string, TipoEvento, number, Partial<AreaPlanejada>, string?][] = [
    ['banquete num retângulo', 'retangular', 'banquete', 60, {}, 'palco'],
    ['banquete no salão com diagonais', 'funil', 'banquete', 80, {}, 'palco'],
    ['banquete em L', 'l', 'banquete', 80, {}, 'palco'],
    ['anéis no salão redondo', 'redondo', 'casamento', 50, { arranjo: 'circulo', cadeiras: 8 }],
    ['auditório num retângulo', 'retangular', 'auditorio', 100, { arranjo: 'fileiras', movelId: 'cadeira', blocos: 2 }, 'palco'],
    ['auditório em leque', 'leque', 'auditorio', 100, { arranjo: 'fileiras', movelId: 'cadeira', blocos: 3 }, 'palco'],
    ['curso num retângulo', 'retangular', 'escolar', 30, { arranjo: 'escolar', movelId: 'retangular', cadeiras: 2 }, 'telao'],
    ['espinha de peixe', 'retangular', 'espinha_de_peixe', 24, { arranjo: 'espinha', movelId: 'retangular', cadeiras: 2 }, 'telao'],
    ['U', 'retangular', 'formato_u', 18, { arranjo: 'u', movelId: 'retangular', cadeiras: 2 }, 'telao'],
    ['mesa única', 'retangular', 'mesa_unica', 16, { arranjo: 'mesa_unica', movelId: 'retangular' }],
    ['café com mesas quadradas', 'chanfrado', 'cafe', 60, { movelId: 'quadrada' }],
    ['meia-lua', 'retangular', 'meia_lua', 30, { cadeiras: 5 }, 'palco'],
    ['ponta arredondada', 'arredondado', 'banquete', 50, {}],
    ['salão em T', 't', 'banquete', 60, {}],
  ];

  it.each(casos)('monta sem erro: %s', (_, sala, tipo, lugares, resto, foco) => {
    const e = evento(sala, tipo, lugares);
    const itens = montar(planoDeUmaArea(e, resto, foco), e);
    expect(erros(e, itens)).toEqual([]);
    expect(conferir(e, itens).lugares).toBe(lugares);
  });

  it('coloca estandes sem cadeira pela quantidade', () => {
    const e = evento('retangular', 'feira', 0);
    const itens = montar(planoDeUmaArea(e, { movelId: 'estande', quantidade: 6, lugares: 0 }), e);
    expect(itens).toHaveLength(6);
    expect(erros(e, itens)).toEqual([]);
  });

  it('não amontoa os estandes obrigatórios que já têm área', () => {
    const e = evento('retangular', 'feira', 0);
    e.moveis.find((m) => m.id === 'estande')!.obrigatorio = 6;
    const itens = montar(planoDeUmaArea(e, { movelId: 'estande', quantidade: 6, lugares: 0 }), e);
    expect(itens).toHaveLength(6);
    const menor = Math.min(...itens.flatMap((a) => itens.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    expect(menor).toBeGreaterThan(3);
  });

  it('deixa os dois braços do U iguais', () => {
    for (const lugares of [10, 14, 16, 18, 22]) {
      const e = evento('retangular', 'formato_u', lugares);
      const itens = montar(planoDeUmaArea(e, { arranjo: 'u', movelId: 'retangular', cadeiras: 2 }, 'telao'), e);
      const bracos = itens.filter((i) => Math.abs((i.rotacao % 180) - 90) < 1);
      const meio = bracos.reduce((s, i) => s + i.x, 0) / bracos.length;
      expect(bracos.filter((i) => i.x < meio)).toHaveLength(bracos.length / 2);
      expect(conferir(e, itens).lugares).toBe(lugares);
    }
  });

  it('não coloca público ao lado do palco quando cabe na frente', () => {
    const e = evento('retangular', 'auditorio', 60);
    const b = limites(contorno(e.sala.pontos));
    const itens = montar(planoDeUmaArea(e, { arranjo: 'fileiras', movelId: 'cadeira', y0: b.y0 }, 'palco'), e);
    const palco = itens.find((i) => i.movelId === 'palco')!;
    expect(itens.filter((i) => i.movelId === 'cadeira').every((c) => c.y > palco.y + 1)).toBe(true);
  });

  it('faz anéis simétricos no salão redondo', () => {
    const e = evento('redondo', 'casamento', 64, { d: 18 });
    const b = limites(contorno(e.sala.pontos));
    const plano = planoDeUmaArea(e, { arranjo: 'circulo', cadeiras: 8, ...b }, 'noivos');
    plano.estruturas.push({ movelId: 'pista', onde: 'frente_do_foco' });
    const itens = montar(plano, e);
    expect(erros(e, itens)).toEqual([]);
    const mesas = itens.filter((i) => i.movelId === 'redonda');
    const semPar = mesas.filter((m) => !mesas.some((n) => Math.hypot(n.x - (18 - m.x), n.y - m.y) < 0.5));
    expect(semPar.length).toBeLessThanOrEqual(2);
  });

  it('completa os lugares mesmo quando a área veio pequena demais', () => {
    const e = evento('retangular', 'banquete', 50);
    const itens = montar(planoDeUmaArea(e, { x0: 5, y0: 4, x1: 9, y1: 8 }), e);
    expect(conferir(e, itens).lugares).toBe(50);
  });

  it('mantém os itens travados e não passa do total', () => {
    const e = evento('retangular', 'banquete', 30);
    const travado: Item = { id: 'item-1', rotulo: 'M1', grupo: '', movelId: 'redonda', x: 7.5, y: 5, rotacao: 0, cadeiras: 10, lado: 'volta', travado: true };
    const itens = montar(planoDeUmaArea(e, { lugares: 20 }), e, [travado]);
    expect(itens).toContainEqual(travado);
    expect(conferir(e, itens).lugares).toBe(30);
    expect(new Set(itens.map((i) => i.id)).size).toBe(itens.length);
    expect(new Set(itens.map((i) => i.rotulo)).size).toBe(itens.length);
    expect(erros(e, itens)).toEqual([]);
  });

  it('deixa o corredor livre entre as portas', () => {
    const e = evento('retangular', 'banquete', 60, { l: 16, p: 12 });
    e.portas.push({ id: 'p2', nome: 'Cozinha', parede: 1, posicao: 6, largura: 1, livre: 1.2 });
    expect(erros(e, montar(planoDeUmaArea(e, {}), e))).toEqual([]);
  });

  it('no saguão com portas nas duas pontas, não deixa mesa perdida', () => {
    const e = evento('funil', 'banquete', 90, { l: 15, p: 14, d: 3, l2: 6, p2: 7 });
    e.portas = [
      { id: 'a', nome: 'Entrada', parede: 7, posicao: 7, largura: 1.8, livre: 1.2 },
      { id: 'b', nome: 'Cozinha', parede: 3, posicao: 3.5, largura: 1, livre: 1.2 },
    ];
    const itens = montar(planoDeUmaArea(e, { x0: 1, y0: 4, x1: 15, y1: 13, cadeiras: 9 }, 'palco'), e);
    expect(erros(e, itens)).toEqual([]);
    const mesas = itens.filter((i) => i.movelId === 'redonda');
    for (const m of mesas) {
      const vizinha = Math.min(...mesas.filter((n) => n !== m).map((n) => Math.hypot(n.x - m.x, n.y - m.y)));
      expect(vizinha).toBeLessThan(5.5);
    }
  });

  it('prefere grade completa a mesas em escadinha, mesmo com uma área ruim', () => {
    const e = eventoExemplo();
    const areas = [
      { x0: 0, y0: 2, x1: 18, y1: 15 },
      { x0: 3, y0: 1, x1: 14, y1: 12 },
      { x0: 0, y0: 3, x1: 12, y1: 13 },
    ];
    for (const area of areas) {
      const itens = montar(planoDeUmaArea(e, { ...area, cadeiras: 9 }, 'palco'), e);
      expect(conferir(e, itens).lugares).toBe(80);
      const mesas = itens.filter((i) => i.movelId === 'redonda');
      const distintos = (eixo: 'x' | 'y') => new Set(mesas.map((m) => Math.round(m[eixo] * 2))).size;
      expect(distintos('x') * distintos('y') - mesas.length).toBeLessThanOrEqual(4);
    }
  });

  it('usa as cadeiras que cabem antes de criar mais mesas', () => {
    const e = evento('retangular', 'banquete', 60, { l: 12, p: 9 });
    const itens = montar(planoDeUmaArea(e, { cadeiras: 8 }), e);
    expect(conferir(e, itens)).toMatchObject({ ok: true, lugares: 60 });
    expect(itens).toHaveLength(6);
  });

  it('coloca a estrutura obrigatória que o plano esqueceu', () => {
    const e = evento('retangular', 'banquete', 20);
    e.moveis.find((m) => m.id === 'buffet')!.obrigatorio = 2;
    const itens = montar(planoDeUmaArea(e, {}), e);
    expect(itens.filter((i) => i.movelId === 'buffet').map((i) => i.rotulo)).toEqual(['Buffet', 'Buffet 2']);
    expect(erros(e, itens)).toEqual([]);
  });

  it('encosta a estrutura na diagonal, virada pra dentro', () => {
    const e = evento('funil', 'banquete', 0);
    const plano = { ...planoDeUmaArea(e, {}), areas: [], estruturas: [{ movelId: 'buffet', onde: 'parede' as const, parede: 2, posicao: 0.5 }] };
    const [buffet] = montar(plano, e);
    expect(Math.abs(buffet!.rotacao % 90)).toBeGreaterThan(5);
    expect(dentroDoPoligono(buffet!, contorno(e.sala.pontos))).toBe(true);
    expect(erros(e, [buffet!])).toEqual([]);
  });

  it('não quebra com plano sem sentido', () => {
    const e = evento('retangular', 'banquete', 20);
    const plano = planoDeUmaArea(e, { movelId: 'nave', x0: 999, x1: -999 });
    plano.estruturas.push({ movelId: 'palco', onde: 'parede', parede: 99, posicao: 7 }, { movelId: 'redonda', onde: 'ponto', x: 1, y: 1 });
    expect(montar(plano, e).map((i) => i.movelId)).toEqual(['palco']);
  });
});

describe('espaçamento', () => {
  /** A menor distância entre os centros das mesas ou cadeiras. */
  const menorDistancia = (itens: Item[], id: string) => {
    const usados = itens.filter((i) => i.movelId === id);
    return Math.min(...usados.flatMap((a) => usados.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
  };
  const montarCom = (espacamento: Evento['espacamento'], lugares: number, medidas: Record<string, number>, resto: Partial<AreaPlanejada> = {}) => {
    const e = { ...evento('retangular', 'banquete', lugares, medidas), espacamento };
    const itens = montar(planoDeUmaArea(e, { cadeiras: 8, ...resto }, 'palco'), e);
    expect(erros(e, itens)).toEqual([]);
    expect(conferir(e, itens).lugares).toBe(lugares);
    return menorDistancia(itens, 'redonda');
  };

  it('espalha mais quando sobra espaço, mesmo se a área do plano for pequena', () => {
    const grande = { l: 24, p: 20 };
    const areas: Partial<AreaPlanejada>[] = [{}, { x0: 7, y0: 5, x1: 17, y1: 14 }];
    for (const area of areas) {
      const [compacto, confortavel, amplo] = (['compacto', 'confortavel', 'amplo'] as const).map((x) => montarCom(x, 64, grande, area));
      expect(confortavel).toBeGreaterThanOrEqual(4.2);
      expect(amplo).toBeGreaterThanOrEqual(confortavel!);
      expect(compacto).toBeGreaterThanOrEqual(3.39);
    }
  });

  it('aperta quando precisa, sem perder lugares', () => {
    expect(montarCom('amplo', 60, { l: 12, p: 12 })).toBeLessThan(5.2);
  });

  it('dá mais espaço entre as fileiras do auditório', () => {
    const distancia = (espacamento: Evento['espacamento']) => {
      const e = { ...evento('retangular', 'auditorio', 60, { l: 16, p: 14 }), espacamento };
      const itens = montar(planoDeUmaArea(e, { arranjo: 'fileiras', movelId: 'cadeira' }, 'palco'), e);
      expect(erros(e, itens)).toEqual([]);
      const ys = [...new Set(itens.filter((i) => i.movelId === 'cadeira').map((i) => i.y))].sort((a, b) => a - b);
      return ys[1]! - ys[0]!;
    };
    expect(distancia('confortavel')).toBeGreaterThan(distancia('compacto') + 0.2);
  });
});

describe('arrumar', () => {
  const mesa = (id: string, x: number, y: number, extra: Partial<Item> = {}): Item => ({
    id, rotulo: id, grupo: '', movelId: 'redonda', x, y, rotacao: 0, cadeiras: 10, lado: 'volta', travado: false, ...extra,
  });

  it('separa mesas coladas e tira da parede', () => {
    const e = evento('retangular', 'banquete', 30);
    const r = arrumar(e, [mesa('A', 1, 3), mesa('B', 6, 4), mesa('C', 7, 4)]);
    expect(r.conferencia.ok).toBe(true);
    expect(r.ajustes.length).toBeGreaterThan(0);
  });

  it('não mexe em item travado', () => {
    const e = evento('retangular', 'banquete', 20);
    const travada = mesa('A', 6, 4, { travado: true });
    const r = arrumar(e, [travada, mesa('B', 7, 4)]);
    expect(r.itens).toContainEqual(travada);
    expect(r.conferencia.ok).toBe(true);
  });

  it('coloca mais mesas quando faltam lugares', () => {
    const e = evento('retangular', 'banquete', 40);
    const r = arrumar(e, [mesa('A', 3, 3)]);
    expect(r.conferencia).toMatchObject({ ok: true, lugares: 40 });
  });

  it('reorganiza as mesas quando falta muita coisa, mantendo estruturas e travados', () => {
    const e = evento('retangular', 'banquete', 80, { l: 18, p: 16 });
    const palco = mesa('Palco', 9, 1, { movelId: 'palco', cadeiras: 0, lado: 'nenhum' });
    const travada = mesa('VIP', 4, 6, { travado: true });
    const r = arrumar(e, [palco, travada, mesa('A', 15.7, 13)], true);
    expect(r.conferencia).toMatchObject({ ok: true, lugares: 80 });
    expect(r.itens).toContainEqual(palco);
    expect(r.itens).toContainEqual(travada);
    expect(r.ajustes.join()).toContain('Reorganizei');
    // Na geração, o plano continua valendo: só completa.
    expect(arrumar(e, [palco, travada, mesa('A', 15.7, 13)]).ajustes.join()).not.toContain('Reorganizei');
  });

  it('se falta só uma mesa, não mexe nas outras', () => {
    const e = evento('retangular', 'banquete', 30, { l: 18, p: 14 });
    const mesas = [mesa('A', 3, 4), mesa('B', 8, 4)];
    const r = arrumar(e, mesas, true);
    expect(r.conferencia.ok).toBe(true);
    expect(r.itens).toEqual(expect.arrayContaining(mesas));
  });

  it('coloca a estrutura que falta sem mexer no resto', () => {
    const e = evento('retangular', 'banquete', 10);
    e.moveis.find((m) => m.id === 'palco')!.obrigatorio = 1;
    const a = mesa('A', 3, 7);
    const r = arrumar(e, [a]);
    expect(r.itens).toContainEqual(a);
    expect(r.ajustes).toContain('Coloquei: Palco.');
    expect(r.conferencia.ok).toBe(true);
  });

  it('não inventa que resolveu quando não cabe', () => {
    const e = evento('retangular', 'banquete', 200, { l: 6, p: 5 });
    const r = arrumar(e, [mesa('A', 3, 2.5)]);
    expect(r.conferencia.ok).toBe(false);
  });
});

describe('modelos de salão', () => {
  it.each(MODELOS_DE_SALA.map((m) => [m.nome, m] as const))('%s tem um desenho válido', (_, modelo) => {
    const sala = contorno(modelo.desenhar(medidasIniciais(modelo)));
    expect(area(sala)).toBeGreaterThan(60);
    const b = limites(sala);
    expect(b.x0).toBeGreaterThanOrEqual(-0.01);
    expect(b.y0).toBeGreaterThanOrEqual(-0.01);
  });

  it('o redondo tem mesmo a área de um círculo', () => {
    const redondo = MODELOS_DE_SALA.find((m) => m.id === 'redondo')!;
    expect(area(contorno(redondo.desenhar({ d: 14 }))) / (Math.PI * 49)).toBeCloseTo(1, 1);
  });

  it('acha os espaços vazios do salão em L sem sair dele', () => {
    const sala = contorno(eventoExemplo().sala.pontos);
    const espacos = espacosLivres(sala, []);
    expect(espacos.length).toBeGreaterThan(1);
    for (const r of espacos) {
      expect(dentroDoPoligono({ x: r.x0 + 0.1, y: r.y0 + 0.1 }, sala)).toBe(true);
      expect(dentroDoPoligono({ x: r.x1 - 0.1, y: r.y1 - 0.1 }, sala)).toBe(true);
    }
  });
});

it('a cena conta os lugares de mesas e de cadeiras soltas', () => {
  const e = evento('retangular', 'banquete', 0);
  const cena = new Cena(e);
  const cadeira: Item = { id: 'c', rotulo: 'C1', grupo: '', movelId: 'cadeira', x: 1, y: 1, rotacao: 0, cadeiras: 0, lado: 'nenhum', travado: false };
  expect(lugaresDoItem(cadeira, cena.movel('cadeira')!)).toHaveLength(1);
  expect(lugaresDoItem({ ...cadeira, movelId: 'quadrada', cadeiras: 4, lado: 'volta' }, cena.movel('quadrada')!)).toHaveLength(4);
});
