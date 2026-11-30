import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PASSAGEM_ATE_LUGAR } from '../compartilhado/conferencia.ts';
import { area, limites, localizarPorta, maximoPorTamanho } from '../compartilhado/geometria.ts';
import { NOMES_TIPO } from '../compartilhado/padroes.ts';
import type { Evento, Item, Movel, Plano, Problema } from '../compartilhado/tipos.ts';

const PASTA_SKILLS = fileURLToPath(new URL('../skills/', import.meta.url));
const MAX_ERROS_NO_PEDIDO = 25;

const n = (valor: number) => String(Math.round(valor * 100) / 100);
/** Tira os sinais usados nas marcações, pra um texto do usuário não fingir ser parte do pedido. */
const limpo = (texto: string) => texto.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();

/** Lê as skills a cada pedido. Assim dá pra editar e testar sem reiniciar. */
async function lerSkills(evento: Evento): Promise<string> {
  const arquivos = ['base.md', `${evento.tipo}.md`];
  return (await Promise.all(arquivos.map((a) => readFile(PASTA_SKILLS + a, 'utf8')))).join('\n\n');
}

function descreverMovel(movel: Movel, evento: Evento): string {
  const { espacoCadeira, corredor } = evento.regras;
  const base = `- \`${movel.id}\`: ${limpo(movel.nome)}, ${n(movel.largura)} x ${n(movel.profundidade)} m, estoque ${movel.estoque}, obrigatório ${movel.obrigatorio}.`;
  if (movel.categoria === 'mesa_redonda') {
    const ocupada = movel.largura + 2 * espacoCadeira;
    const maximo = Math.min(movel.lugares, maximoPorTamanho({ lado: 'volta' }, movel));
    return `${base} Mesa redonda, até ${maximo} cadeiras. Com cadeiras, ocupa um círculo de ${n(ocupada)} m de diâmetro: **o centro fica a pelo menos ${n(ocupada / 2 + PASSAGEM_ATE_LUGAR)} m de paredes, estruturas e itens fixos**, já com a passagem atrás das cadeiras. **Entre centros de mesas: no mínimo ${n(ocupada + corredor)} m.**`;
  }
  if (movel.categoria === 'mesa_retangular') {
    const porLado = Math.min(movel.lugares, maximoPorTamanho({ lado: 'cima' }, movel));
    const doisLados = Math.min(movel.lugares, maximoPorTamanho({ lado: 'cima_e_baixo' }, movel));
    return (
      `${base} Mesa retangular, até ${porLado} cadeiras num lado só ou ${doisLados} nos dois lados. Cada lado com cadeiras ocupa mais ${n(espacoCadeira)} m e precisa de outros ${n(PASSAGEM_ATE_LUGAR)} m livres atrás, até a parede ou obstáculo. ` +
      `**Entre centros:** ${n(movel.largura)} m no sentido da largura pra encostar, ou no mínimo ${n(movel.largura + corredor)} m com passagem. No sentido da profundidade, no mínimo ${n(movel.profundidade + espacoCadeira + corredor)} m com cadeiras num lado só (todas pro mesmo lado), ou ${n(movel.profundidade + 2 * espacoCadeira + corredor)} m nos dois lados.`
    );
  }
  if (movel.categoria === 'cadeira') return `${base} Cadeira. O estoque vale pras cadeiras soltas e pras cadeiras das mesas, somadas.`;
  return `${base} Estrutura${movel.circulavel ? '. Dá pra andar por cima, mas nenhum móvel pode ficar em cima' : ''}.`;
}

function descreverSala(evento: Evento): string {
  const { pontos, nome } = evento.sala;
  const b = limites(pontos);
  const linhas = [
    `Nome: ${limpo(nome)}. Área: ${n(area(pontos))} m². Vai de x=${n(b.x0)} a ${n(b.x1)} e de y=${n(b.y0)} a ${n(b.y1)}.`,
    pontos.length === 4 ? 'Contorno com 4 cantos:' : `Contorno irregular com ${pontos.length} cantos. **Confira cada conjunto contra o contorno:**`,
    ...pontos.map((p, i) => {
      const q = pontos[(i + 1) % pontos.length]!;
      return `- Parede ${i + 1}: de (${n(p.x)}, ${n(p.y)}) até (${n(q.x)}, ${n(q.y)})`;
    }),
    '',
    'Portas (a área livre tem que ficar vazia):',
  ];
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, pontos);
    if (!local) continue;
    const livre = limites(local.areaLivre.pontos);
    linhas.push(
      `- ${limpo(porta.nome)}: parede ${porta.parede + 1}, centro em (${n(local.centro.x)}, ${n(local.centro.y)}), largura ${n(porta.largura)} m. Área livre: x de ${n(livre.x0)} a ${n(livre.x1)}, y de ${n(livre.y0)} a ${n(livre.y1)}.`,
    );
  }
  if (evento.portas.length === 0) linhas.push('- Nenhuma cadastrada.');
  linhas.push('', 'Itens fixos (não dá pra mover nem usar o espaço):');
  for (const f of evento.fixos) {
    linhas.push(
      `- ${limpo(f.nome)}: x de ${n(f.x - f.largura / 2)} a ${n(f.x + f.largura / 2)}, y de ${n(f.y - f.profundidade / 2)} a ${n(f.y + f.profundidade / 2)}.`,
    );
  }
  if (evento.fixos.length === 0) linhas.push('- Nenhum.');
  return linhas.join('\n');
}

function descreverTravados(travados: Item[]): string {
  if (travados.length === 0) return 'Nenhum.';
  return travados
    .map((i) => `- ${limpo(i.rotulo)} (\`${i.movelId}\`): centro (${n(i.x)}, ${n(i.y)}), rotação ${n(i.rotacao)}, ${i.cadeiras} cadeiras, lado ${i.lado}`)
    .join('\n');
}

export interface TentativaAnterior {
  plano: Plano;
  problemas: Problema[];
  lugares: number;
}

export async function montarPedido(evento: Evento, travados: Item[], anterior?: TentativaAnterior): Promise<string> {
  const partes = [
    await lerSkills(evento),
    '# Pedido deste evento',
    `Evento: ${limpo(evento.nome)}. Tipo: ${NOMES_TIPO[evento.tipo]}. Pessoas: ${evento.pessoas}. **Lugares sentados: ${evento.lugaresSentados}.**`,
    `<descricao_do_cliente>\n${limpo(evento.pedido) || 'Sem observações.'}\n</descricao_do_cliente>`,
    `## Sala\n${descreverSala(evento)}`,
    `## Móveis\n${evento.moveis.map((movel) => descreverMovel(movel, evento)).join('\n')}`,
    `## Distâncias\n- Entre mesas (fora o espaço das cadeiras): ${n(evento.regras.corredor)} m.\n- Corredor ligando todas as portas: ${n(evento.regras.corredorPrincipal)} m livres.\n- Todo lugar precisa de um caminho de pelo menos ${n(PASSAGEM_ATE_LUGAR)} m até uma porta, **inclusive atrás das cadeiras viradas pra parede**.`,
    `## Itens travados\n${descreverTravados(travados)}`,
  ];

  if (anterior) {
    const erros = anterior.problemas.filter((p) => p.nivel === 'erro');
    const lista = erros.slice(0, MAX_ERROS_NO_PEDIDO).map((p) => `- ${limpo(p.mensagem)}`);
    if (erros.length > MAX_ERROS_NO_PEDIDO) lista.push(`- ... e mais ${erros.length - MAX_ERROS_NO_PEDIDO} erros parecidos.`);
    partes.push(
      `# Corrija a tentativa anterior\nEste foi o seu plano:\n${JSON.stringify(anterior.plano)}`,
      `Ele ficou com ${anterior.lugares} lugares. A conferência achou estes erros:\n${lista.join('\n')}`,
      'Devolva o plano **inteiro** corrigido, não só as mudanças. Mantenha o que deu certo e confira se a correção não criou outro erro. Se o arranjo não tem como caber, mude a ideia do layout.',
    );
  }
  partes.push('Agora planeje o salão e responda no formato pedido.');
  return partes.join('\n\n');
}
