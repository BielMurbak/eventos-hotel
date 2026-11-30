import { z } from 'zod';

/**
 * Convenção usada em todo o projeto (tela, servidor e IA):
 * - medidas em metros;
 * - origem (0,0) no canto superior esquerdo, x cresce pra direita e y pra baixo;
 * - x,y de um item são sempre o CENTRO dele;
 * - rotação em graus, no sentido horário.
 */

const metros = z.number().finite().min(-200).max(200);
const tamanho = z.number().finite().positive().max(100);
const texto = (max: number) => z.string().trim().max(max);

export const pontoSchema = z.object({ x: metros, y: metros });

export const portaSchema = z.object({
  id: texto(40).min(1),
  nome: texto(60),
  /** Parede i liga o ponto i ao ponto i+1 da sala. */
  parede: z.number().int().min(0).max(39),
  /** Distância do começo da parede até o CENTRO da porta. */
  posicao: z.number().finite().min(0).max(200),
  largura: tamanho,
  /** Quanto precisa ficar livre pra dentro da sala. */
  livre: z.number().finite().min(0).max(10),
});

export const fixoSchema = z.object({
  id: texto(40).min(1),
  nome: texto(60),
  x: metros,
  y: metros,
  largura: tamanho,
  profundidade: tamanho,
});

export const CATEGORIAS = ['mesa_redonda', 'mesa_retangular', 'cadeira', 'estrutura'] as const;

export const movelSchema = z.object({
  id: texto(40).min(1),
  nome: texto(60),
  categoria: z.enum(CATEGORIAS),
  largura: tamanho,
  profundidade: tamanho,
  /** Máximo de cadeiras por mesa (0 pra cadeira e estrutura). */
  lugares: z.number().int().min(0).max(40),
  estoque: z.number().int().min(0).max(5000),
  /** Dá pra andar por cima (ex.: pista de dança). */
  circulavel: z.boolean(),
  /** Quantas unidades este evento exige (ex.: 1 palco). */
  obrigatorio: z.number().int().min(0).max(50),
});

export const TIPOS_EVENTO = ['banquete', 'auditorio', 'escolar', 'formato_u', 'coquetel'] as const;

export const regrasSchema = z.object({
  /** Passagem mínima entre conjuntos de mesa, já contando as cadeiras ocupadas. */
  corredor: z.number().finite().min(0).max(5),
  /** Passagem larga que precisa ligar as portas entre si. */
  corredorPrincipal: z.number().finite().min(0.4).max(5),
  /** Espaço que uma cadeira ocupada toma a partir da borda da mesa. */
  espacoCadeira: z.number().finite().min(0.3).max(1.5),
});

export const eventoSchema = z
  .object({
    nome: texto(100).min(1, 'Dê um nome ao evento'),
    tipo: z.enum(TIPOS_EVENTO),
    pessoas: z.number().int().min(1).max(3000),
    lugaresSentados: z.number().int().min(0).max(3000),
    pedido: texto(2000),
    sala: z.object({ nome: texto(100), pontos: z.array(pontoSchema).min(3).max(40) }),
    portas: z.array(portaSchema).max(20),
    fixos: z.array(fixoSchema).max(60),
    moveis: z.array(movelSchema).min(1).max(40),
    regras: regrasSchema,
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

export const LADOS = ['volta', 'cima', 'baixo', 'cima_e_baixo', 'nenhum'] as const;

/** Um item já posicionado no salão. */
export const itemSchema = z.object({
  id: texto(60).min(1),
  rotulo: texto(80),
  movelId: texto(40),
  x: metros,
  y: metros,
  rotacao: z.number().finite(),
  cadeiras: z.number().int().min(0).max(40),
  lado: z.enum(LADOS),
  travado: z.boolean(),
});

/**
 * O que a IA devolve. Ela decide onde fica cada conjunto. Um conjunto é uma
 * grade de itens iguais (ou um item só, com 1 coluna e 1 linha).
 */
export const conjuntoSchema = z.object({
  nome: z.string(),
  movelId: z.string(),
  x: z.number(),
  y: z.number(),
  rotacao: z.number(),
  colunas: z.number().int(),
  linhas: z.number().int(),
  espacoX: z.number(),
  espacoY: z.number(),
  cadeiras: z.number().int(),
  lado: z.enum(LADOS),
});

export const planoSchema = z.object({
  estrategia: z.string(),
  decisoes: z.array(z.string()),
  conjuntos: z.array(conjuntoSchema),
  avisos: z.array(z.string()),
});

export type Ponto = z.infer<typeof pontoSchema>;
export type Porta = z.infer<typeof portaSchema>;
export type Fixo = z.infer<typeof fixoSchema>;
export type Movel = z.infer<typeof movelSchema>;
export type Evento = z.infer<typeof eventoSchema>;
export type Item = z.infer<typeof itemSchema>;
export type Lado = (typeof LADOS)[number];
export type Plano = z.infer<typeof planoSchema>;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

export interface Problema {
  nivel: 'erro' | 'aviso';
  mensagem: string;
  /** Itens envolvidos, pra tela pintar de vermelho. */
  itens: string[];
}

export interface Conferencia {
  ok: boolean;
  lugares: number;
  problemas: Problema[];
}

/** Mensagens que o servidor manda enquanto a IA trabalha (uma por linha). */
export type Progresso =
  | { tipo: 'etapa'; mensagem: string }
  | { tipo: 'tentativa'; numero: number; plano: Plano; itens: Item[]; conferencia: Conferencia }
  | { tipo: 'fim'; plano: Plano; itens: Item[]; conferencia: Conferencia; provedor: string; tentativas: number; segundos: number }
  | { tipo: 'falha'; mensagem: string };
