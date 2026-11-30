import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ErroDoGerador } from './provedores/tipos.ts';

/** Onde o salão foi achado na imagem, em pixels. */
export interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Medida {
  /** Quantos metros vale um pixel da imagem enviada. */
  metrosPorPixel: number;
  largura: number;
  profundidade: number;
  fonte: 'cotas' | 'estimativa';
  explicacao: string;
}

const respostaSchema = z.object({
  largura_m: z.number().positive().max(500).nullable(),
  profundidade_m: z.number().positive().max(500).nullable(),
  fonte: z.enum(['cotas', 'estimativa']).catch('estimativa'),
  explicacao: z.string().max(400).catch(''),
});

export function pedidoDaMedida(arquivo: string, caixa: Caixa, imagem: { largura: number; altura: number }): string {
  const w = Math.round(caixa.x1 - caixa.x0);
  const h = Math.round(caixa.y1 - caixa.y0);
  return [
    `Abra a imagem ./${arquivo} com a ferramenta Read. É a planta baixa de um salão de eventos ou restaurante, com ${imagem.largura} x ${imagem.altura} pixels.`,
    `O salão principal foi achado nesta caixa, em pixels (origem no canto de cima à esquerda): x de ${Math.round(caixa.x0)} a ${Math.round(caixa.x1)} e y de ${Math.round(caixa.y0)} a ${Math.round(caixa.y1)}. Ela tem ${w} pixels de largura (horizontal) e ${h} de profundidade (vertical).`,
    'Diga quanto essa caixa mede em metros, por dentro das paredes.',
    '- Use as cotas (medidas escritas na planta). Elas podem estar em metros ("12,40"), em centímetros ("1240") ou com escala ("1:100").',
    '- Sem cotas, estime pelo tamanho das portas (uma folha tem uns 0,90 m), das mesas ou das cadeiras desenhadas, e use "estimativa".',
    '- Se só achar uma das medidas, mande a outra como null.',
    'Responda só com este JSON, sem nada antes ou depois:',
    '{"largura_m": número ou null, "profundidade_m": número ou null, "fonte": "cotas" ou "estimativa", "explicacao": "uma frase curta dizendo de onde tirou"}',
  ].join('\n');
}

/** Transforma a resposta em escala. Larguras que não fazem sentido viram erro. */
export function lerMedida(resposta: unknown, caixa: Caixa): Medida {
  const lido = respostaSchema.safeParse(resposta);
  if (!lido.success) throw new ErroDoGerador('Não consegui ler as medidas da planta. Digite a largura do salão.', 'Resposta da medida fora do formato.');
  const { largura_m, profundidade_m, fonte, explicacao } = lido.data;
  const w = caixa.x1 - caixa.x0;
  const h = caixa.y1 - caixa.y0;
  const escalas = [largura_m && w > 0 ? largura_m / w : 0, profundidade_m && h > 0 ? profundidade_m / h : 0].filter((e) => e > 0);
  if (escalas.length === 0) throw new ErroDoGerador('A planta não tem medidas que eu consiga ler. Digite a largura do salão.', 'Medida sem largura nem profundidade.');
  // Com as duas medidas, usa a média: uma cota errada pesa menos.
  const escala = escalas.reduce((s, e) => s + e, 0) / escalas.length;
  const largura = w * escala;
  const profundidade = h * escala;
  if (Math.max(largura, profundidade) < 2 || Math.max(largura, profundidade) > 300) {
    throw new ErroDoGerador('As medidas lidas não parecem de um salão. Digite a largura do salão.', `Medida fora do normal: ${largura} x ${profundidade} m.`);
  }
  return { metrosPorPixel: escala, largura, profundidade, fonte, explicacao };
}

export type LerPlanta = (arquivo: string, pedido: string, sinal: AbortSignal) => Promise<unknown>;

/** Grava a imagem num arquivo temporário, pede a leitura e apaga o arquivo. */
export async function medirPlanta(
  imagem: { base64: string; extensao: 'png' | 'jpg' | 'webp'; largura: number; altura: number },
  caixa: Caixa,
  pasta: string,
  ler: LerPlanta,
  sinal: AbortSignal,
): Promise<Medida> {
  const arquivo = `planta-${randomUUID()}.${imagem.extensao}`;
  const caminho = join(pasta, arquivo);
  await writeFile(caminho, Buffer.from(imagem.base64, 'base64'));
  try {
    return lerMedida(await ler(arquivo, pedidoDaMedida(arquivo, caixa, imagem), sinal), caixa);
  } finally {
    await rm(caminho, { force: true });
  }
}
