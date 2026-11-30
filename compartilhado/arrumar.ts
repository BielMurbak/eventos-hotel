import { Cena, ehMesa, lugaresDoItem, maximoDeCadeiras } from './cena.ts';
import { conferir } from './conferencia.ts';
import { mesasEscolhidas } from './mesas.ts';
import { limites } from './geometria.ts';
import { completarEstruturas, equilibrarLugares, montar, numerar } from './montador.ts';
import type { Conferencia, Evento, Item } from './tipos.ts';

const TEMPO_MAXIMO = 2500;
/** Até onde um item pode ser empurrado, em metros. */
const EMPURRAO_MAXIMO = 6;

const contarErros = (c: Conferencia) => c.problemas.filter((p) => p.nivel === 'erro').length;
const medida = (v: number) => `${v.toFixed(2).replace('.', ',')} m`;

export interface Arrumacao {
  itens: Item[];
  conferencia: Conferencia;
  /** O que mudou, em frases curtas. */
  ajustes: string[];
}

/**
 * Conserta sozinho o que dá: empurra móveis, acerta cadeiras e completa lugares.
 * Só aceita uma mudança se ela diminuir os erros. Não mexe em item travado.
 */
export function arrumar(evento: Evento, originais: Item[], reorganizar = false): Arrumacao {
  const fim = Date.now() + TEMPO_MAXIMO;
  let atual: Arrumacao = { itens: originais, conferencia: conferir(evento, originais), ajustes: [] };
  const tentar = (itens: Item[], ajuste: string): boolean => {
    const conferencia = conferir(evento, itens);
    if (contarErros(conferencia) >= contarErros(atual.conferencia)) return false;
    atual = { itens, conferencia, ajustes: [...atual.ajustes, ajuste] };
    return true;
  };
  if (atual.conferencia.ok) return atual;

  tentar(equilibrarLugares(atual.itens, evento), 'Acertei o número de cadeiras nas mesas.');
  if (reorganizar && !atual.conferencia.ok) {
    const novo = reorganizarMesas(evento, atual.itens);
    if (novo) tentar(novo, 'Reorganizei as mesas pra caber tudo. O palco e as outras estruturas continuam no lugar.');
    if (atual.conferencia.ok) return atual;
  }

  const comEstruturas = completarEstruturas(evento, atual.itens);
  const novas = comEstruturas.slice(atual.itens.length).map((i) => i.rotulo);
  if (novas.length > 0) tentar(comEstruturas, `Coloquei: ${novas.join(', ')}.`);

  // Empurra, um por vez, os itens com erro de posição.
  const naoDeu = new Set<string>();
  while (Date.now() < fim && !atual.conferencia.ok) {
    const comErro = atual.conferencia.problemas.filter((p) => p.nivel === 'erro').flatMap((p) => p.itens);
    const id = comErro.find((x) => !naoDeu.has(x) && !atual.itens.find((i) => i.id === x)?.travado);
    if (!id) break;
    const item = atual.itens.find((i) => i.id === id);
    const cena = new Cena(evento, atual.itens.filter((i) => i.id !== id));
    const novo = item && cena.acharPerto(item, EMPURRAO_MAXIMO);
    const mudou = novo && novo !== item && tentar(
      atual.itens.map((i) => (i.id === id ? novo : i)),
      `Movi ${novo.rotulo} ${medida(Math.hypot(novo.x - item.x, novo.y - item.y))}.`,
    );
    // Um item pode ser ajustado mais de uma vez, mas só enquanto os erros diminuírem.
    if (!mudou) naoDeu.add(id);
  }

  const comMais = completarMesas(evento, atual.itens, fim);
  if (comMais.length > atual.itens.length) {
    tentar(comMais, `Coloquei mais ${comMais.length - atual.itens.length} mesa(s) pra completar os lugares.`);
  }
  return atual;
}

/**
 * Se faltam duas mesas ou mais, monta as mesas de novo em vez de só encaixar.
 * Mantém as estruturas, as cadeiras soltas e o que estiver travado.
 */
function reorganizarMesas(evento: Evento, itens: Item[]): Item[] | null {
  const cena = new Cena(evento, itens);
  const contar = (c: Cena) => c.colocados.reduce((s, x) => s + lugaresDoItem(x.item, x.movel).length, 0);
  const escolha = mesasEscolhidas(evento);
  const usada = cena.colocados.find((c) => ehMesa(c.movel) && c.item.cadeiras > 0);
  const movel = escolha?.movel ?? usada?.movel;
  const cadeiras = escolha?.cadeiras ?? usada?.item.cadeiras;
  if (!movel || !cadeiras || evento.lugaresSentados - contar(cena) < cadeiras * 2) return null;

  const ficam = itens.filter((i) => {
    const m = cena.movel(i.movelId);
    return i.travado || !m || !ehMesa(m) || m.lugares === 0;
  });
  const lugares = Math.max(0, evento.lugaresSentados - contar(new Cena(evento, ficam)));
  const area = { nome: 'Salão', arranjo: 'mesas' as const, movelId: movel.id, ...limites(cena.sala), lugares, cadeiras };
  return montar({ resumo: '', decisoes: [], avisos: [], estruturas: [], areas: [area] }, evento, ficam);
}

/** Se ainda faltam lugares, coloca mais mesas do tipo que o layout já usa. */
function completarMesas(evento: Evento, itens: Item[], fim: number): Item[] {
  const cena = new Cena(evento, itens);
  let faltam = evento.lugaresSentados - cena.colocados.reduce((s, c) => s + lugaresDoItem(c.item, c.movel).length, 0);
  const escolha = mesasEscolhidas(evento);
  const existente = cena.colocados.find((c) => ehMesa(c.movel) && c.item.cadeiras > 0 && (!escolha || c.movel.id === escolha.movel.id));
  // Com as mesas escolhidas na mão, dá pra começar do zero: a primeira mesa serve de modelo.
  const modelo =
    existente ??
    (escolha && {
      movel: escolha.movel,
      item: {
        id: '',
        rotulo: '',
        grupo: '',
        movelId: escolha.movel.id,
        x: 0,
        y: 0,
        rotacao: 0,
        cadeiras: escolha.cadeiras,
        lado: escolha.movel.categoria === 'mesa_redonda' || escolha.movel.largura <= 1 ? ('volta' as const) : ('cima_e_baixo' as const),
        travado: false,
      },
    });
  if (faltam <= 0 || !modelo) return itens;

  const { movel } = modelo;
  const limite = escolha?.movel.id === movel.id ? Math.min(movel.estoque, escolha.quantidade) : movel.estoque;
  const porMesa = escolha?.movel.id === movel.id ? escolha.cadeiras : Infinity;
  const novos: Item[] = [];
  const b = limites(cena.sala);
  for (let y = b.y0 + 0.5; y < b.y1; y += 0.25) {
    for (let x = b.x0 + 0.5; x < b.x1; x += 0.25) {
      if (faltam <= 0 || cena.usados(movel.id) >= limite || Date.now() > fim) return juntar(itens, novos, evento);
      const item: Item = {
        ...modelo.item,
        id: `extra-${novos.length + 1}-${Math.round(x * 100)}-${Math.round(y * 100)}`,
        rotulo: '',
        grupo: '',
        x,
        y,
        travado: false,
        cadeiras: Math.min(maximoDeCadeiras(modelo.item, movel), porMesa, Math.max(1, faltam)),
      };
      if (!cena.cabe(item)) continue;
      cena.colocar(item);
      novos.push(item);
      faltam -= item.cadeiras;
    }
  }
  return juntar(itens, novos, evento);
}

function juntar(itens: Item[], novos: Item[], evento: Evento): Item[] {
  return novos.length === 0 ? itens : numerar(equilibrarLugares([...itens, ...novos], evento), evento);
}
