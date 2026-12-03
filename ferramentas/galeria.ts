/**
 * Galeria pra comparar o montador: pra cada modelo pronto, desenha o layout
 * salvo e o que o montador faz hoje com uma área do salão inteiro.
 * Não chama gerador nenhum (custo zero).
 *
 *   npm run galeria
 *
 * Abre em http://127.0.0.1:5180/ferramentas/saida/galeria.html com o app rodando.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lugaresDoItem } from '../compartilhado/cena.ts';
import { conferir } from '../compartilhado/conferencia.ts';
import { cadeirasDaMesa, contorno, corpo, formaDoFixo, limites, localizarPorta, type Forma } from '../compartilhado/geometria.ts';
import { montar } from '../compartilhado/montador.ts';
import { layoutSchema, type AreaPlanejada, type Evento, type Item, type Movel, type TipoEvento } from '../compartilhado/tipos.ts';

const ARRANJO: Record<TipoEvento, AreaPlanejada['arranjo']> = {
  banquete: 'mesas',
  casamento: 'mesas',
  cafe: 'mesas',
  coquetel: 'mesas',
  auditorio: 'fileiras',
  meia_lua: 'mesas',
  escolar: 'escolar',
  espinha_de_peixe: 'espinha',
  formato_u: 'u',
  mesa_unica: 'mesa_unica',
  feira: 'mesas',
};

const pasta = join(import.meta.dirname, '..', 'exemplos');
const saida = join(import.meta.dirname, 'saida');
mkdirSync(saida, { recursive: true });

const ESCALA = 22;
const cor = { parede: '#1f3b4d', mesa: '#dfe9ee', cadeira: '#6b8796', estrutura: '#2b4f63', fixo: '#9aa5ad', porta: '#d98c1f' };

function caminho(forma: Forma): string {
  if (forma.pontos.length === 1) {
    const p = forma.pontos[0]!;
    return `<circle cx="${p.x * ESCALA}" cy="${p.y * ESCALA}" r="${forma.raio * ESCALA}"/>`;
  }
  return `<polygon points="${forma.pontos.map((p) => `${p.x * ESCALA},${p.y * ESCALA}`).join(' ')}"/>`;
}

function desenhar(evento: Evento, itens: Item[], titulo: string): string {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const sala = contorno(evento.sala.pontos);
  const b = limites(sala);
  const largura = (b.x1 - b.x0 + 2) * ESCALA;
  const altura = (b.y1 - b.y0 + 2) * ESCALA;
  const c = conferir(evento, itens);
  const erros = c.problemas.filter((p) => p.nivel === 'erro');
  const partes: string[] = [];
  partes.push(`<polygon points="${sala.map((p) => `${p.x * ESCALA},${p.y * ESCALA}`).join(' ')}" fill="#fff" stroke="${cor.parede}" stroke-width="4"/>`);
  for (const f of evento.fixos) partes.push(`<g fill="${cor.fixo}">${caminho(formaDoFixo(f))}</g>`);
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, evento.sala.pontos);
    if (local) partes.push(`<g fill="${cor.porta}" opacity=".35">${caminho(local.areaLivre)}</g>`);
  }
  for (const item of itens) {
    const movel = moveis.get(item.movelId);
    if (!movel) continue;
    const comErro = erros.some((e) => e.itens.includes(item.id));
    const preenchimento = movel.categoria === 'estrutura' ? cor.estrutura : movel.categoria === 'cadeira' ? cor.cadeira : cor.mesa;
    partes.push(`<g fill="${preenchimento}" stroke="${comErro ? '#d00' : '#456'}" stroke-width="${comErro ? 2 : 0.6}" opacity="${movel.circulavel ? 0.35 : 1}">${caminho(corpo(item, movel))}</g>`);
    if (movel.categoria !== 'cadeira') {
      for (const k of cadeirasDaMesa(item, movel)) partes.push(`<circle cx="${k.x * ESCALA}" cy="${k.y * ESCALA}" r="${0.2 * ESCALA}" fill="${cor.cadeira}"/>`);
    }
  }
  const lugares = itens.reduce((s, i) => {
    const m = moveis.get(i.movelId);
    return s + (m ? lugaresDoItem(i, m).length : 0);
  }, 0);
  const resumo = `${lugares}/${evento.lugaresSentados} lugares · ${erros.length} erro(s) · ${c.problemas.length - erros.length} aviso(s)`;
  return `<figure><figcaption><b>${titulo}</b> — ${resumo}${erros.length ? `<br><small>${erros.map((e) => e.mensagem).join('<br>')}</small>` : ''}</figcaption>
<svg width="${largura}" height="${altura}" viewBox="${(b.x0 - 1) * ESCALA} ${(b.y0 - 1) * ESCALA} ${largura} ${altura}">${partes.join('')}</svg></figure>`;
}

/** A área do salão inteiro, com o móvel que o modelo salvo usa mais. */
function planoDoModelo(evento: Evento, itens: Item[]) {
  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const contagem = new Map<string, number>();
  for (const i of itens) {
    const m = moveis.get(i.movelId);
    if (!m || (m.categoria === 'estrutura' && evento.tipo !== 'feira') || (evento.tipo === 'feira' && m.categoria !== 'estrutura')) continue;
    contagem.set(m.id, (contagem.get(m.id) ?? 0) + 1);
  }
  const principalId = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const principal: Movel | undefined = principalId ? moveis.get(principalId) : undefined;
  const travados = itens
    .filter((i) => {
      const m = moveis.get(i.movelId);
      return m && m.categoria === 'estrutura' && m.id !== principalId;
    })
    .map((i) => ({ ...i, travado: true }));
  if (!principal) return null;
  const cadeiras = itens.filter((i) => i.movelId === principal.id).map((i) => i.cadeiras);
  const comum = cadeiras.sort((a, b) => cadeiras.filter((x) => x === b).length - cadeiras.filter((x) => x === a).length)[0] ?? 0;
  const b = limites(contorno(evento.sala.pontos));
  const area: AreaPlanejada = {
    nome: 'Salão',
    arranjo: ARRANJO[evento.tipo],
    movelId: principal.id,
    ...b,
    lugares: principal.lugares > 0 || principal.categoria === 'cadeira' ? evento.lugaresSentados : 0,
    quantidade: contagem.get(principal.id),
    ...(comum > 0 ? { cadeiras: comum } : {}),
  };
  return { plano: { resumo: '', decisoes: [], avisos: [], estruturas: [], areas: [area] }, travados };
}

const figuras: string[] = [];
for (const arquivo of readdirSync(pasta).filter((f) => f.endsWith('.json')).sort()) {
  const layout = layoutSchema.parse(JSON.parse(readFileSync(join(pasta, arquivo), 'utf8')));
  const montado = planoDoModelo(layout.evento, layout.itens);
  const inicio = performance.now();
  const novos = montado ? montar(montado.plano, layout.evento, montado.travados) : [];
  const ms = Math.round(performance.now() - inicio);
  figuras.push(`<section><h2>${layout.nome} <small>(${arquivo})</small></h2><div class="par">
${desenhar(layout.evento, layout.itens, 'Salvo no modelo')}
${montado ? desenhar(layout.evento, novos, `Montador agora (${ms} ms)`) : '<p>Sem móvel principal</p>'}
</div></section>`);
  console.log(`${arquivo}: ${novos.length} itens em ${ms} ms`);
}

writeFileSync(
  join(saida, 'galeria.html'),
  `<!doctype html><meta charset="utf-8"><title>Galeria do montador</title>
<style>body{font:13px system-ui;margin:16px;background:#f4f6f7}section{background:#fff;margin:0 0 16px;padding:8px 12px;border-radius:8px}
.par{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}figure{margin:0}figcaption{margin-bottom:4px;max-width:520px}h2{font-size:15px;margin:4px 0 8px}</style>
${figuras.join('\n')}`,
);
console.log('ok: ferramentas/saida/galeria.html');
