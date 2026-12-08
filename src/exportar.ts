import type Konva from 'konva';
import { dataPorExtenso, montarFolha } from '../compartilhado/montagem.ts';
import type { Evento, Item } from '../compartilhado/tipos.ts';

export function baixar(conteudo: string, arquivo: string): void {
  const link = document.createElement('a');
  link.href = conteudo;
  link.download = arquivo;
  link.click();
}

/** Copia um texto. Se o navegador bloquear o jeito novo, tenta o antigo. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const campo = document.createElement('textarea');
    campo.value = texto;
    campo.style.position = 'fixed';
    campo.style.opacity = '0';
    document.body.append(campo);
    campo.select();
    const copiou = document.execCommand('copy');
    campo.remove();
    return copiou;
  }
}

export function nomeDeArquivo(texto: string): string {
  const semAcento = texto.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return semAcento.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'evento';
}

/** Monta a imagem que vai pra equipe: planta, quantidades, data e alertas. */
export function exportarImagem(palco: Konva.Stage, evento: Evento, itens: Item[], erros: number): void {
  const escala = 2;
  const margem = 28;
  const desenho = palco.toCanvas({ pixelRatio: escala });
  const folha = montarFolha(evento, itens);
  const quando = [dataPorExtenso(evento.data), evento.horario && `montar até ${evento.horario}`].filter(Boolean).join(', ');

  const linhas: { texto: string; altura: number; fonte: string; cor?: string }[] = [
    { texto: evento.nome, altura: 34, fonte: '700 25px' },
    { texto: [evento.sala.nome, quando].filter(Boolean).join(' · '), altura: 26, fonte: '400 15px', cor: '#5d6f78' },
  ];
  if (erros > 0) linhas.push({ texto: `ATENÇÃO: há ${erros} ponto(s) pra corrigir antes de montar.`, altura: 28, fonte: '700 15px', cor: '#c8321f' });
  const rodape: typeof linhas = [
    { texto: 'Separar', altura: 30, fonte: '700 17px' },
    ...folha.separar.map((s) => ({ texto: `${s.quantidade}x ${s.nome}${s.alugar > 0 ? ` (alugar ${s.alugar})` : ''}`, altura: 24, fonte: '400 15px' })),
  ];
  const mesas = folha.resumoDasMesas.filter((r) => r.cadeiras > 0);
  if (mesas.length > 0) {
    rodape.push({ texto: 'Cadeiras por mesa', altura: 36, fonte: '700 17px' });
    rodape.push(...mesas.map((r) => ({ texto: `${r.mesas}x ${r.nome} com ${r.cadeiras} cadeiras`, altura: 24, fonte: '400 15px' })));
  }
  rodape.push({
    texto: `Versão de ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`,
    altura: 34,
    fonte: '400 13px',
    cor: '#5d6f78',
  });

  const somar = (lista: typeof linhas) => lista.reduce((s, l) => s + l.altura, 0);
  const topo = margem + somar(linhas);
  const tela = document.createElement('canvas');
  tela.width = Math.max(desenho.width, 720 * escala) + margem * 2 * escala;
  tela.height = (topo + somar(rodape) + margem) * escala + desenho.height;
  const ctx = tela.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tela.width, tela.height);

  const escrever = (lista: typeof linhas, inicio: number) => {
    let y = inicio;
    for (const l of lista) {
      y += l.altura * escala;
      ctx.fillStyle = l.cor ?? '#1b2a33';
      ctx.font = `${l.fonte.replace(/(\d+)px/, (_, px: string) => `${Number(px) * escala}px`)} "Segoe UI", sans-serif`;
      ctx.fillText(l.texto, margem * escala, y, tela.width - margem * 2 * escala);
    }
  };
  escrever(linhas, margem * 0.5 * escala);
  ctx.drawImage(desenho, (tela.width - desenho.width) / 2, topo * escala);
  escrever(rodape, topo * escala + desenho.height);

  baixar(tela.toDataURL('image/png'), `${nomeDeArquivo(evento.nome)}.png`);
}
