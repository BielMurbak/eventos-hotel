import { describe, expect, it } from 'vitest';
import { arrumar } from '../compartilhado/arrumar.ts';
import { conferir } from '../compartilhado/conferencia.ts';
import { avisosDoCadastro, conferirCadastro } from '../compartilhado/geometria.ts';
import { aplicarEscolha, avisoDeMesas, mesasEscolhidas, planoSemGerador } from '../compartilhado/mesas.ts';
import { montar } from '../compartilhado/montador.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, type Evento, type Plano } from '../compartilhado/tipos.ts';

function comMesas(movelId: string, quantidade: number, cadeiras: number): Evento {
  const e = eventoExemplo();
  e.mesasEscolhidas = { movelId, quantidade, cadeiras };
  e.lugaresSentados = e.pessoas = quantidade * cadeiras;
  return e;
}

const montarSemGerador = (e: Evento) => arrumar(e, montar(planoSemGerador(e)!, e));

describe('o que falta no estoque', () => {
  /** Só mesas de 8 lugares. */
  const comEstoque = (mesas: number, cadeiras: number, lugares: number): Evento => {
    const e = eventoExemplo();
    const moveis = e.moveis
      .filter((m) => m.id === 'redonda' || m.categoria === 'cadeira')
      .map((m) => (m.id === 'redonda' ? { ...m, estoque: mesas, lugares: 8 } : { ...m, estoque: cadeiras }));
    return { ...e, tipo: 'banquete', moveis, pessoas: lugares, lugaresSentados: lugares, mesasEscolhidas: null };
  };

  it('no automático, avisa quantas mesas faltam sem bloquear', () => {
    const e = comEstoque(2, 200, 80);
    expect(avisoDeMesas(e)).toContain('Faltam 8 mesas');
    expect(conferirCadastro(e).join()).not.toContain('mesa');
    expect(avisoDeMesas(comEstoque(9, 200, 80))).toContain('Falta 1 mesa ');
    expect(avisoDeMesas(comEstoque(10, 200, 80))).toBe('');
    expect(avisoDeMesas({ ...e, tipo: 'auditorio' })).toBe('');
  });

  it('com mesas escolhidas, diz quantas mesas e cadeiras faltam', () => {
    const e = { ...comEstoque(2, 50, 80), mesasEscolhidas: { movelId: 'redonda', quantidade: 10, cadeiras: 8 } };
    // Não trava o gerar: vira aviso pra alugar.
    expect(conferirCadastro(e)).toEqual([]);
    const avisos = avisosDoCadastro(e).join();
    expect(avisos).toContain('Faltam 8 mesas');
    expect(avisos).toContain('Faltam 30 cadeiras');
    expect(avisoDeMesas(e)).toBe('');
  });
});

describe('mesas escolhidas na mão', () => {
  it('fica desligado em eventos salvos antes da opção existir', () => {
    const { mesasEscolhidas: _, ...antigo } = eventoExemplo();
    const lido = eventoSchema.parse(antigo);
    expect(lido.mesasEscolhidas).toBeNull();
    expect(mesasEscolhidas(lido)).toBeNull();
    expect(planoSemGerador(lido)).toBeNull();
  });

  it('ignora a escolha se a mesa saiu do cadastro', () => {
    const e = comMesas('nao-existe', 5, 8);
    expect(eventoSchema.safeParse(e).success).toBe(true);
    expect(mesasEscolhidas(e)).toBeNull();
  });

  it.each([
    ['redonda', 10, 8],
    ['retangular', 8, 6],
    ['quadrada', 15, 4],
  ])('monta %s: %i mesas com %i cadeiras, sem gerador', (movelId, quantidade, cadeiras) => {
    const e = comMesas(movelId, quantidade, cadeiras);
    const { itens, conferencia } = montarSemGerador(e);
    const mesas = itens.filter((i) => i.movelId === movelId);
    expect(mesas).toHaveLength(quantidade);
    expect(new Set(mesas.map((m) => m.cadeiras))).toEqual(new Set([cadeiras]));
    // Nenhuma outra mesa com cadeira entra no layout.
    expect(itens.filter((i) => i.movelId !== movelId && i.cadeiras > 0)).toHaveLength(0);
    expect(conferencia.ok).toBe(true);
  });

  it('avisa quando as mesas escolhidas não cabem', () => {
    const e = comMesas('redonda', 20, 10);
    const { itens, conferencia } = montarSemGerador(e);
    expect(itens.filter((i) => i.movelId === 'redonda').length).toBeLessThan(20);
    expect(conferencia.problemas.some((p) => p.nivel === 'erro' && p.mensagem.includes('Você escolheu 20 mesas'))).toBe(true);
  });

  it('faz o plano do gerador usar a mesa e as cadeiras escolhidas', () => {
    const e = comMesas('redonda', 9, 8);
    const plano: Plano = {
      resumo: '',
      decisoes: [],
      estruturas: [],
      avisos: [],
      areas: [
        { nome: 'A', arranjo: 'mesas', movelId: 'quadrada', x0: 0, y0: 0, x1: 18, y1: 7, lugares: 50, cadeiras: 4 },
        { nome: 'B', arranjo: 'mesas', movelId: 'redonda', x0: 0, y0: 8, x1: 12, y1: 15, lugares: 30, cadeiras: 10 },
        { nome: 'Bistrôs', arranjo: 'mesas', movelId: 'bistro', x0: 13, y0: 0, x1: 18, y1: 3, lugares: 0, quantidade: 3 },
      ],
    };
    const novo = aplicarEscolha(plano, e);
    const deMesa = novo.areas.filter((a) => a.movelId === 'redonda');
    expect(deMesa.every((a) => a.cadeiras === 8)).toBe(true);
    expect(deMesa.reduce((s, a) => s + a.lugares, 0)).toBe(72);
    // A área sem cadeira (bistrô) continua igual.
    expect(novo.areas.find((a) => a.movelId === 'bistro')).toEqual(plano.areas[2]);
  });

  it('confere o número de mesas e de cadeiras', () => {
    const e = comMesas('redonda', 10, 8);
    const { itens } = montarSemGerador(e);
    const semUma = itens.filter((i) => i.id !== itens.find((x) => x.movelId === 'redonda')!.id);
    expect(conferir(e, semUma).problemas.map((p) => p.mensagem)).toContain('Você escolheu 10 mesas "Mesa redonda 1,80", e o layout tem 9.');
    const outraQuantidade = itens.map((i, k) => (i.movelId === 'redonda' && k === itens.findIndex((x) => x.movelId === 'redonda') ? { ...i, cadeiras: 6 } : i));
    expect(conferir(e, outraQuantidade).problemas.some((p) => p.mensagem.includes('e você escolheu 8 por mesa'))).toBe(true);
  });

  it('avisa (sem travar) mais mesas que o estoque ou mais cadeiras que a mesa aceita', () => {
    expect(conferirCadastro(comMesas('redonda', 25, 8))).toEqual([]);
    expect(avisosDoCadastro(comMesas('redonda', 25, 8)).join(' ')).toContain('estoque: 20');
    expect(avisosDoCadastro(comMesas('quadrada', 5, 6)).join(' ')).toContain('até 4 cadeiras');
  });

  it('gera com as mesas pedidas mesmo passando do estoque', () => {
    // Só 4 no estoque, mas o salão comporta 8: sai com 8 e o resto fica pra alugar.
    const e = comMesas('redonda', 8, 8);
    e.moveis.find((m) => m.id === 'redonda')!.estoque = 4;
    const { itens, conferencia } = montarSemGerador(e);
    expect(itens.filter((i) => i.movelId === 'redonda')).toHaveLength(8);
    expect(conferencia.problemas.filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(conferencia.problemas.map((p) => p.mensagem).join()).toContain('Alugar ou emprestar 4');
  });

  it('não deixa o gerador encher as mesas além do escolhido', () => {
    // Mais lugares pedidos do que as mesas escolhidas dão: as mesas continuam com 6.
    const e = { ...comMesas('redonda', 8, 6), lugaresSentados: 80 };
    const { itens } = montarSemGerador(e);
    expect(itens.filter((i) => i.movelId === 'redonda').every((i) => i.cadeiras <= 6)).toBe(true);
  });
});
