import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { dataPorExtenso, montarFolha, textoDaMontagem, textoDasDistancias, type ItemDaFolha } from '../../compartilhado/montagem.ts';
import type { Evento, Item } from '../../compartilhado/tipos.ts';
import { copiarTexto, exportarImagem } from '../exportar.ts';
import { Icone } from '../icones.tsx';
import { Planta } from './Planta.tsx';

interface Props {
  id: string;
  evento: Evento;
  itens: Item[];
  erros: number;
}

const chave = (id: string) => `eventos-hotel-feitos-${id}`;

function lerFeitos(id: string): string[] {
  try {
    const lido = JSON.parse(localStorage.getItem(chave(id)) ?? '[]') as unknown;
    return Array.isArray(lido) ? lido.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Muda quando o item muda. Assim, algo já marcado volta a ficar pendente se o layout mudar. */
const assinatura = ({ item, cadeiras }: ItemDaFolha) =>
  [item.rotulo, item.movelId, item.x.toFixed(2), item.y.toFixed(2), Math.round(item.rotacao), cadeiras].join('|');

/** O que a equipe de montagem recebe: planta, quantidades e passo a passo. */
export function Montagem({ id, evento, itens, erros }: Props) {
  const palco = useRef<Konva.Stage>(null);
  const [celular, setCelular] = useState(false);
  const [copiado, setCopiado] = useState<'sim' | 'falhou' | ''>('');
  const [feitos, setFeitos] = useState(() => lerFeitos(id));

  useEffect(() => {
    try {
      localStorage.setItem(chave(id), JSON.stringify(feitos));
    } catch {
      // Sem espaço no navegador: a lista continua funcionando até fechar a página.
    }
  }, [id, feitos]);
  useEffect(() => {
    if (!copiado) return;
    const relogio = setTimeout(() => setCopiado(''), 2500);
    return () => clearTimeout(relogio);
  }, [copiado]);

  const folha = montarFolha(evento, itens);
  const quando = [dataPorExtenso(evento.data), evento.horario && `montar até ${evento.horario}`].filter(Boolean).join(' · ');
  const grupos = [
    {
      titulo: 'Coloque as estruturas',
      linhas: folha.estruturas.map((l) => ({
        id: assinatura(l),
        nome: l.item.rotulo,
        detalhe: `Centro a ${textoDasDistancias(l.distancias)}`,
      })),
    },
    {
      titulo: 'Posicione as mesas e cadeiras',
      linhas: folha.mesas.map((l) => ({
        id: assinatura(l),
        nome: `${l.item.rotulo} · ${l.cadeiras ? `${l.cadeiras} cadeiras` : 'sem cadeiras'}`,
        detalhe: `${l.movel.nome}. Centro a ${textoDasDistancias(l.distancias)}`,
      })),
    },
    {
      titulo: 'Monte as fileiras',
      linhas: folha.fileiras.map((f) => ({
        id: `${f.nome}|${f.blocos.join('+')}|${f.primeira.x.toFixed(2)}|${f.primeira.y.toFixed(2)}`,
        nome: `${f.nome} · ${f.cadeiras} cadeiras`,
        detalhe: `${f.blocos.length > 1 ? `Blocos de ${f.blocos.join(' + ')}, com corredor entre eles` : 'Um bloco só'}. 1ª cadeira da esquerda: centro a ${textoDasDistancias(f.distancias)}`,
      })),
    },
    {
      titulo: 'Confira no final',
      linhas: [
        { id: 'portas', nome: 'Portas e corredores livres', detalhe: 'Nada pode ficar na frente das portas' },
        { id: `cadeiras|${folha.totalCadeiras}`, nome: `${folha.totalCadeiras} cadeiras no total`, detalhe: 'Conte antes de terminar' },
        { id: 'alinhado', nome: 'Móveis alinhados e firmes', detalhe: 'Veja se nada está balançando' },
      ],
    },
  ].filter((g) => g.linhas.length > 0);

  const ids = grupos.flatMap((g) => g.linhas.map((l) => l.id));
  const prontos = ids.filter((x) => feitos.includes(x)).length;
  const marcar = (x: string) => setFeitos((f) => (f.includes(x) ? f.filter((y) => y !== x) : [...f, x]));

  const copiar = async () => {
    setCopiado((await copiarTexto(textoDaMontagem(evento, itens, erros))) ? 'sim' : 'falhou');
  };

  return (
    <div className="montagem">
      <div className="montagem-acoes">
        <div className="alternar" role="group" aria-label="Ver como">
          <button type="button" aria-pressed={!celular} onClick={() => setCelular(false)}>
            <Icone nome="papel" /> Folha
          </button>
          <button type="button" aria-pressed={celular} onClick={() => setCelular(true)}>
            <Icone nome="celular" /> No celular
          </button>
        </div>
        <button type="button" onClick={() => void copiar()}>
          <Icone nome={copiado === 'sim' ? 'certo' : 'copiar'} />
          <span aria-live="polite">
            {copiado === 'sim' ? 'Copiado' : copiado === 'falhou' ? 'Não deu pra copiar' : 'Copiar texto pro WhatsApp'}
          </span>
        </button>
        <button type="button" onClick={() => palco.current && exportarImagem(palco.current, evento, itens, erros)}>
          <Icone nome="baixar" /> Baixar imagem
        </button>
        <button
          type="button"
          className="principal"
          onClick={() => {
            // Na impressão, sempre sai a folha, mesmo vendo no formato do celular.
            setCelular(false);
            setTimeout(() => window.print(), 300);
          }}
        >
          <Icone nome="imprimir" /> Imprimir ou salvar PDF
        </button>
      </div>

      <div className={celular ? 'aparelho' : 'folha-base'}>
        <article className="folha">
          <header>
            <div>
              <small>Folha de montagem</small>
              <h1>{evento.nome}</h1>
              <p>{[evento.sala.nome, `${evento.pessoas} pessoas`].filter(Boolean).join(' · ')}</p>
            </div>
            {quando && <p className="quando">{quando}</p>}
          </header>

          {erros > 0 && (
            <p className="faixa erro">
              <span>Atenção: este layout ainda tem {erros} ponto(s) pra corrigir. Fale com quem organizou antes de montar.</span>
            </p>
          )}

          {itens.length === 0 ? (
            <p className="folha-vazia">Ainda não há nada pra montar. Volte pra Planta e gere um layout.</p>
          ) : (
            <>
              <section className="separar" aria-label="O que separar">
                {folha.separar.map((s) => (
                  <div key={s.nome}>
                    <strong>{s.quantidade}</strong>
                    <span>
                      {s.nome}
                      {s.alugar > 0 && <em className="alugar"> alugar {s.alugar}</em>}
                    </span>
                  </div>
                ))}
              </section>

              <div className="folha-planta">
                <Planta key={String(celular)} evento={evento} itens={itens} palcoRef={palco} somenteVer />
              </div>

              {folha.resumoDasMesas.some((r) => r.cadeiras > 0) && (
                <section>
                  <h2>Cadeiras por mesa</h2>
                  <ul className="por-mesa">
                    {folha.resumoDasMesas.map((r) => (
                      <li key={`${r.nome}-${r.cadeiras}`}>
                        <b>{r.mesas}x</b> {r.nome} {r.cadeiras ? <>com <b>{r.cadeiras} cadeiras</b></> : 'sem cadeiras'}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {evento.recado && (
                <section className="recado">
                  <h2>Recado</h2>
                  <p>{evento.recado}</p>
                </section>
              )}

              <section>
                <h2>
                  Passo a passo
                  <small>
                    {prontos} de {ids.length} prontos
                  </small>
                </h2>
                <progress value={prontos} max={ids.length} aria-label="Andamento da montagem" />
                <p className="dica">Os números das paredes estão na planta. Meça sempre até o centro do móvel.</p>
                {grupos.map((grupo, i) => (
                  <div className="passo" key={grupo.titulo}>
                    <h3>
                      {i + 1}. {grupo.titulo}
                    </h3>
                    <ul>
                      {grupo.linhas.map((linha) => (
                        <li key={linha.id}>
                          <label data-feito={feitos.includes(linha.id)}>
                            <input type="checkbox" checked={feitos.includes(linha.id)} onChange={() => marcar(linha.id)} />
                            <span>
                              <b>{linha.nome}</b>
                              <small>{linha.detalhe}</small>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            </>
          )}
          <footer>Versão de {new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Se o layout mudar, peça uma folha nova.</footer>
        </article>
      </div>
    </div>
  );
}
