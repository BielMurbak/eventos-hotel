import { useState } from 'react';
import { z } from 'zod';
import { eventoSchema, fixoSchema, portaSchema, type Evento } from '../compartilhado/tipos.ts';

/**
 * Salões salvos pra usar de novo em outros eventos (ex.: "Restaurante Allegro").
 * Ficam só neste navegador, como os eventos. Pra levar a outro computador,
 * salve um evento com o salão e abra o arquivo lá.
 */

const CHAVE = 'eventos-hotel:saloes';
const MAX_SALOES = 40;

const salaoSchema = z.object({
  id: z.string().min(1),
  salvoEm: z.number(),
  sala: eventoSchema.shape.sala,
  portas: z.array(portaSchema).max(40),
  fixos: z.array(fixoSchema).max(60),
});
export type SalaoSalvo = z.infer<typeof salaoSchema>;

function ler(): SalaoSalvo[] {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as unknown;
    if (!Array.isArray(bruto)) return [];
    // Um salão com defeito não some com os outros.
    return bruto.flatMap((s) => {
      const lido = salaoSchema.safeParse(s);
      return lido.success ? [lido.data] : [];
    });
  } catch {
    return [];
  }
}

function gravar(lista: SalaoSalvo[]): string {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(lista));
    return '';
  } catch {
    return 'O navegador ficou sem espaço pra salvar o salão. Apague salões ou eventos antigos, ou use uma imagem da planta menor.';
  }
}

/** O salão de um evento, pronto pra guardar. */
export const salaoDoEvento = (evento: Evento): Omit<SalaoSalvo, 'id' | 'salvoEm'> => ({
  sala: evento.sala,
  portas: evento.portas,
  fixos: evento.fixos,
});

/** Troca o salão do evento pelo salvo. O layout continua, e a conferência mostra o que não coube. */
export const usarSalao = (evento: Evento, salao: SalaoSalvo): Evento => ({
  ...evento,
  sala: structuredClone(salao.sala),
  portas: structuredClone(salao.portas),
  fixos: structuredClone(salao.fixos),
});

export function useSaloes() {
  const [saloes, setSaloes] = useState<SalaoSalvo[]>(ler);
  const [erro, setErro] = useState('');

  const trocar = (lista: SalaoSalvo[]) => {
    const problema = gravar(lista);
    setErro(problema);
    if (!problema) setSaloes(lista);
    return !problema;
  };

  return {
    saloes,
    erro,
    /** Salva com o nome do salão. Um salão com o mesmo nome é substituído. */
    salvar(dados: Omit<SalaoSalvo, 'id' | 'salvoEm'>): boolean {
      const nome = dados.sala.nome.trim().toLowerCase();
      const outros = ler().filter((s) => s.sala.nome.trim().toLowerCase() !== nome);
      if (outros.length >= MAX_SALOES) {
        setErro(`Dá pra guardar até ${MAX_SALOES} salões. Apague um antes de salvar outro.`);
        return false;
      }
      return trocar([{ ...structuredClone(dados), id: crypto.randomUUID(), salvoEm: Date.now() }, ...outros]);
    },
    apagar(id: string) {
      trocar(ler().filter((s) => s.id !== id));
    },
  };
}
