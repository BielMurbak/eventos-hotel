/**
 * Passa os mesmos eventos inventados por um gerador e mostra o resultado.
 *
 *   npm run avaliar -- haiku              todos os eventos
 *   npm run avaliar -- gemini curso       só os que têm "curso" no nome
 *   npm run avaliar -- haiku --salvar     guarda os que passaram em exemplos/
 *
 * Cada evento pode fazer até 2 chamadas e usa o limite da sua conta.
 */
import { writeFile } from 'node:fs/promises';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { aplicarSugestoes, eventoExemplo } from '../compartilhado/padroes.ts';
import { medidasIniciais, MODELOS_DE_SALA } from '../compartilhado/salas.ts';
import { eventoSchema, type Evento, type Fixo, type Layout, type Porta, type Progresso, type TipoEvento } from '../compartilhado/tipos.ts';
import { criarProvedor, GERADORES } from '../servidor/configuracao.ts';
import { planejarEvento } from '../servidor/planejar.ts';

const porta = (nome: string, parede: number, posicao: number, largura = 1.4): Porta => ({
  id: `porta-${nome}`,
  nome,
  parede: parede - 1,
  posicao,
  largura,
  livre: 1.2,
});
const pilar = (n: number, x: number, y: number): Fixo => ({
  id: `pilar-${n}`,
  nome: 'Pilar',
  x,
  y,
  largura: 0.5,
  profundidade: 0.5,
  rotacao: 0,
  redondo: true,
  tapaVisao: true,
  tipo: 'pilar',
});

interface Caso {
  nome: string;
  tipo: TipoEvento;
  pessoas: number;
  lugares?: number;
  pedido: string;
  sala: string;
  nomeSala: string;
  medidas?: Record<string, number>;
  portas: Porta[];
  fixos?: Fixo[];
}

function montarEvento(c: Caso): Evento {
  const modelo = MODELOS_DE_SALA.find((m) => m.id === c.sala);
  if (!modelo) throw new Error(`Sala desconhecida: ${c.sala}`);
  const base = eventoExemplo();
  return {
    ...base,
    nome: c.nome,
    tipo: c.tipo,
    pessoas: c.pessoas,
    lugaresSentados: c.lugares ?? c.pessoas,
    pedido: c.pedido,
    sala: { nome: c.nomeSala, lotacao: 0, planta: null, piso: 'madeira_clara', aberto: false, pontos: modelo.desenhar({ ...medidasIniciais(modelo), ...c.medidas }) },
    portas: c.portas,
    fixos: c.fixos ?? [],
    moveis: aplicarSugestoes(base.moveis, c.tipo),
  };
}

const CASOS: { arquivo: string; evento: Evento }[] = [
  { arquivo: '01-jantar-salao-em-l', evento: eventoExemplo() },
  ...(
    [
      ['02-jantar-saguao-com-diagonais', {
        nome: 'Jantar no saguão', tipo: 'banquete', pessoas: 90, sala: 'funil', nomeSala: 'Saguão com diagonais',
        medidas: { l: 15, p: 14, d: 3, l2: 6, p2: 7 },
        pedido: 'Jantar de empresa. Quero o palco onde a maioria consiga ver e o buffet na parte menor.',
        portas: [porta('Entrada principal', 8, 7, 1.8), porta('Cozinha', 4, 3.5, 1)],
      }],
      ['03-casamento-salao-redondo', {
        nome: 'Casamento', tipo: 'casamento', pessoas: 80, sala: 'redondo', nomeSala: 'Salão redondo', medidas: { d: 18 },
        pedido: 'Festa elegante, com a pista no centro das atenções e os noivos bem visíveis.',
        portas: [porta('Entrada principal', 3, 7, 1.8), porta('Cozinha', 1, 7, 1)],
      }],
      ['04-palestra', {
        nome: 'Palestra de vendas', tipo: 'auditorio', pessoas: 100, sala: 'retangular', nomeSala: 'Salão principal', medidas: { l: 14, p: 12 },
        pedido: 'Palestra com palco, corredor no meio e espaço no fundo pro coffee break.',
        portas: [porta('Entrada', 3, 7, 1.8), porta('Saída lateral', 4, 2, 1.2)],
      }],
      ['05-curso', {
        nome: 'Curso de capacitação', tipo: 'escolar', pessoas: 30, sala: 'retangular', nomeSala: 'Sala de treinamento', medidas: { l: 12, p: 11 },
        pedido: 'Curso de dia inteiro. Todos vão usar notebook.',
        portas: [porta('Entrada', 3, 10)],
      }],
      ['06-reuniao-em-u', {
        nome: 'Reunião da diretoria', tipo: 'formato_u', pessoas: 18, sala: 'retangular', nomeSala: 'Sala de reunião', medidas: { l: 10, p: 9 },
        pedido: 'Reunião com apresentação no telão.',
        portas: [porta('Entrada', 2, 7, 1)],
      }],
      ['07-coquetel', {
        nome: 'Coquetel de lançamento', tipo: 'coquetel', pessoas: 100, lugares: 20, sala: 'chanfrado', nomeSala: 'Salão de cantos cortados', medidas: { l: 16, p: 12 },
        pedido: 'Coquetel com bar e alguns lugares pra sentar.',
        portas: [porta('Entrada principal', 5, 5, 1.8), porta('Cozinha', 3, 3.5, 1)],
      }],
      ['08-cafe-da-manha', {
        nome: 'Café da manhã', tipo: 'cafe', pessoas: 60, sala: 'l', nomeSala: 'Restaurante em L', medidas: { l: 16, p: 13, rl: 5, rp: 5 },
        pedido: 'Café da manhã dos hóspedes, sem fila.',
        portas: [porta('Entrada', 5, 5), porta('Cozinha', 2, 4, 1)],
        fixos: [pilar(1, 7, 6)],
      }],
      ['09-workshop-meia-lua', {
        nome: 'Workshop', tipo: 'meia_lua', pessoas: 50, sala: 'retangular', nomeSala: 'Salão principal', medidas: { l: 16, p: 13 },
        pedido: 'Workshop em grupos, com apresentações no palco.',
        portas: [porta('Entrada', 3, 8, 1.8), porta('Serviço', 2, 11, 1)],
      }],
      ['10-treinamento-espinha-de-peixe', {
        nome: 'Treinamento de equipe', tipo: 'espinha_de_peixe', pessoas: 24, sala: 'leque', nomeSala: 'Sala em leque', medidas: { l: 9, f: 16, p: 12 },
        pedido: 'Treinamento com bastante conversa entre a equipe.',
        portas: [porta('Entrada', 3, 8)],
      }],
      ['11-almoco-mesa-unica', {
        nome: 'Almoço executivo', tipo: 'mesa_unica', pessoas: 18, sala: 'arredondado', nomeSala: 'Sala de ponta arredondada', medidas: { l: 10, p: 8, r: 3 },
        pedido: 'Almoço com uma mesa só, confortável pra conversar.',
        portas: [porta('Entrada', 3, 3)],
      }],
      ['12-feira', {
        nome: 'Feira de fornecedores', tipo: 'feira', pessoas: 60, lugares: 0, sala: 't', nomeSala: 'Salão em T', medidas: { l: 20, p: 9, l2: 9, p2: 6 },
        pedido: 'Feira com 8 estandes e circulação fácil.',
        portas: [porta('Entrada principal', 5, 4.5, 1.8), porta('Serviço', 2, 4.5, 1)],
      }],
    ] satisfies [string, Caso][]
  ).map(([arquivo, caso]) => ({ arquivo, evento: montarEvento(caso) })),
];

const argumentos = process.argv.slice(2);
const salvar = argumentos.includes('--salvar');
const [escolhido, filtro = ''] = argumentos.filter((a) => !a.startsWith('--'));
const gerador = GERADORES.find((g) => g === escolhido);
if (!gerador) {
  console.error(`Escolha o gerador: npm run avaliar -- ${GERADORES.join(' | ')}`);
  process.exit(1);
}
const pasta = new URL('../exemplos/', import.meta.url);
const resumo: Record<string, string | number>[] = [];
const total = { entrada: 0, saida: 0 };

for (const caso of CASOS.filter((c) => c.arquivo.includes(filtro))) {
  const evento = eventoSchema.parse(caso.evento);
  const problemas = conferirCadastro(evento);
  if (problemas.length > 0) throw new Error(`${caso.arquivo}: ${problemas.join(' ')}`);

  console.log(`\n== ${caso.arquivo}`);
  const provedor = criarProvedor(gerador);
  let fim: Extract<Progresso, { tipo: 'fim' }> | undefined;
  try {
    await planejarEvento(evento, {}, provedor, (p) => { if (p.tipo === 'fim') fim = p; }, new AbortController().signal);
  } catch (e) {
    console.log(`Falhou: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (fim) {
    const textos = [fim.explicacao.resumo, ...fim.explicacao.decisoes, ...fim.explicacao.avisos];
    console.log(textos.join('\n  - '));
    fim.ajustes.forEach((a) => console.log(`  ajuste: ${a}`));
    fim.conferencia.problemas.forEach((p) => console.log(`  ${p.nivel}: ${p.mensagem}`));
    if (/\b(IA|x0|y0|sistema|programa|movelId)\b/.test(textos.join(' '))) console.log('  ATENÇÃO: o texto tem termo técnico.');
  }
  total.entrada += provedor.uso?.entrada ?? 0;
  total.saida += provedor.uso?.saida ?? 0;
  resumo.push({
    evento: caso.arquivo,
    passou: fim?.conferencia.ok ? 'sim' : 'NÃO',
    lugares: fim ? `${fim.conferencia.lugares}/${evento.lugaresSentados}` : '-',
    avisos: fim?.conferencia.problemas.filter((p) => p.nivel === 'aviso').length ?? '-',
    ajustes: fim?.ajustes.length ?? '-',
    chamadas: fim?.tentativas ?? '-',
    segundos: fim?.segundos ?? '-',
    entrada: provedor.uso?.entrada ?? 0,
    saida: provedor.uso?.saida ?? 0,
  });

  if (salvar && fim?.conferencia.ok) {
    const layout: Layout = { nome: evento.nome, evento, explicacao: fim.explicacao, itens: fim.itens };
    await writeFile(new URL(`${caso.arquivo}.json`, pasta), `${JSON.stringify(layout, null, 1)}\n`);
  }
}

console.table(resumo);
console.log(`${gerador}: ${total.entrada} tokens de entrada e ${total.saida} de saída no total.`);
