import { contorno, faltam, limites } from './geometria.ts';
import type { AreaPlanejada, Evento, Movel, Plano, TipoEvento } from './tipos.ts';

export interface MesasEscolhidas {
  movel: Movel;
  quantidade: number;
  cadeiras: number;
}

export const ehMesaComCadeira = (movel: Movel) =>
  (movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular') && movel.lugares > 0;

/** As mesas que a pessoa escolheu na mão, se ela escolheu. */
export function mesasEscolhidas(evento: Evento): MesasEscolhidas | null {
  const escolha = evento.mesasEscolhidas;
  if (!escolha) return null;
  const movel = evento.moveis.find((m) => m.id === escolha.movelId);
  if (!movel || !ehMesaComCadeira(movel)) return null;
  return { movel, quantidade: escolha.quantidade, cadeiras: escolha.cadeiras };
}

/** Lugares sentados que a escolha dá: mesas x cadeiras. */
export const lugaresDaEscolha = (e: Pick<MesasEscolhidas, 'quantidade' | 'cadeiras'>) => e.quantidade * e.cadeiras;

/** Formatos em que dá pra sentar sem mesa. */
const SEM_MESA: TipoEvento[] = ['auditorio', 'coquetel', 'feira'];

/**
 * No modo automático, diz quantas mesas faltam pra todo mundo sentar em mesa.
 * É só um aviso: o evento pode misturar mesas e cadeiras soltas.
 */
export function avisoDeMesas(evento: Evento): string {
  if (mesasEscolhidas(evento) || SEM_MESA.includes(evento.tipo)) return '';
  const mesas = evento.moveis.filter(ehMesaComCadeira);
  const cabem = mesas.reduce((s, m) => s + m.estoque * m.lugares, 0);
  const principal = mesas.sort((a, b) => b.estoque * b.lugares - a.estoque * a.lugares)[0];
  if (!principal || cabem >= evento.lugaresSentados) return '';
  const n = Math.ceil((evento.lugaresSentados - cabem) / principal.lugares);
  return `${faltam(n, 'mesa')} "${principal.nome}" pra todo mundo sentar em mesa: com as do estoque cabem até ${cabem} de ${evento.lugaresSentados} pessoas.`;
}

/**
 * Faz o plano respeitar as mesas escolhidas: as áreas de mesa passam a usar
 * a mesa escolhida, com o número de cadeiras escolhido, e somam o total certo.
 */
export function aplicarEscolha(plano: Plano, evento: Evento): Plano {
  const escolha = mesasEscolhidas(evento);
  if (!escolha) return plano;
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const deMesa = (a: AreaPlanejada) => {
    const movel = moveis.get(a.movelId);
    return movel !== undefined && ehMesaComCadeira(movel);
  };
  const areas = plano.areas.filter(deMesa);
  if (areas.length === 0) return { ...plano, areas: [...plano.areas, areaDoSalao(evento, escolha)] };

  const total = lugaresDaEscolha(escolha);
  const pedidos = areas.reduce((s, a) => s + Math.max(0, a.lugares), 0);
  let restam = total;
  const novas = plano.areas.map((area) => {
    if (!deMesa(area)) return area;
    const ultima = area === areas.at(-1);
    // Divide o total entre as áreas na mesma proporção que o gerador pediu, em mesas inteiras.
    const parte = pedidos > 0 ? (Math.max(0, area.lugares) / pedidos) * total : total / areas.length;
    const lugares = ultima ? restam : Math.min(restam, Math.round(parte / escolha.cadeiras) * escolha.cadeiras);
    restam -= lugares;
    return { ...area, movelId: escolha.movel.id, cadeiras: escolha.cadeiras, lugares };
  });
  return { ...plano, areas: novas.filter((a) => !deMesa(a) || a.lugares > 0) };
}

/** Uma área cobrindo o salão inteiro. O montador corta o que fica fora das paredes. */
function areaDoSalao(evento: Evento, escolha: MesasEscolhidas): AreaPlanejada {
  const b = limites(contorno(evento.sala.pontos));
  return {
    nome: 'Salão',
    arranjo: 'mesas',
    movelId: escolha.movel.id,
    x0: b.x0,
    y0: b.y0,
    x1: b.x1,
    y1: b.y1,
    lugares: lugaresDaEscolha(escolha),
    cadeiras: escolha.cadeiras,
  };
}

/**
 * Plano feito aqui mesmo, sem gerador: as estruturas obrigatórias vão pras
 * paredes e as mesas escolhidas ocupam o resto do salão.
 */
export function planoSemGerador(evento: Evento): Plano | null {
  const escolha = mesasEscolhidas(evento);
  if (!escolha) return null;
  return {
    resumo: `${escolha.quantidade} mesas de ${escolha.cadeiras} lugares, montadas sem o gerador.`,
    decisoes: ['As estruturas obrigatórias foram pras paredes livres e as mesas ocuparam o resto do salão.'],
    estruturas: [],
    areas: [areaDoSalao(evento, escolha)],
    avisos: [],
  };
}
