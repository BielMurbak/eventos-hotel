import type Konva from 'konva';
import { cadeirasDaMesa } from '../compartilhado/geometria.ts';
import type { Evento, Item } from '../compartilhado/tipos.ts';

/** Quantidades que a equipe precisa separar. */
export function listaDeMoveis(evento: Evento, itens: Item[]): { nome: string; quantidade: number }[] {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const nasMesas = itens.reduce((soma, i) => {
    const movel = moveis.get(i.movelId);
    return soma + (movel ? cadeirasDaMesa(i, movel).length : 0);
  }, 0);
  const lista = evento.moveis
    .filter((m) => m.categoria !== 'cadeira')
    .map((m) => ({ nome: m.nome, quantidade: itens.filter((i) => i.movelId === m.id).length }));
  const soltas = itens.filter((i) => moveis.get(i.movelId)?.categoria === 'cadeira').length;
  lista.push({ nome: 'Cadeiras', quantidade: nasMesas + soltas });
  return lista.filter((l) => l.quantidade > 0);
}

export function baixar(conteudo: string, arquivo: string): void {
  const link = document.createElement('a');
  link.href = conteudo;
  link.download = arquivo;
  link.click();
}

export function nomeDeArquivo(texto: string): string {
  const semAcento = texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return semAcento.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'evento';
}

/** Monta a imagem que vai pra equipe: salão, quantidades, data e alertas. */
export function exportarImagem(palco: Konva.Stage, evento: Evento, itens: Item[], erros: number): void {
  const escala = 2;
  const desenho = palco.toCanvas({ pixelRatio: escala });
  const margem = 24 * escala;
  const lista = listaDeMoveis(evento, itens);
  const topo = (erros > 0 ? 122 : 92) * escala;
  const rodape = (56 + lista.length * 24) * escala;

  const tela = document.createElement('canvas');
  tela.width = Math.max(desenho.width, 700 * escala) + margem * 2;
  tela.height = topo + desenho.height + rodape;
  const ctx = tela.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tela.width, tela.height);

  const escrever = (texto: string, y: number, fonte: string, cor = '#17262b') => {
    ctx.fillStyle = cor;
    ctx.font = fonte.replace(/(\d+)px/, (_, px: string) => `${Number(px) * escala}px`);
    ctx.fillText(texto, margem, y * escala, tela.width - margem * 2);
  };
  escrever(evento.nome, 40, '700 24px "Segoe UI", sans-serif');
  escrever(
    `${evento.sala.nome} · ${evento.pessoas} pessoas · versão de ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`,
    68,
    '400 15px "Segoe UI", sans-serif',
    '#52656b',
  );
  if (erros > 0) escrever(`ATENÇÃO: este layout tem ${erros} erro(s) pra corrigir antes de montar.`, 100, '700 15px "Segoe UI", sans-serif', '#b42318');

  ctx.drawImage(desenho, (tela.width - desenho.width) / 2, topo);
  const base = (topo + desenho.height) / escala;
  escrever('Separar para a montagem', base + 26, '700 16px "Segoe UI", sans-serif');
  lista.forEach((l, i) => escrever(`${l.quantidade} x ${l.nome}`, base + 52 + i * 24, '400 15px "Segoe UI", sans-serif'));

  baixar(tela.toDataURL('image/png'), `${nomeDeArquivo(evento.nome)}.png`);
}
