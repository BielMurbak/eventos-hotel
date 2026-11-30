import { describe, expect, it } from 'vitest';
import { colarItens, dividirParede, mudarCantos, redimensionarItem, tirarCanto, trocarSala } from '../compartilhado/edicao.ts';
import { area, conferirCadastro, contorno, localizarPorta } from '../compartilhado/geometria.ts';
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
    expect(folha.separar).toContainEqual({ nome: 'Cadeiras', quantidade: 25 });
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

  it('cria uma variante com o tamanho novo, fora do estoque', () => {
    const { e, itens } = comBar();
    const r = redimensionarItem(e, itens, 'a', 4, 1.2)!;
    const variante = r.evento.moveis.find((m) => m.id === 'bar-400x120')!;
    expect(variante).toMatchObject({ nome: 'Bar 4,00 × 1,20 m', largura: 4, profundidade: 1.2, foraDoEstoque: true, estoque: 1 });
    expect(r.itens.find((i) => i.id === 'a')!.movelId).toBe('bar-400x120');
    // O bar original continua no cadastro, do mesmo tamanho.
    expect(r.evento.moveis.find((m) => m.id === 'bar')!.largura).toBe(2.5);
  });

  it('peça criada pro evento e usada uma vez muda o próprio tamanho', () => {
    const { e, itens } = comBar();
    const r1 = redimensionarItem(e, itens, 'a', 4, 1.2)!;
    const r2 = redimensionarItem(r1.evento, r1.itens, 'a', 5, 1.2)!;
    expect(r2.evento.moveis.find((m) => m.id === 'bar-400x120')!.largura).toBe(5);
    expect(r2.evento.moveis.filter((m) => m.id.startsWith('bar-'))).toHaveLength(1);
  });

  it('não mexe em mesa redonda nem quando o tamanho é o mesmo', () => {
    const { e, itens } = comBar();
    expect(redimensionarItem(e, itens, 'r', 3, 3)).toBeNull();
    expect(redimensionarItem(e, itens, 'a', 2.5, 1.2)).toBeNull();
  });

  it('a obrigação do palco vai junto pra variante', () => {
    const e = eventoExemplo();
    const itens = [{ id: 'p', rotulo: 'Palco', grupo: '', movelId: 'palco', x: 9, y: 2, rotacao: 0, cadeiras: 0, lado: 'nenhum' as const, travado: false }];
    const r = redimensionarItem(e, itens, 'p', 6, 3)!;
    expect(r.evento.moveis.find((m) => m.id === 'palco')!.obrigatorio).toBe(0);
    expect(r.evento.moveis.find((m) => m.id === 'palco-600x300')!.obrigatorio).toBe(1);
  });

  it('cola cópias deslocadas, destravadas e com outro id', () => {
    const { itens } = comBar();
    const coladas = colarItens([{ ...itens[0]!, travado: true }], 1);
    expect(coladas[0]).toMatchObject({ x: 6, y: 3, travado: false, rotulo: '', movelId: 'bar' });
    expect(coladas[0]!.id).not.toBe('a');
  });
});
