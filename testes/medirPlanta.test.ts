import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerMedida, medirPlanta, pedidoDaMedida } from '../servidor/medirPlanta.ts';

const caixa = { x0: 100, y0: 50, x1: 500, y1: 350 };

describe('ler as medidas da planta', () => {
  it('pede a medida da caixa certa e só JSON', () => {
    const pedido = pedidoDaMedida('planta-1.jpg', caixa, { largura: 800, altura: 600 });
    expect(pedido).toContain('./planta-1.jpg');
    expect(pedido).toContain('400 pixels de largura');
    expect(pedido).toContain('300 de profundidade');
    expect(pedido).toContain('"largura_m"');
  });

  it('usa a média quando vêm as duas medidas', () => {
    const m = lerMedida({ largura_m: 20, profundidade_m: 15.6, fonte: 'cotas', explicacao: 'cotas de 20,00 e 15,60' }, caixa);
    expect(m.metrosPorPixel).toBeCloseTo((20 / 400 + 15.6 / 300) / 2, 6);
    expect(m.fonte).toBe('cotas');
  });

  it('aceita uma medida só', () => {
    const m = lerMedida({ largura_m: null, profundidade_m: 12, fonte: 'estimativa', explicacao: '' }, caixa);
    expect(m.largura).toBeCloseTo(16, 6);
    expect(m.profundidade).toBeCloseTo(12, 6);
  });

  it('recusa resposta sem medida, fora do formato ou absurda', () => {
    expect(() => lerMedida({ largura_m: null, profundidade_m: null, fonte: 'cotas', explicacao: '' }, caixa)).toThrow('Digite a largura');
    expect(() => lerMedida({ texto: 'oi' }, caixa)).toThrow('Digite a largura');
    expect(() => lerMedida({ largura_m: 0.5, profundidade_m: null, fonte: 'cotas', explicacao: '' }, caixa)).toThrow('não parecem');
  });

  it('apaga a imagem temporária, mesmo quando a leitura falha', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'planta-'));
    const imagem = { base64: Buffer.from('falsa').toString('base64'), extensao: 'png' as const, largura: 800, altura: 600 };
    let vista = '';
    const medida = await medirPlanta(imagem, caixa, pasta, async (arquivo) => {
      vista = arquivo;
      expect(existsSync(join(pasta, arquivo))).toBe(true);
      return { largura_m: 20, profundidade_m: 15, fonte: 'cotas', explicacao: 'ok' };
    }, new AbortController().signal);
    expect(medida.largura).toBeCloseTo(20, 6);
    expect(vista).toMatch(/^planta-.+\.png$/);
    await expect(medirPlanta(imagem, caixa, pasta, async () => { throw new Error('caiu'); }, new AbortController().signal)).rejects.toThrow('caiu');
    expect(readdirSync(pasta)).toEqual([]);
  });
});
