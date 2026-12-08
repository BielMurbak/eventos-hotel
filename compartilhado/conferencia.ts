import { Mapa } from './caminhos.ts';
import {
  cadeirasSeBatem,
  Cena,
  ehMesa,
  ESPACO_DA_FILA,
  estaoEncostadas,
  faixaDaFila,
  lugaresDoItem,
  maximoDeCadeiras,
  PASSAGEM_ACESSIVEL,
  PASSAGEM_ATE_LUGAR,
  TOLERANCIA,
  vaiEmCima,
} from './cena.ts';
import { area, distancia, girar, quantoSaiDaSala, type Forma } from './geometria.ts';
import { mesasEscolhidas } from './mesas.ts';
import { ESPACO_POR_PESSOA } from './padroes.ts';
import type { Conferencia, Evento, Item, Problema, TipoEvento } from './tipos.ts';

/** Formatos em que todo mundo precisa olhar pra frente. */
const VIRADOS_PRO_FOCO: TipoEvento[] = ['auditorio', 'meia_lua', 'escolar', 'espinha_de_peixe'];

const m = (valor: number) => `${valor.toFixed(2).replace('.', ',')} m`;

/** Confere medidas, estoque, lugares, visão e caminhos. É conta pura. */
export function conferir(evento: Evento, itens: Item[]): Conferencia {
  const problemas: Problema[] = [];
  const checagens = new Map<string, Conferencia['checagens'][number]>();
  const checar = (nome: string) => {
    if (!checagens.has(nome)) checagens.set(nome, { nome, situacao: 'ok' });
    const registrar = (nivel: Problema['nivel']) => (mensagem: string, ...envolvidos: Item[]) => {
      const checagem = checagens.get(nome)!;
      if (checagem.situacao !== 'erro') checagem.situacao = nivel;
      problemas.push({ nivel, mensagem, itens: envolvidos.map((i) => i.id) });
    };
    return { erro: registrar('erro'), aviso: registrar('aviso') };
  };

  const { regras } = evento;
  const cena = new Cena(evento, itens);
  const { colocados, sala } = cena;
  const semMovel = itens.filter((i) => !cena.movel(i.movelId));
  if (semMovel.length > 0) checar('Móveis do cadastro').erro(`${semMovel.length} item(ns) usam um móvel que saiu do cadastro.`, ...semMovel);

  // Cada item sozinho.
  const paredes = checar('Tudo dentro do salão');
  const portas = checar('Portas livres');
  const fixos = checar('Pilares e itens fixos');
  const porMesa = checar('Cadeiras por mesa');
  for (const { item, movel, ocupacao } of colocados) {
    const fora = quantoSaiDaSala(ocupacao, sala);
    if (fora > TOLERANCIA) paredes.erro(`${item.rotulo} passa ${m(fora)} da parede${item.cadeiras ? ', contando as cadeiras' : ''}.`, item);
    for (const { porta, areaLivre } of cena.portas) {
      if (distancia(ocupacao, areaLivre) < -TOLERANCIA) portas.erro(`${item.rotulo} atrapalha a porta "${porta.nome}".`, item);
    }
    for (const fixo of cena.fixos) {
      const d = distancia(ocupacao, fixo.forma);
      if (d < -TOLERANCIA) fixos.erro(`${item.rotulo} bate em "${fixo.nome}" (${m(-d)}).`, item);
    }
    if (ehMesa(movel) && item.cadeiras > 0) {
      const maximo = maximoDeCadeiras(item, movel);
      if (item.cadeiras > maximo) porMesa.erro(`${item.rotulo} tem ${item.cadeiras} cadeiras, mas cabem ${maximo}.`, item);
    }
  }

  // Cada par de itens.
  const batidas = checar('Móveis sem bater');
  const passagens = checar('Passagem entre as mesas');
  for (let i = 0; i < colocados.length; i++) {
    const a = colocados[i]!;
    for (let j = i + 1; j < colocados.length; j++) {
      const b = colocados[j]!;
      const entreCentros = Math.hypot(a.item.x - b.item.x, a.item.y - b.item.y);
      if (entreCentros > a.alcance + b.alcance + regras.corredor) continue;
      if (vaiEmCima(a.movel, b.movel)) continue;

      const entreCorpos = distancia(a.corpo, b.corpo);
      if (entreCorpos < -TOLERANCIA) {
        batidas.erro(`${a.item.rotulo} e ${b.item.rotulo} estão um em cima do outro.`, a.item, b.item);
        continue;
      }
      const cadeiraBate = Math.min(distancia(a.ocupacao, b.corpo), distancia(a.corpo, b.ocupacao));
      if (cadeiraBate < -TOLERANCIA) {
        batidas.erro(`As cadeiras entre ${a.item.rotulo} e ${b.item.rotulo} não cabem: faltam ${m(-cadeiraBate)}.`, a.item, b.item);
        continue;
      }
      if (!ehMesa(a.movel) || !ehMesa(b.movel)) continue;
      if (estaoEncostadas(a, b)) {
        if (cadeirasSeBatem(a, b)) batidas.erro(`As cadeiras de ${a.item.rotulo} e ${b.item.rotulo} se batem no canto.`, a.item, b.item);
        continue;
      }
      const passagem = distancia(a.ocupacao, b.ocupacao);
      if (passagem < regras.corredor - TOLERANCIA) {
        passagens.erro(
          `Afaste ${a.item.rotulo} e ${b.item.rotulo} mais ${m(regras.corredor - passagem)}. A passagem precisa de ${m(regras.corredor)}.`,
          a.item,
          b.item,
        );
      }
    }
  }

  // Quantidades.
  const estoque = checar('Estoque');
  const obrigatorios = checar('Itens obrigatórios');
  for (const movel of evento.moveis) {
    const usados = cena.usados(movel.id);
    if (usados > movel.estoque) estoque.aviso(`${movel.nome}: o layout usa ${usados} e há ${movel.estoque} no estoque. Alugar ou emprestar ${usados - movel.estoque}.`);
    if (usados < movel.obrigatorio) obrigatorios.erro(`Falta colocar ${movel.obrigatorio - usados}x ${movel.nome}.`);
  }
  const escolha = mesasEscolhidas(evento);
  if (escolha) {
    const escolhidas = checar('Mesas escolhidas');
    const { movel, quantidade, cadeiras } = escolha;
    const usadas = cena.usados(movel.id);
    if (usadas < quantidade) escolhidas.erro(`Você escolheu ${quantidade} mesas "${movel.nome}", e o layout tem ${usadas}.`);
    else if (usadas > quantidade) escolhidas.aviso(`Você escolheu ${quantidade} mesas "${movel.nome}", e o layout tem ${usadas}.`);
    for (const c of colocados) {
      if (c.movel.id === movel.id && c.item.cadeiras !== cadeiras && c.item.lado !== 'nenhum') {
        escolhidas.aviso(`${c.item.rotulo} tem ${c.item.cadeiras} cadeiras, e você escolheu ${cadeiras} por mesa.`, c.item);
      }
    }
  }
  const lugaresPorItem = colocados.map((c) => ({ ...c, lugares: lugaresDoItem(c.item, c.movel) }));
  const lugares = lugaresPorItem.reduce((soma, c) => soma + c.lugares.length, 0);
  const soltas = colocados.filter((c) => c.movel.categoria === 'cadeira').length;
  const estoqueCadeiras = evento.moveis.filter((x) => x.categoria === 'cadeira').reduce((soma, x) => soma + x.estoque, 0);
  // Se só houver cadeiras soltas, a conta por móvel aí em cima já pegou.
  if (lugares > soltas && lugares > estoqueCadeiras) estoque.aviso(`São ${lugares} cadeiras no total e há ${estoqueCadeiras} no estoque. Alugar ou emprestar ${lugares - estoqueCadeiras}.`);

  const total = checar('Número de lugares');
  if (lugares < evento.lugaresSentados) total.erro(`Faltam ${evento.lugaresSentados - lugares} lugares.`);
  else if (lugares > evento.lugaresSentados) total.aviso(`Há ${lugares - evento.lugaresSentados} lugares a mais.`);

  const mesasComGente = lugaresPorItem.filter((c) => ehMesa(c.movel) && c.lugares.length > 0);
  if (mesasComGente.length > 1) {
    const equilibrio = checar('Mesas equilibradas');
    const cheia = Math.max(...mesasComGente.map((c) => c.lugares.length));
    for (const { item, lugares: l } of mesasComGente) {
      if (l.length < cheia * 0.4) equilibrio.aviso(`${item.rotulo} ficou quase vazia, com ${l.length} lugar(es).`, item);
    }
  }

  // Conforto.
  const { lotacao } = evento.sala;
  if (lotacao > 0) {
    const limite = checar('Lotação do salão');
    if (evento.pessoas > lotacao) limite.erro(`São ${evento.pessoas} pessoas, mas a lotação cadastrada é ${lotacao}.`);
  }
  const areaFixa = evento.fixos.reduce((s, f) => s + (f.redondo ? (Math.PI * f.largura ** 2) / 4 : f.largura * f.profundidade), 0);
  const porPessoa = (area(sala) - areaFixa) / evento.pessoas;
  const referencia = ESPACO_POR_PESSOA[evento.tipo];
  const conforto = checar('Espaço por pessoa');
  if (porPessoa < referencia) {
    const formatar = (v: number) => v.toFixed(1).replace('.', ',');
    conforto.aviso(`O salão pode ficar apertado: são ${formatar(porPessoa)} m² por pessoa. A referência pra este formato é ${formatar(referencia)} m².`);
  }

  const comidas = colocados.filter((c) => c.movel.papel === 'comida');
  if (comidas.length > 0) {
    const fila = checar('Espaço pra fila');
    for (const comida of comidas) {
      const { item } = comida;
      // Basta um dos lados compridos estar livre.
      const livre = ([1, -1] as const).some((lado) => {
        const faixa = faixaDaFila(comida, lado);
        return (
          quantoSaiDaSala(faixa, sala) <= 0.05 &&
          cena.fixos.every((f) => distancia(faixa, f.forma) >= -0.05) &&
          colocados.every((c) => c === comida || c.movel.circulavel || distancia(faixa, c.ocupacao) >= -0.05)
        );
      });
      if (!livre) fila.aviso(`Deixe ${m(ESPACO_DA_FILA)} livre na frente de ${item.rotulo} pra fila.`, item);
    }
  }

  // Palco, telão ou mesa principal.
  const foco = cena.foco();
  if (foco) {
    const perto = checar('Distância do palco');
    for (const c of lugaresPorItem) {
      if (c.lugares.length === 0) continue;
      const d = distancia(c.ocupacao, foco.corpo);
      if (d < regras.distanciaFoco - TOLERANCIA) {
        perto.aviso(`${c.item.rotulo} está a ${m(Math.max(0, d))} de ${foco.item.rotulo}. O recomendado é ${m(regras.distanciaFoco)}.`, c.item);
      }
    }

    const obstaculos = cena.fixos.filter((f) => f.tapaVisao);
    if (obstaculos.length > 0) {
      const visao = checar('Visão do palco');
      const tapados = lugaresPorItem.map((c) => ({
        item: c.item,
        quantos: c.lugares.filter((lugar) => {
          const linha: Forma = { pontos: [{ x: lugar.x, y: lugar.y }, { x: foco.item.x, y: foco.item.y }], raio: 0 };
          return obstaculos.some((o) => distancia(linha, o.forma) < -TOLERANCIA);
        }).length,
      })).filter((t) => t.quantos > 0);
      if (tapados.length > 0) {
        const quantos = tapados.reduce((s, t) => s + t.quantos, 0);
        visao.aviso(`${quantos} lugar(es) podem ter a visão de ${foco.item.rotulo} tapada.`, ...tapados.map((t) => t.item));
      }
    }

    if (VIRADOS_PRO_FOCO.includes(evento.tipo)) {
      const virados = checar('Todos virados pro palco');
      const deLado = lugaresPorItem.filter((c) =>
        c.lugares.some((lugar) => {
          const olhar = girar({ x: 0, y: -1 }, lugar.rotacao);
          const ate = { x: foco.item.x - lugar.x, y: foco.item.y - lugar.y };
          const cosseno = (olhar.x * ate.x + olhar.y * ate.y) / (Math.hypot(ate.x, ate.y) || 1);
          return cosseno < Math.cos((100 * Math.PI) / 180);
        }),
      );
      if (deLado.length > 0) virados.aviso(`${deLado.length} item(ns) têm gente de costas pra ${foco.item.rotulo}.`, ...deLado.map((c) => c.item));
    }
  }

  if (soltas > 1) {
    const seguidas = checar('Cadeiras seguidas');
    const fileira = fileiraMaisLonga(itens.filter((i) => cena.movel(i.movelId)?.categoria === 'cadeira'));
    if (fileira.length > regras.cadeirasSeguidas) {
      seguidas.erro(`Há ${fileira.length} cadeiras seguidas sem corredor. O máximo é ${regras.cadeirasSeguidas}.`, ...fileira);
    }
  }

  if (cena.portas.length === 0) {
    checar('Caminhos até as portas').aviso('Cadastre pelo menos uma porta pra conferir os caminhos.');
  } else {
    conferirCaminhos(cena, lugaresPorItem, checar);
  }

  return {
    ok: !problemas.some((p) => p.nivel === 'erro'),
    lugares,
    problemas: problemas.sort((a, b) => Number(a.nivel === 'aviso') - Number(b.nivel === 'aviso')),
    checagens: [...checagens.values()],
  };
}

/** A maior sequência de cadeiras lado a lado, viradas pro mesmo lado. */
function fileiraMaisLonga(cadeiras: Item[]): Item[] {
  const vizinha = (a: Item) => {
    const direita = girar({ x: 1, y: 0 }, a.rotacao);
    return cadeiras.find((b) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const aoLado = dx * direita.x + dy * direita.y;
      const paraFrente = Math.abs(-dx * direita.y + dy * direita.x);
      return b !== a && aoLado > 0.3 && aoLado < 0.85 && paraFrente < 0.2;
    });
  };
  const proxima = new Map(cadeiras.map((c) => [c, vizinha(c)]));
  const temAntes = new Set(proxima.values());
  let maior: Item[] = [];
  for (const inicio of cadeiras.filter((c) => !temAntes.has(c))) {
    const fileira: Item[] = [];
    for (let c: Item | undefined = inicio; c && fileira.length <= cadeiras.length; c = proxima.get(c)) fileira.push(c);
    if (fileira.length > maior.length) maior = fileira;
  }
  return maior;
}

type Checar = (nome: string) => Record<'erro' | 'aviso', (mensagem: string, ...itens: Item[]) => void>;

function conferirCaminhos(
  cena: Cena,
  lugaresPorItem: { item: Item; lugares: { x: number; y: number }[] }[],
  checar: Checar,
) {
  const { regras } = cena.evento;
  const mapa = new Mapa(cena.sala, area(cena.sala) > 900 ? 0.2 : 0.1);
  const obstaculos = [
    ...cena.colocados.filter((c) => !c.movel.circulavel).map((c) => c.ocupacao),
    ...cena.fixos.map((f) => f.forma),
  ];
  const entradas = (livre: Uint8Array, largura: number) =>
    cena.portas.map(({ porta, centro }) => ({
      porta,
      celulas: mapa.perto(centro, Math.max(porta.livre, largura / 2 + 0.3)).filter((i) => livre[i]),
    }));

  // 1. Corredor principal ligando as portas.
  const corredor = checar('Corredor entre as portas');
  const largo = mapa.livres(obstaculos, regras.corredorPrincipal);
  const portas = entradas(largo, regras.corredorPrincipal);
  const primeira = portas[0]!;
  const daPrimeira = mapa.alcancar(largo, primeira.celulas);
  for (const { porta, celulas } of portas) {
    if (celulas.length === 0) {
      corredor.erro(`Não há ${m(regras.corredorPrincipal)} de passagem na frente da porta "${porta.nome}".`);
    } else if (primeira.celulas.length > 0 && !celulas.some((i) => daPrimeira[i])) {
      corredor.erro(`Falta um corredor de ${m(regras.corredorPrincipal)} entre "${primeira.porta.nome}" e "${porta.nome}".`);
    }
  }

  // 2. Todo lugar com caminho até alguma porta.
  const comCaminho = (largura: number) => {
    const livre = mapa.livres(obstaculos, largura);
    const alcancado = mapa.alcancar(livre, entradas(livre, largura).flatMap((e) => e.celulas));
    const alcance = regras.espacoCadeira + largura / 2 + mapa.passo / 2;
    return (lugar: { x: number; y: number }) => mapa.perto(lugar, alcance).some((i) => alcancado[i]);
  };
  const caminho = checar('Caminho até cada lugar');
  const chega = comCaminho(PASSAGEM_ATE_LUGAR);
  const presos = lugaresPorItem
    .map(({ item, lugares }) => ({ item, quantos: lugares.filter((l) => !chega(l)).length }))
    .filter((p) => p.quantos > 0);
  if (presos.length > 0) {
    const quantos = presos.reduce((s, p) => s + p.quantos, 0);
    const nomes = presos.slice(0, 4).map((p) => p.item.rotulo).join(', ');
    caminho.erro(
      `${quantos} lugar(es) sem caminho até uma porta (${nomes}${presos.length > 4 ? '...' : ''}). Deixe ${m(PASSAGEM_ATE_LUGAR)} atrás das cadeiras.`,
      ...presos.map((p) => p.item),
    );
  }

  // 3. Lugares com acesso largo.
  const pedidos = Math.min(regras.lugaresAcessiveis, cena.evento.lugaresSentados);
  if (pedidos > 0) {
    const largoOk = comCaminho(PASSAGEM_ACESSIVEL);
    const quantos = lugaresPorItem.reduce((s, { lugares }) => s + lugares.filter(largoOk).length, 0);
    const acesso = checar('Lugares com acesso largo');
    if (quantos < pedidos) {
      acesso.erro(`${quantos} lugar(es) têm caminho de ${m(PASSAGEM_ACESSIVEL)}, mas o evento pede ${pedidos}.`);
    }
  }
}
