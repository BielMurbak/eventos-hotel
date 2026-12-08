import { describe, expect, it } from 'vitest';
import { conferir } from '../compartilhado/conferencia.ts';
import {
  area,
  cadeirasDaMesa,
  avisosDoCadastro,
  conferirCadastro,
  contorno,
  distancia,
  encaixarNaParede,
  formaRetangular,
  localizarPorta,
  quantoSaiDaSala,
} from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, type Evento, type Item } from '../compartilhado/tipos.ts';

/** Sala vazia 10 x 8, com uma porta embaixo e nada obrigatório. */
function salaSimples(lugares = 0): Evento {
  const e = eventoExemplo();
  e.lugaresSentados = lugares;
  e.sala.pontos = [
    { x: 0, y: 0, curva: 0 },
    { x: 10, y: 0, curva: 0 },
    { x: 10, y: 8, curva: 0 },
    { x: 0, y: 8, curva: 0 },
  ];
  e.portas = [{ id: 'p', nome: 'Entrada', parede: 2, posicao: 5, largura: 1.5, livre: 1.2 }];
  e.fixos = [];
  e.pessoas = 10;
  e.regras.lugaresAcessiveis = 0;
  e.moveis.forEach((m) => {
    m.obrigatorio = 0;
  });
  return e;
}

let n = 0;
function item(movelId: string, x: number, y: number, extra: Partial<Item> = {}): Item {
  n++;
  return { id: `i${n}`, rotulo: `I${n}`, grupo: '', movelId, x, y, rotacao: 0, cadeiras: 0, lado: 'nenhum', travado: false, ...extra };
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
      { x: 0, y: 0, curva: 0 },
      { x: 8, y: 0, curva: 0 },
      { x: 8, y: 4, curva: 0 },
      { x: 4, y: 4, curva: 0 },
      { x: 4, y: 8, curva: 0 },
      { x: 0, y: 8, curva: 0 },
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
    e.fixos = [{ id: 'f', nome: 'Pilar', x: 8, y: 4, largura: 0.5, profundidade: 0.5, rotacao: 0, redondo: false, tapaVisao: true, tipo: 'pilar' as const }];
    expect(erros(e, [redonda(1, 3)]).join()).toContain('parede');
    expect(erros(e, [redonda(5, 6)]).join()).toContain('porta "Entrada"');
    expect(erros(e, [redonda(7, 4)]).join()).toContain('Pilar');
    expect(erros(e, [redonda(2, 2), redonda(5.2, 2)]).join()).toContain('mais 0,20 m');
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
      { x: 0, y: 0, curva: 0 },
      { x: 10, y: 0, curva: 0 },
      { x: 10, y: 9, curva: 0 },
      { x: 0, y: 9, curva: 0 },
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
    // Faltar cadeira no estoque é aviso (alugar), não erro.
    expect(erros(e, [redonda(2, 2)]).join()).not.toContain('cadeiras no total');
    expect(conferir(e, [redonda(2, 2)]).problemas.map((p) => p.mensagem).join()).toContain('Alugar ou emprestar 5');
    e.moveis.find((m) => m.id === 'palco')!.obrigatorio = 1;
    expect(erros(e, [redonda(2, 2)]).join()).toContain('Falta colocar 1x Palco');
  });

  it('acusa lugares sem caminho até a porta', () => {
    const e = salaSimples(1);
    e.fixos = [{ id: 'f', nome: 'Divisória', x: 5, y: 3, largura: 10, profundidade: 0.1, rotacao: 0, redondo: false, tapaVisao: false, tipo: 'outro' as const }];
    expect(erros(e, [item('cadeira', 5, 1)]).join()).toContain('sem caminho');
    e.fixos[0]!.largura = 8;
    expect(erros(e, [item('cadeira', 5, 1)])).toEqual([]);
  });

  it('exige o corredor largo entre as portas, mas deixa passar pela pista', () => {
    const e = salaSimples();
    e.portas.push({ id: 'q', nome: 'Serviço', parede: 0, posicao: 5, largura: 1, livre: 1 });
    e.moveis.find((m) => m.id === 'pista')!.largura = 10;
    expect(erros(e, [item('pista', 5, 4)])).toEqual([]);
    e.fixos = [{ id: 'f', nome: 'Divisória', x: 4.5, y: 4, largura: 9, profundidade: 0.1, rotacao: 0, redondo: false, tapaVisao: false, tipo: 'outro' as const }];
    expect(erros(e, []).join()).toContain('Falta um corredor de 1,20 m');
  });

  it('aceita fileiras de auditório com 0,95 m entre elas', () => {
    const cadeiras: Item[] = [];
    for (let l = 0; l < 4; l++) for (let c = 0; c < 10; c++) cadeiras.push(item('cadeira', 2.5 + c * 0.55, 2 + l * 0.95));
    expect(erros(salaSimples(40), cadeiras)).toEqual([]);
  });
});

describe('checagens de conforto', () => {
  const avisos = (e: Evento, itens: Item[]) =>
    conferir(e, itens)
      .problemas.filter((p) => p.nivel === 'aviso')
      .map((p) => p.mensagem)
      .join();

  it('avisa quem está perto demais do palco, de costas ou atrás do pilar', () => {
    const e = salaSimples(10);
    e.tipo = 'auditorio';
    const palco = item('palco', 5, 1);
    expect(avisos(e, [palco, item('cadeira', 5, 2.8)])).toContain('O recomendado é 1,50 m');
    expect(avisos(e, [palco, item('cadeira', 5, 5, { rotacao: 180 })])).toContain('de costas');
    e.fixos = [{ id: 'f', nome: 'Pilar', x: 5, y: 4, largura: 0.5, profundidade: 0.5, rotacao: 0, redondo: true, tapaVisao: true, tipo: 'pilar' as const }];
    expect(avisos(e, [palco, item('cadeira', 5, 5.5)])).toContain('visão');
    e.fixos[0]!.tapaVisao = false;
    expect(avisos(e, [palco, item('cadeira', 5, 5.5)])).not.toContain('visão');
  });

  it('avisa quando falta espaço pra fila, quando aperta e quando a mesa fica vazia', () => {
    const e = salaSimples(12);
    const buffet = item('buffet', 5, 0.4);
    expect(avisos(e, [buffet, redonda(5, 2.6)])).toContain('pra fila');
    expect(avisos(e, [buffet, redonda(5, 5)])).not.toContain('pra fila');
    expect(avisos({ ...e, pessoas: 200 }, [])).toContain('apertado');
    expect(avisos(e, [redonda(2, 2), item('redonda', 7, 2, { cadeiras: 2, lado: 'volta' })])).toContain('quase vazia');
  });

  it('limita as cadeiras seguidas, e um corredor resolve', () => {
    const e = salaSimples(14);
    const fileira = (corredor: number) =>
      Array.from({ length: 14 }, (_, i) => item('cadeira', 1 + i * 0.54 + (i > 6 ? corredor : 0), 3));
    expect(erros(e, fileira(0)).join()).toContain('14 cadeiras seguidas');
    expect(erros(e, fileira(1.2))).toEqual([]);
  });

  it('exige a quantidade de lugares com acesso largo', () => {
    const e = salaSimples(1);
    e.regras.lugaresAcessiveis = 1;
    e.fixos = [
      { id: 'f', nome: 'Divisória', x: 4.65, y: 3, largura: 9.3, profundidade: 0.1, rotacao: 0, redondo: false, tapaVisao: false, tipo: 'outro' as const },
    ];
    expect(erros(e, [item('cadeira', 5, 1)]).join()).toContain('0 lugar(es) têm caminho de 0,90 m');
    expect(erros(e, [item('cadeira', 5, 5)])).toEqual([]);
  });

  it('lista o que foi checado e o resultado de cada item', () => {
    const { checagens } = conferir(salaSimples(20), [redonda(2, 2)]);
    expect(checagens.find((c) => c.nome === 'Número de lugares')?.situacao).toBe('erro');
    expect(checagens.find((c) => c.nome === 'Estoque')?.situacao).toBe('ok');
  });
});

describe('paredes curvas e portas', () => {
  const redondo = [
    { x: 7, y: 0, curva: 2.05 },
    { x: 14, y: 7, curva: 2.05 },
    { x: 7, y: 14, curva: 2.05 },
    { x: 0, y: 7, curva: 2.05 },
  ];

  it('abre a curva pra fora ou pra dentro, nos dois sentidos de desenho', () => {
    const base = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }];
    const comCurva = (curva: number) => area(contorno(base.map((p, i) => ({ ...p, curva: i === 0 ? curva : 0 }))));
    expect(comCurva(2)).toBeGreaterThan(90);
    expect(comCurva(-2)).toBeLessThan(70);
    const invertida = [...base].reverse().map((p, i) => ({ ...p, curva: i === 0 ? 2 : 0 }));
    expect(area(contorno(invertida))).toBeGreaterThan(90);
  });

  it('a porta na curva olha pro centro', () => {
    const porta = { id: 'p', nome: 'P', parede: 0, posicao: 5.5, largura: 1.2, livre: 1 };
    const { centro, paraDentro } = localizarPorta(porta, redondo)!;
    const ate = Math.hypot(7 - centro.x, 7 - centro.y);
    expect(paraDentro.x * ((7 - centro.x) / ate) + paraDentro.y * ((7 - centro.y) / ate)).toBeGreaterThan(0.99);
  });

  it('a porta arrastada nunca sai da linha da parede', () => {
    const sala = salaSimples().sala.pontos;
    expect(encaixarNaParede({ x: 4, y: -3 }, sala, 1)).toEqual({ parede: 0, posicao: 4 });
    expect(encaixarNaParede({ x: 12, y: 5 }, sala, 1)).toEqual({ parede: 1, posicao: 5 });
    // Perto do canto, ela para antes de passar da ponta.
    expect(encaixarNaParede({ x: 0.1, y: -1 }, sala, 2)).toEqual({ parede: 0, posicao: 1 });
    expect(encaixarNaParede({ x: 1, y: 1 }, sala, 50)).toBeNull();
    // Entre duas paredes, ela fica na que já estava. Só muda quando chega bem perto da outra.
    expect(encaixarNaParede({ x: 2, y: 2.5 }, sala, 1, 0)?.parede).toBe(0);
    expect(encaixarNaParede({ x: 0.2, y: 2.5 }, sala, 1, 0)?.parede).toBe(3);
  });

  it('a mesa respeita a parede curva', () => {
    const e = salaSimples(10);
    e.sala.pontos = redondo;
    e.portas = [{ id: 'p', nome: 'P', parede: 2, posicao: 5.5, largura: 1.2, livre: 1 }];
    expect(erros(e, [redonda(7, 4)])).toEqual([]);
    expect(erros(e, [redonda(2.2, 2.2)]).join()).toContain('parede');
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
    // Falta de cadeira não impede de gerar: vira aviso pra alugar.
    expect(conferirCadastro(e).join()).not.toContain('cadeiras');
    expect(avisosDoCadastro(e).join()).toContain('Faltam 250 cadeiras');
    e.sala.pontos = [
      { x: 0, y: 0, curva: 0 },
      { x: 5, y: 5, curva: 0 },
      { x: 5, y: 0, curva: 0 },
      { x: 0, y: 5, curva: 0 },
    ];
    expect(conferirCadastro(e).join()).toContain('se cruzam');
  });
});
