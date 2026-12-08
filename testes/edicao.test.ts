import { describe, expect, it } from 'vitest';
import { colarItens, dividirParede, girarJuntos, mudarCantos, redimensionarItem, tirarCanto, trocarSala } from '../compartilhado/edicao.ts';
import {
  alturaDoFixo,
  alturasDaAbertura,
  area,
  conferirCadastro,
  contorno,
  corpo,
  corrimaoDoFixo,
  degrausDaEscada,
  ehPorta,
  localizarPorta,
} from '../compartilhado/geometria.ts';
import { Cena } from '../compartilhado/cena.ts';
import { distanciasAteParedes, montarFileiras, montarFolha, textoDaMontagem } from '../compartilhado/montagem.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { medidasIniciais, MODELOS_DE_SALA } from '../compartilhado/salas.ts';
import type { Evento, Item } from '../compartilhado/tipos.ts';

const centros = (e: Evento) => e.portas.map((p) => localizarPorta(p, e.sala.pontos)!.centro);
const item = (dados: Partial<Item>): Item => ({
  id: 'i', rotulo: 'M1', grupo: '', movelId: 'redonda', x: 3, y: 4, rotacao: 0, cadeiras: 8, lado: 'volta', travado: false, ...dados,
});

describe('edição do salão', () => {
  it('dividir e juntar paredes não tira as portas do lugar', () => {
    const e = eventoExemplo();
    for (let parede = 0; parede < e.sala.pontos.length; parede++) {
      const dividido = dividirParede(e, parede);
      expect(dividido.sala.pontos).toHaveLength(7);
      const junto = tirarCanto(dividido, parede + 1);
      for (const depois of [dividido, junto]) {
        centros(depois).forEach((c, i) => {
          expect(c.x).toBeCloseTo(centros(e)[i]!.x);
          expect(c.y).toBeCloseTo(centros(e)[i]!.y);
        });
      }
      expect(junto.sala.pontos).toEqual(e.sala.pontos);
    }
  });

  it('dividir uma parede curva mantém o formato', () => {
    const redondo = MODELOS_DE_SALA.find((m) => m.id === 'redondo')!;
    const e = { ...eventoExemplo(), portas: [], sala: { nome: '', lotacao: 0, planta: null, piso: 'madeira_clara' as const, aberto: false, pontos: redondo.desenhar({ d: 14 }) } };
    const antes = area(contorno(e.sala.pontos));
    expect(area(contorno(dividirParede(e, 0).sala.pontos)) / antes).toBeCloseTo(1, 1);
  });

  it('encolher uma parede mantém a porta dentro dela', () => {
    const e = eventoExemplo();
    const pontos = e.sala.pontos.map((p, i) => (i === 2 ? { ...p, y: 5 } : i === 3 ? { ...p, y: 5 } : p));
    expect(conferirCadastro({ ...mudarCantos(e, pontos), fixos: [] })).toEqual([]);
  });

  it.each(MODELOS_DE_SALA.map((m) => [m.nome, m] as const))('trocar pra "%s" deixa as portas em paredes válidas', (_, modelo) => {
    const novo = trocarSala(eventoExemplo(), modelo.desenhar(medidasIniciais(modelo)));
    const erros = conferirCadastro(novo).filter((m) => !m.includes('Pilar'));
    expect(erros).toEqual([]);
  });
});

describe('folha de montagem', () => {
  it('mede até a parede mais perto, inclusive em salão em L', () => {
    const { pontos } = eventoExemplo().sala;
    expect(distanciasAteParedes({ x: 3, y: 4 }, pontos)).toMatchObject([
      { parede: 6, metros: 3 },
      { parede: 1, metros: 4 },
    ]);
    expect(distanciasAteParedes({ x: 10, y: 13 }, pontos)).toMatchObject([
      { parede: 4, metros: 2 },
      { parede: 5, metros: 2 },
    ]);
  });

  it('junta as cadeiras em fileiras e blocos, mesmo com a sala virada', () => {
    const cadeiras = (rotacao: number) =>
      Array.from({ length: 2 }, (_, l) =>
        Array.from({ length: 6 }, (_, c) => {
          const u = c * 0.54 + (c > 2 ? 1.2 : 0);
          const v = l * 0.95;
          const p = rotacao === 90 ? { x: -v, y: u } : { x: u, y: v };
          return item({ ...p, movelId: 'cadeira', rotacao });
        }),
      ).flat();
    for (const rotacao of [0, 90]) {
      expect(montarFileiras(cadeiras(rotacao))).toMatchObject([
        { nome: 'Fileira 1', cadeiras: 6, blocos: [3, 3] },
        { nome: 'Fileira 2', cadeiras: 6, blocos: [3, 3] },
      ]);
      const { primeira } = montarFileiras(cadeiras(rotacao))[0]!;
      expect(Math.hypot(primeira.x, primeira.y)).toBeCloseTo(0);
    }
  });

  it('soma o que separar, agrupa as mesas e ordena pelo número', () => {
    const e = eventoExemplo();
    const itens = [
      item({ id: 'a', rotulo: 'M10' }),
      item({ id: 'b', rotulo: 'M2', cadeiras: 9 }),
      item({ id: 'c', rotulo: 'M1' }),
      item({ id: 'd', rotulo: 'Palco', movelId: 'palco', cadeiras: 0, lado: 'nenhum' }),
    ];
    const folha = montarFolha(e, itens);
    expect(folha.mesas.map((m) => m.item.rotulo)).toEqual(['M1', 'M2', 'M10']);
    expect(folha.totalCadeiras).toBe(25);
    expect(folha.separar).toContainEqual({ nome: 'Cadeiras', quantidade: 25, alugar: 0 });
    expect(folha.resumoDasMesas[0]).toMatchObject({ mesas: 2, cadeiras: 8 });
  });

  it('o texto pro WhatsApp leva data, recado e alerta', () => {
    const e = { ...eventoExemplo(), data: '2026-12-05', horario: '18:00', recado: 'Toalhas brancas' };
    const texto = textoDaMontagem(e, [item({})], 2);
    expect(texto).toContain('5 de dezembro');
    expect(texto).toContain('pronto até 18:00');
    expect(texto).toContain('2 ponto(s) pra corrigir');
    expect(texto).toContain('- 8x Cadeiras');
    expect(texto).toContain('Toalhas brancas');
    expect(textoDaMontagem(e, [item({})], 0)).not.toContain('ATENÇÃO');
  });
});

describe('mudar o tamanho de uma peça puxando', () => {
  const comBar = () => {
    const e = eventoExemplo();
    const itens = [
      { id: 'a', rotulo: 'Bar', grupo: '', movelId: 'bar', x: 5, y: 2, rotacao: 0, cadeiras: 0, lado: 'nenhum' as const, travado: false },
      { id: 'r', rotulo: 'M1', grupo: '', movelId: 'redonda', x: 8, y: 8, rotacao: 0, cadeiras: 8, lado: 'volta' as const, travado: false },
    ];
    return { e, itens };
  };

  it('guarda o tamanho novo na própria peça, sem mexer no cadastro', () => {
    const { e, itens } = comBar();
    const novos = redimensionarItem(e, itens, 'a', 4, 1.2)!;
    expect(novos.find((i) => i.id === 'a')).toMatchObject({ movelId: 'bar', largura: 4 });
    // A profundidade é a do cadastro, então não fica guardada.
    expect(novos.find((i) => i.id === 'a')!.profundidade).toBeUndefined();
    expect(e.moveis.find((m) => m.id === 'bar')!.largura).toBe(2.5);
    const folha = montarFolha(e, novos);
    expect(folha.separar.map((s) => s.nome)).toContain('Bar sob medida 4,00 × 1,20 m');
  });

  it('o lado oposto fica parado: o centro anda junto', () => {
    const { e, itens } = comBar();
    // Puxando a direita do bar (2,5 m em x = 5) até 4 m, o centro vai pra 5,75.
    const novos = redimensionarItem(e, itens, 'a', 4, 1.2, { x: 5.75, y: 2 })!;
    expect(novos.find((i) => i.id === 'a')).toMatchObject({ x: 5.75, y: 2, largura: 4 });
    expect(corpo(novos[0]!, e.moveis.find((m) => m.id === 'bar')!).pontos.map((p) => p.x).sort((a, b) => a - b)[0]).toBeCloseTo(3.75);
  });

  it('voltar ao tamanho do cadastro tira a medida especial', () => {
    const { e, itens } = comBar();
    const maior = redimensionarItem(e, itens, 'a', 4, 1.2)!;
    const devolta = redimensionarItem(e, maior, 'a', 2.5, 1.2)!;
    expect(devolta.find((i) => i.id === 'a')!.largura).toBeUndefined();
  });

  it('não mexe em mesa redonda nem quando o tamanho é o mesmo', () => {
    const { e, itens } = comBar();
    expect(redimensionarItem(e, itens, 'r', 3, 3)).toBeNull();
    expect(redimensionarItem(e, itens, 'a', 2.5, 1.2)).toBeNull();
  });

  it('mesa retangular menor fica com menos cadeiras', () => {
    const e = eventoExemplo();
    const ret = e.moveis.find((m) => m.categoria === 'mesa_retangular')!;
    const itens: Item[] = [item({ movelId: ret.id, lado: 'cima_e_baixo', cadeiras: 6 })];
    const novos = redimensionarItem(e, itens, 'i', 1, ret.profundidade)!;
    expect(novos[0]!.cadeiras).toBe(4);
  });

  it('gira vários itens em volta do centro comum', () => {
    const { e, itens } = comBar();
    const ret = e.moveis.find((m) => m.categoria === 'mesa_retangular')!;
    const dois: Item[] = [
      { ...itens[0]!, x: 2, y: 5 },
      item({ id: 'b', movelId: ret.id, x: 6, y: 5, lado: 'cima_e_baixo', cadeiras: 4 }),
    ];
    const girados = girarJuntos(e, dois, ['a', 'b'], 90);
    expect(girados[0]).toMatchObject({ x: 4, y: 3, rotacao: 90 });
    expect(girados[1]).toMatchObject({ x: 4, y: 7, rotacao: 90 });
  });

  it('mesa redonda não muda de ângulo, mas anda junto no giro do grupo', () => {
    const { e, itens } = comBar();
    const girados = girarJuntos(e, itens, ['r'], 45);
    expect(girados[1]).toMatchObject({ x: 8, y: 8, rotacao: 0 });
    const meiaLua = girarJuntos(e, [{ ...itens[1]!, lado: 'meia_lua' }], ['r'], 45);
    expect(meiaLua[0]!.rotacao).toBe(45);
    const juntos = girarJuntos(e, itens, ['a', 'r'], 180);
    expect(juntos[1]).toMatchObject({ x: 5, y: 2, rotacao: 0 });
    expect(juntos[0]).toMatchObject({ x: 8, y: 8, rotacao: 180 });
  });

  it('item travado não gira', () => {
    const { e, itens } = comBar();
    const girados = girarJuntos(e, [{ ...itens[0]!, travado: true }], ['a'], 15);
    expect(girados[0]!.rotacao).toBe(0);
  });

  it('cola cópias deslocadas, destravadas e com outro id', () => {
    const { itens } = comBar();
    const coladas = colarItens([{ ...itens[0]!, travado: true }], 1);
    expect(coladas[0]).toMatchObject({ x: 6, y: 3, travado: false, rotulo: '', movelId: 'bar' });
    expect(coladas[0]!.id).not.toBe('a');
  });
});

describe('janelas, vidros, escadas e desníveis', () => {
  const janela = { id: 'j', nome: 'Janela', tipo: 'janela' as const, parede: 0, posicao: 3, largura: 1.5, livre: 0 };

  it('janela e vidro não contam como entrada', () => {
    const e = eventoExemplo();
    const comJanela = { ...e, portas: [...e.portas, janela] };
    expect(new Cena(comJanela).portas).toHaveLength(new Cena(e).portas.length);
    expect(ehPorta(janela)).toBe(false);
    expect(ehPorta(e.portas[0]!)).toBe(true);
  });

  it('cada abertura tem uma altura comum, e a porta não tem peitoril', () => {
    expect(alturasDaAbertura(janela)).toEqual({ peitoril: 1, altura: 1.2 });
    expect(alturasDaAbertura({ ...janela, tipo: 'vidro' })).toEqual({ peitoril: 0, altura: 2.4 });
    expect(alturasDaAbertura({ tipo: undefined, peitoril: 1, altura: undefined }).peitoril).toBe(0);
  });

  it('janela que passa do teto vira problema no cadastro', () => {
    const e = eventoExemplo();
    const alta = { ...e, portas: [...e.portas, { ...janela, peitoril: 1.5, altura: 2 }] };
    expect(conferirCadastro(alta).some((m) => m.includes('passa da altura da parede'))).toBe(true);
    expect(conferirCadastro({ ...e, portas: [...e.portas, janela] })).toEqual(conferirCadastro(e));
  });

  it('escada tem degraus de até 18 cm e já vem com corrimão', () => {
    const escada = { tipo: 'escada' as const, altura: 1 };
    expect(degrausDaEscada(escada)).toBe(6);
    expect(corrimaoDoFixo({ tipo: 'escada' })).toBe('dois_lados');
    expect(corrimaoDoFixo({ tipo: 'desnivel' })).toBe('nenhum');
    expect(alturaDoFixo({ tipo: 'desnivel' })).toBe(0.2);
  });
});
