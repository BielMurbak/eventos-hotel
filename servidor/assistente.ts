import { z } from 'zod';
import { arrumar } from '../compartilhado/arrumar.ts';
import { fica } from '../compartilhado/cena.ts';
import { alturaDoFixo, contorno, dentroDoPoligono } from '../compartilhado/geometria.ts';
import { trocarSala } from '../compartilhado/edicao.ts';
import { montar } from '../compartilhado/montador.ts';
import { corDoSetor, FIXOS_PADRAO, NOMES_TIPO } from '../compartilhado/padroes.ts';
import { ehMesaComCadeira } from '../compartilhado/mesas.ts';
import {
  ESPACAMENTOS,
  eventoSchema,
  planoSchema,
  SENTIDOS_DO_DESNIVEL,
  TIPOS_DE_FIXO,
  TIPOS_EVENTO,
  type Evento,
  type Fixo,
  type Item,
  type Movel,
  type Progresso,
  type Visual,
} from '../compartilhado/tipos.ts';
import { montarPedido } from './pedido.ts';
import { ErroDoGerador, type Provedor } from './provedores/tipos.ts';

/**
 * O assistente da conversa. A pessoa pede em linguagem normal ("evento de DJ
 * com palco no meio, backstage e camarotes"), e ele:
 * - pergunta o que faltar, sem montar nada;
 * - cria estruturas que o hotel não tem (vão marcadas como "fora do estoque");
 * - sugere o tamanho do salão quando a pessoa pede ou quando não cabe;
 * - monta o layout com o mesmo montador do "Gerar layout".
 */

export const TIPOS_NOVOS = ['palco', 'dj', 'backstage', 'camarote', 'vip', 'telao', 'bar', 'buffet', 'pista', 'area'] as const;

const novoMovelSchema = z.object({
  id: z.string(),
  nome: z.string(),
  tipo: z.enum(TIPOS_NOVOS),
  largura: z.number(),
  profundidade: z.number(),
  quantidade: z.number().int(),
});

const setorPedidoSchema = z.object({
  nome: z.string(),
  x0: z.number(),
  y0: z.number(),
  x1: z.number(),
  y1: z.number(),
});

const quantidadeDoMovelSchema = z.object({ movel_id: z.string(), quantidade: z.number().int() });

const novoFixoSchema = z.object({
  tipo: z.enum(TIPOS_DE_FIXO),
  nome: z.string(),
  x: z.number(),
  y: z.number(),
  largura: z.number(),
  profundidade: z.number(),
  /** Quanto sobe ou desce (desnível e escada) ou a altura (divisória, vidro, balcão). */
  altura: z.number().nullable().default(null),
  /** Desnível: "desce" pra piso rebaixado. */
  sentido: z.enum(SENTIDOS_DO_DESNIVEL).nullable().default(null),
  rotacao: z.number().nullable().default(null),
});

/** O que a conversa muda no cadastro ao lado. Tudo é opcional: null ou [] = não muda. */
const mudancaDoCadastroSchema = z.object({
  nome: z.string().nullable().default(null),
  /** AAAA-MM-DD */
  data: z.string().nullable().default(null),
  /** HH:MM, quando a montagem precisa estar pronta. */
  horario: z.string().nullable().default(null),
  espacamento: z.enum(ESPACAMENTOS).nullable().default(null),
  /** O que o cliente pediu (observações do evento). */
  observacoes: z.string().nullable().default(null),
  /** Recado pra equipe de montagem. */
  recado: z.string().nullable().default(null),
  lotacao: z.number().int().nullable().default(null),
  /** Mesas escolhidas: tipo, quantas e quantas cadeiras por mesa. */
  mesas: z.object({ movel_id: z.string(), quantidade: z.number().int(), cadeiras: z.number().int() }).nullable().default(null),
  /** true: volta pro automático (o gerador escolhe as mesas). */
  mesas_automatico: z.boolean().nullable().default(null),
  /** Quanto o hotel tem de cada móvel. */
  estoque: z.array(quantidadeDoMovelSchema).default([]),
  /** Quantas unidades o evento precisa de cada estrutura (palco, buffet, bar...). 0 = não usar. */
  usar: z.array(quantidadeDoMovelSchema).default([]),
  novos_fixos: z.array(novoFixoSchema).default([]),
  /** Nomes dos itens fixos pra tirar do salão. */
  tirar_fixos: z.array(z.string()).default([]),
});

export const respostaSchema = z.object({
  /** O que aparece no chat, em português, curto. */
  mensagem: z.string(),
  /** O que falta saber. Com perguntas e sem plano, nada é montado. */
  perguntas: z.array(z.string()).default([]),
  /** Salão sugerido (retangular), em metros. */
  salao: z.object({ largura: z.number(), profundidade: z.number() }).nullable().default(null),
  /** Evento ao ar livre (sem paredes). null = não muda. */
  ar_livre: z.boolean().nullable().default(null),
  /** Tipo do evento, se a conversa mudou (ex.: show em pé = "coquetel"). */
  tipo_evento: z.enum(TIPOS_EVENTO).nullable().default(null),
  pessoas: z.number().int().nullable().default(null),
  lugares_sentados: z.number().int().nullable().default(null),
  novos_moveis: z.array(novoMovelSchema).default([]),
  /** Áreas com nome por cima da planta (pista, VIP, camarotes...). Vazio = mantém as que existem. */
  setores: z.array(setorPedidoSchema).default([]),
  /** Mudanças no cadastro ao lado, pedidas na conversa. Valem mesmo sem plano. */
  cadastro: mudancaDoCadastroSchema.nullable().default(null),
  plano: planoSchema.nullable().default(null),
});
export type RespostaDoAssistente = z.output<typeof respostaSchema>;

export const ESQUEMA_RESPOSTA: object = (() => {
  const { $schema: _, ...esquema } = z.toJSONSchema(respostaSchema, { io: 'input' }) as Record<string, unknown>;
  return esquema;
})();

export interface Mensagem {
  papel: 'pessoa' | 'assistente';
  texto: string;
}

/** O que cada tipo novo vira no cadastro. */
const COMO_MOVEL: Record<(typeof TIPOS_NOVOS)[number], Pick<Movel, 'papel' | 'circulavel'> & { visual: Visual }> = {
  palco: { papel: 'foco', circulavel: false, visual: 'palco' },
  dj: { papel: 'foco', circulavel: false, visual: 'dj' },
  backstage: { papel: 'nenhum', circulavel: false, visual: 'backstage' },
  camarote: { papel: 'nenhum', circulavel: false, visual: 'camarote' },
  vip: { papel: 'nenhum', circulavel: true, visual: 'vip' },
  telao: { papel: 'foco', circulavel: false, visual: 'telao' },
  bar: { papel: 'comida', circulavel: false, visual: 'bar' },
  buffet: { papel: 'comida', circulavel: false, visual: 'buffet' },
  pista: { papel: 'pista', circulavel: true, visual: 'pista' },
  area: { papel: 'nenhum', circulavel: true, visual: 'area' },
};

const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const limpo = (t: string) => t.replace(/[<>`]/g, ' ').replace(/\s+/g, ' ').trim();

const COMO_RESPONDER = `# Como responder
Você conversa com a equipe de eventos do hotel. Responda em português do Brasil, curto e direto, no campo "mensagem".

- **O que a pessoa pede aqui vale mais do que o cadastro ao lado.** O cadastro (mesas escolhidas, estoque, lugares, estruturas, data...) é só o ponto de partida. Se ela pedir algo diferente, mude o cadastro no campo "cadastro" e siga com o pedido. Nunca responda que não dá porque o cadastro está de outro jeito.
  - Outra data, horário, nome, observações ou recado pra equipe: "cadastro.data" (AAAA-MM-DD), "cadastro.horario" (HH:MM), "cadastro.nome", "cadastro.observacoes", "cadastro.recado".
  - Mesas definidas pela pessoa ("30 mesas redondas de 10"): "cadastro.mesas" com o id da mesa, a quantidade e as cadeiras por mesa. Pra deixar o gerador escolher de novo: "cadastro.mesas_automatico": true.
  - O hotel tem outra quantidade de um móvel ("temos 40 mesas redondas"): "cadastro.estoque".
  - Usar ou tirar uma estrutura (palco, buffet, bar, pista...): "cadastro.usar" com a quantidade (0 tira).
  - Pilar, escada, desnível, divisória, vidro ou balcão no salão: "cadastro.novos_fixos", com as coordenadas do salão em metros. Piso rebaixado = tipo "desnivel", "sentido": "desce" e "altura" = quanto desce (1 m = 1). A escadinha e o guarda-corpo saem sozinhos. Pra tirar: "cadastro.tirar_fixos" com o nome.
  - Medidas sempre em metros: 50 cm = 0.5.
  - Só mande em "cadastro" o que mudou; o resto fica null ou [].
- **Estoque não é limite.** Se o pedido passar do estoque (mesas, cadeiras ou estruturas), diga quanto falta e pergunte numa frase, com "plano": null. Ex.: "Pra 300 pessoas sentadas precisa de 30 mesas redondas, e o estoque tem 20. Posso gerar com 30? As 10 a mais ficam marcadas pra alugar." Quando a pessoa confirmar ("pode", "sim", "gera"), monte com o que ela pediu, sem perguntar de novo. Se ela já disse pra gerar mesmo faltando, monte direto. O que passar do estoque vira aviso pra alugar, não erro.
- **Itens que ficam no lugar** (os que a pessoa colocou ou travou): não mude nem repita. Monte o resto em volta deles.

- **Falta informação essencial?** (tipo de evento, quantas pessoas, ou o salão não comporta e a pessoa não disse o tamanho) Pergunte em "perguntas", explique em "mensagem" e mande "plano": null. Faça no máximo 3 perguntas. Se der pra supor algo razoável, suponha e diga o que supôs.
- **Dá pra montar?** Mande o "plano" completo do layout (mesmo formato de sempre), com as estruturas e as áreas.
- **Estruturas que não existem no cadastro** (palco de show, mesa de DJ, backstage, camarote, área VIP, bar extra...): crie em "novos_moveis" e use o "id" delas no plano. Elas entram como "fora do estoque", pro hotel alugar. Ids em minúsculas, sem espaço (ex.: "palco_show"). Medidas realistas:
  - palco de show: 8 x 5 m a 12 x 6 m; mesa de DJ: 2,4 x 1 m (vai sozinha em cima do palco, mais pra frente); backstage: 4 x 3 m a 6 x 4 m, atrás ou do lado do palco; camarote: 4 x 3 m cada, elevado, na lateral ou no fundo, de frente pro palco; área VIP: 6 x 4 m ou mais (é piso, dá pra pôr mesas em cima); pista: na frente do palco.
- **"Palco no meio":** use onde "ponto" com x e y do centro do salão.
- **Setores:** sempre que montar um evento com áreas diferentes (show, festa, feira, evento grande), mande "setores": retângulos com nome que dividem o salão, como um mapa (ex.: "Pista geral", "Área VIP", "Camarotes", "Bares", "Backstage (restrito)", "Entrada e revista"). Use as coordenadas do salão (x0, y0 é o canto de cima à esquerda; x1, y1 o de baixo à direita). Os setores não podem se sobrepor muito e precisam caber no salão. Pra só mudar o layout, mande [] e os setores atuais continuam.
- **Proporção pelo número de pessoas** (siga mesmo em evento grande; 3.000 pessoas pede áreas grandes):
  - Show ou festa em pé: pista geral com 0,5 a 0,7 m² por pessoa da pista.
  - Área VIP: 10% a 15% do público, com 1 m² por pessoa VIP. Ex.: 3.000 pessoas = 300 a 450 VIP = 300 a 450 m² de VIP (uma área VIP de uns 20 x 18 m, ou duas menores). Faça a área VIP em "novos_moveis" (tipo "vip") com esse tamanho, ou com várias unidades.
  - Camarotes: 1 a cada 300 a 500 pessoas, com 15 a 25 pessoas cada; 4 x 4 m a 6 x 5 m.
  - Bares: 1 bar de 3 a 4 m de balcão a cada 200 a 300 pessoas (3.000 pessoas = 10 a 15 bares, ou bares de balcão longo), espalhados e longe da frente do palco.
  - Palco de show: até 1.000 pessoas, 8 x 5 m a 10 x 6 m; de 1.000 a 5.000, 12 x 8 m a 16 x 10 m; acima, 20 x 12 m. Backstage: 6 x 4 m até 1.000 pessoas; 10 x 6 m acima.
  - Salão: some tudo isso e 25% de circulação. Ex.: 3.000 pessoas em pé pedem uns 3.000 a 3.500 m² (ex.: 60 x 55 m).
  - Lembre em "avisos" que saídas de emergência, banheiros e lotação precisam ser conferidos com os bombeiros.
- **Tamanho do salão:** só troque o salão se a pessoa pedir ou concordar. Se o salão atual não comportar, explique e pergunte antes. Com o "sim", mande "salao" com largura e profundidade (retangular). Conta: show em pé 1 m² por pessoa, jantar em mesas 1,5 m², auditório 0,8 m²; some o palco, o backstage, os camarotes e 25% de circulação. Com "salao", as coordenadas do plano usam o salão novo: x de 0 até a largura e y de 0 até a profundidade, com a porta principal no meio da parede de baixo.
- Se a pessoa mudar o número de pessoas ou de lugares sentados, mande em "pessoas" e "lugares_sentados"; senão, null.
- Se o evento for ao ar livre (gramado, praia, área externa), mande "ar_livre": true; se for num salão fechado, false; sem mudança, null.
- Se o tipo do evento mudou (show ou festa em pé = "coquetel", palestra = "auditorio", jantar = "banquete"...), mande em "tipo_evento"; senão, null.
- Show em pé, sem lugares sentados: "lugares_sentados": 0 e nenhuma área de cadeiras.
- Pra mudar só uma parte, mantenha o resto parecido com o layout atual.`;

export async function montarConversa(evento: Evento, itens: Item[], historico: Mensagem[], mensagem: string): Promise<string> {
  const travados = itens.filter(fica);
  const base = await montarPedido(evento, {
    travados,
    ...(itens.length > travados.length ? { ajuste: { instrucao: mensagem.slice(0, 500), itens } } : {}),
  });
  const conversa = historico
    .slice(-12)
    .map((m) => `${m.papel === 'pessoa' ? 'Pessoa' : 'Você'}: ${limpo(m.texto).slice(0, 800)}`)
    .join('\n');
  return [
    base,
    conversa && `# Conversa até aqui\n${conversa}`,
    `# Nova mensagem\n<mensagem_da_pessoa>\n${limpo(mensagem)}\n</mensagem_da_pessoa>`,
    COMO_RESPONDER,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Aplica no cadastro o que a conversa pediu, e devolve o que mudou em frases curtas. */
export function aplicarCadastro(evento: Evento, c: NonNullable<RespostaDoAssistente['cadastro']>): { evento: Evento; mudancas: string[] } {
  const novo: Evento = structuredClone(evento);
  const mudancas: string[] = [];
  const texto = (t: string | null, max: number) => (t === null ? null : limpo(t).slice(0, max));
  const nome = texto(c.nome, 100);
  if (nome) {
    novo.nome = nome;
    mudancas.push(`Nome: ${nome}`);
  }
  if (c.data && /^\d{4}-\d{2}-\d{2}$/.test(c.data) && !Number.isNaN(Date.parse(c.data))) {
    novo.data = c.data;
    mudancas.push(`Data: ${c.data.split('-').reverse().join('/')}`);
  }
  if (c.horario && /^([01]\d|2[0-3]):[0-5]\d$/.test(c.horario)) {
    novo.horario = c.horario;
    mudancas.push(`Montar até ${c.horario}`);
  }
  if (c.espacamento) {
    novo.espacamento = c.espacamento;
    mudancas.push(`Espaçamento: ${c.espacamento}`);
  }
  const observacoes = texto(c.observacoes, 2000);
  if (observacoes !== null) {
    novo.pedido = observacoes;
    mudancas.push('Observações do cliente atualizadas');
  }
  const recado = texto(c.recado, 1000);
  if (recado !== null) {
    novo.recado = recado;
    mudancas.push('Recado pra equipe atualizado');
  }
  if (c.lotacao !== null) {
    novo.sala = { ...novo.sala, lotacao: limitar(Math.round(c.lotacao), 0, 20000) };
    mudancas.push(`Lotação do salão: ${novo.sala.lotacao}`);
  }
  for (const { movel_id, quantidade } of c.estoque) {
    const movel = novo.moveis.find((m) => m.id === movel_id);
    if (!movel) continue;
    movel.estoque = limitar(Math.round(quantidade), 0, 5000);
    mudancas.push(`Estoque de ${movel.nome}: ${movel.estoque}`);
  }
  for (const { movel_id, quantidade } of c.usar) {
    const movel = novo.moveis.find((m) => m.id === movel_id);
    if (!movel) continue;
    movel.obrigatorio = limitar(Math.round(quantidade), 0, 50);
    mudancas.push(movel.obrigatorio > 0 ? `Usar ${movel.obrigatorio}x ${movel.nome}` : `Sem ${movel.nome}`);
  }
  if (c.mesas_automatico) {
    novo.mesasEscolhidas = null;
    mudancas.push('Mesas: o gerador escolhe');
  }
  const mesa = c.mesas && novo.moveis.find((m) => m.id === c.mesas!.movel_id);
  if (c.mesas && mesa && ehMesaComCadeira(mesa)) {
    const quantidade = limitar(Math.round(c.mesas.quantidade), 1, 500);
    // A pessoa manda: dá pra pôr mais cadeiras do que a mesa costuma levar.
    const cadeiras = limitar(Math.round(c.mesas.cadeiras), 1, 40);
    if (cadeiras > mesa.lugares) mesa.lugares = cadeiras;
    novo.mesasEscolhidas = { movelId: mesa.id, quantidade, cadeiras };
    novo.lugaresSentados = limitar(quantidade * cadeiras, 0, 3000);
    novo.pessoas = limitar(Math.max(novo.pessoas, novo.lugaresSentados), 1, 3000);
    mudancas.push(`Mesas: ${quantidade}x ${mesa.nome} com ${cadeiras} cadeiras (${novo.lugaresSentados} lugares)`);
  }
  if (c.tirar_fixos.length > 0) {
    const tirar = new Set(c.tirar_fixos.map((n) => limpo(n).toLowerCase()));
    const antes = novo.fixos.length;
    novo.fixos = novo.fixos.filter((f) => !tirar.has(f.nome.toLowerCase()) && !tirar.has(f.id.toLowerCase()));
    if (novo.fixos.length < antes) mudancas.push(`Tirei ${antes - novo.fixos.length} item(ns) fixo(s)`);
  }
  const sala = contorno(novo.sala.pontos);
  for (const [i, f] of c.novos_fixos.slice(0, 10).entries()) {
    if (novo.fixos.length >= 60 || !dentroDoPoligono(f, sala)) continue;
    const padrao = FIXOS_PADRAO[f.tipo];
    const fixo: Fixo = {
      id: `fixo-conversa-${Date.now().toString(36)}-${i}`,
      nome: limpo(f.nome).slice(0, 60) || padrao.nome,
      x: Math.round(f.x * 100) / 100,
      y: Math.round(f.y * 100) / 100,
      largura: Math.round(limitar(f.largura, 0.05, 100) * 100) / 100,
      profundidade: Math.round(limitar(f.profundidade, 0.05, 100) * 100) / 100,
      rotacao: f.rotacao === null ? 0 : Math.round(f.rotacao) % 360,
      redondo: false,
      tapaVisao: padrao.tapaVisao,
      tipo: f.tipo,
      ...(f.altura !== null && f.altura > 0 ? { altura: Math.round(limitar(f.altura, 0.05, 6) * 100) / 100 } : {}),
      ...(f.tipo === 'desnivel' && f.sentido ? { sentido: f.sentido } : {}),
    };
    novo.fixos.push(fixo);
    mudancas.push(`Novo: ${fixo.nome}${fixo.tipo === 'desnivel' ? ` (${fixo.sentido === 'desce' ? 'desce' : 'sobe'} ${alturaDoFixo(fixo)} m)` : ''}`);
  }
  // Se algo saiu do formato, fica o cadastro como estava.
  return eventoSchema.safeParse(novo).success ? { evento: novo, mudancas } : { evento, mudancas: [] };
}

/** O que mudou fora do campo "cadastro": pessoas, lugares, tipo, salão. */
function outrasMudancas(antes: Evento, depois: Evento): string[] {
  const mudancas: string[] = [];
  if (depois.tipo !== antes.tipo) mudancas.push(`Formato: ${NOMES_TIPO[depois.tipo]}`);
  if (depois.pessoas !== antes.pessoas) mudancas.push(`Pessoas: ${depois.pessoas}`);
  if (depois.lugaresSentados !== antes.lugaresSentados) mudancas.push(`Lugares sentados: ${depois.lugaresSentados}`);
  if (depois.sala.aberto !== antes.sala.aberto) mudancas.push(depois.sala.aberto ? 'Ao ar livre' : 'Salão fechado');
  if (JSON.stringify(depois.sala.pontos) !== JSON.stringify(antes.sala.pontos)) mudancas.push('Salão novo');
  const novas = depois.moveis.filter((m) => m.foraDoEstoque && !antes.moveis.some((a) => a.id === m.id));
  for (const m of novas) mudancas.push(`Novo: ${m.nome} (pra alugar)`);
  return [...new Set(mudancas)];
}

/** Coloca as estruturas novas no cadastro, o salão sugerido e as quantidades. */
export function aplicarResposta(evento: Evento, r: RespostaDoAssistente): Evento {
  let novo: Evento = r.cadastro ? aplicarCadastro(evento, r.cadastro).evento : structuredClone(evento);
  if (r.salao) {
    const l = Math.round(limitar(r.salao.largura, 4, 120) * 10) / 10;
    const p = Math.round(limitar(r.salao.profundidade, 4, 120) * 10) / 10;
    novo = trocarSala(novo, [
      { x: 0, y: 0, curva: 0 },
      { x: l, y: 0, curva: 0 },
      { x: l, y: p, curva: 0 },
      { x: 0, y: p, curva: 0 },
    ]);
    // A planta do salão antigo não vale pro salão novo. Pilares e escadas que a pessoa
    // colocou continuam, se ainda couberem dentro dele.
    novo.sala = { ...novo.sala, planta: null, nome: novo.sala.nome || 'Salão sugerido' };
    const sala = contorno(novo.sala.pontos);
    novo.fixos = novo.fixos.filter((f) => dentroDoPoligono(f, sala));
  }
  if (r.tipo_evento) novo.tipo = r.tipo_evento;
  if (r.ar_livre !== null) novo.sala = { ...novo.sala, aberto: r.ar_livre, piso: r.ar_livre && novo.sala.piso === 'madeira_clara' ? 'grama' : novo.sala.piso };
  if (r.pessoas !== null) novo.pessoas = limitar(Math.round(r.pessoas), 1, 3000);
  if (r.lugares_sentados !== null) novo.lugaresSentados = limitar(Math.round(r.lugares_sentados), 0, 3000);

  const temPalco = r.novos_moveis.some((m) => m.tipo === 'palco') || novo.moveis.some((m) => m.visual === 'palco');
  for (const pedido of r.novos_moveis.slice(0, 12)) {
    const id = pedido.id.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) || `novo_${pedido.tipo}`;
    const jeito = COMO_MOVEL[pedido.tipo];
    const quantidade = limitar(Math.round(pedido.quantidade), 1, 20);
    const movel: Movel = {
      id,
      nome: limpo(pedido.nome).slice(0, 60) || pedido.tipo,
      categoria: 'estrutura',
      // Com palco, a mesa de DJ vai em cima dele: o foco continua sendo o palco.
      papel: pedido.tipo === 'dj' && temPalco ? 'nenhum' : jeito.papel,
      circulavel: jeito.circulavel,
      visual: jeito.visual,
      largura: Math.round(limitar(pedido.largura, 0.5, 40) * 100) / 100,
      profundidade: Math.round(limitar(pedido.profundidade, 0.5, 40) * 100) / 100,
      lugares: 0,
      estoque: quantidade,
      obrigatorio: quantidade,
      foraDoEstoque: true,
    };
    const existente = novo.moveis.findIndex((m) => m.id === id);
    if (existente >= 0) novo.moveis[existente] = movel;
    else if (novo.moveis.length < 40) novo.moveis.push(movel);
  }
  if (r.setores.length > 0) novo.setores = setoresDoSalao(r.setores, novo);
  // Mesas e cadeiras do estoque não somem; só as estruturas novas ficam obrigatórias.
  return novo;
}

/** Converte os retângulos pedidos em setores, presos dentro do salão e com cor pelo nome. */
function setoresDoSalao(pedidos: RespostaDoAssistente['setores'], evento: Evento): Evento['setores'] {
  const xs = evento.sala.pontos.map((p) => p.x);
  const ys = evento.sala.pontos.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const r = (v: number) => Math.round(v * 10) / 10;
  return pedidos.slice(0, 20).flatMap((p, i) => {
    const x0 = limitar(Math.min(p.x0, p.x1), minX, maxX);
    const x1 = limitar(Math.max(p.x0, p.x1), minX, maxX);
    const y0 = limitar(Math.min(p.y0, p.y1), minY, maxY);
    const y1 = limitar(Math.max(p.y0, p.y1), minY, maxY);
    if (x1 - x0 < 1 || y1 - y0 < 1) return [];
    const nome = limpo(p.nome).slice(0, 60) || `Setor ${i + 1}`;
    return [{ id: `setor-${i + 1}`, nome, cor: corDoSetor(nome, i), x: r((x0 + x1) / 2), y: r((y0 + y1) / 2), largura: r(x1 - x0), profundidade: r(y1 - y0) }];
  });
}

export type ResultadoDaConversa =
  | {
      tipo: 'resposta';
      mensagem: string;
      perguntas: string[];
      /** O cadastro com o que a conversa mudou, quando mudou algo. */
      evento?: Evento;
      mudancas: string[];
    }
  | {
      tipo: 'layout';
      mensagem: string;
      perguntas: string[];
      mudancas: string[];
      evento: Evento;
      itens: Item[];
      explicacao: { resumo: string; decisoes: string[]; avisos: string[] };
      ajustes: string[];
    };

export async function conversar(
  evento: Evento,
  itens: Item[],
  historico: Mensagem[],
  mensagem: string,
  provedor: Provedor,
  avisar: (p: Progresso) => void,
  sinal: AbortSignal,
): Promise<ResultadoDaConversa> {
  avisar({ tipo: 'etapa', etapa: 'preparando' });
  await provedor.preparar(sinal);
  avisar({ tipo: 'etapa', etapa: 'planejando' });
  const bruto = await provedor.planejar(await montarConversa(evento, itens, historico, mensagem), ESQUEMA_RESPOSTA, sinal);
  const lido = respostaSchema.safeParse(bruto);
  if (!lido.success) {
    throw new ErroDoGerador('Não entendi a resposta desta vez. Tente pedir de novo, com outras palavras.', 'Resposta do assistente fora do formato.');
  }
  const r = lido.data;
  const mensagemFinal = limpo(r.mensagem).slice(0, 1500) || 'Pronto.';
  const perguntas = r.perguntas.map((p) => limpo(p).slice(0, 300)).filter(Boolean).slice(0, 3);
  const novoEvento = aplicarResposta(evento, r);
  const mudancas = [...(r.cadastro ? aplicarCadastro(evento, r.cadastro).mudancas : []), ...outrasMudancas(evento, novoEvento)];
  if (!r.plano) {
    // Sem layout novo, o cadastro ao lado muda do mesmo jeito.
    const mudou = JSON.stringify(novoEvento) !== JSON.stringify(evento);
    return { tipo: 'resposta', mensagem: mensagemFinal, perguntas, mudancas, ...(mudou ? { evento: novoEvento } : {}) };
  }

  // O plano é completo: as estruturas do estoque que ele não usa deixam de ser obrigatórias
  // (o palco do jantar não pode aparecer junto com o palco do show).
  const pedidas = new Map<string, number>();
  for (const e of r.plano.estruturas) pedidas.set(e.movelId, (pedidas.get(e.movelId) ?? 0) + 1);
  novoEvento.moveis = novoEvento.moveis.map((m) =>
    m.categoria !== 'estrutura' || m.foraDoEstoque ? m : { ...m, obrigatorio: Math.min(m.estoque, pedidas.get(m.id) ?? 0) },
  );
  avisar({ tipo: 'etapa', etapa: 'conferindo' });
  // O que a pessoa colocou fica. Com salão novo, só o que ainda cabe dentro dele.
  const salaNova = contorno(novoEvento.sala.pontos);
  const travados = itens.filter((i) => fica(i) && (!r.salao || dentroDoPoligono(i, salaNova)));
  const montados = montar(r.plano, novoEvento, travados);
  avisar({ tipo: 'previa', itens: montados });
  const pronto = arrumar(novoEvento, montados);
  return {
    tipo: 'layout',
    mensagem: mensagemFinal,
    perguntas,
    mudancas,
    evento: novoEvento,
    itens: pronto.itens,
    explicacao: { resumo: r.plano.resumo, decisoes: r.plano.decisoes, avisos: r.plano.avisos },
    ajustes: pronto.ajustes,
  };
}
