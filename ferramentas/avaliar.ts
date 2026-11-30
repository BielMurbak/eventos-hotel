/**
 * Passa os mesmos eventos inventados por uma IA e mostra o resultado.
 *
 *   npm run avaliar -- haiku              todos os eventos
 *   npm run avaliar -- gemini curso       só os que têm "curso" no nome
 *   npm run avaliar -- haiku --salvar     guarda os que passaram em exemplos/
 *
 * Cada evento pode fazer até 3 chamadas e usa o limite da sua conta.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { eventoExemplo } from '../compartilhado/padroes.ts';
import { eventoSchema, type Evento, type Progresso } from '../compartilhado/tipos.ts';
import { planejarEvento } from '../servidor/planejar.ts';
import { provedorClaude } from '../servidor/provedores/claude.ts';
import { provedorGemini } from '../servidor/provedores/gemini.ts';

const sala = (largura: number, profundidade: number) => [
  { x: 0, y: 0 },
  { x: largura, y: 0 },
  { x: largura, y: profundidade },
  { x: 0, y: profundidade },
];

/** Parte do exemplo padrão e muda só o necessário. */
function evento(mudancas: Partial<Evento>, palco = 1): Evento {
  const e = { ...eventoExemplo(), ...mudancas };
  e.moveis = e.moveis.map((m) => (m.id === 'palco' ? { ...m, obrigatorio: palco } : m));
  return e;
}

const EVENTOS: { arquivo: string; evento: Evento }[] = [
  { arquivo: '1-jantar-sala-em-l', evento: eventoExemplo() },
  {
    arquivo: '2-palestra',
    evento: evento({
      nome: 'Palestra de vendas',
      tipo: 'auditorio',
      pessoas: 100,
      lugaresSentados: 100,
      pedido: 'Palestra com palco. Quero um corredor no meio e espaço pra circular no fundo.',
      sala: { nome: 'Sala retangular', pontos: sala(14, 12) },
      portas: [
        { id: 'porta-1', nome: 'Entrada', parede: 2, posicao: 7, largura: 1.8, livre: 1.5 },
        { id: 'porta-2', nome: 'Saída lateral', parede: 3, posicao: 2, largura: 1.2, livre: 1.2 },
      ],
      fixos: [],
    }),
  },
  {
    arquivo: '3-curso',
    evento: evento({
      nome: 'Curso de capacitação',
      tipo: 'escolar',
      pessoas: 36,
      lugaresSentados: 36,
      pedido: 'Curso de dia inteiro, com todo mundo virado pro palco e um corredor no meio.',
      sala: { nome: 'Sala de treinamento', pontos: sala(12, 11) },
      portas: [{ id: 'porta-1', nome: 'Entrada', parede: 2, posicao: 10, largura: 1.4, livre: 1.2 }],
      fixos: [],
    }),
  },
  {
    arquivo: '4-reuniao-em-u',
    evento: evento(
      {
        nome: 'Reunião da diretoria',
        tipo: 'formato_u',
        pessoas: 18,
        lugaresSentados: 18,
        pedido: 'Reunião em U, com a abertura virada pra parede 1, onde fica a TV.',
        sala: { nome: 'Sala de reunião', pontos: sala(9, 9) },
        portas: [{ id: 'porta-1', nome: 'Entrada', parede: 1, posicao: 1.2, largura: 1, livre: 1 }],
        fixos: [{ id: 'fixo-1', nome: 'TV', x: 4.5, y: 0.2, largura: 2, profundidade: 0.4 }],
      },
      0,
    ),
  },
];

const argumentos = process.argv.slice(2);
const salvar = argumentos.includes('--salvar');
const [ia, filtro = ''] = argumentos.filter((a) => !a.startsWith('--'));
if (ia !== 'haiku' && ia !== 'sonnet' && ia !== 'gemini') {
  console.error('Escolha a IA: npm run avaliar -- haiku | sonnet | gemini');
  process.exit(1);
}
const provedor = ia === 'gemini' ? provedorGemini() : provedorClaude(ia);
const pasta = new URL('../exemplos/', import.meta.url);
const resumo: Record<string, string | number>[] = [];

for (const caso of EVENTOS.filter((c) => c.arquivo.includes(filtro))) {
  const lido = eventoSchema.parse(caso.evento);
  const problemas = conferirCadastro(lido);
  if (problemas.length > 0) throw new Error(`${caso.arquivo}: ${problemas.join(' ')}`);

  console.log(`\n== ${lido.nome}`);
  let fim: Extract<Progresso, { tipo: 'fim' }> | undefined;
  const aoReceber = (p: Progresso) => {
    if (p.tipo === 'fim') fim = p;
    if (p.tipo !== 'tentativa') return;
    const erros = p.conferencia.problemas.filter((x) => x.nivel === 'erro');
    console.log(`Tentativa ${p.numero}: ${p.conferencia.lugares} lugares, ${erros.length} erro(s)`);
    erros.slice(0, 5).forEach((x) => console.log(`  - ${x.mensagem}`));
  };
  try {
    await planejarEvento(lido, [], provedor, aoReceber, new AbortController().signal);
  } catch (e) {
    console.log(`Falhou: ${e instanceof Error ? e.message : String(e)}`);
  }

  resumo.push({
    evento: lido.nome,
    passou: fim?.conferencia.ok ? 'sim' : 'não',
    lugares: fim ? `${fim.conferencia.lugares}/${lido.lugaresSentados}` : '-',
    tentativas: fim?.tentativas ?? '-',
    segundos: fim?.segundos ?? '-',
  });
  if (salvar && fim?.conferencia.ok) {
    await mkdir(pasta, { recursive: true });
    const layout = {
      nome: lido.nome,
      origem: `${fim.provedor}, ${fim.tentativas} tentativa(s), ${fim.segundos}s`,
      evento: lido,
      plano: fim.plano,
      itens: fim.itens,
    };
    await writeFile(new URL(`${caso.arquivo}.json`, pasta), `${JSON.stringify(layout, null, 2)}\n`);
  }
}

console.log(`\n${provedor.nome}`);
console.table(resumo);
