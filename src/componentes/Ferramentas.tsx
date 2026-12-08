import { useEffect, useState } from 'react';
import { podeRedimensionar } from '../../compartilhado/edicao.ts';
import { fica } from '../../compartilhado/cena.ts';
import { alturaDoFixo, desceDoFixo, noTamanho, podeGirar } from '../../compartilhado/geometria.ts';
import { ROTULO_DA_ALTURA } from '../../compartilhado/padroes.ts';
import { lerNumero } from './Campos.tsx';
import type { Evento, Fixo, Item, Lado, SentidoDoDesnivel } from '../../compartilhado/tipos.ts';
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
  /** Gira 15 graus (ou o que vier). Vários itens giram em volta do centro comum. */
  girar: (graus?: number) => void;
  /** Tamanho exato da peça escolhida, em metros. */
  mudarTamanho: (largura: number, profundidade: number) => void;
  /** Ângulo exato, em graus. */
  mudarGiro: (graus: number) => void;
  travar: () => void;
  /** Liga ou desliga "fica no lugar ao gerar de novo". */
  manter: () => void;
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
  /** Muda medidas, altura e sentido do pilar, escada ou desnível escolhido. */
  aoMudarFixo: (id: string, parte: Partial<Fixo>) => void;
}

/**
 * Campo de número que só aplica ao apertar Enter ou sair do campo,
 * pra não mudar a planta a cada tecla.
 */
function CampoDeNumero({
  nome,
  valor,
  unidade,
  minimo = -100000,
  maximo = 100000,
  aoMudar,
}: {
  nome: string;
  valor: number;
  unidade: string;
  minimo?: number;
  maximo?: number;
  aoMudar: (v: number) => void;
}) {
  const mostrar = (v: number) => (Math.round(v * 100) / 100).toString().replace('.', ',');
  const [texto, setTexto] = useState(mostrar(valor));
  useEffect(() => setTexto(mostrar(valor)), [valor]);
  const aplicar = () => {
    // Em metros, "50 cm" ou "50" (quando 50 m não cabe) viram 0,5 m.
    const v = lerNumero(texto, { minimo, maximo, unidade });
    if (v === null) setTexto(mostrar(valor));
    else if (v !== valor) aoMudar(v);
  };
  return (
    <label className="campo-numero" title={nome}>
      <span>{nome}</span>
      <input
        inputMode="decimal"
        aria-label={nome}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setTexto(mostrar(valor));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <small>{unidade}</small>
    </label>
  );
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
  const todosFicam = escolhidos.length > 0 && escolhidos.every(fica);
  const redondas = mesas.length > 0 && mesas.every((i) => moveis.get(i.movelId)?.categoria === 'mesa_redonda');
  const retangulares = mesas.length > 0 && mesas.every((i) => moveis.get(i.movelId)?.categoria === 'mesa_retangular');
  const lados: (keyof typeof LADOS)[] = redondas ? ['volta', 'meia_lua'] : retangulares ? ['cima_e_baixo', 'cima', 'baixo', 'volta'] : [];
  const mesmoLado = new Set(mesas.map((i) => i.lado)).size === 1 ? mesas[0]!.lado : '';
  // Só uma peça escolhida: dá pra digitar o tamanho e o ângulo exatos.
  const unico = escolhidos.length === 1 && !escolhidos[0]!.travado ? escolhidos[0]! : null;
  const movelDoUnico = unico ? moveis.get(unico.movelId) : undefined;
  const medidas = unico && movelDoUnico ? noTamanho(unico, movelDoUnico) : undefined;
  const algumGira = escolhidos.some((i) => !i.travado && podeGirar(i, moveis.get(i.movelId)));
  const mesmasCadeiras = new Set(mesas.map((i) => i.cadeiras)).size === 1 ? mesas[0]!.cadeiras : null;
  const fixo = selecao.tipo === 'fixo' ? evento.fixos.find((f) => f.id === selecao.id) : undefined;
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
          {unico && medidas && podeRedimensionar(medidas) && (
            <span className="campos-da-peca">
              <CampoDeNumero nome="Largura" valor={medidas.largura} unidade="m" minimo={0.2} aoMudar={(v) => acoes.mudarTamanho(v, medidas.profundidade)} />
              <CampoDeNumero nome="Fundo" valor={medidas.profundidade} unidade="m" minimo={0.2} aoMudar={(v) => acoes.mudarTamanho(medidas.largura, v)} />
            </span>
          )}
          {unico && podeGirar(unico, movelDoUnico) && (
            <span className="campos-da-peca">
              <CampoDeNumero nome="Giro" valor={unico.rotacao} unidade="°" aoMudar={acoes.mudarGiro} />
            </span>
          )}
          <span className="grupo">
            {algumGira && <Botao icone="girar" nome={escolhidos.length > 1 ? 'Girar juntos 15 graus (R)' : 'Girar 15 graus (R)'} aoClicar={() => acoes.girar()} />}
            <Botao icone="copiar" nome="Duplicar (Ctrl+D)" aoClicar={acoes.duplicar} />
            <Botao
              icone="alfinete"
              nome={todosFicam ? 'Fica no lugar ao gerar. Clique pra deixar o gerador mexer.' : 'Manter no lugar ao gerar'}
              ativo={todosFicam}
              aoClicar={acoes.manter}
            />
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
          {fixo ? (
            <>
              {fixo.tipo === 'desnivel' && (
                <select aria-label="O piso sobe ou desce" value={desceDoFixo(fixo) ? 'desce' : 'sobe'} onChange={(e) => props.aoMudarFixo(fixo.id, { sentido: e.target.value as SentidoDoDesnivel, corrimao: undefined })}>
                  <option value="sobe">Piso sobe</option>
                  <option value="desce">Piso desce</option>
                </select>
              )}
              <span className="campos-da-peca">
                <CampoDeNumero nome={fixo.redondo ? 'Diâmetro' : 'Largura'} valor={fixo.largura} unidade="m" minimo={0.05} maximo={100} aoMudar={(largura) => props.aoMudarFixo(fixo.id, { largura })} />
                {!fixo.redondo && <CampoDeNumero nome="Fundo" valor={fixo.profundidade} unidade="m" minimo={0.05} maximo={100} aoMudar={(profundidade) => props.aoMudarFixo(fixo.id, { profundidade })} />}
                {ROTULO_DA_ALTURA[fixo.tipo] && (
                  <CampoDeNumero
                    nome={desceDoFixo(fixo) ? 'Desce' : fixo.tipo === 'escada' ? 'Sobe' : 'Altura'}
                    valor={alturaDoFixo(fixo)}
                    unidade="m"
                    minimo={0.05}
                    maximo={fixo.tipo === 'escada' ? 6 : 4}
                    aoMudar={(altura) => props.aoMudarFixo(fixo.id, { altura })}
                  />
                )}
              </span>
            </>
          ) : (
            <span className="dica">Arraste pela parede.</span>
          )}
          <span className="grupo">
            {selecao.tipo === 'fixo' && !(peca as { redondo?: boolean }).redondo && <Botao icone="girar" nome="Girar 15 graus (R)" aoClicar={() => acoes.girar()} />}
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
