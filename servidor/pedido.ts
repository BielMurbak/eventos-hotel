import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { espacosLivres, type Retangulo } from '../compartilhado/caminhos.ts';
import { Cena, ehMesa, maximoDeCadeiras } from '../compartilhado/cena.ts';
import { alturaDoFixo, area, desceDoFixo, escadaDoDesnivel, limites, paredesDaSala } from '../compartilhado/geometria.ts';
import { mesasEscolhidas } from '../compartilhado/mesas.ts';
import { NOMES_TIPO } from '../compartilhado/padroes.ts';
import type { Evento, Fixo, Item, Movel, Plano, Problema } from '../compartilhado/tipos.ts';

const PASTA_SKILLS = fileURLToPath(new URL('../skills/', import.meta.url));
const MAX_ERROS_NO_PEDIDO = 10;

const n = (valor: number) => String(Math.round(valor * 10) / 10);
/** Tira os sinais usados nas marcações, pra um texto do usuário não fingir ser parte do pedido. */
const limpo = (texto: string) => texto.replace(/[<>`]/g, ' ').replace(/\s+/g, ' ').trim();

/** Lê as skills a cada pedido. Assim dá pra editar e testar sem reiniciar. */
async function lerSkills(evento: Evento): Promise<string> {
  const arquivos = ['base.md', `${evento.tipo}.md`];
  return (await Promise.all(arquivos.map((a) => readFile(PASTA_SKILLS + a, 'utf8')))).join('\n\n');
}

function descreverMovel(movel: Movel, evento: Evento): string {
  const partes = [`- \`${movel.id}\`: ${limpo(movel.nome)}, ${n(movel.largura)} x ${n(movel.profundidade)} m, estoque ${movel.estoque}`];
  if (movel.obrigatorio > 0) partes.push(`**usar ${movel.obrigatorio}**`);
  else if (movel.categoria === 'estrutura') partes.push('só se o cliente pedir');
  if (movel.papel === 'foco') partes.push('é um foco');
  if (movel.papel === 'comida') partes.push('serve comida ou bebida');
  if (ehMesa(movel) && movel.lugares > 0) {
    const lado = movel.categoria === 'mesa_redonda' || movel.largura <= 1 ? 'volta' : 'cima_e_baixo';
    partes.push(`até ${maximoDeCadeiras({ lado }, movel)} cadeiras`);
  }
  if (movel.categoria === 'mesa_redonda' && movel.lugares > 0) {
    partes.push(`com cadeiras, reserve ${n(movel.largura + 2 * evento.regras.espacoCadeira + evento.regras.corredor)} x igual por mesa`);
  }
  return partes.join(', ');
}

/** Desnível e escada: quanto sobe ou desce. É outro ambiente, separado do salão. */
function descreverFixo(f: Fixo): string {
  if (f.tipo === 'desnivel') {
    const escada = escadaDoDesnivel(f);
    return `, ${desceDoFixo(f) ? 'piso rebaixado' : 'piso elevado'} ${n(alturaDoFixo(f))} m, ambiente separado${escada ? ` com escadinha de ${escada.degraus} degraus na frente` : ''}`;
  }
  if (f.tipo === 'escada') return `, escada que sobe ${n(alturaDoFixo(f))} m`;
  return '';
}

/** Estimativa de quanto cabe, pra dividir bem as áreas. */
function quantoCabe(r: Retangulo, evento: Evento): string {
  const { corredor, espacoCadeira } = evento.regras;
  const largura = r.x1 - r.x0;
  const altura = r.y1 - r.y0;
  return evento.moveis
    .flatMap((movel) => {
      if (movel.categoria === 'cadeira') return [`${Math.floor((largura * altura) / 0.75)} cadeiras em fileiras`];
      if (!ehMesa(movel) || movel.lugares === 0) return [];
      const redonda = movel.categoria === 'mesa_redonda';
      const passoX = movel.largura + corredor + (redonda ? 2 * espacoCadeira : 0);
      const passoY = movel.profundidade + corredor + 2 * espacoCadeira;
      const quantas = Math.max(0, Math.floor((largura + corredor) / passoX)) * Math.max(0, Math.floor((altura + corredor) / passoY));
      return quantas > 0 ? [`${quantas} \`${movel.id}\``] : [];
    })
    .join(' ou ');
}

function descreverSala(evento: Evento, cena: Cena): string {
  const cantos = evento.sala.pontos;
  const b = limites(cena.sala);
  const linhas = [
    `${n(area(cena.sala))} m². x de ${n(b.x0)} a ${n(b.x1)}, y de ${n(b.y0)} a ${n(b.y1)}.`,
    ...(paredesDaSala(cantos).every((p) => p.pontos.length > 2)
      ? [`**Salão redondo.** Prefira uma área só, cobrindo o salão inteiro (x ${n(b.x0)} a ${n(b.x1)}, y ${n(b.y0)} a ${n(b.y1)}). Com mesas redondas, use \`circulo\`. Coloque o foco no meio de uma parede sem porta.`]
      : []),
    'Paredes:',
    ...paredesDaSala(cantos).map((parede, i) => {
      const p = cantos[i]!;
      const q = cantos[(i + 1) % cantos.length]!;
      const curva = parede.pontos.length > 2 ? ', curva' : '';
      return `- ${i + 1}: (${n(p.x)}, ${n(p.y)}) até (${n(q.x)}, ${n(q.y)}), ${n(parede.comprimento)} m${curva}`;
    }),
    'Portas:',
    ...cena.portas.map(({ porta, centro }) => `- ${limpo(porta.nome)}: parede ${porta.parede + 1}, em (${n(centro.x)}, ${n(centro.y)})`),
  ];
  if (evento.fixos.length > 0) {
    linhas.push('Itens fixos (não mudam; nada vai em cima deles):', ...evento.fixos.map((f) => `- ${limpo(f.nome)}: (${n(f.x)}, ${n(f.y)}), ${n(f.largura)} x ${n(f.profundidade)} m${descreverFixo(f)}`));
  }
  const espacos = espacosLivres(cena.sala, [...cena.portas.map((p) => p.areaLivre), ...cena.fixos.map((f) => f.forma)]);
  linhas.push(
    'Maiores espaços vazios, antes de colocar as estruturas (use como base pras áreas):',
    ...espacos.map((r) => `- x ${n(r.x0)} a ${n(r.x1)}, y ${n(r.y0)} a ${n(r.y1)}. Cabem mais ou menos: ${quantoCabe(r, evento) || 'só estruturas'}`),
  );
  return linhas.join('\n');
}

/** Resume o layout. Cadeiras soltas viram blocos, pra não listar uma por uma. */
function descreverItens(itens: Item[], evento: Evento): string {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const linhas: string[] = [];
  const blocos = new Map<string, Item[]>();
  for (const i of itens) {
    if (moveis.get(i.movelId)?.categoria === 'cadeira') {
      const bloco = blocos.get(i.grupo) ?? [];
      bloco.push(i);
      blocos.set(i.grupo, bloco);
    } else {
      linhas.push(`- ${limpo(i.rotulo)} (\`${i.movelId}\`) em (${n(i.x)}, ${n(i.y)})${i.cadeiras ? `, ${i.cadeiras} cadeiras` : ''}`);
    }
  }
  for (const [grupo, cadeiras] of blocos) {
    const b = limites(cadeiras);
    linhas.push(`- ${cadeiras.length} cadeiras ${limpo(grupo)}: x ${n(b.x0)} a ${n(b.x1)}, y ${n(b.y0)} a ${n(b.y1)}`);
  }
  return linhas.join('\n');
}

export interface OpcoesDoPedido {
  travados?: Item[];
  /** Mudança pedida num layout que já existe. */
  ajuste?: { instrucao: string; itens: Item[] };
  /** Resumos das propostas anteriores, pra sair uma ideia diferente. */
  evitar?: string[];
  anterior?: { plano: Plano; problemas: Problema[] };
}

export async function montarPedido(evento: Evento, opcoes: OpcoesDoPedido = {}): Promise<string> {
  const { travados = [], ajuste, evitar = [], anterior } = opcoes;
  const cena = new Cena(evento);
  const escolha = mesasEscolhidas(evento);
  const partes = [
    await lerSkills(evento),
    `# Evento\n${limpo(evento.nome)}. ${NOMES_TIPO[evento.tipo]}. ${evento.pessoas} pessoas, **${evento.lugaresSentados} lugares sentados**.`,
    ...(escolha
      ? [
          `# Mesas escolhidas pelo hotel\n**Use exatamente ${escolha.quantidade} mesas \`${escolha.movel.id}\`, com ${escolha.cadeiras} cadeiras cada.** Não use outro tipo de mesa com cadeiras. Nas áreas dessas mesas, coloque \`cadeiras: ${escolha.cadeiras}\` e some ${escolha.quantidade * escolha.cadeiras} lugares no total.`,
        ]
      : []),
    `<descricao_do_cliente>\n${limpo(evento.pedido) || 'Sem observações.'}\n</descricao_do_cliente>`,
    `# Salão\n${descreverSala(evento, cena)}`,
    `# Móveis\n${evento.moveis.filter((m) => m.estoque > 0).map((m) => descreverMovel(m, evento)).join('\n')}`,
  ];
  if (travados.length > 0) {
    partes.push(`# Itens que ficam no lugar\nA pessoa colocou ou travou estes itens. Eles não mudam, já contam nos lugares e no estoque, e o plano não deve repetir nenhum deles (se o buffet já está aqui, não planeje outro buffet). Planeje o resto em volta deles:\n${descreverItens(travados, evento)}`);
  }
  if (ajuste) {
    partes.push(
      `# Layout atual\n${descreverItens(ajuste.itens, evento)}`,
      `# Mudança pedida\nMude só o necessário pra atender e mantenha o resto parecido. Responda com o plano inteiro.\n<mudanca_pedida>\n${limpo(ajuste.instrucao)}\n</mudanca_pedida>`,
    );
  }
  if (evitar.length > 0) {
    partes.push(`# Propostas que já existem\nFaça uma proposta claramente diferente, com outro foco ou outra divisão do salão:\n${evitar.map((e) => `- ${limpo(e)}`).join('\n')}`);
  }
  if (anterior) {
    const erros = anterior.problemas.filter((p) => p.nivel === 'erro').slice(0, MAX_ERROS_NO_PEDIDO);
    partes.push(
      `# Refaça\nEste plano não deu certo:\n${JSON.stringify(anterior.plano)}`,
      `Problemas:\n${erros.map((p) => `- ${limpo(p.mensagem)}`).join('\n')}\nMude a divisão do salão pra resolver. Se não couber tudo, faça o melhor possível e explique em \`avisos\`.`,
    );
  }
  return partes.join('\n\n');
}
