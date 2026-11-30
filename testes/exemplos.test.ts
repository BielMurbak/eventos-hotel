import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { conferir } from '../compartilhado/conferencia.ts';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { eventoSchema, itemSchema, planoSchema } from '../compartilhado/tipos.ts';

const pasta = new URL('../exemplos/', import.meta.url);
const arquivos = readdirSync(pasta).filter((a) => a.endsWith('.json'));
const layoutSchema = z.object({
  nome: z.string().min(1),
  origem: z.string().min(1),
  evento: eventoSchema,
  plano: planoSchema.nullable(),
  itens: z.array(itemSchema).min(1),
});

it('tem pelo menos um exemplo pra mostrar sem IA', () => {
  expect(arquivos.length).toBeGreaterThan(0);
});

it.each(arquivos)('%s abre e passa na conferência', (arquivo) => {
  const layout = layoutSchema.parse(JSON.parse(readFileSync(new URL(arquivo, pasta), 'utf8')));
  expect(conferirCadastro(layout.evento)).toEqual([]);
  expect(conferir(layout.evento, layout.itens).problemas.filter((p) => p.nivel === 'erro')).toEqual([]);
});
