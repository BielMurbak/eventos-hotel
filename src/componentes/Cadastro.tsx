import { useEffect, useState, type ReactNode } from 'react';
import { area } from '../../compartilhado/geometria.ts';
import { NOMES_TIPO } from '../../compartilhado/padroes.ts';
import { CATEGORIAS, TIPOS_EVENTO, type Evento, type Movel, type Ponto, type TipoEvento } from '../../compartilhado/tipos.ts';

const NOMES_CATEGORIA: Record<Movel['categoria'], string> = {
  mesa_redonda: 'Mesa redonda',
  mesa_retangular: 'Mesa retangular',
  cadeira: 'Cadeira',
  estrutura: 'Estrutura',
};

const novoId = (prefixo: string) => `${prefixo}-${crypto.randomUUID().slice(0, 8)}`;

interface NumeroProps {
  rotulo: string;
  valor: number;
  aoMudar: (valor: number) => void;
  passo?: number;
  minimo?: number;
}

/** Campo de número que deixa apagar e digitar com vírgula sem perder o valor. */
function Numero({ rotulo, valor, aoMudar, passo = 1, minimo = 0 }: NumeroProps) {
  const [texto, setTexto] = useState(String(valor).replace('.', ','));
  const ler = (t: string) => {
    const n = Number(t.trim().replace(',', '.'));
    if (t.trim() === '' || !Number.isFinite(n) || n < minimo) return null;
    return Number.isInteger(passo) ? Math.round(n) : n;
  };
  useEffect(() => {
    setTexto((atual) => (ler(atual) === valor ? atual : String(valor).replace('.', ',')));
    // Só acompanha mudanças que vêm de fora (ex.: arrastar um canto).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <input
        inputMode={Number.isInteger(passo) ? 'numeric' : 'decimal'}
        value={texto}
        aria-invalid={ler(texto) === null}
        onChange={(e) => {
          setTexto(e.target.value);
          const n = ler(e.target.value);
          if (n !== null) aoMudar(n);
        }}
        onBlur={() => setTexto(String(valor).replace('.', ','))}
      />
    </label>
  );
}

function Texto({ rotulo, valor, aoMudar }: { rotulo: string; valor: string; aoMudar: (v: string) => void }) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <input value={valor} maxLength={60} onChange={(e) => aoMudar(e.target.value)} />
    </label>
  );
}

function Secao({ titulo, resumo, aberta = false, children }: { titulo: string; resumo?: string; aberta?: boolean; children: ReactNode }) {
  return (
    <details className="secao" open={aberta}>
      <summary>
        <strong>{titulo}</strong>
        {resumo && <small>{resumo}</small>}
      </summary>
      <div className="secao-corpo">{children}</div>
    </details>
  );
}

interface Props {
  evento: Evento;
  bloqueado: boolean;
  editandoSala: boolean;
  aoMudar: (evento: Evento) => void;
  aoEditarSala: (editando: boolean) => void;
}

export function Cadastro({ evento, bloqueado, editandoSala, aoMudar, aoEditarSala }: Props) {
  const mudar = (parte: Partial<Evento>) => aoMudar({ ...evento, ...parte });
  const trocar = <T,>(lista: T[], i: number, parte: Partial<T>) => lista.map((x, k) => (k === i ? { ...x, ...parte } : x));
  const tirar = <T,>(lista: T[], i: number) => lista.filter((_, k) => k !== i);
  const { pontos } = evento.sala;

  const mudarPontos = (novos: Ponto[], portas = evento.portas) =>
    mudar({ sala: { ...evento.sala, pontos: novos }, portas: portas.map((p) => ({ ...p, parede: Math.min(p.parede, novos.length - 1) })) });

  /** Divide a parede i no meio. As portas continuam no mesmo lugar. */
  const dividirParede = (i: number) => {
    const a = pontos[i]!;
    const b = pontos[(i + 1) % pontos.length]!;
    const metade = Math.hypot(b.x - a.x, b.y - a.y) / 2;
    const portas = evento.portas.map((p) => {
      if (p.parede > i) return { ...p, parede: p.parede + 1 };
      if (p.parede === i && p.posicao > metade) return { ...p, parede: i + 1, posicao: p.posicao - metade };
      return p;
    });
    mudarPontos([...pontos.slice(0, i + 1), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ...pontos.slice(i + 1)], portas);
  };

  /** Tira um canto e junta as duas paredes dele, acertando as portas. */
  const tirarCanto = (k: number) => {
    const ultima = pontos.length - 2;
    const canto = pontos[k]!;
    const anterior = pontos[(k - 1 + pontos.length) % pontos.length]!;
    const antes = Math.hypot(canto.x - anterior.x, canto.y - anterior.y);
    const portas = evento.portas.map((p) => {
      if (p.parede === k) return { ...p, parede: k === 0 ? ultima : k - 1, posicao: p.posicao + antes };
      return p.parede > k ? { ...p, parede: p.parede - 1 } : p;
    });
    mudarPontos(tirar(pontos, k), portas);
  };

  return (
    <fieldset className="cadastro" disabled={bloqueado}>
      <Secao titulo="Evento" aberta>
        <Texto rotulo="Nome do evento" valor={evento.nome} aoMudar={(nome) => mudar({ nome })} />
        <label className="campo">
          <span>Formato</span>
          <select value={evento.tipo} onChange={(e) => mudar({ tipo: e.target.value as TipoEvento })}>
            {TIPOS_EVENTO.map((t) => (
              <option key={t} value={t}>
                {NOMES_TIPO[t]}
              </option>
            ))}
          </select>
        </label>
        <div className="linha">
          <Numero
            rotulo="Pessoas"
            valor={evento.pessoas}
            minimo={1}
            aoMudar={(pessoas) =>
              // Os lugares acompanham as pessoas enquanto forem iguais.
              mudar({ pessoas, lugaresSentados: evento.lugaresSentados === evento.pessoas ? pessoas : evento.lugaresSentados })
            }
          />
          <Numero rotulo="Lugares sentados" valor={evento.lugaresSentados} aoMudar={(lugaresSentados) => mudar({ lugaresSentados })} />
        </div>
        <label className="campo">
          <span>O que o cliente quer</span>
          <textarea
            rows={4}
            maxLength={2000}
            value={evento.pedido}
            placeholder="Ex.: palco no fundo, corredor central e buffet perto da cozinha"
            onChange={(e) => mudar({ pedido: e.target.value })}
          />
        </label>
      </Secao>

      <Secao titulo="Sala" resumo={`${area(pontos).toFixed(0)} m², ${pontos.length} cantos`}>
        <Texto rotulo="Nome da sala" valor={evento.sala.nome} aoMudar={(nome) => mudar({ sala: { ...evento.sala, nome } })} />
        <div className="botoes">
          <button type="button" onClick={() => mudarPontos([{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 15, y: 10 }, { x: 0, y: 10 }])}>
            Retangular
          </button>
          <button
            type="button"
            onClick={() => mudarPontos([{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 9 }, { x: 12, y: 9 }, { x: 12, y: 15 }, { x: 0, y: 15 }])}
          >
            Em L
          </button>
          <button type="button" aria-pressed={editandoSala} onClick={() => aoEditarSala(!editandoSala)}>
            {editandoSala ? 'Parar de arrastar' : 'Arrastar cantos'}
          </button>
        </div>
        <p className="dica">Cantos em metros, na ordem das paredes. Use "+" pra dividir uma parede e criar um recorte.</p>
        {pontos.map((p, i) => (
          <div className="linha compacta" key={i}>
            <b>{i + 1}</b>
            <Numero rotulo="x" passo={0.1} minimo={-200} valor={p.x} aoMudar={(x) => mudarPontos(trocar(pontos, i, { x }))} />
            <Numero rotulo="y" passo={0.1} minimo={-200} valor={p.y} aoMudar={(y) => mudarPontos(trocar(pontos, i, { y }))} />
            <button type="button" aria-label={`Dividir a parede ${i + 1}`} disabled={pontos.length >= 40} onClick={() => dividirParede(i)}>
              +
            </button>
            <button type="button" aria-label={`Remover o canto ${i + 1}`} disabled={pontos.length <= 3} onClick={() => tirarCanto(i)}>
              ×
            </button>
          </div>
        ))}
      </Secao>

      <Secao titulo="Portas" resumo={String(evento.portas.length)}>
        {evento.portas.map((porta, i) => {
          const salvar = (parte: Partial<typeof porta>) => mudar({ portas: trocar(evento.portas, i, parte) });
          return (
            <div className="cartao" key={porta.id}>
              <div className="linha">
                <Texto rotulo="Nome" valor={porta.nome} aoMudar={(nome) => salvar({ nome })} />
                <button type="button" aria-label={`Remover ${porta.nome}`} onClick={() => mudar({ portas: tirar(evento.portas, i) })}>
                  ×
                </button>
              </div>
              <div className="linha">
                <label className="campo">
                  <span>Parede</span>
                  <select value={porta.parede} onChange={(e) => salvar({ parede: Number(e.target.value) })}>
                    {pontos.map((_, k) => (
                      <option key={k} value={k}>
                        {k + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <Numero rotulo="Centro a (m)" passo={0.1} valor={porta.posicao} aoMudar={(posicao) => salvar({ posicao })} />
              </div>
              <div className="linha">
                <Numero rotulo="Largura" passo={0.1} minimo={0.1} valor={porta.largura} aoMudar={(largura) => salvar({ largura })} />
                <Numero rotulo="Área livre" passo={0.1} valor={porta.livre} aoMudar={(livre) => salvar({ livre })} />
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => mudar({ portas: [...evento.portas, { id: novoId('porta'), nome: 'Nova porta', parede: 0, posicao: 1, largura: 1, livre: 1.2 }] })}
        >
          Adicionar porta
        </button>
      </Secao>

      <Secao titulo="Pilares e itens fixos" resumo={String(evento.fixos.length)}>
        {evento.fixos.map((fixo, i) => {
          const salvar = (parte: Partial<typeof fixo>) => mudar({ fixos: trocar(evento.fixos, i, parte) });
          return (
            <div className="cartao" key={fixo.id}>
              <div className="linha">
                <Texto rotulo="Nome" valor={fixo.nome} aoMudar={(nome) => salvar({ nome })} />
                <button type="button" aria-label={`Remover ${fixo.nome}`} onClick={() => mudar({ fixos: tirar(evento.fixos, i) })}>
                  ×
                </button>
              </div>
              <div className="linha">
                <Numero rotulo="Centro x" passo={0.1} minimo={-200} valor={fixo.x} aoMudar={(x) => salvar({ x })} />
                <Numero rotulo="Centro y" passo={0.1} minimo={-200} valor={fixo.y} aoMudar={(y) => salvar({ y })} />
              </div>
              <div className="linha">
                <Numero rotulo="Largura" passo={0.1} minimo={0.05} valor={fixo.largura} aoMudar={(largura) => salvar({ largura })} />
                <Numero rotulo="Profundidade" passo={0.1} minimo={0.05} valor={fixo.profundidade} aoMudar={(profundidade) => salvar({ profundidade })} />
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => mudar({ fixos: [...evento.fixos, { id: novoId('fixo'), nome: 'Pilar', x: 2, y: 2, largura: 0.5, profundidade: 0.5 }] })}
        >
          Adicionar item fixo
        </button>
      </Secao>

      <Secao titulo="Móveis e estoque" resumo={`${evento.moveis.length} tipos`}>
        {evento.moveis.map((movel, i) => {
          const salvar = (parte: Partial<Movel>) => mudar({ moveis: trocar(evento.moveis, i, parte) });
          const mesa = movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular';
          return (
            <div className="cartao" key={movel.id}>
              <div className="linha">
                <Texto rotulo={NOMES_CATEGORIA[movel.categoria]} valor={movel.nome} aoMudar={(nome) => salvar({ nome })} />
                <button
                  type="button"
                  aria-label={`Remover ${movel.nome}`}
                  disabled={evento.moveis.length <= 1}
                  onClick={() => mudar({ moveis: tirar(evento.moveis, i) })}
                >
                  ×
                </button>
              </div>
              <div className="linha">
                {movel.categoria === 'mesa_redonda' ? (
                  <Numero
                    rotulo="Diâmetro"
                    passo={0.1}
                    minimo={0.1}
                    valor={movel.largura}
                    aoMudar={(v) => salvar({ largura: v, profundidade: v })}
                  />
                ) : (
                  <>
                    <Numero rotulo="Largura" passo={0.1} minimo={0.1} valor={movel.largura} aoMudar={(largura) => salvar({ largura })} />
                    <Numero rotulo="Profund." passo={0.1} minimo={0.1} valor={movel.profundidade} aoMudar={(profundidade) => salvar({ profundidade })} />
                  </>
                )}
                <Numero rotulo="Estoque" valor={movel.estoque} aoMudar={(estoque) => salvar({ estoque })} />
              </div>
              {mesa && <Numero rotulo="Máximo de cadeiras por mesa" valor={movel.lugares} aoMudar={(lugares) => salvar({ lugares })} />}
              {movel.categoria !== 'cadeira' && (
                <Numero rotulo="Quantos são obrigatórios" valor={movel.obrigatorio} aoMudar={(obrigatorio) => salvar({ obrigatorio })} />
              )}
              {movel.categoria === 'estrutura' && (
                <label className="marcar">
                  <input type="checkbox" checked={movel.circulavel} onChange={(e) => salvar({ circulavel: e.target.checked })} />
                  Dá pra andar por cima (pista, tapete)
                </label>
              )}
            </div>
          );
        })}
        <label className="campo">
          <span>Adicionar móvel</span>
          <select
            value=""
            onChange={(e) => {
              const categoria = e.target.value as Movel['categoria'];
              const mesa = categoria === 'mesa_redonda' || categoria === 'mesa_retangular';
              const lado = categoria === 'cadeira' ? 0.5 : 1.5;
              mudar({
                moveis: [
                  ...evento.moveis,
                  {
                    id: novoId('movel'),
                    nome: NOMES_CATEGORIA[categoria],
                    categoria,
                    largura: lado,
                    profundidade: categoria === 'mesa_retangular' ? 0.8 : lado,
                    lugares: mesa ? 6 : 0,
                    estoque: 10,
                    circulavel: false,
                    obrigatorio: 0,
                  },
                ],
              });
            }}
          >
            <option value="" disabled>
              Escolha o tipo
            </option>
            {CATEGORIAS.map((c) => (
              <option key={c} value={c}>
                {NOMES_CATEGORIA[c]}
              </option>
            ))}
          </select>
        </label>
      </Secao>

      <Secao titulo="Distâncias" resumo="em metros">
        <Numero rotulo="Passagem entre mesas" passo={0.05} valor={evento.regras.corredor} aoMudar={(corredor) => mudar({ regras: { ...evento.regras, corredor } })} />
        <Numero
          rotulo="Corredor ligando as portas"
          passo={0.05}
          minimo={0.4}
          valor={evento.regras.corredorPrincipal}
          aoMudar={(corredorPrincipal) => mudar({ regras: { ...evento.regras, corredorPrincipal } })}
        />
        <Numero
          rotulo="Espaço da cadeira ocupada"
          passo={0.05}
          minimo={0.3}
          valor={evento.regras.espacoCadeira}
          aoMudar={(espacoCadeira) => mudar({ regras: { ...evento.regras, espacoCadeira } })}
        />
        <p className="dica">São valores de exemplo. Quem define os oficiais é o responsável técnico, seguindo os bombeiros do estado.</p>
      </Secao>
    </fieldset>
  );
}
