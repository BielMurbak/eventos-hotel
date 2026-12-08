import { z } from 'zod';

/**
 * Convenção usada em todo o projeto (tela, servidor e gerador):
 * - medidas em metros;
 * - origem (0,0) no canto superior esquerdo, x cresce pra direita e y pra baixo;
 * - x,y de um item são sempre o CENTRO dele;
 * - rotação em graus, no sentido horário.
 *
 * Os campos com `.default()` deixam abrir arquivos salvos em versões antigas.
 */

const metros = z.number().finite().min(-200).max(200);
const tamanho = z.number().finite().positive().max(100);
const graus = z.number().finite().min(-3600).max(3600);
const texto = (max: number) => z.string().trim().max(max);

export interface Ponto {
  x: number;
  y: number;
}

export const cantoSchema = z.object({
  x: metros,
  y: metros,
  /** Quanto a parede que começa neste canto estufa pra fora (+) ou pra dentro (-). 0 = reta. */
  curva: z.number().finite().min(-50).max(50).default(0),
});

/** Acabamento do piso, usado no 3D. */
export const PISOS = ['madeira_clara', 'madeira_escura', 'porcelanato', 'marmore', 'carpete', 'concreto', 'granito', 'grama'] as const;

/** Imagem da planta baixa, embaixo do salão. Posição e tamanho em metros. */
export const fundoSchema = z.object({
  imagem: z
    .string()
    .max(4_000_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Imagem da planta em formato inválido'),
  x: metros,
  y: metros,
  largura: z.number().finite().positive().max(1000),
  altura: z.number().finite().positive().max(1000),
  opacidade: z.number().min(0.05).max(1).default(0.55),
  visivel: z.boolean().default(true),
});

/**
 * Setor do evento: um retângulo com nome e cor desenhado por cima da planta
 * (pista geral, VIP, camarotes...). Só organiza o mapa; não entra no 3D nem
 * nas contas de distância. x e y são o centro.
 */
export const setorSchema = z.object({
  id: texto(60).min(1),
  nome: texto(60),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  x: metros,
  y: metros,
  largura: z.number().finite().positive().max(300),
  profundidade: z.number().finite().positive().max(300),
});

export const portaSchema = z.object({
  id: texto(60).min(1),
  nome: texto(60),
  /** A parede i liga o canto i ao canto i+1. */
  parede: z.number().int().min(0).max(39),
  /** Distância, andando pela parede, do começo dela até o CENTRO da porta. */
  posicao: z.number().finite().min(0).max(300),
  largura: tamanho,
  /** Quanto precisa ficar livre pra dentro da sala. */
  livre: z.number().finite().min(0).max(10),
  /**
   * O que é a abertura: porta (entra e sai gente), janela (com peitoril) ou
   * vidro (do chão pra cima, como vitrine ou parede de vidro). Só porta conta como entrada.
   */
  tipo: z.enum(['porta', 'janela', 'vidro']).optional(),
  /** Altura do chão até a parte de baixo da janela. */
  peitoril: z.number().finite().min(0).max(5).optional(),
  /** Altura da abertura. */
  altura: z.number().finite().positive().max(10).optional(),
});

export const TIPOS_DE_ABERTURA = ['porta', 'janela', 'vidro'] as const;

/** O que é o item fixo: muda o desenho na planta e no 3D. Mesa nenhuma vai em cima de um item fixo. */
export const TIPOS_DE_FIXO = ['pilar', 'escada', 'desnivel', 'divisoria', 'vidro', 'balcao', 'outro'] as const;
/** Corrimão da escada (de um lado ou dos dois) ou guarda-corpo em volta do desnível. */
export const CORRIMAOS = ['nenhum', 'um_lado', 'dois_lados', 'volta'] as const;
/** Pra onde o piso do desnível vai. */
export const SENTIDOS_DO_DESNIVEL = ['sobe', 'desce'] as const;
export type SentidoDoDesnivel = (typeof SENTIDOS_DO_DESNIVEL)[number];

export const fixoSchema = z.object({
  id: texto(60).min(1),
  nome: texto(60),
  x: metros,
  y: metros,
  largura: tamanho,
  profundidade: tamanho,
  rotacao: graus.default(0),
  redondo: z.boolean().default(false),
  /** Pilares e paredes tapam a visão; um balcão baixo, não. */
  tapaVisao: z.boolean().default(true),
  tipo: z.enum(TIPOS_DE_FIXO).default('pilar'),
  /**
   * Altura: quanto a escada sobe, quanto o piso do desnível fica mais alto, ou a
   * altura da divisória, do vidro e do balcão. Sem isso, vale a altura comum do tipo.
   */
  altura: z.number().finite().positive().max(10).optional(),
  /** Escada: corrimão de um lado ou dos dois. Desnível: guarda-corpo em volta. */
  corrimao: z.enum(CORRIMAOS).optional(),
  /** Desnível: o piso sobe (palco, mezanino) ou desce (piso rebaixado). Sem isso, sobe. */
  sentido: z.enum(SENTIDOS_DO_DESNIVEL).optional(),
  /** Desnível: false tira a escadinha que ele ganha sozinho na frente. */
  escada: z.boolean().optional(),
});

export const CATEGORIAS = ['mesa_redonda', 'mesa_retangular', 'cadeira', 'estrutura'] as const;
/** Pra que serve a estrutura. As checagens de visão e de fila usam isto. */
export const PAPEIS = ['nenhum', 'foco', 'comida', 'pista'] as const;

/** Como a estrutura aparece no desenho e no 3D. "padrao" usa o papel (foco, comida, pista). */
export const VISUAIS = ['padrao', 'palco', 'dj', 'backstage', 'camarote', 'vip', 'telao', 'bar', 'buffet', 'pista', 'area'] as const;

export const movelSchema = z.object({
  id: texto(60).min(1),
  nome: texto(60),
  categoria: z.enum(CATEGORIAS),
  papel: z.enum(PAPEIS).default('nenhum'),
  largura: tamanho,
  profundidade: tamanho,
  /** Máximo de cadeiras por mesa (0 pra cadeira e estrutura). */
  lugares: z.number().int().min(0).max(40),
  estoque: z.number().int().min(0).max(5000),
  /** Dá pra andar por cima (ex.: pista de dança). */
  circulavel: z.boolean(),
  /** Quantas unidades este evento exige (ex.: 1 palco). */
  obrigatorio: z.number().int().min(0).max(50),
  visual: z.enum(VISUAIS).default('padrao'),
  /** Criado pelo assistente pra este evento: o hotel precisa alugar ou montar. */
  foraDoEstoque: z.boolean().default(false),
});

export const TIPOS_EVENTO = [
  'banquete',
  'casamento',
  'cafe',
  'coquetel',
  'auditorio',
  'meia_lua',
  'escolar',
  'espinha_de_peixe',
  'formato_u',
  'mesa_unica',
  'feira',
] as const;

/** O quanto espalhar as mesas e fileiras quando sobra espaço. */
export const ESPACAMENTOS = ['compacto', 'confortavel', 'amplo'] as const;
export type Espacamento = (typeof ESPACAMENTOS)[number];

export const regrasSchema = z.object({
  /** Passagem mínima entre conjuntos de mesa, já contando as cadeiras ocupadas. */
  corredor: z.number().finite().min(0).max(5),
  /** Passagem larga que precisa ligar as portas entre si. */
  corredorPrincipal: z.number().finite().min(0.4).max(5),
  /** Espaço que uma cadeira ocupada toma a partir da borda da mesa. */
  espacoCadeira: z.number().finite().min(0.3).max(1.5),
  /** Distância mínima entre o palco ou telão e quem está sentado. */
  distanciaFoco: z.number().finite().min(0).max(10).default(1.5),
  /** Máximo de cadeiras lado a lado, sem corredor no meio. */
  cadeirasSeguidas: z.number().int().min(2).max(50).default(12),
  /** Quantos lugares precisam ter caminho largo até uma porta. */
  lugaresAcessiveis: z.number().int().min(0).max(200).default(0),
});

export const eventoSchema = z
  .object({
    nome: texto(100).min(1, 'Dê um nome ao evento'),
    tipo: z.enum(TIPOS_EVENTO),
    data: texto(10).default(''),
    /** Horário em que a montagem precisa estar pronta. */
    horario: texto(5).default(''),
    pessoas: z.number().int().min(1).max(3000),
    lugaresSentados: z.number().int().min(0).max(3000),
    espacamento: z.enum(ESPACAMENTOS).default('confortavel'),
    pedido: texto(2000),
    /** Recado que sai na folha da equipe. */
    recado: texto(1000).default(''),
    sala: z.object({
      nome: texto(100),
      pontos: z.array(cantoSchema).min(3).max(40),
      /** Lotação autorizada do salão. 0 = não informada. */
      lotacao: z.number().int().min(0).max(20000).default(0),
      /** Planta baixa importada, pra desenhar por cima. */
      planta: fundoSchema.nullable().default(null),
      piso: z.enum(PISOS).default('madeira_clara'),
      /** Evento ao ar livre: sem paredes, só o limite da área. */
      aberto: z.boolean().default(false),
    }),
    portas: z.array(portaSchema).max(40),
    fixos: z.array(fixoSchema).max(60),
    setores: z.array(setorSchema).max(30).default([]),
    moveis: z.array(movelSchema).min(1).max(40),
    regras: regrasSchema,
    /**
     * Mesas escolhidas na mão. Vazio = o gerador decide quantas mesas e cadeiras usar.
     * Se a mesa sair do cadastro, a escolha é ignorada (não invalida o evento salvo).
     */
    mesasEscolhidas: z
      .object({
        movelId: texto(60).min(1),
        quantidade: z.number().int().min(1).max(500),
        cadeiras: z.number().int().min(1).max(40),
      })
      .nullable()
      .default(null),
  })
  .superRefine((evento, ctx) => {
    evento.portas.forEach((porta, i) => {
      if (porta.parede >= evento.sala.pontos.length) {
        ctx.addIssue({ code: 'custom', path: ['portas', i, 'parede'], message: `A porta "${porta.nome}" usa uma parede que não existe` });
      }
    });
    const ids = evento.moveis.map((m) => m.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['moveis'], message: 'Há dois móveis com o mesmo código' });
    }
  });

export const LADOS = ['volta', 'meia_lua', 'cima', 'baixo', 'cima_e_baixo', 'nenhum'] as const;

/** Um item já posicionado no salão. */
export const itemSchema = z.object({
  id: texto(60).min(1),
  rotulo: texto(80),
  /** Itens que nasceram juntos (uma fileira, um bloco). Vazio = avulso. */
  grupo: texto(80).default(''),
  movelId: texto(60),
  x: metros,
  y: metros,
  rotacao: graus,
  cadeiras: z.number().int().min(0).max(40),
  lado: z.enum(LADOS),
  travado: z.boolean(),
  /** Colocado ou mexido à mão: ao gerar de novo, fica onde está e o resto se arruma em volta. */
  manter: z.boolean().optional(),
  /** Tamanho sob medida desta peça, quando foi puxada na planta. Sem isso, vale o do móvel. */
  largura: z.number().finite().positive().max(300).optional(),
  profundidade: z.number().finite().positive().max(300).optional(),
});

export const ARRANJOS = ['mesas', 'fileiras', 'escolar', 'espinha', 'u', 'mesa_unica', 'circulo'] as const;

/** Onde vai um palco, buffet ou pista. O sistema calcula o ponto exato. */
export const estruturaPlanejadaSchema = z.object({
  movelId: z.string(),
  onde: z.enum(['parede', 'frente_do_foco', 'ponto']),
  /** Número da parede, começando em 1. */
  parede: z.number().int().optional(),
  /** Posição ao longo da parede: 0 = começo, 0.5 = meio, 1 = fim. */
  posicao: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});

/** Um pedaço do salão e o que vai nele. O sistema arruma os móveis lá dentro. */
export const areaPlanejadaSchema = z.object({
  nome: z.string(),
  arranjo: z.enum(ARRANJOS),
  movelId: z.string(),
  x0: z.number(),
  y0: z.number(),
  x1: z.number(),
  y1: z.number(),
  /** Quantos lugares esta área precisa ter. */
  lugares: z.number().int(),
  /** Quantos móveis colocar, quando eles não têm cadeira (bistrô, estande). */
  quantidade: z.number().int().optional(),
  /** Cadeiras por mesa. */
  cadeiras: z.number().int().optional(),
  /** Blocos separados por corredor (fileiras, escolar). */
  blocos: z.number().int().optional(),
  /** Pra onde as pessoas olham, em graus (0 = cima). Sem isto, olham pro foco. */
  olhar: z.number().optional(),
});

/** O que o gerador devolve: as decisões, sem as contas de centímetro. */
export const planoSchema = z.object({
  resumo: z.string(),
  decisoes: z.array(z.string()),
  estruturas: z.array(estruturaPlanejadaSchema),
  areas: z.array(areaPlanejadaSchema),
  avisos: z.array(z.string()),
});

/** A explicação que aparece pra equipe do hotel. */
export const explicacaoSchema = z.object({
  resumo: z.string(),
  decisoes: z.array(z.string()),
  avisos: z.array(z.string()),
});

/** Um evento com o layout, como fica salvo no navegador e nos arquivos. */
export const layoutSchema = z.object({
  nome: z.string(),
  evento: eventoSchema,
  explicacao: explicacaoSchema.nullable().default(null),
  itens: z.array(itemSchema).max(3000),
});

export type Canto = z.infer<typeof cantoSchema>;
export type Porta = z.infer<typeof portaSchema>;
export type Fundo = z.infer<typeof fundoSchema>;
export type TipoDeFixo = (typeof TIPOS_DE_FIXO)[number];
export type Corrimao = (typeof CORRIMAOS)[number];
export type TipoDeAbertura = (typeof TIPOS_DE_ABERTURA)[number];
export type Setor = z.infer<typeof setorSchema>;
export type Piso = (typeof PISOS)[number];
export type Fixo = z.infer<typeof fixoSchema>;
export type Movel = z.infer<typeof movelSchema>;
export type Evento = z.infer<typeof eventoSchema>;
export type Item = z.infer<typeof itemSchema>;
export type Lado = (typeof LADOS)[number];
export type Visual = (typeof VISUAIS)[number];
export type EstruturaPlanejada = z.infer<typeof estruturaPlanejadaSchema>;
export type AreaPlanejada = z.infer<typeof areaPlanejadaSchema>;
export type Explicacao = z.infer<typeof explicacaoSchema>;
export type Plano = z.infer<typeof planoSchema>;
export type Layout = z.infer<typeof layoutSchema>;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

export interface Problema {
  nivel: 'erro' | 'aviso';
  mensagem: string;
  /** Itens envolvidos, pra tela destacar. */
  itens: string[];
}

export interface Conferencia {
  ok: boolean;
  lugares: number;
  problemas: Problema[];
  /** Tudo que foi checado, pra tela mostrar o que passou e o que não passou. */
  checagens: { nome: string; situacao: 'ok' | 'aviso' | 'erro' }[];
}

export type Etapa = 'preparando' | 'planejando' | 'conferindo' | 'ajustando' | 'refazendo';

/** Mensagens que o servidor manda durante a geração (uma por linha). */
export type Progresso =
  | { tipo: 'etapa'; etapa: Etapa }
  | { tipo: 'previa'; itens: Item[] }
  | { tipo: 'fim'; explicacao: Explicacao; itens: Item[]; conferencia: Conferencia; tentativas: number; ajustes: string[]; segundos: number }
  | { tipo: 'falha'; mensagem: string };
