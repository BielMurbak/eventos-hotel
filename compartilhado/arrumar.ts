import { Cena, ehMesa, lugaresDoItem, maximoDeCadeiras } from './cena.ts';
import { conferir } from './conferencia.ts';
import { arranjoDoTipo, faltamDaEscolha, ladoDoTipo, maximoPorMesa, sugerirEscolha, temLugar } from './escolha.ts';
import { limites } from './geometria.ts';
import { completarEstruturas, equilibrarLugares, montar, numerar } from './montador.ts';
import type { Conferencia, Evento, Item, Movel } from './tipos.ts';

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
 * Com `reorganizar`, pode refazer a posição de todas as mesas quando falta muita coisa.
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
  if (reorganizar && !atual.conferencia.ok && faltaMuito(evento, atual.itens)) {
    tentar(reorganizarPublico(evento, atual.itens), 'Reorganizei as mesas e cadeiras pra caber tudo. O palco e as outras estruturas continuam no lugar.');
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
    tentar(comMais, `Coloquei mais ${comMais.length - atual.itens.length} mesa(s) pra completar.`);
  }
  return atual;
}

/** Uma mesa só dá pra encaixar. Com duas ou mais, reorganizar fica melhor. */
function faltaMuito(evento: Evento, itens: Item[]): boolean {
  const cena = new Cena(evento, itens);
  const escolhidos = faltamDaEscolha(evento, (id) => cena.usados(id)).reduce((s, e) => s + e.faltam, 0);
  if (evento.escolha) return escolhidos >= 2;
  const lugares = cena.colocados.reduce((s, c) => s + lugaresDoItem(c.item, c.movel).length, 0);
  return evento.lugaresSentados - lugares > 10;
}

/** Monta o público de novo, mantendo as estruturas e o que estiver travado. */
function reorganizarPublico(evento: Evento, itens: Item[]): Item[] {
  const cena = new Cena(evento);
  const publico = (i: Item) => {
    const movel = cena.movel(i.movelId);
    return movel !== undefined && temLugar(movel);
  };
  const ficam = itens.filter((i) => i.travado || !publico(i));
  const sala = limites(cena.sala);
  const travados = new Cena(evento, ficam).colocados.reduce((s, c) => s + lugaresDoItem(c.item, c.movel).length, 0);

  // Com quantidades escolhidas, o montador já cria as áreas. No automático, usa o móvel principal.
  const principal = evento.escolha ? undefined : sugerirEscolha(evento, itens.filter(publico)).sort((a, b) => b.quantidade - a.quantidade)[0];
  const movel = principal && cena.movel(principal.movelId);
  const areas = movel
    ? [{
        nome: 'Público',
        arranjo: arranjoDoTipo(evento.tipo, movel),
        movelId: movel.id,
        ...sala,
        lugares: Math.max(0, evento.lugaresSentados - travados),
        cadeiras: ehMesa(movel) ? principal.cadeiras || maximoPorMesa(evento.tipo, movel) : undefined,
      }]
    : [];
  return montar({ resumo: '', decisoes: [], avisos: [], estruturas: [], areas }, evento, ficam);
}

/** Coloca as mesas que faltam: as que a pessoa escolheu ou, no automático, até completar os lugares. */
function completarMesas(evento: Evento, itens: Item[], fim: number): Item[] {
  const cena = new Cena(evento, itens);
  const novos: Item[] = [];
  const b = limites(cena.sala);

  /** Varre o salão e coloca a mesa onde couber, enquanto precisar. */
  const colocar = (modelo: Pick<Item, 'movelId' | 'rotacao' | 'lado'>, movel: Movel, proximas: () => number | null) => {
    for (let y = b.y0 + 0.5; y < b.y1; y += 0.25) {
      for (let x = b.x0 + 0.5; x < b.x1; x += 0.25) {
        const cadeiras = proximas();
        if (cadeiras === null || cena.usados(movel.id) >= movel.estoque || Date.now() > fim) return;
        const { movelId, rotacao, lado } = modelo;
        const id = `extra-${novos.length + 1}-${Math.round(x * 100)}-${Math.round(y * 100)}`;
        const item: Item = { id, rotulo: '', grupo: '', movelId, x, y, rotacao, cadeiras, lado, travado: false };
        if (!cena.cabe(item)) continue;
        cena.colocar(item);
        novos.push(item);
      }
    }
  };

  if (evento.escolha) {
    for (const { movelId, quantidade, cadeiras } of faltamDaEscolha(evento, (id) => cena.usados(id))) {
      const movel = cena.movel(movelId);
      if (!movel || !ehMesa(movel)) continue;
      const modelo = itens.find((i) => i.movelId === movelId) ?? { movelId, rotacao: 0, lado: ladoDoTipo(evento.tipo, movel) };
      colocar(modelo, movel, () => (cena.usados(movelId) < quantidade ? Math.min(cadeiras, maximoDeCadeiras(modelo, movel)) : null));
    }
  } else {
    const faltam = () => evento.lugaresSentados - cena.colocados.reduce((s, x) => s + lugaresDoItem(x.item, x.movel).length, 0);
    const modelo = cena.colocados.find((x) => ehMesa(x.movel) && x.item.cadeiras > 0);
    if (modelo) {
      colocar(modelo.item, modelo.movel, () => (faltam() > 0 ? Math.min(maximoDeCadeiras(modelo.item, modelo.movel), faltam()) : null));
    }
  }
  return juntar(itens, novos, evento);
}

function juntar(itens: Item[], novos: Item[], evento: Evento): Item[] {
  return novos.length === 0 ? itens : numerar(equilibrarLugares([...itens, ...novos], evento), evento);
}
