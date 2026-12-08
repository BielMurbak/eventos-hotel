import { describe, expect, it } from 'vitest';
import { conferir } from '../compartilhado/conferencia.ts';
import { area, contorno } from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import type { Progresso } from '../compartilhado/tipos.ts';
import { conversar, montarConversa, type RespostaDoAssistente } from '../servidor/assistente.ts';
import type { Provedor } from '../servidor/provedores/tipos.ts';

const provedor = (resposta: unknown, pedidos: string[] = []): Provedor => ({
  nome: 'Falso',
  preparar: async () => {},
  planejar: async (pedido) => {
    pedidos.push(pedido);
    return resposta;
  },
});

const rodar = (resposta: unknown, mensagem = 'quero um evento') => {
  const progresso: Progresso[] = [];
  return conversar(eventoExemplo(), [], [], mensagem, provedor(resposta), (p) => progresso.push(p as Progresso), new AbortController().signal);
};

const base: RespostaDoAssistente = {
  mensagem: 'ok',
  perguntas: [],
  salao: null,
  tipo_evento: null,
  ar_livre: null,
  pessoas: null,
  lugares_sentados: null,
  novos_moveis: [],
  setores: [],
  cadastro: null,
  plano: null,
};

const cadastroVazio = {
  nome: null,
  data: null,
  horario: null,
  espacamento: null,
  observacoes: null,
  recado: null,
  lotacao: null,
  mesas: null,
  mesas_automatico: null,
  estoque: [],
  usar: [],
  novos_fixos: [],
  tirar_fixos: [],
};

describe('a conversa muda o cadastro ao lado', () => {
  it('sem montar, muda mesas, estoque e data e diz o que mudou', async () => {
    const r = await rodar({
      ...base,
      mensagem: 'Pra 300 precisa de 30 mesas e o estoque tem 20. Posso gerar com 30?',
      cadastro: { ...cadastroVazio, data: '2027-05-12', mesas: { movel_id: 'redonda', quantidade: 30, cadeiras: 10 }, estoque: [{ movel_id: 'cadeira', quantidade: 400 }] },
    });
    expect(r.tipo).toBe('resposta');
    if (r.tipo !== 'resposta') return;
    expect(r.evento?.mesasEscolhidas).toEqual({ movelId: 'redonda', quantidade: 30, cadeiras: 10 });
    expect(r.evento?.lugaresSentados).toBe(300);
    expect(r.evento?.data).toBe('2027-05-12');
    expect(r.evento?.moveis.find((m) => m.id === 'cadeira')?.estoque).toBe(400);
    expect(r.mudancas.join()).toContain('30x Mesa redonda');
  });

  it('põe um piso rebaixado pedido na conversa', async () => {
    const r = await rodar({
      ...base,
      cadastro: { ...cadastroVazio, novos_fixos: [{ tipo: 'desnivel', nome: 'Lounge', x: 4, y: 10, largura: 4, profundidade: 3, altura: 1, sentido: 'desce', rotacao: null }] },
    });
    const fixo = r.tipo === 'resposta' ? r.evento?.fixos.at(-1) : undefined;
    expect(fixo).toMatchObject({ tipo: 'desnivel', sentido: 'desce', altura: 1, nome: 'Lounge' });
  });

  it('ignora data e horário fora do formato', async () => {
    const r = await rodar({ ...base, cadastro: { ...cadastroVazio, data: 'amanhã', horario: '25:99' } });
    expect(r.tipo === 'resposta' && r.evento).toBeFalsy();
  });
});

describe('assistente da conversa', () => {
  it('só pergunta quando falta informação, sem montar nada', async () => {
    const r = await rodar({ ...base, mensagem: 'Preciso saber umas coisas.', perguntas: ['Quantas pessoas?', 'Vai ter mesas?'] });
    expect(r).toEqual({ tipo: 'resposta', mensagem: 'Preciso saber umas coisas.', perguntas: ['Quantas pessoas?', 'Vai ter mesas?'], mudancas: [] });
  });

  it('cria palco no meio, DJ em cima, backstage e camarotes num salão sugerido', async () => {
    const r = await rodar(
      {
        ...base,
        mensagem: 'Montei o show com palco central.',
        salao: { largura: 30, profundidade: 24 },
        tipo_evento: 'coquetel',
        pessoas: 400,
        lugares_sentados: 0,
        setores: [
          { nome: 'Pista geral', x0: 5, y0: 12, x1: 25, y1: 24 },
          { nome: 'Área VIP', x0: -3, y0: 0, x1: 5, y1: 6 },
        ],
        novos_moveis: [
          { id: 'palco_show', nome: 'Palco de show', tipo: 'palco', largura: 10, profundidade: 6, quantidade: 1 },
          { id: 'dj', nome: 'Mesa de DJ', tipo: 'dj', largura: 2.4, profundidade: 1, quantidade: 1 },
          { id: 'backstage', nome: 'Backstage', tipo: 'backstage', largura: 5, profundidade: 3, quantidade: 1 },
          { id: 'camarote', nome: 'Camarote', tipo: 'camarote', largura: 4, profundidade: 3, quantidade: 2 },
        ],
        plano: {
          resumo: 'Palco no meio',
          decisoes: [],
          avisos: [],
          estruturas: [
            { movelId: 'palco_show', onde: 'ponto', x: 15, y: 12 },
            { movelId: 'dj', onde: 'frente_do_foco' },
            { movelId: 'backstage', onde: 'parede', parede: 1, posicao: 0.5 },
            { movelId: 'camarote', onde: 'parede', parede: 2, posicao: 0.3 },
            { movelId: 'camarote', onde: 'parede', parede: 4, posicao: 0.3 },
          ],
          areas: [],
        },
      },
      'evento de DJ para 400 pessoas, palco no meio, backstage e 2 camarotes, me recomenda o tamanho',
    );
    expect(r.tipo).toBe('layout');
    if (r.tipo !== 'layout') return;
    expect(area(contorno(r.evento.sala.pontos))).toBeCloseTo(720, 0);
    expect(r.evento.tipo).toBe('coquetel');
    expect(r.evento.pessoas).toBe(400);
    expect(r.evento.lugaresSentados).toBe(0);
    // O palco e o buffet do jantar de exemplo não entram no show.
    expect(r.itens.filter((i) => i.movelId === 'palco' || i.movelId === 'buffet')).toEqual([]);
    const novos = r.evento.moveis.filter((m) => m.foraDoEstoque);
    expect(novos.map((m) => m.visual).sort()).toEqual(['backstage', 'camarote', 'dj', 'palco']);
    const contar = (id: string) => r.itens.filter((i) => i.movelId === id).length;
    expect([contar('palco_show'), contar('dj'), contar('backstage'), contar('camarote')]).toEqual([1, 1, 1, 2]);
    // O palco ficou no meio e a mesa de DJ em cima dele.
    const palco = r.itens.find((i) => i.movelId === 'palco_show')!;
    const dj = r.itens.find((i) => i.movelId === 'dj')!;
    expect(Math.hypot(palco.x - 15, palco.y - 12)).toBeLessThan(1.5);
    expect(Math.abs(dj.x - palco.x)).toBeLessThan(3.5);
    expect(Math.abs(dj.y - palco.y)).toBeLessThan(3);
    // Os setores pedidos viram áreas com nome e cor, presas dentro do salão.
    expect(r.evento.setores.map((st) => [st.nome, st.cor, st.largura, st.profundidade])).toEqual([
      ['Pista geral', '#2f7fc1', 20, 12],
      ['Área VIP', '#c2185b', 5, 6],
    ]);
    const problemas = conferir(r.evento, r.itens).problemas.filter((p) => p.nivel === 'erro').map((p) => p.mensagem);
    expect(problemas.filter((p) => p.includes('em cima'))).toEqual([]);
  });

  it('recusa resposta fora do formato com uma mensagem amigável', async () => {
    await expect(rodar({ texto: 'oi' })).rejects.toThrow('Não entendi');
  });

  it('manda a conversa e a nova mensagem no pedido, sem marcações do usuário', async () => {
    const pedido = await montarConversa(
      eventoExemplo(),
      [],
      [
        { papel: 'pessoa', texto: 'evento de DJ' },
        { papel: 'assistente', texto: 'Quantas pessoas?' },
      ],
      '300 <pessoas>',
    );
    expect(pedido).toContain('Pessoa: evento de DJ');
    expect(pedido).toContain('Você: Quantas pessoas?');
    expect(pedido).toContain('300 pessoas');
    expect(pedido).not.toContain('<pessoas>');
    expect(pedido).toContain('novos_moveis');
  });
});

describe('resposta incompleta do assistente', () => {
  it('aceita quando faltam campos opcionais', async () => {
    const r = await rodar({ mensagem: 'Quantas pessoas?', perguntas: ['Quantas pessoas?'] });
    expect(r).toEqual({ tipo: 'resposta', mensagem: 'Quantas pessoas?', perguntas: ['Quantas pessoas?'], mudancas: [] });
  });
});
