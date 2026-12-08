import type { Canto, Corrimao, Evento, Movel, SentidoDoDesnivel, TipoDeFixo, TipoEvento } from './tipos.ts';

export const NOMES_TIPO: Record<TipoEvento, string> = {
  banquete: 'Banquete ou jantar',
  casamento: 'Casamento ou festa',
  cafe: 'Café da manhã ou almoço',
  coquetel: 'Coquetel',
  auditorio: 'Auditório ou palestra',
  meia_lua: 'Meia-lua',
  escolar: 'Escolar ou curso',
  espinha_de_peixe: 'Espinha de peixe',
  formato_u: 'Formato em U',
  mesa_unica: 'Mesa única',
  feira: 'Feira ou exposição',
};

export const DESCRICOES_TIPO: Record<TipoEvento, string> = {
  banquete: 'Mesas redondas, boas pra servir jantar.',
  casamento: 'Mesas redondas em volta da pista, com a mesa principal em destaque.',
  cafe: 'Mesas pequenas e buffet fácil de alcançar.',
  coquetel: 'A maioria em pé, com bistrôs e bar.',
  auditorio: 'Cadeiras em fileiras, viradas pro palco.',
  meia_lua: 'Mesas redondas com cadeiras só de um lado. Ninguém fica de costas pro palco.',
  escolar: 'Mesas em fileiras, pra quem vai escrever ou usar notebook.',
  espinha_de_peixe: 'Como o escolar, com as mesas inclinadas pro palco.',
  formato_u: 'Todo mundo se vê, e a abertura fica virada pra apresentação.',
  mesa_unica: 'Uma mesa grande pra reunião ou jantar pequeno.',
  feira: 'Estandes com corredores largos entre eles.',
};

/** Referência de conforto, em m² por pessoa. Não é norma nem lotação oficial. */
export const ESPACO_POR_PESSOA: Record<TipoEvento, number> = {
  banquete: 1.3,
  casamento: 1.5,
  cafe: 1.4,
  coquetel: 0.9,
  auditorio: 0.9,
  meia_lua: 1.6,
  escolar: 1.6,
  espinha_de_peixe: 1.8,
  formato_u: 2.4,
  mesa_unica: 2,
  feira: 2,
};

/** O que cada tipo de evento costuma precisar. Dá pra mudar tudo no cadastro. */
export const SUGESTOES: Record<TipoEvento, Record<string, number>> = {
  banquete: { palco: 1, buffet: 1 },
  casamento: { noivos: 1, pista: 1, bolo: 1, buffet: 1 },
  cafe: { buffet: 2 },
  coquetel: { bar: 1, bistro: 8 },
  auditorio: { palco: 1 },
  meia_lua: { palco: 1 },
  escolar: { telao: 1 },
  espinha_de_peixe: { telao: 1 },
  formato_u: { telao: 1 },
  mesa_unica: { telao: 1 },
  feira: { estande: 8 },
};

type MovelCurto = Pick<Movel, 'id' | 'nome' | 'categoria' | 'largura' | 'profundidade' | 'estoque'> & Partial<Movel>;
const movel = (dados: MovelCurto): Movel => ({
  papel: 'nenhum',
  lugares: 0,
  circulavel: false,
  obrigatorio: 0,
  visual: 'padrao',
  foraDoEstoque: false,
  ...dados,
});

/** Medidas de exemplo. Troque pelas do hotel. */
export const MOVEIS_PADRAO: Movel[] = [
  movel({ id: 'redonda', nome: 'Mesa redonda 1,80', categoria: 'mesa_redonda', largura: 1.8, profundidade: 1.8, lugares: 10, estoque: 20 }),
  movel({ id: 'retangular', nome: 'Mesa retangular 1,80 x 0,60', categoria: 'mesa_retangular', largura: 1.8, profundidade: 0.6, lugares: 8, estoque: 40 }),
  movel({ id: 'quadrada', nome: 'Mesa quadrada 0,80', categoria: 'mesa_retangular', largura: 0.8, profundidade: 0.8, lugares: 4, estoque: 30 }),
  movel({ id: 'bistro', nome: 'Mesa bistrô alta', categoria: 'mesa_redonda', largura: 0.6, profundidade: 0.6, estoque: 15 }),
  movel({ id: 'cadeira', nome: 'Cadeira', categoria: 'cadeira', largura: 0.5, profundidade: 0.5, estoque: 250 }),
  movel({ id: 'palco', nome: 'Palco', categoria: 'estrutura', papel: 'foco', largura: 4, profundidade: 2, estoque: 1 }),
  movel({ id: 'telao', nome: 'Telão', categoria: 'estrutura', papel: 'foco', largura: 2.5, profundidade: 0.4, estoque: 1 }),
  movel({ id: 'noivos', nome: 'Mesa principal', categoria: 'estrutura', papel: 'foco', largura: 2.4, profundidade: 1.2, estoque: 1 }),
  movel({ id: 'pista', nome: 'Pista de dança', categoria: 'estrutura', papel: 'pista', largura: 4, profundidade: 3, estoque: 1, circulavel: true }),
  movel({ id: 'buffet', nome: 'Buffet', categoria: 'estrutura', papel: 'comida', largura: 3, profundidade: 0.8, estoque: 2 }),
  movel({ id: 'bar', nome: 'Bar', categoria: 'estrutura', papel: 'comida', largura: 2.5, profundidade: 1.2, estoque: 1 }),
  movel({ id: 'bolo', nome: 'Mesa do bolo', categoria: 'estrutura', largura: 1.2, profundidade: 0.8, estoque: 1 }),
  movel({ id: 'estande', nome: 'Estande 2 x 2', categoria: 'estrutura', largura: 2, profundidade: 2, estoque: 12 }),
];

/** Ajusta os itens obrigatórios pro tipo de evento. */
export function aplicarSugestoes(moveis: Movel[], tipo: TipoEvento): Movel[] {
  const sugeridos = SUGESTOES[tipo];
  return moveis.map((m) => ({ ...m, obrigatorio: Math.min(m.estoque, sugeridos[m.id] ?? 0) }));
}

const reto = (x: number, y: number): Canto => ({ x, y, curva: 0 });

export function eventoExemplo(): Evento {
  return {
    nome: 'Jantar de confraternização',
    tipo: 'banquete',
    data: '',
    horario: '',
    pessoas: 80,
    lugaresSentados: 80,
    espacamento: 'confortavel',
    pedido: 'Jantar com palco pra uma banda pequena. Quero um corredor bom pros garçons e que a maioria consiga ver o palco.',
    recado: '',
    sala: {
      nome: 'Salão principal',
      pontos: [reto(0, 0), reto(18, 0), reto(18, 9), reto(12, 9), reto(12, 15), reto(0, 15)],
      lotacao: 0,
      planta: null,
      piso: 'madeira_clara',
      aberto: false,
    },
    portas: [
      { id: 'porta-1', nome: 'Entrada principal', parede: 4, posicao: 6, largura: 1.8, livre: 1.5 },
      { id: 'porta-2', nome: 'Serviço / cozinha', parede: 1, posicao: 6.5, largura: 1, livre: 1.2 },
    ],
    fixos: [
      { id: 'fixo-1', nome: 'Pilar', x: 12, y: 5, largura: 0.5, profundidade: 0.5, rotacao: 0, redondo: false, tapaVisao: true, tipo: 'pilar' },
    ],
    setores: [],
    moveis: aplicarSugestoes(MOVEIS_PADRAO, 'banquete'),
    regras: {
      corredor: 0.6,
      corredorPrincipal: 1.2,
      espacoCadeira: 0.5,
      distanciaFoco: 1.5,
      cadeirasSeguidas: 12,
      lugaresAcessiveis: 2,
    },
    mesasEscolhidas: null,
  };
}

/** Cores dos setores, na ordem em que são usadas quando o nome não diz nada. */
export const CORES_DE_SETOR = ['#2f7fc1', '#c2185b', '#a8741a', '#5b3a8e', '#2e8b57', '#d35400', '#00838f', '#6d4c41'];

/** Cor que combina com o nome do setor (VIP rosa, camarote dourado...). */
export function corDoSetor(nome: string, indice: number): string {
  const n = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/vip|premium/.test(n)) return '#c2185b';
  if (/camarote|lounge/.test(n)) return '#a8741a';
  if (/backstage|camarim|restrit|staff|producao/.test(n)) return '#5b3a8e';
  if (/bar|bebida|food|aliment|buffet/.test(n)) return '#d35400';
  if (/entrada|acesso|bilheteria|credenc/.test(n)) return '#2e8b57';
  if (/pista|geral|publico/.test(n)) return '#2f7fc1';
  return CORES_DE_SETOR[indice % CORES_DE_SETOR.length]!;
}

/** Nome, tamanho inicial e se tapa a visão, pra cada tipo de item fixo. */
export const FIXOS_PADRAO = {
  pilar: { nome: 'Pilar', largura: 0.5, profundidade: 0.5, tapaVisao: true },
  escada: { nome: 'Escada', largura: 2, profundidade: 1.5, tapaVisao: false },
  desnivel: { nome: 'Desnível', largura: 3, profundidade: 2, tapaVisao: false },
  divisoria: { nome: 'Divisória', largura: 3, profundidade: 0.15, tapaVisao: true },
  vidro: { nome: 'Divisória de vidro', largura: 3, profundidade: 0.1, tapaVisao: false },
  balcao: { nome: 'Balcão fixo', largura: 2.5, profundidade: 0.7, tapaVisao: false },
  outro: { nome: 'Item fixo', largura: 1, profundidade: 1, tapaVisao: false },
} as const;

/** O que dá pra adicionar no salão, já com o tamanho comum. A escadinha é uma escada curta, de palco ou de mezanino. */
export const MODELOS_DE_FIXO: {
  id: string;
  rotulo: string;
  tipo: TipoDeFixo;
  nome: string;
  largura: number;
  profundidade: number;
  altura?: number;
  corrimao?: Corrimao;
  sentido?: SentidoDoDesnivel;
}[] = [
  { id: 'pilar', rotulo: 'Pilar ou coluna', tipo: 'pilar', ...FIXOS_PADRAO.pilar },
  { id: 'escada', rotulo: 'Escada com corrimão', tipo: 'escada', ...FIXOS_PADRAO.escada, altura: 0.6, corrimao: 'dois_lados' },
  { id: 'escadinha', rotulo: 'Escadinha (3 degraus)', tipo: 'escada', nome: 'Escadinha', largura: 1.2, profundidade: 0.9, altura: 0.5, corrimao: 'um_lado' },
  { id: 'desnivel', rotulo: 'Desnível pra cima (piso mais alto)', tipo: 'desnivel', ...FIXOS_PADRAO.desnivel, altura: 0.2 },
  { id: 'rebaixo', rotulo: 'Desnível pra baixo (piso rebaixado)', tipo: 'desnivel', nome: 'Piso rebaixado', largura: 4, profundidade: 3, altura: 0.5, sentido: 'desce' },
  { id: 'mezanino', rotulo: 'Mezanino com guarda-corpo', tipo: 'desnivel', nome: 'Mezanino', largura: 4, profundidade: 3, altura: 0.6, corrimao: 'volta' },
  { id: 'divisoria', rotulo: 'Divisória ou parede', tipo: 'divisoria', ...FIXOS_PADRAO.divisoria },
  { id: 'vidro', rotulo: 'Divisória de vidro', tipo: 'vidro', ...FIXOS_PADRAO.vidro },
  { id: 'balcao', rotulo: 'Balcão fixo', tipo: 'balcao', ...FIXOS_PADRAO.balcao },
  { id: 'outro', rotulo: 'Outro', tipo: 'outro', ...FIXOS_PADRAO.outro },
];

/** Os tipos que têm altura pra digitar, e o que ela quer dizer em cada um. */
export const ROTULO_DA_ALTURA: Partial<Record<TipoDeFixo, string>> = {
  escada: 'Sobe',
  desnivel: 'Altura do piso',
  divisoria: 'Altura',
  vidro: 'Altura',
  balcao: 'Altura',
};
