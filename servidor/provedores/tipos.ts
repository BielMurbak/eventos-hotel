/** Erro com uma explicação que pode aparecer na tela. */
export class ErroDeIA extends Error {}

/** Pra trocar de IA (API da Anthropic, Gemini etc.), basta criar outro Provedor. */
export interface Provedor {
  nome: string;
  /** Roda uma vez antes de gerar. Lança erro se a IA não puder ser usada. */
  preparar(sinal: AbortSignal): Promise<void>;
  /** Recebe o pedido e devolve o plano em JSON, que ainda vai ser validado. */
  planejar(pedido: string, esquema: object, sinal: AbortSignal): Promise<unknown>;
}
