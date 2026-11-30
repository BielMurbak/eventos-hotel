import { useState } from 'react';
import { dividirParede, mudarCantos, tirarCanto, trocarSala } from '../../compartilhado/edicao.ts';
import { escolher, sugerirEscolha } from '../../compartilhado/escolha.ts';
import { area, contorno, limites, paredesDaSala } from '../../compartilhado/geometria.ts';
import { desenhoDaSala, emMetros } from '../../compartilhado/montagem.ts';
import { aplicarSugestoes, DESCRICOES_TIPO, NOMES_TIPO } from '../../compartilhado/padroes.ts';
import { medidasIniciais, MODELOS_DE_SALA } from '../../compartilhado/salas.ts';
import { CATEGORIAS, PAPEIS, TIPOS_EVENTO, type Evento, type Item, type Movel, type TipoEvento } from '../../compartilhado/tipos.ts';
import { Icone } from '../icones.tsx';
import { Marcar, Numero, Secao, Texto } from './Campos.tsx';
import { EscolhaDeMesas } from './EscolhaDeMesas.tsx';
import type { Selecao } from './Planta.tsx';

const NOMES_CATEGORIA: Record<Movel['categoria'], string> = {
  mesa_redonda: 'Mesa redonda',
  mesa_retangular: 'Mesa retangular',
  cadeira: 'Cadeira',
  estrutura: 'Estrutura',
};
const NOMES_PAPEL: Record<Movel['papel'], string> = {
  nenhum: 'Outra',
  foco: 'Palco, telão ou mesa principal',
  comida: 'Buffet ou bar',
  pista: 'Pista de dança',
};

const ABAS = ['Evento', 'Salão', 'Móveis'] as const;
const novoId = (prefixo: string) => `${prefixo}-${crypto.randomUUID().slice(0, 8)}`;
const trocar = <T,>(lista: T[], i: number, parte: Partial<T>) => lista.map((x, k) => (k === i ? { ...x, ...parte } : x));
const tirar = <T,>(lista: T[], i: number) => lista.filter((_, k) => k !== i);

interface Props {
  evento: Evento;
  itens: Item[];
  bloqueado: boolean;
  editandoSala: boolean;
  selecao: Selecao;
  aoMudar: (evento: Evento, grupo?: string) => void;
  aoEditarSala: (editando: boolean) => void;
  aoSelecionar: (s: Selecao) => void;
}

export function Cadastro(props: Props) {
  const [aba, setAba] = useState<(typeof ABAS)[number]>('Evento');
  return (
    <aside className="cadastro">
      <div className="abas" role="tablist" aria-label="Cadastro">
        {ABAS.map((nome) => (
          <button key={nome} type="button" role="tab" aria-selected={aba === nome} onClick={() => setAba(nome)}>
            {nome}
          </button>
        ))}
      </div>
      <fieldset disabled={props.bloqueado} role="tabpanel">
        {aba === 'Evento' && <AbaEvento {...props} />}
        {aba === 'Salão' && <AbaSalao {...props} />}
        {aba === 'Móveis' && <AbaMoveis {...props} />}
      </fieldset>
    </aside>
  );
}

function AbaEvento({ evento, itens, aoMudar }: Props) {
  const mudar = (parte: Partial<Evento>, grupo: string) => aoMudar({ ...evento, ...parte }, grupo);
  return (
    <div className="painel">
      <Texto rotulo="Nome do evento" valor={evento.nome} maximo={100} aoMudar={(nome) => mudar({ nome }, 'nome')} />
      <div className="linha">
        <Texto rotulo="Data" tipo="date" valor={evento.data} aoMudar={(data) => mudar({ data }, 'data')} />
        <Texto rotulo="Montar até" tipo="time" valor={evento.horario} aoMudar={(horario) => mudar({ horario }, 'horario')} />
      </div>
      <label className="campo">
        <span>Formato</span>
        <select
          value={evento.tipo}
          onChange={(e) => {
            const tipo = e.target.value as TipoEvento;
            const novo = { ...evento, tipo, moveis: aplicarSugestoes(evento.moveis, tipo) };
            // Cada formato usa mesas diferentes, então a escolha recomeça com uma sugestão.
            aoMudar(evento.escolha ? escolher(novo, sugerirEscolha(novo)) : novo);
          }}
        >
          {TIPOS_EVENTO.map((t) => (
            <option key={t} value={t}>
              {NOMES_TIPO[t]}
            </option>
          ))}
        </select>
      </label>
      <p className="dica">{DESCRICOES_TIPO[evento.tipo]}</p>
      <div className="linha">
        <Numero
          rotulo="Pessoas"
          valor={evento.pessoas}
          minimo={1}
          maximo={3000}
          aoMudar={(pessoas) =>
            // Os lugares acompanham as pessoas enquanto forem iguais.
            mudar(
              { pessoas, lugaresSentados: !evento.escolha && evento.lugaresSentados === evento.pessoas ? pessoas : evento.lugaresSentados },
              'pessoas',
            )
          }
        />
        {!evento.escolha && (
          <Numero rotulo="Lugares sentados" valor={evento.lugaresSentados} maximo={3000} aoMudar={(lugaresSentados) => mudar({ lugaresSentados }, 'lugares')} />
        )}
      </div>
      <EscolhaDeMesas evento={evento} itens={itens} aoMudar={aoMudar} />
      <label className="campo">
        <span>O que o cliente quer</span>
        <textarea
          rows={4}
          maxLength={2000}
          value={evento.pedido}
          placeholder="Ex.: 15 mesas quadradas com 4 cadeiras, palco longe da entrada e buffet perto da cozinha"
          onChange={(e) => mudar({ pedido: e.target.value }, 'pedido')}
        />
      </label>

      <h3>Palco, buffet e outras estruturas</h3>
      <div className="estruturas">
        {evento.moveis.map((movel, i) => {
          const semCadeira = movel.categoria === 'estrutura' || (movel.categoria === 'mesa_redonda' && movel.lugares === 0);
          if (!semCadeira || movel.estoque === 0) return null;
          const quantidade = (obrigatorio: number) => mudar({ moveis: trocar(evento.moveis, i, { obrigatorio }) }, `estrutura-${movel.id}`);
          return (
            <div key={movel.id} className="estrutura" data-ativa={movel.obrigatorio > 0}>
              <span>{movel.nome}</span>
              <button type="button" aria-label={`Tirar ${movel.nome}`} disabled={movel.obrigatorio === 0} onClick={() => quantidade(movel.obrigatorio - 1)}>
                −
              </button>
              <b>{movel.obrigatorio}</b>
              <button
                type="button"
                aria-label={`Colocar ${movel.nome}`}
                disabled={movel.obrigatorio >= Math.min(movel.estoque, 50)}
                onClick={() => quantidade(movel.obrigatorio + 1)}
              >
                +
              </button>
            </div>
          );
        })}
      </div>

      <label className="campo">
        <span>Recado pra equipe de montagem</span>
        <textarea
          rows={2}
          maxLength={1000}
          value={evento.recado}
          placeholder="Ex.: usar toalhas brancas e testar o som às 17h"
          onChange={(e) => mudar({ recado: e.target.value }, 'recado')}
        />
      </label>
    </div>
  );
}

function AbaSalao({ evento, editandoSala, selecao, aoMudar, aoEditarSala, aoSelecionar }: Props) {
  const [modelo, setModelo] = useState<{ id: string; medidas: Record<string, number> } | null>(null);
  const escolhido = MODELOS_DE_SALA.find((m) => m.id === modelo?.id);
  const { pontos } = evento.sala;
  const b = limites(contorno(pontos));
  const meio = { x: Math.round((b.x0 + b.x1) * 5) / 10, y: Math.round((b.y0 + b.y1) * 5) / 10 };

  return (
    <div className="painel">
      <Texto rotulo="Nome do salão" valor={evento.sala.nome} maximo={100} aoMudar={(nome) => aoMudar({ ...evento, sala: { ...evento.sala, nome } }, 'sala-nome')} />

      <h3>Escolha o formato mais parecido</h3>
      <div className="formatos">
        {MODELOS_DE_SALA.map((m) => {
          const desenho = desenhoDaSala(m.desenhar(medidasIniciais(m)));
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={modelo?.id === m.id}
              onClick={() => {
                const medidas = medidasIniciais(m);
                setModelo({ id: m.id, medidas });
                aoMudar(trocarSala(evento, m.desenhar(medidas)));
              }}
            >
              <svg viewBox={desenho.caixa} aria-hidden="true">
                <path d={desenho.caminho} vectorEffect="non-scaling-stroke" />
              </svg>
              {m.nome}
            </button>
          );
        })}
      </div>
      {escolhido && modelo && (
        <div className="medidas">
          {escolhido.medidas.map((m) => (
            <Numero
              key={`${escolhido.id}-${m.id}`}
              rotulo={m.nome}
              passo={0.1}
              minimo={0.5}
              maximo={100}
              unidade="m"
              valor={modelo.medidas[m.id] ?? m.valor}
              aoMudar={(valor) => {
                const medidas = { ...modelo.medidas, [m.id]: valor };
                setModelo({ ...modelo, medidas });
                aoMudar(trocarSala(evento, escolhido.desenhar(medidas)), 'medidas');
              }}
            />
          ))}
        </div>
      )}

      <button type="button" className="largo" aria-pressed={editandoSala} onClick={() => aoEditarSala(!editandoSala)}>
        <Icone nome="planta" /> {editandoSala ? 'Concluir o desenho' : 'Desenhar no salão'}
      </button>
      <p className="dica">
        {area(contorno(pontos)).toFixed(0)} m². No modo de desenho, arraste os círculos pra mover os cantos e os losangos pra curvar as paredes.
      </p>

      <Secao titulo="Portas" resumo={String(evento.portas.length)} aberta>
        <p className="dica">Arraste as portas na planta. Elas só andam pelas paredes.</p>
        {evento.portas.map((porta, i) => {
          const salvar = (parte: Partial<typeof porta>, campo: string) =>
            aoMudar(mudarCantos(evento, pontos, trocar(evento.portas, i, parte)), `porta-${porta.id}-${campo}`);
          return (
            <div
              className="cartao"
              key={porta.id}
              data-ativo={selecao.tipo === 'porta' && selecao.id === porta.id}
              onFocus={() => aoSelecionar({ tipo: 'porta', id: porta.id })}
            >
              <div className="linha">
                <Texto rotulo="Nome" valor={porta.nome} aoMudar={(nome) => salvar({ nome }, 'nome')} />
                <button type="button" className="so-icone" aria-label={`Remover ${porta.nome}`} onClick={() => aoMudar({ ...evento, portas: tirar(evento.portas, i) })}>
                  <Icone nome="remover" />
                </button>
              </div>
              <div className="linha">
                <Numero rotulo="Largura" unidade="m" passo={0.1} minimo={0.5} maximo={20} valor={porta.largura} aoMudar={(largura) => salvar({ largura }, 'largura')} />
                <Numero rotulo="Deixar livre" unidade="m" passo={0.1} maximo={10} valor={porta.livre} aoMudar={(livre) => salvar({ livre }, 'livre')} />
              </div>
            </div>
          );
        })}
        <button
          type="button"
          disabled={evento.portas.length >= 20}
          onClick={() => {
            // Começa no meio da parede mais comprida que ainda não tem porta.
            const livres = paredesDaSala(pontos)
              .map((p, parede) => ({ parede, comprimento: p.comprimento, ocupada: evento.portas.some((x) => x.parede === parede) }))
              .sort((x, y) => Number(x.ocupada) - Number(y.ocupada) || y.comprimento - x.comprimento);
            const { parede, comprimento } = livres[0]!;
            const nova = { id: novoId('porta'), nome: 'Nova porta', parede, posicao: comprimento / 2, largura: Math.min(1.2, comprimento), livre: 1.2 };
            aoMudar({ ...evento, portas: [...evento.portas, nova] });
            aoSelecionar({ tipo: 'porta', id: nova.id });
          }}
        >
          <Icone nome="porta" /> Adicionar porta
        </button>
      </Secao>

      <Secao titulo="Pilares e itens fixos" resumo={String(evento.fixos.length)} aberta>
        {evento.fixos.map((fixo, i) => {
          const salvar = (parte: Partial<typeof fixo>, campo: string) =>
            aoMudar({ ...evento, fixos: trocar(evento.fixos, i, parte) }, campo && `fixo-${fixo.id}-${campo}`);
          return (
            <div
              className="cartao"
              key={fixo.id}
              data-ativo={selecao.tipo === 'fixo' && selecao.id === fixo.id}
              onFocus={() => aoSelecionar({ tipo: 'fixo', id: fixo.id })}
            >
              <div className="linha">
                <Texto rotulo="Nome" valor={fixo.nome} aoMudar={(nome) => salvar({ nome }, 'nome')} />
                <button type="button" className="so-icone" aria-label={`Remover ${fixo.nome}`} onClick={() => aoMudar({ ...evento, fixos: tirar(evento.fixos, i) })}>
                  <Icone nome="remover" />
                </button>
              </div>
              <div className="linha">
                <Numero
                  rotulo={fixo.redondo ? 'Diâmetro' : 'Largura'}
                  unidade="m"
                  passo={0.1}
                  minimo={0.05}
                  maximo={100}
                  valor={fixo.largura}
                  aoMudar={(largura) => salvar({ largura }, 'largura')}
                />
                {!fixo.redondo && (
                  <Numero rotulo="Profund." unidade="m" passo={0.1} minimo={0.05} maximo={100} valor={fixo.profundidade} aoMudar={(profundidade) => salvar({ profundidade }, 'profundidade')} />
                )}
                {!fixo.redondo && (
                  <Numero rotulo="Girar" unidade="°" minimo={-360} maximo={360} valor={fixo.rotacao} aoMudar={(rotacao) => salvar({ rotacao }, 'rotacao')} />
                )}
              </div>
              <Marcar rotulo="É redondo" valor={fixo.redondo} aoMudar={(redondo) => salvar({ redondo }, '')} />
              <Marcar rotulo="Tapa a visão (pilar ou parede)" valor={fixo.tapaVisao} aoMudar={(tapaVisao) => salvar({ tapaVisao }, '')} />
            </div>
          );
        })}
        <button
          type="button"
          disabled={evento.fixos.length >= 60}
          onClick={() => {
            const novo = { id: novoId('fixo'), nome: 'Pilar', ...meio, largura: 0.5, profundidade: 0.5, rotacao: 0, redondo: false, tapaVisao: true };
            aoMudar({ ...evento, fixos: [...evento.fixos, novo] });
            aoSelecionar({ tipo: 'fixo', id: novo.id });
          }}
        >
          <Icone nome="pilar" /> Adicionar pilar ou item fixo
        </button>
      </Secao>

      <Secao titulo="Medidas exatas" resumo={`${pontos.length} paredes`}>
        <p className="dica">Posição de cada canto e curva da parede que começa nele. A curva positiva vai pra fora.</p>
        {pontos.map((p, i) => {
          const salvar = (parte: Partial<typeof p>) => aoMudar(mudarCantos(evento, trocar(pontos, i, parte)), `canto-${i}`);
          return (
            <div className="canto" key={i}>
              <b title={emMetros(paredesDaSala(pontos)[i]!.comprimento)}>{i + 1}</b>
              <Numero rotulo="x" passo={0.1} minimo={-200} maximo={200} valor={p.x} aoMudar={(x) => salvar({ x })} />
              <Numero rotulo="y" passo={0.1} minimo={-200} maximo={200} valor={p.y} aoMudar={(y) => salvar({ y })} />
              <Numero rotulo="curva" passo={0.1} minimo={-50} maximo={50} valor={p.curva} aoMudar={(curva) => salvar({ curva })} />
              <button type="button" className="so-icone" aria-label={`Dividir a parede ${i + 1}`} disabled={pontos.length >= 40} onClick={() => aoMudar(dividirParede(evento, i))}>
                <Icone nome="mais" tamanho={15} />
              </button>
              <button type="button" className="so-icone" aria-label={`Remover o canto ${i + 1}`} disabled={pontos.length <= 3} onClick={() => aoMudar(tirarCanto(evento, i))}>
                <Icone nome="fechar" tamanho={15} />
              </button>
            </div>
          );
        })}
      </Secao>

      <Secao titulo="Segurança e conforto">
        <Numero
          rotulo="Lotação autorizada (0 = não informada)"
          maximo={20000}
          valor={evento.sala.lotacao}
          aoMudar={(lotacao) => aoMudar({ ...evento, sala: { ...evento.sala, lotacao } }, 'lotacao')}
        />
        <Regras evento={evento} aoMudar={aoMudar} />
        <p className="dica">São valores de exemplo. Quem define os oficiais é o responsável técnico, seguindo os bombeiros do estado e as normas.</p>
      </Secao>
    </div>
  );
}

function Regras({ evento, aoMudar }: Pick<Props, 'evento' | 'aoMudar'>) {
  const { regras } = evento;
  const salvar = (parte: Partial<typeof regras>) => aoMudar({ ...evento, regras: { ...regras, ...parte } }, `regra-${Object.keys(parte)[0]}`);
  return (
    <>
      <Numero rotulo="Passagem entre as mesas" unidade="m" passo={0.05} maximo={5} valor={regras.corredor} aoMudar={(corredor) => salvar({ corredor })} />
      <Numero rotulo="Corredor entre as portas" unidade="m" passo={0.05} minimo={0.4} maximo={5} valor={regras.corredorPrincipal} aoMudar={(corredorPrincipal) => salvar({ corredorPrincipal })} />
      <Numero rotulo="Espaço da cadeira ocupada" unidade="m" passo={0.05} minimo={0.3} maximo={1.5} valor={regras.espacoCadeira} aoMudar={(espacoCadeira) => salvar({ espacoCadeira })} />
      <Numero rotulo="Distância até o palco" unidade="m" passo={0.1} maximo={10} valor={regras.distanciaFoco} aoMudar={(distanciaFoco) => salvar({ distanciaFoco })} />
      <Numero rotulo="Máximo de cadeiras seguidas" minimo={2} maximo={50} valor={regras.cadeirasSeguidas} aoMudar={(cadeirasSeguidas) => salvar({ cadeirasSeguidas })} />
      <Numero rotulo="Lugares com acesso largo (0,90 m)" maximo={200} valor={regras.lugaresAcessiveis} aoMudar={(lugaresAcessiveis) => salvar({ lugaresAcessiveis })} />
    </>
  );
}

function AbaMoveis({ evento, aoMudar }: Props) {
  // Se um móvel escolhido sair ou mudar, o total de lugares acompanha.
  const comMoveis = (moveis: Movel[]) => {
    const novo = { ...evento, moveis };
    return evento.escolha ? escolher(novo, evento.escolha) : novo;
  };
  return (
    <div className="painel">
      <p className="dica">Cadastre o que o hotel tem. Pra definir quantos usar neste evento, vá na aba Evento. A geração não passa do estoque. As medidas abaixo são exemplos.</p>
      {evento.moveis.map((movel, i) => {
        const salvar = (parte: Partial<Movel>, campo = Object.keys(parte)[0]) =>
          aoMudar(comMoveis(trocar(evento.moveis, i, parte)), `movel-${movel.id}-${campo}`);
        const mesa = movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular';
        const redonda = movel.categoria === 'mesa_redonda';
        return (
          <details className="movel" key={movel.id}>
            <summary>
              <span>{movel.nome}</span>
              <small>{movel.estoque} un.</small>
            </summary>
            <div className="secao-corpo">
              <Texto rotulo={NOMES_CATEGORIA[movel.categoria]} valor={movel.nome} aoMudar={(nome) => salvar({ nome })} />
              <div className="linha">
                <Numero
                  rotulo={redonda ? 'Diâmetro' : 'Largura'}
                  unidade="m"
                  passo={0.05}
                  minimo={0.1}
                  maximo={50}
                  valor={movel.largura}
                  aoMudar={(v) => salvar(redonda ? { largura: v, profundidade: v } : { largura: v })}
                />
                {!redonda && (
                  <Numero rotulo="Profund." unidade="m" passo={0.05} minimo={0.1} maximo={50} valor={movel.profundidade} aoMudar={(profundidade) => salvar({ profundidade })} />
                )}
                <Numero
                  rotulo="Estoque"
                  maximo={5000}
                  valor={movel.estoque}
                  aoMudar={(estoque) => salvar({ estoque, obrigatorio: Math.min(movel.obrigatorio, estoque) })}
                />
              </div>
              {mesa && <Numero rotulo="Máximo de cadeiras (0 = mesa sem cadeira)" maximo={40} valor={movel.lugares} aoMudar={(lugares) => salvar({ lugares })} />}
              {movel.categoria === 'estrutura' && (
                <>
                  <label className="campo">
                    <span>Pra que serve</span>
                    <select value={movel.papel} onChange={(e) => salvar({ papel: e.target.value as Movel['papel'] }, '')}>
                      {PAPEIS.map((p) => (
                        <option key={p} value={p}>
                          {NOMES_PAPEL[p]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Marcar rotulo="Dá pra andar por cima" valor={movel.circulavel} aoMudar={(circulavel) => salvar({ circulavel })} />
                </>
              )}
              <button
                type="button"
                disabled={evento.moveis.length <= 1}
                onClick={() => aoMudar(comMoveis(tirar(evento.moveis, i)))}
              >
                <Icone nome="remover" /> Remover do cadastro
              </button>
            </div>
          </details>
        );
      })}
      <label className="campo">
        <span>Adicionar ao cadastro</span>
        <select
          value=""
          disabled={evento.moveis.length >= 40}
          onChange={(e) => {
            const categoria = e.target.value as Movel['categoria'];
            const mesa = categoria === 'mesa_redonda' || categoria === 'mesa_retangular';
            const lado = categoria === 'cadeira' ? 0.5 : 1.5;
            const novo: Movel = {
              id: novoId('movel'),
              nome: `${NOMES_CATEGORIA[categoria]} nova`,
              categoria,
              papel: 'nenhum',
              largura: lado,
              profundidade: categoria === 'mesa_retangular' ? 0.8 : lado,
              lugares: mesa ? 6 : 0,
              estoque: 10,
              circulavel: false,
              obrigatorio: 0,
            };
            aoMudar({ ...evento, moveis: [...evento.moveis, novo] });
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
    </div>
  );
}
