import type { Evento, Item, Lado } from '../../compartilhado/tipos.ts';
import { Icone, type NomeDoIcone } from '../icones.tsx';
import type { Selecao } from './Planta.tsx';

const LADOS: Record<Exclude<Lado, 'nenhum'>, string> = {
  volta: 'Em volta',
  meia_lua: 'Meia-lua',
  cima: 'De um lado',
  baixo: 'Do outro lado',
  cima_e_baixo: 'Dos dois lados',
};

export interface AcoesDoLayout {
  girar: () => void;
  travar: () => void;
  duplicar: () => void;
  remover: () => void;
  mudarCadeiras: (quantas: number) => void;
  mudarLado: (lado: Lado) => void;
  alinhar: (eixo: 'x' | 'y') => void;
  distribuir: () => void;
}

interface Props {
  evento: Evento;
  escolhidos: Item[];
  selecao: Selecao;
  bloqueado: boolean;
  editandoSala: boolean;
  acoes: AcoesDoLayout;
  aoAdicionar: (movelId: string) => void;
  aoTerminarSala: () => void;
}

function Botao({ icone, nome, aoClicar, ativo }: { icone: NomeDoIcone; nome: string; aoClicar: () => void; ativo?: boolean }) {
  return (
    <button type="button" className="so-icone" aria-label={nome} title={nome} aria-pressed={ativo} onClick={aoClicar}>
      <Icone nome={icone} />
    </button>
  );
}

export function Ferramentas({ evento, escolhidos, selecao, bloqueado, editandoSala, acoes, ...props }: Props) {
  if (editandoSala) {
    return (
      <div className="ferramentas">
        <p>
          <b>Desenhando o salão.</b> Círculo: move o canto. Losango: curva a parede. Clique duas vezes no losango pra criar um canto, ou no círculo pra remover.
        </p>
        <button type="button" className="principal" onClick={props.aoTerminarSala}>
          Concluir
        </button>
      </div>
    );
  }

  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const mesas = escolhidos.filter((i) => (moveis.get(i.movelId)?.lugares ?? 0) > 0);
  const todosTravados = escolhidos.length > 0 && escolhidos.every((i) => i.travado);
  const redondas = mesas.length > 0 && mesas.every((i) => moveis.get(i.movelId)?.categoria === 'mesa_redonda');
  const retangulares = mesas.length > 0 && mesas.every((i) => moveis.get(i.movelId)?.categoria === 'mesa_retangular');
  const lados: (keyof typeof LADOS)[] = redondas ? ['volta', 'meia_lua'] : retangulares ? ['cima_e_baixo', 'cima', 'baixo', 'volta'] : [];
  const mesmoLado = new Set(mesas.map((i) => i.lado)).size === 1 ? mesas[0]!.lado : '';
  const mesmasCadeiras = new Set(mesas.map((i) => i.cadeiras)).size === 1 ? mesas[0]!.cadeiras : null;
  const peca =
    selecao.tipo === 'porta'
      ? evento.portas.find((p) => p.id === selecao.id)
      : selecao.tipo === 'fixo'
        ? evento.fixos.find((f) => f.id === selecao.id)
        : undefined;

  return (
    <div className="ferramentas" role="toolbar" aria-label="Ferramentas da planta">
      <select aria-label="Colocar um móvel" value="" disabled={bloqueado} onChange={(e) => props.aoAdicionar(e.target.value)}>
        <option value="" disabled>
          + Colocar móvel
        </option>
        {evento.moveis.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nome}
          </option>
        ))}
      </select>

      {escolhidos.length > 0 && !bloqueado && (
        <>
          <strong>{escolhidos.length === 1 ? escolhidos[0]!.rotulo : `${escolhidos.length} itens`}</strong>
          {mesas.length > 0 && (
            <span className="contador">
              <button type="button" aria-label="Tirar uma cadeira" onClick={() => acoes.mudarCadeiras(-1)}>
                −
              </button>
              <span>{mesmasCadeiras === null ? 'cadeiras' : `${mesmasCadeiras} cad.`}</span>
              <button type="button" aria-label="Colocar uma cadeira" onClick={() => acoes.mudarCadeiras(1)}>
                +
              </button>
            </span>
          )}
          {lados.length > 0 && (
            <select aria-label="Onde ficam as cadeiras" value={mesmoLado} onChange={(e) => acoes.mudarLado(e.target.value as Lado)}>
              {!lados.some((l) => l === mesmoLado) && (
                <option value={mesmoLado} disabled>
                  Cadeiras
                </option>
              )}
              {lados.map((l) => (
                <option key={l} value={l}>
                  {LADOS[l]}
                </option>
              ))}
            </select>
          )}
          <span className="grupo">
            <Botao icone="girar" nome="Girar 15 graus (R)" aoClicar={acoes.girar} />
            <Botao icone="copiar" nome="Duplicar (Ctrl+D)" aoClicar={acoes.duplicar} />
            <Botao icone={todosTravados ? 'travar' : 'destravar'} nome={todosTravados ? 'Destravar' : 'Travar no lugar'} ativo={todosTravados} aoClicar={acoes.travar} />
            {escolhidos.length > 1 && (
              <>
                <Botao icone="alinharX" nome="Alinhar na vertical" aoClicar={() => acoes.alinhar('x')} />
                <Botao icone="alinharY" nome="Alinhar na horizontal" aoClicar={() => acoes.alinhar('y')} />
              </>
            )}
            {escolhidos.length > 2 && <Botao icone="distribuir" nome="Deixar espaços iguais" aoClicar={acoes.distribuir} />}
            <Botao icone="remover" nome="Remover (Delete)" aoClicar={acoes.remover} />
          </span>
        </>
      )}

      {peca && !bloqueado && (
        <>
          <strong>{peca.nome}</strong>
          <span className="dica">{selecao.tipo === 'porta' ? 'Arraste pela parede.' : 'Arraste pra qualquer lugar.'}</span>
          <span className="grupo">
            {selecao.tipo === 'fixo' && <Botao icone="girar" nome="Girar 15 graus (R)" aoClicar={acoes.girar} />}
            <Botao icone="remover" nome="Remover (Delete)" aoClicar={acoes.remover} />
          </span>
        </>
      )}

      {escolhidos.length === 0 && !peca && (
        <span className="dica">Arraste móveis, pilares e portas. Arraste no vazio pra escolher vários, e use o botão direito pra mover a planta.</span>
      )}
    </div>
  );
}
