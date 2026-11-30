import { Mapa } from './caminhos.ts';
import { Cena, ehMesa, estaoEncostadas, faixaDaFila, lugaresDoItem, maximoDeCadeiras } from './cena.ts';
import { arranjoDoTipo, faltamDaEscolha, ladoDoArranjo, temLugar } from './escolha.ts';
import { distancia, formaRetangular, girar, limites, ocupacao, paredesDaSala, pontoNaParede, quantoSaiDaSala, type Forma } from './geometria.ts';
import type { AreaPlanejada, Espacamento, EstruturaPlanejada, Evento, Item, Movel, Plano, Ponto } from './tipos.ts';

/** Distância entre fileiras de cadeiras, de centro a centro. */
const ENTRE_FILEIRAS = 0.95;
/** Inclinação das mesas na espinha de peixe, em graus. */
const INCLINACAO = 15;
/** Espaço livre no meio do U. */
const MIOLO_DO_U = 1.5;
const MAX_ITENS = 2500;
/** Até esta nota, a arrumação da área original já está boa. */
const BAGUNCA_ACEITA = 2.5;

type Vaga = Pick<Item, 'x' | 'y' | 'rotacao' | 'lado'>;

/** Jeitos de passar o corredor entre as portas. */
const CORREDORES = [
  { naArea: 3, naBeirada: 1 }, // curto, desviando um pouco das áreas
  { naArea: 12, naBeirada: 1 }, // por fora das áreas, mesmo que fique mais longo
  { naArea: 3, naBeirada: 0.4 }, // acompanhando as paredes
];
type Corredor = (typeof CORREDORES)[number];

/** Metros a mais entre as mesas, do mais espaçoso pro mínimo. */
const FOLGAS: Record<Espacamento, number[]> = {
  compacto: [0],
  confortavel: [0.9, 0.6, 0.3, 0],
  amplo: [1.8, 1.4, 0.9, 0.6, 0.3, 0],
};

/**
 * Transforma as decisões do plano em móveis posicionados. Começa pelo layout
 * mais espaçoso e só aperta se não couber ou se ficar desorganizado. Em cada
 * espaçamento, testa alguns corredores entre as portas.
 */
export function montar(plano: Plano, evento: Evento, travados: Item[] = []): Item[] {
  const corredores = evento.portas.length > 1 ? CORREDORES : CORREDORES.slice(0, 1);
  const folgas = FOLGAS[evento.espacamento];
  const maxima = folgas[0]!;
  let melhor: { itens: Item[]; nota: number } | undefined;
  for (const folga of folgas) {
    for (const corredor of corredores) {
      const pronto = montarCom(corredor, folga, plano, evento, travados);
      // Mais espaço compensa um pouco de desordem, mas nunca a falta de móveis.
      const nota = pronto.nota - Math.min(maxima, espacoExtra(pronto.itens, evento) ?? folga) * 2;
      if (!melhor || nota < melhor.nota) melhor = { itens: pronto.itens, nota };
    }
    // Já está organizado e com todo o espaço que este modo procura.
    if (melhor && melhor.nota <= BAGUNCA_ACEITA - maxima * 2) break;
  }
  return melhor?.itens ?? [];
}

/** Quanto a menor passagem entre as mesas passa do mínimo. Sem mesas pra comparar, devolve null. */
function espacoExtra(itens: Item[], evento: Evento): number | null {
  const mesas = new Cena(evento, itens).colocados.filter((c) => temLugar(c.movel) && ehMesa(c.movel));
  let menor: number | null = null;
  for (let i = 0; i < mesas.length; i++) {
    for (let j = i + 1; j < mesas.length; j++) {
      const a = mesas[i]!;
      const b = mesas[j]!;
      if (estaoEncostadas(a, b)) continue;
      const passagem = distancia(a.ocupacao, b.ocupacao) - evento.regras.corredor;
      if (menor === null || passagem < menor) menor = passagem;
    }
  }
  return menor === null ? null : Math.max(0, menor);
}

function montarCom(
  corredor: Corredor,
  folga: number,
  plano: Plano,
  evento: Evento,
  travados: Item[],
): { itens: Item[]; nota: number } {
  const cena = new Cena(evento);
  cena.folga = folga;
  travados.forEach((i) => cena.colocar(i));
  const criar = criador(travados);

  const ordem = { parede: 0, ponto: 1, frente_do_foco: 2 };
  const estruturas = [...plano.estruturas].sort((a, b) => ordem[a.onde] - ordem[b.onde]);
  // O palco vai primeiro, porque a pista e as mesas dependem dele.
  estruturas.sort((a, b) => Number(cena.movel(b.movelId)?.papel === 'foco') - Number(cena.movel(a.movelId)?.papel === 'foco'));
  for (const e of estruturas) colocarEstrutura(e, cena, criar);
  const comArea = new Set(plano.areas.map((a) => a.movelId));
  colocarQueFaltam(cena, criar, comArea);

  const filas = cena.colocados.filter((c) => c.movel.papel === 'comida').map((c) => faixaDaFila(c, 1));
  const planejadas = seguirEscolha(juntarAreasPequenas(plano.areas), cena);
  cena.reservas = [...filas, ...reservarCorredores(cena, planejadas, corredor)];
  const areas = planejadas
    .map((area) => ({ area, movel: cena.movel(area.movelId) }))
    .filter((a): a is { area: AreaPlanejada; movel: Movel } => a.movel !== undefined);
  const prontas = areas.map(({ area, movel }) => ({ area, movel, itens: preencher(area, movel, area.lugares, cena, criar) }));

  // Se faltou lugar, primeiro conta com as cadeiras que ainda cabem nas mesas.
  // Se não bastar, ou se as mesas ficaram bagunçadas, testa áreas maiores.
  const faltam = () => evento.lugaresSentados - contarCapacidade(cena);
  for (const pronta of prontas) {
    if (!temLugar(pronta.movel)) continue;
    // No U e nas fileiras, a forma precisa sair completa, então cadeira a mais por mesa não conta.
    const separadas = ehSeparada(pronta.area);
    // Com quantidades escolhidas, o que vale é o número de móveis desta área.
    const unidades = evento.escolha ? unidadesDaArea(pronta.area, pronta.movel) : null;
    const faltando = (itens: Item[]) => {
      if (unidades !== null) return Math.max(0, unidades - itens.length);
      return Math.max(0, separadas ? faltam() : evento.lugaresSentados - contarLugares(cena));
    };
    const avaliar = (itens: Item[]) => faltando(itens) * 1000 + bagunca(pronta.area, itens, cena);
    let nota = avaliar(pronta.itens);
    if (nota <= BAGUNCA_ACEITA) continue;

    const meta = unidades !== null ? pronta.area.lugares : contarLugaresDe(pronta.itens, pronta.movel) + faltando(pronta.itens);
    for (const abertura of [0.5, 1, 2, 4, 100]) {
      pronta.itens.forEach((i) => cena.tirar(i));
      const maior = abrirArea(pronta.area, abertura, cena);
      // Só usa as laterais do palco se não couber de outro jeito.
      const recuar = abertura < 100;
      const novos = preencher(maior, pronta.movel, meta, cena, criar, recuar);
      // Quanto mais longe da ideia original, melhor o resultado precisa ser.
      const notaNova = avaliar(novos) + Math.min(abertura, 4) * 0.25 + (recuar ? 0 : 5);
      if (notaNova < nota) {
        nota = notaNova;
        pronta.itens = novos;
        if (!separadas && faltando(novos) === 0) break;
      } else {
        novos.forEach((i) => cena.tirar(i));
        pronta.itens.forEach((i) => cena.colocar(i));
      }
    }
  }
  colocarQueFaltam(cena, criar);

  const obrigatorios = evento.moveis.reduce((s, m) => s + Math.max(0, m.obrigatorio - cena.usados(m.id)), 0);
  const semLugar = evento.escolha
    ? faltamDaEscolha(evento, (id) => cena.usados(id)).reduce((s, e) => s + e.faltam, 0)
    : Math.max(0, faltam());
  const totalBaguncado = prontas.reduce((s, { area, itens }) => s + bagunca(area, itens, cena), 0);
  return {
    itens: numerar(equilibrarLugares(cena.colocados.map((c) => c.item), evento), evento),
    nota: (semLugar + obrigatorios) * 1000 + totalBaguncado,
  };
}

/** Coloca as estruturas obrigatórias que faltam, tentando uma parede por vez. */
function colocarQueFaltam(cena: Cena, criar: Criar, pular = new Set<string>()): void {
  for (const movel of cena.evento.moveis) {
    if (movel.categoria !== 'estrutura' || pular.has(movel.id)) continue;
    for (let falta = movel.obrigatorio - cena.usados(movel.id); falta > 0; falta--) {
      const paredes = cena.evento.sala.pontos.map((_, i) => i + 1);
      if (!paredes.some((parede) => colocarEstrutura({ movelId: movel.id, onde: 'parede', parede, posicao: 0.5 }, cena, criar))) break;
    }
  }
}

/** O mesmo, num layout que já existe, sem mexer no que está no lugar. */
export function completarEstruturas(evento: Evento, itens: Item[]): Item[] {
  const cena = new Cena(evento, itens);
  const antes = cena.colocados.length;
  colocarQueFaltam(cena, criador(itens));
  return numerar([...itens, ...cena.colocados.slice(antes).map((c) => c.item)], evento);
}

/** Uma mesa perdida num canto fica estranha. Os lugares dela vão pra maior área do mesmo tipo. */
function juntarAreasPequenas(areas: AreaPlanejada[]): AreaPlanejada[] {
  const total = areas.reduce((s, a) => s + a.lugares, 0);
  const pequena = (a: AreaPlanejada) => a.lugares > 0 && a.lugares < total * 0.2;
  const novas = areas.filter((a) => !pequena(a)).map((a) => ({ ...a }));
  for (const area of areas.filter(pequena)) {
    const iguais = novas.filter((n) => n.movelId === area.movelId && n.arranjo === area.arranjo);
    const maior = iguais.sort((a, b) => b.lugares - a.lugares)[0];
    if (maior) maior.lugares += area.lugares;
    else novas.push(area);
  }
  return novas;
}

/** Quantos móveis esta área precisa ter. */
function unidadesDaArea(area: AreaPlanejada, movel: Movel): number {
  if (movel.categoria === 'cadeira') return area.lugares;
  return area.cadeiras ? Math.round(area.lugares / area.cadeiras) : (area.quantidade ?? 0);
}

/**
 * Quando a pessoa escolhe as quantidades, o plano só decide onde elas ficam.
 * Cada móvel escolhido é dividido entre as áreas dele, na mesma proporção do plano.
 */
function seguirEscolha(areas: AreaPlanejada[], cena: Cena): AreaPlanejada[] {
  const { escolha, tipo } = cena.evento;
  if (!escolha) return areas;
  const semLugares = areas.filter((a) => {
    const movel = cena.movel(a.movelId);
    return movel && !temLugar(movel);
  });
  const doPublico = faltamDaEscolha(cena.evento, (id) => cena.usados(id)).flatMap(({ movelId, faltam, cadeiras }) => {
    const movel = cena.movel(movelId);
    if (!movel || !temLugar(movel)) return [];
    const salaToda = { nome: movel.nome, arranjo: arranjoDoTipo(tipo, movel), movelId, lugares: 1, ...limites(cena.sala) };
    const doPlano = areas.filter((a) => a.movelId === movelId);
    const base: AreaPlanejada[] = doPlano.length > 0 ? doPlano : [salaToda];
    const peso = (a: AreaPlanejada) => Math.max(1, a.lugares);
    const pesoTotal = base.reduce((s, a) => s + peso(a), 0);

    let pesoUsado = 0;
    let jaForam = 0;
    return base.map((area) => {
      // Arredonda pelo acumulado, pra soma das áreas dar exatamente o total.
      pesoUsado += peso(area);
      const ateAqui = Math.round((faltam * pesoUsado) / pesoTotal);
      const unidades = ateAqui - jaForam;
      jaForam = ateAqui;
      if (movel.categoria === 'cadeira') return { ...area, arranjo: 'fileiras' as const, lugares: unidades, cadeiras: undefined };
      const cabem = maximoDeCadeiras({ lado: ladoDoArranjo(area.arranjo, movel) }, movel);
      const arranjo = cadeiras > cabem ? arranjoDoTipo(tipo, movel) : area.arranjo;
      return { ...area, arranjo, lugares: unidades * cadeiras, cadeiras, quantidade: unidades };
    });
  });
  return [...semLugares, ...doPublico];
}

function criador(travados: Item[]) {
  const usados = new Set(travados.map((i) => i.id));
  let n = 0;
  return (movel: Movel, vaga: Vaga, grupo: string, cadeiras = 0): Item => {
    let id: string;
    do id = `item-${++n}`;
    while (usados.has(id));
    return { id, rotulo: '', grupo, movelId: movel.id, ...vaga, cadeiras, travado: false };
  };
}
type Criar = ReturnType<typeof criador>;

const contarLugaresDe = (itens: Item[], movel: Movel) => itens.reduce((s, i) => s + lugaresDoItem(i, movel).length, 0);
const contarLugares = (cena: Cena) => cena.colocados.reduce((s, c) => s + lugaresDoItem(c.item, c.movel).length, 0);

/** Os lugares que dá pra ter sem colocar mais nenhum móvel. */
function contarCapacidade(cena: Cena): number {
  return cena.colocados.reduce((s, { item, movel }) => {
    const ajustavel = ehMesa(movel) && !item.travado && item.cadeiras > 0 && item.lado !== 'nenhum';
    return s + (ajustavel ? maximoDeCadeiras(item, movel) : lugaresDoItem(item, movel).length);
  }, 0);
}

function colocarEstrutura(e: EstruturaPlanejada, cena: Cena, criar: Criar): boolean {
  const movel = cena.movel(e.movelId);
  if (!movel || movel.categoria !== 'estrutura' || cena.usados(movel.id) >= movel.estoque) return false;
  const vaga = vagaDaEstrutura(e, movel, cena);
  const item = criar(movel, { ...vaga, lado: 'nenhum' }, '');
  const achado = cena.acharPerto(item, 4, 0.2);
  if (achado) cena.colocar(achado);
  return achado !== null;
}

function vagaDaEstrutura(e: EstruturaPlanejada, movel: Movel, cena: Cena): Omit<Vaga, 'lado'> {
  const foco = cena.foco();
  if (e.onde === 'frente_do_foco' && foco && foco.movel.id !== movel.id) {
    const avanco = girar({ x: 0, y: (foco.movel.profundidade + movel.profundidade) / 2 }, foco.item.rotacao);
    return { x: foco.item.x + avanco.x, y: foco.item.y + avanco.y, rotacao: foco.item.rotacao };
  }
  if (e.onde === 'ponto' && e.x !== undefined && e.y !== undefined) return { x: e.x, y: e.y, rotacao: 0 };

  const paredes = paredesDaSala(cena.evento.sala.pontos);
  const parede = paredes[Math.max(0, Math.min(paredes.length - 1, (e.parede ?? 1) - 1))]!;
  const meia = Math.min(movel.largura / 2, parede.comprimento / 2);
  const desejada = Math.max(0, Math.min(1, e.posicao ?? 0.5)) * parede.comprimento;
  const posicao = Math.max(meia, Math.min(parede.comprimento - meia, desejada));
  const a = pontoNaParede(parede, posicao - 0.05);
  const b = pontoNaParede(parede, posicao + 0.05);
  const centro = pontoNaParede(parede, posicao);
  const tamanho = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let dentro = { x: -(b.y - a.y) / tamanho, y: (b.x - a.x) / tamanho };
  const teste = formaRetangular(centro.x + dentro.x * 0.1, centro.y + dentro.y * 0.1, 0.01, 0.01);
  if (quantoSaiDaSala(teste, cena.sala) > 0.05) dentro = { x: -dentro.x, y: -dentro.y };
  const rotacao = arredondar((Math.atan2(-dentro.x, dentro.y) * 180) / Math.PI);

  // Em parede curva, avança até os cantos do móvel caberem.
  let recuo = movel.profundidade / 2;
  for (let k = 0; k < 20; k++) {
    const x = centro.x + dentro.x * recuo;
    const y = centro.y + dentro.y * recuo;
    const fora = quantoSaiDaSala(formaRetangular(x, y, movel.largura, movel.profundidade, rotacao), cena.sala);
    if (fora <= 0.005) break;
    recuo += fora + 0.005;
  }
  return { x: arredondar(centro.x + dentro.x * recuo), y: arredondar(centro.y + dentro.y * recuo), rotacao };
}

const arredondar = (v: number) => Math.round(v * 100) / 100;

/** Separa um corredor entre as portas, de preferência por fora das áreas. */
function reservarCorredores(cena: Cena, areas: AreaPlanejada[], corredor: Corredor): Forma[] {
  const primeira = cena.portas[0];
  if (!primeira || cena.portas.length < 2) return [];
  const largura = cena.evento.regras.corredorPrincipal;
  const mapa = new Mapa(cena.sala, 0.25);
  const livre = mapa.livres(
    [...cena.fixos.map((f) => f.forma), ...cena.colocados.filter((c) => !c.movel.circulavel).map((c) => c.ocupacao)],
    largura,
    false,
  );
  const naArea = (p: Ponto) => areas.some((a) => p.x > a.x0 && p.x < a.x1 && p.y > a.y0 && p.y < a.y1);
  const beirada = largura / 2 + 1;
  const custo = (p: Ponto) =>
    (naArea(p) ? corredor.naArea : 1) *
    (corredor.naBeirada < 1 && quantoSaiDaSala({ pontos: [p], raio: beirada }, cena.sala) > 0 ? corredor.naBeirada : 1);
  const naFrente = (p: (typeof cena.portas)[number]): Ponto => {
    const d = Math.max(p.porta.livre / 2, largura / 2 + 0.1);
    return { x: p.centro.x + p.paraDentro.x * d, y: p.centro.y + p.paraDentro.y * d };
  };
  return cena.portas.slice(1).flatMap((porta) => {
    const rota = mapa.rota(livre, naFrente(primeira), naFrente(porta), custo);
    return rota ? trechosRetos(rota, largura + 0.1) : [];
  });
}

/** Junta os passos da rota em retângulos compridos. */
function trechosRetos(rota: Ponto[], largura: number): Forma[] {
  const formas: Forma[] = [];
  let inicio = rota[0]!;
  for (let k = 1; k < rota.length; k++) {
    const atual = rota[k]!;
    const proximo = rota[k + 1];
    const seguiuReto =
      proximo && Math.abs((atual.x - inicio.x) * (proximo.y - atual.y) - (atual.y - inicio.y) * (proximo.x - atual.x)) < 1e-6;
    if (seguiuReto) continue;
    const b = limites([inicio, atual]);
    formas.push(formaRetangular((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.x1 - b.x0 + largura, b.y1 - b.y0 + largura));
    inicio = atual;
  }
  return formas;
}

function abrirArea(area: AreaPlanejada, quanto: number, cena: Cena): AreaPlanejada {
  const b = limites(cena.sala);
  return {
    ...area,
    x0: Math.max(b.x0, Math.min(area.x0, area.x1) - quanto),
    y0: Math.max(b.y0, Math.min(area.y0, area.y1) - quanto),
    x1: Math.min(b.x1, Math.max(area.x0, area.x1) + quanto),
    y1: Math.min(b.y1, Math.max(area.y0, area.y1) + quanto),
  };
}

/** Tira da área a faixa ao lado do palco, pra ninguém ficar sem ver. */
function recuarDoFoco(area: AreaPlanejada, cena: Cena): AreaPlanejada {
  const foco = cena.foco();
  if (!foco || area.arranjo === 'circulo' || area.lugares === 0) return area;
  const angulo = ((enquadrar(area, cena).angulo % 360) + 360) % 360;
  const b = limites(foco.corpo.pontos);
  const d = cena.evento.regras.distanciaFoco;
  const nova = {
    ...area,
    x0: Math.min(area.x0, area.x1),
    x1: Math.max(area.x0, area.x1),
    y0: Math.min(area.y0, area.y1),
    y1: Math.max(area.y0, area.y1),
  };
  if (angulo === 0) nova.y0 = Math.max(nova.y0, b.y1 + d);
  else if (angulo === 90) nova.x1 = Math.min(nova.x1, b.x0 - d);
  else if (angulo === 180) nova.y1 = Math.min(nova.y1, b.y0 - d);
  else if (angulo === 270) nova.x0 = Math.max(nova.x0, b.x1 + d);
  // Se sobrar muito pouco, é porque a área era mesmo do lado do palco.
  return nova.x1 - nova.x0 >= 3 && nova.y1 - nova.y0 >= 3 ? nova : area;
}

/** A área vista por quem está sentado: u é pro lado, v é pra trás. */
interface Quadro {
  angulo: number;
  meiaLargura: number;
  meiaProfundidade: number;
  ponto(u: number, v: number): Ponto;
  /** O contrário de ponto(): x é u, e y é v. */
  local(p: Ponto): Ponto;
}

function enquadrar(area: AreaPlanejada, cena: Cena): Quadro {
  const centro = { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2 };
  const w = Math.abs(area.x1 - area.x0) / 2;
  const h = Math.abs(area.y1 - area.y0) / 2;
  const foco = cena.foco()?.item;
  const ateFoco = foco ? (Math.atan2(foco.x - centro.x, -(foco.y - centro.y)) * 180) / Math.PI : 0;
  const angulo = area.olhar ?? Math.round(ateFoco / 90) * 90;
  const eixo = girar({ x: 1, y: 0 }, angulo);
  const [cos, sen] = [Math.abs(eixo.x), Math.abs(eixo.y)];
  return {
    angulo,
    meiaLargura: w * cos + h * sen,
    meiaProfundidade: w * sen + h * cos,
    ponto(u, v) {
      const p = girar({ x: u, y: v }, angulo);
      return { x: centro.x + p.x, y: centro.y + p.y };
    },
    local: (p) => girar({ x: p.x - centro.x, y: p.y - centro.y }, -angulo),
  };
}

/** Testa as arrumações possíveis e fica com a primeira completa, ou com a que coube mais. */
function preencher(original: AreaPlanejada, movel: Movel, lugares: number, cena: Cena, criar: Criar, recuar = true): Item[] {
  const area = recuar ? recuarDoFoco(original, cena) : original;
  const quadro = enquadrar(area, cena);
  const lado = ladoDoArranjo(area.arranjo, movel);
  const maximo = maximoDeCadeiras({ lado }, movel);
  const cadeiras = ehMesa(movel) ? Math.max(0, Math.min(maximo, area.cadeiras ?? maximo)) : 0;
  const porItem = movel.categoria === 'cadeira' ? 1 : cadeiras;
  const pedidos = porItem > 0 ? Math.ceil(lugares / porItem) : (area.quantidade ?? 0);
  const alvo = Math.min(pedidos, movel.estoque - cena.usados(movel.id), MAX_ITENS - cena.colocados.length);
  if (alvo <= 0) return [];

  // No U, na mesa única e nas fileiras de mesas, uma mesa a mais deixa os dois lados iguais.
  // Com quantidades escolhidas, não: vale o número exato.
  const simetrico = !cena.evento.escolha && ['u', 'mesa_unica', 'escolar', 'espinha'].includes(area.arranjo) && ehMesa(movel);
  const disponiveis = movel.estoque - cena.usados(movel.id);
  const organizar = ehSeparada(area);

  let melhor: Item[] = [];
  let menorNota = Infinity;
  for (const vagas of opcoes(area, movel, lado, cadeiras, alvo, quadro, cena)) {
    const limite = simetrico ? Math.min(disponiveis, completarPar(area, vagas.length, alvo)) : alvo;
    const itens: Item[] = [];
    for (const vaga of vagas) {
      if (itens.length >= limite) break;
      const item = criar(movel, { ...vaga, x: arredondar(vaga.x), y: arredondar(vaga.y) }, area.nome, cadeiras);
      if (cena.cabe(item)) {
        cena.colocar(item);
        itens.push(item);
      }
    }
    itens.forEach((i) => cena.tirar(i));
    const faltaram = Math.max(0, alvo - itens.length);
    const nota = faltaram * 1000 + bagunca(area, itens, cena);
    if (nota < menorNota) {
      menorNota = nota;
      melhor = itens;
    }
    // Nos outros arranjos, as opções já vêm da melhor pra pior.
    if (faltaram === 0 && !organizar) break;
  }
  melhor.forEach((i) => cena.colocar(i));
  return melhor;
}

/** Quantas mesas usar pra fechar a forma: o U inteiro, ou a última fileira com os blocos iguais. */
function completarPar(area: AreaPlanejada, vagas: number, alvo: number): number {
  if (area.arranjo === 'u' || area.arranjo === 'mesa_unica') return vagas;
  const blocos = area.arranjo === 'espinha' ? 2 : Math.max(1, Math.min(4, area.blocos ?? 2));
  return blocos === 2 ? Math.ceil(alvo / 2) * 2 : alvo;
}

/** Nota dos anéis: mesas sem par do outro lado do eixo do foco e mesas no miolo pesam mais. */
function desvio(itens: Item[], quadro: Quadro, cena: Cena): number {
  const foco = cena.foco()?.item;
  const doFoco = foco ? quadro.local(foco) : { x: 0, y: -1 };
  const eixo = (Math.atan2(doFoco.x, -doFoco.y) * 180) / Math.PI;
  const locais = itens.map((i) => girar(quadro.local(i), -eixo));
  const semPar = locais.filter((p) => !locais.some((q) => Math.hypot(q.x + p.x, q.y - p.y) < 0.4)).length;
  const raio = Math.min(quadro.meiaLargura, quadro.meiaProfundidade);
  const noMiolo = locais.filter((p) => Math.hypot(p.x, p.y) < raio * 0.45).length;
  return semPar + noMiolo * 0.6;
}

const ehSeparada = (area: AreaPlanejada) => area.arranjo === 'mesas' || area.arranjo === 'circulo';

/** 0 = perfeito. Só vale pra mesas separadas, porque os outros arranjos já saem em forma. */
function bagunca(area: AreaPlanejada, itens: Item[], cena: Cena): number {
  if (!ehSeparada(area) || itens.length === 0) return 0;
  const quadro = enquadrar(area, cena);
  return area.arranjo === 'circulo' ? desvio(itens, quadro, cena) : desordem(itens, quadro);
}

/**
 * Conta os espaços vazios de uma grade de mesas. Uma grade completa tem 0, e a
 * última fileira incompleta tem poucos. Mesas em "escadinha" deixam muitos.
 */
function desordem(itens: Item[], quadro: Quadro): number {
  const locais = itens.map((i) => quadro.local(i));
  const juntar = (valores: number[]) => {
    const linhas: number[] = [];
    for (const v of valores.sort((a, b) => a - b)) if (linhas.length === 0 || v - linhas.at(-1)! > 0.4) linhas.push(v);
    return linhas;
  };
  const colunas = juntar(locais.map((p) => p.x));
  const fileiras = juntar(locais.map((p) => p.y));
  const vazios = colunas.length * fileiras.length - itens.length;

  // Compara cada mesa com a do outro lado do meio do grupo.
  const meio = (colunas[0]! + colunas.at(-1)!) / 2;
  const semPar = locais.filter((p) => !locais.some((q) => Math.abs(q.y - p.y) < 0.4 && Math.abs(q.x + p.x - 2 * meio) < 0.4)).length;
  // Uma fila única e comprida também não fica boa.
  const comprida = itens.length > 5 && Math.min(colunas.length, fileiras.length) === 1 ? 3 : 0;
  return vazios + semPar * 0.5 + comprida;
}

function opcoes(
  area: AreaPlanejada,
  movel: Movel,
  lado: Item['lado'],
  cadeiras: number,
  alvo: number,
  quadro: Quadro,
  cena: Cena,
): Vaga[][] {
  // As arrumações em fileira e em U só fazem sentido com mesa retangular ou cadeira.
  const retangular = movel.categoria === 'mesa_retangular';
  switch (area.arranjo) {
    case 'fileiras':
      if (movel.categoria === 'cadeira') return fileiras(area, movel, lado, 1, alvo, quadro, cena);
      break;
    case 'escolar':
    case 'espinha':
      if (retangular) return fileiras(area, movel, lado, Math.max(1, cadeiras), alvo, quadro, cena);
      break;
    case 'u':
      if (retangular) return formatoU(movel, alvo, quadro, cena);
      break;
    case 'mesa_unica':
      if (retangular) return mesaUnica(movel, lado, alvo, quadro);
      break;
    case 'circulo':
      return circulos(movel, lado, cadeiras, alvo, quadro, cena);
    case 'mesas':
  }
  return grades(area, movel, lado, cadeiras, alvo, quadro, cena);
}

/** Quanto espaço um item ocupa, sem girar. */
function caixa(movel: Movel, lado: Item['lado'], cadeiras: number, cena: Cena) {
  const item = { id: '', rotulo: '', grupo: '', movelId: movel.id, x: 0, y: 0, rotacao: 0, cadeiras, lado, travado: false };
  const forma = ocupacao(item, movel, cena.evento.regras.espacoCadeira);
  const b = limites(forma.pontos);
  return { x0: b.x0 - forma.raio, y0: b.y0 - forma.raio, x1: b.x1 + forma.raio, y1: b.y1 + forma.raio };
}

const doCentro = (n: number) => Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2));

/** Grade de mesas ou estandes. Primeiro tenta arrumações folgadas; depois, as apertadas. */
function grades(
  area: AreaPlanejada,
  movel: Movel,
  lado: Item['lado'],
  cadeiras: number,
  alvo: number,
  quadro: Quadro,
  cena: Cena,
): Vaga[][] {
  const { corredor } = cena;
  const { corredorPrincipal } = cena.evento.regras;
  const meiaLua = cena.evento.tipo === 'meia_lua' && movel.categoria === 'mesa_redonda' && area.arranjo === 'mesas' && cadeiras > 0;
  const b = caixa(movel, lado, cadeiras, cena);
  const largura = b.x1 - b.x0;
  const profundidade = b.y1 - b.y0;
  const passagem = movel.categoria === 'estrutura' ? corredorPrincipal : corredor;
  const passoX = largura + passagem;
  const passoY = profundidade + passagem;
  const sobraX = 2 * quadro.meiaLargura - largura;
  const sobraY = 2 * quadro.meiaProfundidade - profundidade;
  const maxColunas = Math.max(1, Math.floor(sobraX / passoX + 1e-6) + 1);
  const maxLinhas = Math.max(1, Math.floor(sobraY / passoY + 1e-6) + 1);
  const foco = cena.foco()?.item;
  // O espaçamento já foi definido antes. Aqui, só um pequeno ajuste pra preencher melhor a área.
  const folga = (passo: number) => (cadeiras > 0 ? passo * 1.15 : Math.max(passo * 1.35, 3.2));

  const grade = (colunas: number, linhas: number, eX: number, eY: number, du = 0, dv = 0): Vaga[] => {
    const vagas: Vaga[] = [];
    for (let l = 0; l < linhas; l++) {
      for (const c of doCentro(colunas)) {
        const p = quadro.ponto(
          (c - (colunas - 1) / 2) * eX - (b.x0 + b.x1) / 2 + du,
          (l - (linhas - 1) / 2) * eY - (b.y0 + b.y1) / 2 + dv,
        );
        const praFoco = foco ? (Math.atan2(foco.x - p.x, -(foco.y - p.y)) * 180) / Math.PI : quadro.angulo;
        vagas.push(
          meiaLua
            ? { ...p, rotacao: Math.round(praFoco), lado: 'meia_lua' }
            : { ...p, rotacao: movel.categoria === 'mesa_redonda' ? 0 : quadro.angulo, lado },
        );
      }
    }
    return vagas;
  };

  const folgadas: { nota: number; vagas: Vaga[] }[] = [];
  for (let colunas = 1; colunas <= maxColunas; colunas++) {
    const linhas = Math.ceil(alvo / colunas);
    if (linhas > maxLinhas) continue;
    const eX = colunas > 1 ? Math.min(sobraX / (colunas - 1), folga(passoX)) : passoX;
    const eY = linhas > 1 ? Math.min(sobraY / (linhas - 1), folga(passoY)) : passoY;
    const nota = (colunas * linhas - alvo) + Math.abs(Math.log(eX / eY)) * 3 + Math.abs(Math.log((colunas * eX) / (linhas * eY)));
    folgadas.push({ nota, vagas: grade(colunas, linhas, eX, eY) });
  }
  folgadas.sort((x, y) => x.nota - y.nota);

  // Sobra espaço pra andar com a grade: em sala irregular, um empurrão pode abrir mais vagas.
  const apertadas: Vaga[][] = [];
  for (const fu of [0, 0.25, -0.25, 0.5]) {
    for (const fv of [0, 0.25, -0.25, 0.5]) {
      apertadas.push(grade(maxColunas + (fu ? 1 : 0), maxLinhas + (fv ? 1 : 0), passoX, passoY, fu * passoX, fv * passoY));
    }
  }
  return [...folgadas.slice(0, 8).map((f) => f.vagas), ...apertadas];
}

/** Fileiras de cadeiras ou de mesas, em blocos com corredor no meio. */
function fileiras(
  area: AreaPlanejada,
  movel: Movel,
  lado: Item['lado'],
  lugaresPorItem: number,
  alvo: number,
  quadro: Quadro,
  cena: Cena,
): Vaga[][] {
  const { corredor, folga } = cena;
  const { corredorPrincipal, cadeirasSeguidas, espacoCadeira } = cena.evento.regras;
  const espinha = area.arranjo === 'espinha';
  const mesa = ehMesa(movel);
  const passo = mesa ? movel.largura : movel.largura + 0.04 + Math.min(0.08, folga * 0.1);
  const atras = mesa ? espacoCadeira : 0;
  const inclinacao = espinha ? INCLINACAO : 0;
  const rad = (inclinacao * Math.PI) / 180;
  const entre = (mesa ? movel.profundidade + atras + corredor : Math.max(ENTRE_FILEIRAS, movel.profundidade + 0.45) + Math.min(0.35, folga * 0.4)) / Math.cos(rad);
  const maxPorBloco = Math.max(1, Math.floor(cadeirasSeguidas / lugaresPorItem));
  const blocosPedidos = espinha ? 2 : Math.max(1, Math.min(4, area.blocos ?? 2));

  const medidas = (porFileira: number) => {
    const blocos = espinha ? 2 : Math.max(Math.min(blocosPedidos, porFileira), Math.ceil(porFileira / maxPorBloco));
    const porBloco = porFileira / blocos;
    return { blocos, porBloco, largura: porFileira * passo * Math.cos(rad) + (blocos - 1) * corredorPrincipal };
  };
  const possiveis: number[] = [];
  for (let k = 1; k <= 120; k++) {
    const { porBloco, largura } = medidas(k);
    if (Number.isInteger(porBloco) && porBloco <= maxPorBloco && largura <= 2 * quadro.meiaLargura + 1e-6) possiveis.push(k);
  }
  if (possiveis.length === 0) possiveis.push(espinha ? 2 : 1);

  // Um pouco mais largo do que fundo costuma dar a melhor visão.
  const ideal = Math.sqrt((alvo * entre * 1.3) / passo);
  possiveis.sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || b - a);

  return possiveis.map((porFileira) => {
    const { blocos, porBloco, largura } = medidas(porFileira);
    const avanco = porBloco * passo * Math.sin(rad);
    const inicio = -quadro.meiaProfundidade + movel.profundidade / 2 + avanco;
    const linhas = Math.max(1, Math.floor((2 * quadro.meiaProfundidade - movel.profundidade - atras - avanco) / entre + 1e-6) + 1);
    const larguraBloco = porBloco * passo * Math.cos(rad);
    const vagas: Vaga[] = [];
    for (let l = 0; l < linhas; l++) {
      const v = inicio + l * entre;
      const daFileira: (Vaga & { u: number })[] = [];
      for (let bloco = 0; bloco < blocos; bloco++) {
        const esquerda = -largura / 2 + bloco * (larguraBloco + corredorPrincipal);
        for (let i = 0; i < porBloco; i++) {
          if (espinha) {
            const sentido = bloco === 0 ? -1 : 1;
            const local = girar({ x: sentido * (i + 0.5) * passo, y: 0 }, -sentido * inclinacao);
            const u = (sentido * corredorPrincipal) / 2 + local.x;
            daFileira.push({ ...quadro.ponto(u, v + local.y), rotacao: quadro.angulo - sentido * inclinacao, lado, u });
          } else {
            const u = esquerda + (i + 0.5) * passo;
            daFileira.push({ ...quadro.ponto(u, v), rotacao: quadro.angulo, lado, u });
          }
        }
      }
      // Do meio pras pontas: se a última fileira ficar incompleta, ela sai centralizada.
      daFileira.sort((a, b) => Math.abs(a.u) - Math.abs(b.u));
      vagas.push(...daFileira.map(({ u: _, ...vaga }) => vaga));
    }
    return vagas;
  });
}

/** U com a abertura virada pro foco. As cadeiras ficam do lado de fora. */
function formatoU(movel: Movel, alvo: number, quadro: Quadro, cena: Cena): Vaga[][] {
  const { espacoCadeira } = cena.evento.regras;
  const w = movel.largura;
  const d = movel.profundidade;
  const achadas: { nota: number; vagas: Vaga[] }[] = [];
  for (let base = 1; base <= 10; base++) {
    if (base * w - 2 * d < MIOLO_DO_U - 1e-6) continue;
    const braco = Math.max(1, Math.ceil((alvo - base) / 2));
    const largura = base * w + 2 * espacoCadeira;
    const profundidade = braco * w + d + espacoCadeira;
    const passou = Math.max(0, largura - 2 * quadro.meiaLargura) + Math.max(0, profundidade - 2 * quadro.meiaProfundidade);
    const topo = -profundidade / 2;
    const vagas: Vaga[] = [];
    for (const c of doCentro(base)) {
      vagas.push({ ...quadro.ponto((c - (base - 1) / 2) * w, topo + braco * w + d / 2), rotacao: quadro.angulo, lado: 'baixo' });
    }
    // Os braços crescem a partir da base. Se sobrar mesa, a abertura continua igual dos dois lados.
    for (let i = braco - 1; i >= 0; i--) {
      const v = topo + (i + 0.5) * w;
      vagas.push({ ...quadro.ponto(-(base * w - d) / 2, v), rotacao: quadro.angulo + 90, lado: 'baixo' });
      vagas.push({ ...quadro.ponto((base * w - d) / 2, v), rotacao: quadro.angulo + 90, lado: 'cima' });
    }
    const sobra = base + 2 * braco - alvo;
    if (sobra > 1) continue;
    achadas.push({ nota: passou * 100 + sobra * 3 + Math.abs(Math.log(profundidade / largura / 1.1)) * 4, vagas });
  }
  return achadas.sort((a, b) => a.nota - b.nota).map((a) => a.vagas);
}

/** Mesas encostadas formando uma mesa grande, no sentido mais comprido da área. */
function mesaUnica(movel: Movel, lado: Item['lado'], alvo: number, quadro: Quadro): Vaga[][] {
  const dupla = lado === 'baixo';
  const colunas = Math.ceil(alvo / (dupla ? 2 : 1));
  const montarNoSentido = (emPe: boolean): Vaga[] =>
    doCentro(colunas).flatMap((c): Vaga[] => {
      const u = (c - (colunas - 1) / 2) * movel.largura;
      const por = (v: number, l: Item['lado']): Vaga => {
        const p = emPe ? girar({ x: u, y: v }, 90) : { x: u, y: v };
        return { ...quadro.ponto(p.x, p.y), rotacao: quadro.angulo + (emPe ? 90 : 0), lado: l };
      };
      if (!dupla) return [por(0, lado)];
      return [por(-movel.profundidade / 2, 'cima'), por(movel.profundidade / 2, 'baixo')];
    });
  const emPe = quadro.meiaProfundidade > quadro.meiaLargura;
  return [montarNoSentido(emPe), montarNoSentido(!emPe)];
}

/**
 * Anéis de mesas, de fora pra dentro, com o meio livre. As vagas saem em pares,
 * uma de cada lado do eixo do foco, pra ficar simétrico.
 */
function circulos(movel: Movel, lado: Item['lado'], cadeiras: number, alvo: number, quadro: Quadro, cena: Cena): Vaga[][] {
  const b = caixa(movel, lado, cadeiras, cena);
  const diametro = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const passo = diametro + cena.corredor + 0.02;
  // Um pouco menor que a área, pra caber a passagem entre as cadeiras e a parede.
  const raioMaximo = Math.min(quadro.meiaLargura, quadro.meiaProfundidade) - diametro / 2 - 0.45 - cena.folga * 0.3;
  const foco = cena.foco()?.item;
  const doFoco = foco ? quadro.local(foco) : { x: 0, y: -1 };
  const eixo = (Math.atan2(doFoco.x, -doFoco.y) * 180) / Math.PI;

  const anel = (raio: number, quantas: number, comeco: number): Vaga[] =>
    Array.from({ length: quantas }, (_, k) => {
      const afastamento = (360 / quantas) * (k + comeco) - 180;
      return { afastamento, graus: eixo + 180 + afastamento };
    })
      // Começa do lado oposto ao foco, que é de onde se vê melhor.
      .sort((p, q) => Math.abs(p.afastamento) - Math.abs(q.afastamento))
      .map(({ graus }) => {
        const p = girar({ x: 0, y: -raio }, graus);
        return { ...quadro.ponto(p.x, p.y), rotacao: movel.categoria === 'mesa_redonda' ? 0 : quadro.angulo + graus, lado };
      });
  const cabem = (raio: number) => Math.max(1, Math.floor(Math.PI / Math.asin(Math.min(1, passo / (2 * raio))) + 1e-6));

  const opcoes: Vaga[][] = [];
  for (let raio = raioMaximo; raio > Math.max(passo / 2, raioMaximo - 1.2); raio -= 0.2) {
    for (let quantas = cabem(raio); quantas >= Math.min(alvo, cabem(raio)); quantas--) {
      for (const comeco of [0, 0.5]) {
        const vagas = anel(raio, quantas, comeco);
        for (let dentro = raio - passo; dentro >= passo / 2; dentro -= passo) vagas.push(...anel(dentro, cabem(dentro), comeco));
        opcoes.push(vagas);
      }
    }
  }
  return opcoes;
}

/** Acerta as cadeiras pra chegar no número pedido, com as mesas parecidas entre si. */
export function equilibrarLugares(itens: Item[], evento: Evento): Item[] {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const novos = itens.map((i) => ({ ...i }));
  if (evento.escolha) {
    // As cadeiras por mesa também foram escolhidas, então não redistribui.
    for (const item of novos) {
      const movel = moveis.get(item.movelId);
      const escolhida = evento.escolha.find((e) => e.movelId === item.movelId && e.quantidade > 0);
      if (!movel || !escolhida || item.travado || !ehMesa(movel) || item.lado === 'nenhum') continue;
      item.cadeiras = Math.min(escolhida.cadeiras, maximoDeCadeiras(item, movel));
    }
    return novos;
  }
  const estoque = evento.moveis.filter((m) => m.categoria === 'cadeira').reduce((s, m) => s + m.estoque, 0);
  const meta = Math.min(evento.lugaresSentados, estoque);
  const lugares = () =>
    novos.reduce((s, i) => {
      const movel = moveis.get(i.movelId);
      return s + (movel ? lugaresDoItem(i, movel).length : 0);
    }, 0);
  const ajustaveis = novos.flatMap((item) => {
    const movel = moveis.get(item.movelId);
    if (!movel || item.travado || !ehMesa(movel) || item.lado === 'nenhum' || item.cadeiras === 0) return [];
    return [{ item, maximo: maximoDeCadeiras(item, movel) }];
  });
  for (const { item, maximo } of ajustaveis) item.cadeiras = Math.min(item.cadeiras, maximo);

  for (let diferenca = meta - lugares(); diferenca !== 0; ) {
    const sinal = Math.sign(diferenca);
    const candidatos = ajustaveis
      .filter(({ item, maximo }) => (sinal > 0 ? item.cadeiras < maximo : item.cadeiras > 1))
      // Enche primeiro a mesa mais vazia, ou tira da mais cheia. Empate: a última da lista.
      .sort((a, b) => sinal * (a.item.cadeiras - b.item.cadeiras));
    const escolhido = candidatos.filter((c) => c.item.cadeiras === candidatos[0]!.item.cadeiras).at(-1);
    if (!escolhido) break;
    escolhido.item.cadeiras += sinal;
    diferenca -= sinal;
  }
  return novos;
}

/** Numera as mesas na ordem de leitura. Assim, a equipe acha cada uma mais rápido. */
export function numerar(itens: Item[], evento: Evento): Item[] {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const usados = new Set(itens.filter((i) => i.travado || i.rotulo).map((i) => i.rotulo));
  const rotulos = new Map<string, string>();
  const semNome = itens
    .filter((i) => !i.rotulo)
    .sort((a, b) => Math.round(a.y * 2) - Math.round(b.y * 2) || a.x - b.x);
  for (const item of semNome) {
    const movel = moveis.get(item.movelId);
    const numerado = !movel || movel.categoria !== 'estrutura';
    const prefixo = !movel || ehMesa(movel) ? 'M' : movel.categoria === 'cadeira' ? 'C' : movel.nome;
    let n = 1;
    const nome = () => (numerado ? `${prefixo}${n}` : n === 1 ? prefixo : `${prefixo} ${n}`);
    while (usados.has(nome())) n++;
    usados.add(nome());
    rotulos.set(item.id, nome());
  }
  return itens.map((i) => ({ ...i, rotulo: rotulos.get(i.id) ?? i.rotulo }));
}
