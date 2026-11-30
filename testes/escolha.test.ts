import { describe, expect, it } from 'vitest';
import { arrumar } from '../compartilhado/arrumar.ts';
import { conferirCadastro } from '../compartilhado/cadastro.ts';
import { conferir } from '../compartilhado/conferencia.ts';
import { escolher, maximoPorMesa, sugerirEscolha } from '../compartilhado/escolha.ts';
import { contorno, limites } from '../compartilhado/geometria.ts';
import { faltasDeEstoque, sugestaoDeLugares } from '../compartilhado/estoque.ts';
import { montar } from '../compartilhado/montador.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, type AreaPlanejada, type Escolha, type Evento, type Item, type Plano, type Progresso, type TipoEvento } from '../compartilhado/tipos.ts';
import { montarPedido } from '../servidor/pedido.ts';
import { aplicarQuantidades, planejarEvento } from '../servidor/planejar.ts';

function evento(tipo: TipoEvento, escolha: Escolha[], largura = 18, profundidade = 14): Evento {
  const e = eventoExemplo();
  e.tipo = tipo;
  e.sala.pontos = [
    { x: 0, y: 0, curva: 0 },
    { x: largura, y: 0, curva: 0 },
    { x: largura, y: profundidade, curva: 0 },
    { x: 0, y: profundidade, curva: 0 },
  ];
  e.portas = [{ id: 'p', nome: 'Entrada', parede: 2, posicao: 2, largura: 1.2, livre: 1.2 }];
  e.fixos = [];
  e.moveis = e.moveis.map((m) => ({ ...m, obrigatorio: 0 }));
  return escolher(e, escolha);
}

const q = (movelId: string, quantidade: number, cadeiras = 0): Escolha => ({ movelId, quantidade, cadeiras });

function plano(e: Evento, areas: Partial<AreaPlanejada>[]): Plano {
  const b = limites(contorno(e.sala.pontos));
  return {
    resumo: '',
    decisoes: [],
    avisos: [],
    estruturas: [{ movelId: 'telao', onde: 'parede', parede: 1, posicao: 0.5 }],
    areas: areas.map((a) => ({ nome: 'Público', arranjo: 'mesas', movelId: 'redonda', lugares: 80, ...b, y0: 2, ...a })),
  };
}

const usados = (itens: Item[], id: string) => itens.filter((i) => i.movelId === id);
const erros = (e: Evento, itens: Item[]) =>
  conferir(e, itens)
    .problemas.filter((p) => p.nivel === 'erro')
    .map((p) => p.mensagem);

describe('quantidades escolhidas', () => {
  it('calcula os lugares e volta pro automático sem perder o total', () => {
    const e = evento('banquete', [q('redonda', 10, 8), q('cadeira', 5)]);
    expect(e.lugaresSentados).toBe(85);
    expect(escolher(e, null)).toMatchObject({ escolha: null, lugaresSentados: 85 });
  });

  const casos: [string, TipoEvento, Escolha, AreaPlanejada['arranjo']][] = [
    ['10 redondas com 8', 'banquete', q('redonda', 10, 8), 'mesas'],
    ['7 redondas com 5', 'banquete', q('redonda', 7, 5), 'mesas'],
    ['9 redondas em círculo', 'casamento', q('redonda', 9, 8), 'circulo'],
    ['15 quadradas com 4', 'cafe', q('quadrada', 15, 4), 'mesas'],
    ['6 meias-luas com 5', 'meia_lua', q('redonda', 6, 5), 'mesas'],
    ['11 mesas no escolar', 'escolar', q('retangular', 11, 2), 'escolar'],
    ['9 mesas na espinha', 'espinha_de_peixe', q('retangular', 9, 2), 'espinha'],
    ['8 mesas no U', 'formato_u', q('retangular', 8, 3), 'u'],
    ['9 mesas no U', 'formato_u', q('retangular', 9, 2), 'u'],
    ['6 mesas numa mesa única', 'mesa_unica', q('retangular', 6, 3), 'mesa_unica'],
    ['73 cadeiras soltas', 'auditorio', q('cadeira', 73), 'fileiras'],
    ['8 mesas sem cadeira', 'coquetel', q('quadrada', 8, 0), 'mesas'],
  ];
  it.each(casos)('usa exatamente: %s', (_, tipo, escolhido, arranjo) => {
    const e = evento(tipo, [escolhido]);
    expect(conferirCadastro(e)).toEqual([]);
    // O plano pede outra quantidade de propósito.
    const itens = montar(plano(e, [{ arranjo, movelId: escolhido.movelId, lugares: 40, cadeiras: 1 }]), e);
    const mesas = usados(itens, escolhido.movelId);
    expect(mesas).toHaveLength(escolhido.quantidade);
    expect(mesas.every((m) => m.cadeiras === escolhido.cadeiras)).toBe(true);
    expect(erros(e, itens)).toEqual([]);
  });

  it('mistura tipos, divide entre áreas e ignora o que não foi escolhido', () => {
    const e = evento('banquete', [q('redonda', 5, 8), q('quadrada', 6, 4)]);
    const areas = [
      { x1: 8, lugares: 30 },
      { x0: 10, lugares: 10 },
      { movelId: 'retangular', lugares: 20 },
    ];
    const itens = montar(plano(e, areas), e);
    expect(usados(itens, 'redonda')).toHaveLength(5);
    // O plano esqueceu as quadradas, mas elas foram escolhidas.
    expect(usados(itens, 'quadrada')).toHaveLength(6);
    expect(usados(itens, 'retangular')).toHaveLength(0);
    expect(erros(e, itens)).toEqual([]);
  });

  it('usa outro arranjo se as cadeiras não couberem no que o plano pediu', () => {
    const e = evento('banquete', [q('retangular', 6, 6)]);
    const itens = montar(plano(e, [{ arranjo: 'escolar', movelId: 'retangular' }]), e);
    expect(usados(itens, 'retangular').every((m) => m.cadeiras === 6)).toBe(true);
    expect(erros(e, itens)).toEqual([]);
  });

  it('conta as mesas travadas', () => {
    const e = evento('banquete', [q('redonda', 6, 8)]);
    const travada: Item = { id: 't', rotulo: 'M1', grupo: '', movelId: 'redonda', x: 9, y: 7, rotacao: 0, cadeiras: 8, lado: 'volta', travado: true };
    const itens = montar(plano(e, [{}]), e, [travada]);
    expect(usados(itens, 'redonda')).toHaveLength(6);
    expect(itens).toContainEqual(travada);
    expect(erros(e, itens)).toEqual([]);
  });

  it('avisa se faltar ou sobrar, e o corrigir completa', () => {
    const e = evento('banquete', [q('redonda', 4, 8)]);
    const itens = montar(plano(e, [{}]), e);
    const menos = itens.filter((i) => i.rotulo !== 'M4');
    expect(erros(e, menos).join()).toContain('Você escolheu 4x Mesa redonda 1,80, mas o layout tem 3');
    const r = arrumar(e, menos);
    expect(r.conferencia.ok).toBe(true);
    expect(usados(r.itens, 'redonda').map((m) => m.cadeiras)).toEqual([8, 8, 8, 8]);
    const tresEscolhidas = escolher(e, [q('redonda', 3, 8)]);
    expect(conferir(tresEscolhidas, itens).problemas.map((p) => p.mensagem).join()).toContain('escolheu 3x');
  });

  it('não finge que coube num salão pequeno', () => {
    const e = evento('banquete', [q('redonda', 12, 10)], 8, 7);
    const r = arrumar(e, montar(plano(e, [{}]), e));
    expect(r.conferencia.ok).toBe(false);
    expect(usados(r.itens, 'redonda').length).toBeLessThan(12);
  });
});

describe('conferência da escolha', () => {
  it('avisa sobre estoque, cadeiras por mesa e móvel que saiu do cadastro', () => {
    expect(conferirCadastro(evento('banquete', [q('redonda', 25, 4)])).join()).toContain('Faltam 5 mesas do tipo "Mesa redonda 1,80": você quer usar 25 e tem 20');
    expect(conferirCadastro(evento('banquete', [q('redonda', 5, 12)])).join()).toContain('cabem até 10 cadeiras');
    expect(conferirCadastro(evento('escolar', [q('retangular', 5, 6)])).join()).toContain('cabem até 3 cadeiras');
    const e = evento('banquete', [q('redonda', 5, 8)]);
    expect(conferirCadastro({ ...e, moveis: e.moveis.filter((m) => m.id !== 'redonda') }).join()).toContain('saiu do cadastro');
    expect(conferirCadastro({ ...e, lugaresSentados: 99 }).join()).toContain('não bate');
    expect(conferirCadastro(evento('banquete', [q('redonda', 0, 99)]))).toEqual([]);
  });

  it('sugere o que o layout já usa ou o móvel mais comum do evento', () => {
    const e = evento('banquete', [q('redonda', 4, 7)]);
    expect(sugerirEscolha(e, montar(plano(e, [{}]), e))).toEqual([q('redonda', 4, 7)]);
    expect(sugerirEscolha({ ...eventoExemplo(), tipo: 'auditorio' })).toEqual([q('cadeira', 80)]);
    expect(sugerirEscolha({ ...eventoExemplo(), tipo: 'cafe' })).toEqual([q('quadrada', 20, 4)]);
    for (const tipo of ['banquete', 'meia_lua', 'escolar', 'formato_u'] as const) {
      const sugerido = escolher({ ...eventoExemplo(), tipo, lugaresSentados: 30 }, sugerirEscolha({ ...eventoExemplo(), tipo, lugaresSentados: 30 }));
      expect(conferirCadastro(sugerido)).toEqual([]);
      expect(sugerido.lugaresSentados).toBeGreaterThanOrEqual(30);
    }
  });

  it('na meia-lua cabem menos cadeiras do que em volta da mesa', () => {
    const redonda = eventoExemplo().moveis.find((m) => m.id === 'redonda')!;
    expect(maximoPorMesa('meia_lua', redonda)).toBeLessThan(maximoPorMesa('banquete', redonda));
  });

  it('abre eventos salvos antes desta opção no automático', () => {
    const { escolha: _, ...antigo } = eventoExemplo();
    expect(eventoSchema.parse(antigo).escolha).toBeNull();
  });
});

it('o pedido leva as quantidades e esconde as mesas que não foram escolhidas', async () => {
  const texto = await montarPedido(evento('banquete', [q('redonda', 10, 8)]));
  expect(texto).toContain('- 10 `redonda`, com 8 cadeiras em cada (80 lugares)');
  expect(texto).not.toContain('- `quadrada`:');
  expect(texto).toContain('- `palco`:');
  expect(await montarPedido(eventoExemplo())).not.toContain('Quantidades escolhidas');
});

describe('o que falta no estoque', () => {
  const comEstoque = (e: Evento, estoques: Record<string, number>): Evento => ({
    ...e,
    moveis: e.moveis.map((m) => ({ ...m, estoque: estoques[m.id] ?? (m.categoria === 'estrutura' ? m.estoque : 0) })),
  });

  it('no automático, diz quantas mesas e cadeiras faltam', () => {
    const e = comEstoque({ ...eventoExemplo(), lugaresSentados: 80 }, { quadrada: 12, cadeira: 50 });
    expect(faltasDeEstoque(e)).toEqual([
      'Faltam 8 mesas do tipo "Mesa quadrada 0,80" (até 4 lugares): com as mesas que você tem, cabem 48 de 80 pessoas sentadas.',
      'Faltam 30 cadeiras: o evento precisa de 80 e você tem 50.',
    ]);
    expect(faltasDeEstoque(comEstoque(e, { quadrada: 20, cadeira: 80 }))).toEqual([]);
  });

  it('com quantidades escolhidas, compara com o que tem', () => {
    const e = comEstoque(evento('banquete', [q('quadrada', 15, 4)]), { quadrada: 14, cadeira: 60 });
    expect(faltasDeEstoque(e)).toEqual(['Falta 1 mesa do tipo "Mesa quadrada 0,80": você quer usar 15 e tem 14.']);
  });

  it('auditório não precisa de mesa, e sem mesa nenhuma pede o cadastro', () => {
    const soCadeira = (tipo: TipoEvento) => comEstoque({ ...eventoExemplo(), tipo }, { cadeira: 100 });
    expect(faltasDeEstoque(soCadeira('auditorio'))).toEqual([]);
    const semMesas = { ...soCadeira('banquete'), moveis: soCadeira('banquete').moveis.filter((m) => m.categoria === 'cadeira') };
    expect(faltasDeEstoque(semMesas).join()).toContain('Cadastre uma mesa');
  });

  it('sugere quantas mesas a mais sentam todo mundo', () => {
    const e = { ...evento('banquete', [q('quadrada', 10, 4)]), pessoas: 50 };
    expect(sugestaoDeLugares(e)).toBe('Faltam 10 lugares pra sentar todo mundo. Pra resolver, use mais 3 mesas com 4 cadeiras em cada.');
    expect(sugestaoDeLugares({ ...e, pessoas: 40 })).toBe('');
    expect(sugestaoDeLugares({ ...e, tipo: 'coquetel' })).toBe('');
  });
});

describe('quantidades pedidas por texto', () => {
  const comEscolha = (escolha: Plano['escolha']): Plano => ({ ...plano(eventoExemplo(), [{ movelId: 'quadrada', lugares: 60 }]), escolha });
  const quinze = comEscolha([q('quadrada', 15, 4)]);

  it('usa os números do pedido do cliente', () => {
    const e = { ...eventoExemplo(), pedido: 'Quero 15 mesas quadradas com 4 cadeiras' };
    expect(aplicarQuantidades(e, quinze)).toMatchObject({ escolha: [q('quadrada', 15, 4)], lugaresSentados: 60 });
    expect(aplicarQuantidades({ ...e, pedido: 'quinze mesas com quatro cadeiras' }, quinze).escolha).not.toBeNull();
  });

  it('ignora números inventados, que o texto não pediu', () => {
    for (const pedido of ['', 'Jantar elegante', 'São 80 pessoas', 'Mesas bonitas']) {
      expect(aplicarQuantidades({ ...eventoExemplo(), pedido }, quinze).escolha).toBeNull();
    }
    const e = { ...eventoExemplo(), pedido: '15 mesas com 4 cadeiras' };
    expect(aplicarQuantidades(e, comEscolha([q('sofa', 3, 2), q('palco', 2, 0)])).escolha).toBeNull();
  });

  it('o formulário vale mais que a descrição, mas a mudança vale mais que o formulário', () => {
    const e = { ...evento('banquete', [q('redonda', 5, 8)]), pedido: 'Quero 15 mesas quadradas' };
    expect(aplicarQuantidades(e, quinze).escolha).toEqual([q('redonda', 5, 8)]);
    expect(aplicarQuantidades(e, quinze, 'troque por 15 mesas quadradas').escolha).toEqual([q('quadrada', 15, 4)]);
    expect(aplicarQuantidades(e, quinze, 'leve o buffet pra parede 2').escolha).toEqual([q('redonda', 5, 8)]);
  });

  it('explica o que falta quando o pedido passa do estoque', () => {
    const e = { ...eventoExemplo(), pedido: '80 mesas quadradas com 4 cadeiras' };
    expect(() => aplicarQuantidades(e, comEscolha([q('quadrada', 80, 4)]))).toThrow(/Faltam 50 mesas[\s\S]*Faltam 70 cadeiras/);
  });

  it('devolve o evento atualizado junto com o layout', async () => {
    const progresso: Progresso[] = [];
    const base = evento('banquete', []);
    const e = { ...escolher(base, null), lugaresSentados: 80, pedido: '15 mesas quadradas com 4 cadeiras' };
    const provedor = { nome: 'falso', preparar: async () => {}, planejar: async () => quinze };
    await planejarEvento(e, {}, provedor, (p) => progresso.push(p), new AbortController().signal);
    const fim = progresso.find((p) => p.tipo === 'fim');
    expect(fim).toMatchObject({ evento: { escolha: [q('quadrada', 15, 4)], lugaresSentados: 60 }, conferencia: { ok: true, lugares: 60 } });
  });
});
