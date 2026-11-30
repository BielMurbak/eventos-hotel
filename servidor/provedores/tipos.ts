/**
 * A mensagem aparece na tela, então não cita tecnologia. O detalhe técnico
 * sai só no terminal do servidor.
 */
export class ErroDoGerador extends Error {
  constructor(
    mensagem: string,
    readonly detalhe = mensagem,
  ) {
    super(mensagem);
  }
}

export const NAO_CONFIGURADO = 'A geração automática ainda não está configurada neste computador. O README explica como ativar. Enquanto isso, dá pra usar os modelos prontos e montar à mão.';
export const FORA_DO_AR = 'A geração está indisponível no momento. Tente de novo daqui a pouco.';
export const DEMOROU = 'A geração demorou demais e foi interrompida. Tente de novo.';

/** Quantos tokens uma chamada usou. Serve pra calcular o custo real. */
export interface Uso {
  entrada: number;
  saida: number;
}

/** Pra trocar o gerador (API da Anthropic, Gemini etc.), basta criar outro Provedor. */
export interface Provedor {
  nome: string;
  /** Roda uma vez antes de gerar. Lança erro se não der pra usar. */
  preparar(sinal: AbortSignal): Promise<void>;
  /** Recebe o pedido e devolve o plano em JSON, que ainda vai ser validado. */
  planejar(pedido: string, esquema: object, sinal: AbortSignal): Promise<unknown>;
  /** Uso somado desde que o provedor foi criado, quando ele informa. */
  uso?: Uso;
}

/** Acha o JSON mesmo que venha com algum texto em volta. Se não achar, devolve null. */
export function extrairJson(texto: string): unknown {
  const inicio = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (inicio < 0 || fim < inicio) return null;
  try {
    return JSON.parse(texto.slice(inicio, fim + 1)) as unknown;
  } catch {
    return null;
  }
}
