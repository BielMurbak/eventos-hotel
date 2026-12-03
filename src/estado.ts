import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { explicacaoSchema, eventoSchema, itemSchema, layoutSchema, type Evento, type Layout } from '../compartilhado/tipos.ts';

const CHAVE = 'eventos-hotel';
const CHAVE_ANTIGA = 'salao-ia';
const MAX_HISTORICO = 60;
/** Mudanças parecidas e seguidas (digitar, por exemplo) viram um passo só no desfazer. */
const TEMPO_PRA_JUNTAR = 1200;

const documentoSchema = z.object({
  id: z.string(),
  atualizadoEm: z.number(),
  evento: eventoSchema,
  itens: z.array(itemSchema),
  explicacao: explicacaoSchema.nullable(),
});
export type Documento = z.infer<typeof documentoSchema>;
export type Conteudo = Pick<Documento, 'evento' | 'itens' | 'explicacao'>;

interface Guardado {
  aberto: string;
  documentos: Documento[];
}

const novoDocumento = (conteudo: Conteudo): Documento => ({
  id: crypto.randomUUID(),
  atualizadoEm: Date.now(),
  ...conteudo,
});

function ler(chave: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(chave) ?? 'null') as unknown;
  } catch {
    return null;
  }
}

/** Abre o que estava salvo neste navegador. Um evento com defeito não derruba os outros. */
function carregar(): Guardado {
  const salvo = ler(CHAVE) as { aberto?: unknown; documentos?: unknown } | null;
  const lista = Array.isArray(salvo?.documentos) ? (salvo.documentos as unknown[]) : [];
  const documentos = lista.flatMap((d) => {
    const lido = documentoSchema.safeParse(d);
    return lido.success ? [lido.data] : [];
  });

  if (documentos.length === 0) {
    // Traz o evento feito na primeira versão do sistema.
    const antigo = ler(CHAVE_ANTIGA) as { evento?: unknown; itens?: unknown } | null;
    const evento = eventoSchema.safeParse(antigo?.evento);
    const itens = z.array(itemSchema).safeParse(antigo?.itens);
    documentos.push(
      novoDocumento(
        evento.success && itens.success
          ? { evento: evento.data, itens: itens.data, explicacao: null }
          : { evento: eventoExemplo(), itens: [], explicacao: null },
      ),
    );
  }
  const aberto = documentos.find((d) => d.id === salvo?.aberto) ?? documentos[0]!;
  return { aberto: aberto.id, documentos };
}

export function useEditor() {
  const [guardado, setGuardado] = useState(carregar);
  const [passado, setPassado] = useState<Conteudo[]>([]);
  const [futuro, setFuturo] = useState<Conteudo[]>([]);
  const [semEspaco, setSemEspaco] = useState(false);
  const ultima = useRef({ grupo: '', quando: 0 });

  const atual = guardado.documentos.find((d) => d.id === guardado.aberto) ?? guardado.documentos[0]!;

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(guardado));
      setSemEspaco(false);
    } catch {
      setSemEspaco(true);
    }
  }, [guardado]);

  const gravar = useCallback((conteudo: Conteudo) => {
    setGuardado((g) => ({
      ...g,
      documentos: g.documentos.map((d) => (d.id === g.aberto ? { ...d, ...conteudo, atualizadoEm: Date.now() } : d)),
    }));
  }, []);

  /** Muda o evento aberto. Mudanças seguidas do mesmo grupo são desfeitas juntas. */
  const mudar = (parte: Partial<Conteudo>, grupo = '') => {
    const { evento, itens, explicacao } = atual;
    const agora = Date.now();
    const juntar = grupo !== '' && ultima.current.grupo === grupo && agora - ultima.current.quando < TEMPO_PRA_JUNTAR;
    ultima.current = { grupo, quando: agora };
    if (!juntar) setPassado((p) => [...p.slice(1 - MAX_HISTORICO), { evento, itens, explicacao }]);
    setFuturo([]);
    gravar({ evento, itens, explicacao, ...parte });
  };

  const voltar = (de: Conteudo[], setDe: typeof setPassado, setPara: typeof setFuturo) => {
    const destino = de.at(-1);
    if (!destino) return;
    const { evento, itens, explicacao } = atual;
    ultima.current = { grupo: '', quando: 0 };
    setDe(de.slice(0, -1));
    setPara((p) => [...p, { evento, itens, explicacao }]);
    gravar(destino);
  };

  const limparHistorico = () => {
    ultima.current = { grupo: '', quando: 0 };
    setPassado([]);
    setFuturo([]);
  };

  return {
    atual,
    documentos: guardado.documentos,
    semEspaco,
    mudar,
    mudarEvento: (evento: Evento, grupo = '') => mudar({ evento }, grupo),
    podeDesfazer: passado.length > 0,
    podeRefazer: futuro.length > 0,
    desfazer: () => voltar(passado, setPassado, setFuturo),
    refazer: () => voltar(futuro, setFuturo, setPassado),
    abrir(id: string) {
      limparHistorico();
      setGuardado((g) => ({ ...g, aberto: id }));
    },
    /** Cria um evento novo a partir de um modelo, de um arquivo ou do zero. */
    criar(conteudo: Conteudo) {
      limparHistorico();
      const novo = novoDocumento(structuredClone(conteudo));
      setGuardado((g) => ({ aberto: novo.id, documentos: [novo, ...g.documentos] }));
    },
    apagar(id: string) {
      limparHistorico();
      setGuardado((g) => {
        const restantes = g.documentos.filter((d) => d.id !== id);
        const documentos = restantes.length > 0 ? restantes : [novoDocumento(eventoNovo())];
        const aberto = documentos.some((d) => d.id === g.aberto) ? g.aberto : documentos[0]!.id;
        return { aberto, documentos };
      });
    },
  };
}

export function eventoNovo(base: Evento = eventoExemplo()): Conteudo {
  return {
    evento: { ...base, nome: 'Novo evento', data: '', horario: '', pedido: '', recado: '' },
    itens: [],
    explicacao: null,
  };
}

export const doLayout = ({ evento, itens, explicacao }: Layout): Conteudo => ({ evento, itens, explicacao });

const MAX_ARQUIVO = 5_000_000;

/** Abre um evento salvo com Salvar arquivo. Dá erro se o arquivo não for deste sistema. */
export async function lerArquivo(arquivo: File): Promise<Conteudo> {
  if (arquivo.size > MAX_ARQUIVO) throw new Error('Este arquivo é grande demais.');
  try {
    return doLayout(layoutSchema.parse(JSON.parse(await arquivo.text())));
  } catch {
    throw new Error('Não deu pra abrir este arquivo. Escolha um que foi salvo por este sistema.');
  }
}
