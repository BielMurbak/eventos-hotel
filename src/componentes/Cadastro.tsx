import { useRef, useState } from 'react';
import { dividirParede, mudarCantos, tirarCanto, trocarSala } from '../../compartilhado/edicao.ts';
import { area, contorno, limites, paredesDaSala } from '../../compartilhado/geometria.ts';
import { avisoDeMesas, ehMesaComCadeira, lugaresDaEscolha, mesasEscolhidas } from '../../compartilhado/mesas.ts';
import { desenhoDaSala, emMetros } from '../../compartilhado/montagem.ts';
import { alturaDoFixo, alturasDaAbertura, corrimaoDoFixo, degrausDaEscada, desceDoFixo, escadaDoDesnivel } from '../../compartilhado/geometria.ts';
import { aplicarSugestoes, corDoSetor, DESCRICOES_TIPO, FIXOS_PADRAO, MODELOS_DE_FIXO, NOMES_TIPO, ROTULO_DA_ALTURA } from '../../compartilhado/padroes.ts';
import { medidasIniciais, MODELOS_DE_SALA } from '../../compartilhado/salas.ts';
import {
  CATEGORIAS,
  PAPEIS,
  TIPOS_DE_ABERTURA,
  TIPOS_DE_FIXO,
  TIPOS_EVENTO,
  type Corrimao,
  type Evento,
  type Fixo,
  type Movel,
  type SentidoDoDesnivel,
  type TipoDeAbertura,
  type TipoDeFixo,
  type TipoEvento,
} from '../../compartilhado/tipos.ts';
import { Icone } from '../icones.tsx';
import { salaoDoEvento, usarSalao, useSaloes } from '../saloes.ts';
import { Marcar, Numero, Secao, Texto } from './Campos.tsx';
import { ImportarPlanta } from './ImportarPlanta.tsx';
import { juntarFala, Microfone } from './Microfone.tsx';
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

const NOMES_DE_FIXO: Record<TipoDeFixo, string> = {
  pilar: 'Pilar ou coluna',
  escada: 'Escada',
  desnivel: 'Desnível (degrau, rampa)',
  divisoria: 'Divisória ou parede',
  vidro: 'Divisória de vidro',
  balcao: 'Balcão fixo',
  outro: 'Outro',
};

const NOMES_DE_ABERTURA: Record<TipoDeAbertura, string> = {
  porta: 'Porta',
  janela: 'Janela',
  vidro: 'Vidro do chão pra cima',
};

/** O que o desnível vira: quanto sobe ou desce, os degraus e o que acontece em volta. */
function explicarDesnivel(fixo: Fixo): string {
  const cm = (v: number) => `${Math.round(v * 100)} cm`;
  const altura = alturaDoFixo(fixo);
  const desce = desceDoFixo(fixo);
  const escada = escadaDoDesnivel(fixo);
  const partes = [`Piso ${desce ? 'rebaixado' : 'elevado'} ${cm(altura)}, separado do resto do salão: nenhuma mesa vai em cima.`];
  if (escada) {
    partes.push(
      `Escadinha de ${escada.degraus} ${escada.degraus === 1 ? 'degrau' : 'degraus'} de ${cm(escada.espelho)} ${desce ? 'descendo' : 'subindo'} na frente (o lado da seta na planta).`,
    );
  } else partes.push(`Sem escada: ${desce ? 'pra descer' : 'pra subir'}, ponha uma escada ao lado.`);
  if (altura >= 0.4 && corrimaoDoFixo(fixo) === 'nenhum') partes.push('Com mais de 40 cm, use guarda-corpo pra ninguém cair.');
  return partes.join(' ');
}

const NOMES_DE_CORRIMAO: Record<Corrimao, string> = {
  nenhum: 'Sem corrimão',
  um_lado: 'Corrimão de um lado',
  dois_lados: 'Corrimão dos dois lados',
  volta: 'Guarda-corpo de vidro',
};

const ESPACOS: { id: Evento['espacamento']; nome: string; dica: string }[] = [
  { id: 'compacto', nome: 'Compacto', dica: 'Usa as distâncias mínimas, pra caber mais gente.' },
  { id: 'confortavel', nome: 'Confortável', dica: 'Dá mais espaço pra circular, se couber.' },
  { id: 'amplo', nome: 'Amplo', dica: 'Espalha o máximo que o salão deixar.' },
];

function Espacamento({ evento, aoMudar }: Pick<Props, 'evento' | 'aoMudar'>) {
  return (
    <>
      <h3 id="titulo-espaco">Espaço entre as mesas e fileiras</h3>
      <div className="alternar espacamento" role="group" aria-labelledby="titulo-espaco">
        {ESPACOS.map(({ id, nome }) => (
          <button key={id} type="button" aria-pressed={evento.espacamento === id} onClick={() => aoMudar({ ...evento, espacamento: id })}>
            {nome}
          </button>
        ))}
      </div>
      <p className="dica">{ESPACOS.find((e) => e.id === evento.espacamento)?.dica} Vale na próxima montagem.</p>
    </>
  );
}

export const ABAS = ['Evento', 'Salão', 'Móveis'] as const;
export type AbaDoCadastro = (typeof ABAS)[number];
const novoId = (prefixo: string) => `${prefixo}-${crypto.randomUUID().slice(0, 8)}`;
const trocar = <T,>(lista: T[], i: number, parte: Partial<T>) => lista.map((x, k) => (k === i ? { ...x, ...parte } : x));
const tirar = <T,>(lista: T[], i: number) => lista.filter((_, k) => k !== i);

interface Props {
  evento: Evento;
  aba: AbaDoCadastro;
  aoMudarAba: (aba: AbaDoCadastro) => void;
  bloqueado: boolean;
  /** O estoque de móveis só muda com o perfil de gerente. */
  podeMudarEstoque: boolean;
  /** Apagar salões de Meus salões é coisa do gerente. */
  podeApagarSaloes: boolean;
  editandoSala: boolean;
  selecao: Selecao;
  aoMudar: (evento: Evento, grupo?: string) => void;
  aoEditarSala: (editando: boolean) => void;
  aoSelecionar: (s: Selecao) => void;
  /** Monta as mesas escolhidas na hora, sem chamar o gerador. */
  aoMontarSemGerador: () => void;
  /** Troca o salão inteiro (planta importada ou salão salvo) e tira os móveis do layout antigo. */
  aoTrocarSalao: (evento: Evento) => void;
}

export function Cadastro(props: Props) {
  const { aba, aoMudarAba } = props;
  return (
    <aside className="cadastro">
      <div className="abas" role="tablist" aria-label="Cadastro">
        {ABAS.map((nome) => (
          <button key={nome} type="button" role="tab" aria-selected={aba === nome} onClick={() => aoMudarAba(nome)}>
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

function AbaEvento({ evento, aoMudar, aoMontarSemGerador }: Props) {
  const mudar = (parte: Partial<Evento>, grupo: string) => aoMudar({ ...evento, ...parte }, grupo);
  const escolha = mesasEscolhidas(evento);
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
            mudar({ tipo, moveis: aplicarSugestoes(evento.moveis, tipo) }, '');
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
            // Os lugares acompanham as pessoas enquanto forem iguais. Com mesas escolhidas, quem manda são as mesas.
            mudar({ pessoas, lugaresSentados: !escolha && evento.lugaresSentados === evento.pessoas ? pessoas : evento.lugaresSentados }, 'pessoas')
          }
        />
        {escolha ? (
          <label className="campo">
            <span>Lugares sentados</span>
            <input value={evento.lugaresSentados} readOnly aria-describedby="lugares-das-mesas" />
          </label>
        ) : (
          <Numero rotulo="Lugares sentados" valor={evento.lugaresSentados} maximo={3000} aoMudar={(lugaresSentados) => mudar({ lugaresSentados }, 'lugares')} />
        )}
      </div>

      <MesasECadeiras evento={evento} aoMudar={aoMudar} aoMontarSemGerador={aoMontarSemGerador} />
      <Pedido evento={evento} aoMudar={aoMudar} />

      <Espacamento evento={evento} aoMudar={aoMudar} />

      <h3>Estruturas do evento</h3>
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

/** O pedido do cliente, digitado ou falado no microfone. */
function Pedido({ evento, aoMudar }: Pick<Props, 'evento' | 'aoMudar'>) {
  const [ouvindo, setOuvindo] = useState('');
  const [erro, setErro] = useState('');
  // A fala chega aos pedaços; a referência evita perder um pedaço entre duas renderizações.
  const atual = useRef(evento);
  atual.current = evento;
  return (
    <div className="campo pedido">
      <div className="campo-topo">
        <label htmlFor="pedido-do-cliente">O que o cliente quer</label>
        <Microfone
          rotulo="Falar o pedido do cliente"
          aoFalar={(texto) => {
            setErro('');
            aoMudar({ ...atual.current, pedido: juntarFala(atual.current.pedido, texto, 2000) }, 'pedido');
          }}
          aoOuvir={setOuvindo}
          aoErrar={setErro}
        />
      </div>
      <textarea
        id="pedido-do-cliente"
        rows={4}
        maxLength={2000}
        value={evento.pedido}
        placeholder="Ex.: palco longe da entrada, corredor no meio e buffet perto da cozinha. Ou clique no microfone e fale."
        onChange={(e) => aoMudar({ ...evento, pedido: e.target.value }, 'pedido')}
      />
      {ouvindo && <p className="dica ouvindo">Ouvindo: {ouvindo}</p>}
      {erro && <p className="dica erro-microfone">{erro}</p>}
    </div>
  );
}

const ladoDaMesa = (movel: Movel) => (movel.categoria === 'mesa_redonda' || movel.largura <= 1 ? 'volta' : 'cima_e_baixo');

/** Escolher quantas mesas e quantas cadeiras por mesa, ou deixar o gerador decidir. */
function MesasECadeiras({ evento, aoMudar, aoMontarSemGerador }: Pick<Props, 'evento' | 'aoMudar' | 'aoMontarSemGerador'>) {
  const opcoes = evento.moveis.filter((m) => ehMesaComCadeira(m) && m.estoque > 0);
  const escolha = mesasEscolhidas(evento);
  const aviso = avisoDeMesas(evento);
  if (opcoes.length === 0) return null;

  const salvar = (movel: Movel, quantidade: number, cadeiras: number, grupo = 'mesas') => {
    const q = Math.max(1, Math.min(quantidade, 500));
    const c = Math.max(1, Math.min(cadeiras, movel.lugares, 40));
    const lugaresSentados = lugaresDaEscolha({ quantidade: q, cadeiras: c });
    aoMudar(
      {
        ...evento,
        mesasEscolhidas: { movelId: movel.id, quantidade: q, cadeiras: c },
        lugaresSentados,
        pessoas: Math.max(evento.pessoas, lugaresSentados),
      },
      grupo,
    );
  };
  /** Começa com mesas cheias que somam os lugares que já estavam no evento. */
  const comecar = (movel: Movel) => {
    const lugares = Math.max(1, evento.lugaresSentados);
    const quantidade = Math.ceil(lugares / movel.lugares);
    salvar(movel, quantidade, Math.ceil(lugares / quantidade), '');
  };

  return (
    <section className="mesas-escolhidas" aria-labelledby="titulo-mesas">
      <h3 id="titulo-mesas">Mesas e cadeiras</h3>
      <div className="alternar-mesas" role="radiogroup" aria-label="Quem decide as mesas">
        <button type="button" role="radio" aria-checked={!escolha} onClick={() => aoMudar({ ...evento, mesasEscolhidas: null })}>
          Automático
        </button>
        <button type="button" role="radio" aria-checked={!!escolha} onClick={() => !escolha && comecar(opcoes[0]!)}>
          Eu escolho
        </button>
      </div>
      {!escolha ? (
        <>
          <p className="dica">O gerador escolhe as mesas e as cadeiras pra chegar nos lugares sentados.</p>
          {aviso && (
            <p className="dica" role="status">
              <b>{aviso}</b>
            </p>
          )}
        </>
      ) : (
        <>
          <label className="campo">
            <span>Tipo de mesa</span>
            <select
              value={escolha.movel.id}
              onChange={(e) => {
                const movel = opcoes.find((m) => m.id === e.target.value);
                if (movel) salvar(movel, escolha.quantidade, escolha.cadeiras, '');
              }}
            >
              {opcoes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome} (até {m.lugares} cadeiras)
                </option>
              ))}
            </select>
          </label>
          <div className="estruturas">
            <Contador
              rotulo="Mesas"
              valor={escolha.quantidade}
              maximo={500}
              aoMudar={(q) => salvar(escolha.movel, q, escolha.cadeiras)}
            />
            <Contador
              rotulo="Cadeiras por mesa"
              valor={escolha.cadeiras}
              maximo={escolha.movel.lugares}
              aoMudar={(c) => salvar(escolha.movel, escolha.quantidade, c)}
            />
          </div>
          <p className="dica" id="lugares-das-mesas">
            {escolha.quantidade} {escolha.quantidade === 1 ? 'mesa' : 'mesas'} × {escolha.cadeiras} cadeiras ={' '}
            <b>{lugaresDaEscolha(escolha)} lugares</b>. Estoque: {escolha.movel.estoque} mesas.
            {escolha.quantidade > escolha.movel.estoque && ` Dá pra montar assim: ${escolha.quantidade - escolha.movel.estoque} ficam pra alugar.`}
            {ladoDaMesa(escolha.movel) === 'cima_e_baixo' && ' As cadeiras ficam nos dois lados compridos.'}
          </p>
          <button type="button" className="largo" onClick={aoMontarSemGerador}>
            <Icone nome="planta" /> Montar estas mesas agora
          </button>
          <p className="dica">Monta na hora, sem o gerador: as estruturas vão pras paredes e as mesas ocupam o resto. Ou clique em Gerar layout.</p>
        </>
      )}
    </section>
  );
}

/** Um número com − e +, que também dá pra digitar. */
function Contador({ rotulo, valor, maximo, aoMudar }: { rotulo: string; valor: number; maximo: number; aoMudar: (v: number) => void }) {
  return (
    <div className="estrutura contador" data-ativa="true">
      <span>{rotulo}</span>
      <button type="button" aria-label={`Menos ${rotulo.toLowerCase()}`} disabled={valor <= 1} onClick={() => aoMudar(valor - 1)}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={maximo}
        value={valor}
        aria-label={rotulo}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n) && n >= 1) aoMudar(Math.min(n, maximo));
        }}
      />
      <button type="button" aria-label={`Mais ${rotulo.toLowerCase()}`} disabled={valor >= maximo} onClick={() => aoMudar(valor + 1)}>
        +
      </button>
    </div>
  );
}

function AbaSalao({ evento, editandoSala, selecao, podeApagarSaloes, aoMudar, aoEditarSala, aoSelecionar, aoTrocarSalao }: Props) {
  const [modelo, setModelo] = useState<{ id: string; medidas: Record<string, number> } | null>(null);
  const [importando, setImportando] = useState(false);
  const [aviso, setAviso] = useState('');
  const biblioteca = useSaloes();
  const escolhido = MODELOS_DE_SALA.find((m) => m.id === modelo?.id);
  const { pontos, planta } = evento.sala;
  const b = limites(contorno(pontos));
  const meio = { x: Math.round((b.x0 + b.x1) * 5) / 10, y: Math.round((b.y0 + b.y1) * 5) / 10 };
  const mudarPlanta = (parte: Partial<NonNullable<typeof planta>>, grupo = 'planta') =>
    planta && aoMudar({ ...evento, sala: { ...evento.sala, planta: { ...planta, ...parte } } }, grupo);
  const salvarSalao = (alvo = evento) => {
    if (biblioteca.salvar(salaoDoEvento(alvo))) setAviso(`"${alvo.sala.nome}" foi salvo em Meus salões.`);
  };

  return (
    <div className="painel">
      <Texto rotulo="Nome do salão" valor={evento.sala.nome} maximo={100} aoMudar={(nome) => aoMudar({ ...evento, sala: { ...evento.sala, nome } }, 'sala-nome')} />
      <Marcar
        rotulo="Evento ao ar livre (sem paredes)"
        valor={evento.sala.aberto}
        aoMudar={(aberto) => aoMudar({ ...evento, sala: { ...evento.sala, aberto, piso: aberto && evento.sala.piso === 'madeira_clara' ? 'grama' : evento.sala.piso } })}
      />

      <button type="button" className="largo principal" onClick={() => setImportando(true)}>
        <Icone nome="abrir" /> Importar planta baixa
      </button>
      {importando && (
        <ImportarPlanta
          aoFechar={() => setImportando(false)}
          aoUsar={({ nome, cantos, planta: fundo }) => {
            // As portas e os pilares vão junto pro novo formato; depois é só arrastar por cima da planta.
            const novo = trocarSala(evento, cantos);
            // Os pilares eram do salão antigo; os da planta nova a pessoa põe por cima do desenho.
            const pronto = { ...novo, fixos: [], setores: [], sala: { ...novo.sala, nome, planta: fundo } };
            setModelo(null);
            aoTrocarSalao(pronto);
            salvarSalao(pronto);
          }}
        />
      )}

      {biblioteca.saloes.length > 0 && (
        <>
          <h3>Meus salões</h3>
          <div className="formatos">
            {biblioteca.saloes.map((salao) => {
              const desenho = desenhoDaSala(salao.sala.pontos);
              return (
                <div key={salao.id} className="salao-salvo">
                  <button
                    type="button"
                    title={`Usar ${salao.sala.nome}`}
                    onClick={() => {
                      setModelo(null);
                      aoTrocarSalao(usarSalao(evento, salao));
                      setAviso(`Usando "${salao.sala.nome}". Os móveis do layout anterior saíram (Ctrl+Z desfaz).`);
                    }}
                  >
                    <svg viewBox={desenho.caixa} aria-hidden="true">
                      <path d={desenho.caminho} vectorEffect="non-scaling-stroke" />
                    </svg>
                    {salao.sala.nome || 'Sem nome'}
                  </button>
                  {podeApagarSaloes && (
                    <button type="button" className="apagar-salao" aria-label={`Apagar ${salao.sala.nome} de Meus salões`} onClick={() => biblioteca.apagar(salao.id)}>
                      <Icone nome="fechar" tamanho={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      <button type="button" className="largo" disabled={!evento.sala.nome.trim()} onClick={() => salvarSalao()}>
        <Icone nome="baixar" /> Salvar este salão em Meus salões
      </button>
      {(aviso || biblioteca.erro) && (
        <p className={`dica ${biblioteca.erro ? 'erro-microfone' : ''}`} role="status">
          {biblioteca.erro || aviso}
        </p>
      )}

      {planta && (
        <Secao titulo="Planta baixa de fundo" resumo={planta.visivel ? 'aparecendo' : 'escondida'} aberta>
          <Marcar rotulo="Mostrar a planta embaixo do salão" valor={planta.visivel} aoMudar={(visivel) => mudarPlanta({ visivel }, '')} />
          <label className="campo">
            <span>Transparência da planta</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={planta.opacidade}
              disabled={!planta.visivel}
              onChange={(e) => mudarPlanta({ opacidade: Number(e.target.value) })}
            />
          </label>
          <p className="dica">Arraste as portas e os pilares por cima da planta pra ficarem no lugar certo.</p>
          <button type="button" onClick={() => aoMudar({ ...evento, sala: { ...evento.sala, planta: null } })}>
            <Icone nome="remover" /> Tirar a planta de fundo
          </button>
        </Secao>
      )}

      <h3>Ou escolha o formato mais parecido</h3>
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

      <Secao titulo="Portas, janelas e vidros" resumo={String(evento.portas.length)} aberta>
        <p className="dica">Arraste na planta: elas só andam pelas paredes. Janela e vidro não contam como entrada.</p>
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
                <label className="campo">
                  <span>Tipo</span>
                  <select
                    value={porta.tipo ?? 'porta'}
                    onChange={(e) => {
                      const tipo = e.target.value as TipoDeAbertura;
                      // Janela e vidro não precisam de espaço livre na frente; a altura volta pro comum do tipo.
                      salvar({ tipo, livre: tipo === 'porta' ? Math.max(porta.livre, 1.2) : 0, peitoril: undefined, altura: undefined }, '');
                    }}
                  >
                    {TIPOS_DE_ABERTURA.map((t) => (
                      <option key={t} value={t}>
                        {NOMES_DE_ABERTURA[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <Texto rotulo="Nome" valor={porta.nome} aoMudar={(nome) => salvar({ nome }, 'nome')} />
                <button type="button" className="so-icone" aria-label={`Remover ${porta.nome}`} onClick={() => aoMudar({ ...evento, portas: tirar(evento.portas, i) })}>
                  <Icone nome="remover" />
                </button>
              </div>
              <div className="linha">
                <Numero rotulo="Largura" unidade="m" passo={0.1} minimo={0.3} maximo={40} valor={porta.largura} aoMudar={(largura) => salvar({ largura }, 'largura')} />
                {(porta.tipo ?? 'porta') === 'porta' ? (
                  <Numero rotulo="Deixar livre" unidade="m" passo={0.1} maximo={10} valor={porta.livre} aoMudar={(livre) => salvar({ livre }, 'livre')} />
                ) : (
                  <>
                    {porta.tipo === 'janela' && (
                      <Numero rotulo="Peitoril" unidade="m" passo={0.1} maximo={2.5} valor={alturasDaAbertura(porta).peitoril} aoMudar={(peitoril) => salvar({ peitoril }, 'peitoril')} />
                    )}
                    <Numero rotulo="Altura" unidade="m" passo={0.1} minimo={0.3} maximo={2.8} valor={alturasDaAbertura(porta).altura} aoMudar={(altura) => salvar({ altura }, 'altura')} />
                  </>
                )}
              </div>
            </div>
          );
        })}
        <div className="linha">
          {(['porta', 'janela'] as const).map((tipo) => (
            <button
              key={tipo}
              type="button"
              disabled={evento.portas.length >= 40}
              onClick={() => {
                // Começa no meio da parede mais comprida que ainda está vazia.
                const livres = paredesDaSala(pontos)
                  .map((p, parede) => ({ parede, comprimento: p.comprimento, ocupada: evento.portas.some((x) => x.parede === parede) }))
                  .sort((x, y) => Number(x.ocupada) - Number(y.ocupada) || y.comprimento - x.comprimento);
                const { parede, comprimento } = livres[0]!;
                const nova =
                  tipo === 'porta'
                    ? { id: novoId('porta'), nome: 'Nova porta', parede, posicao: comprimento / 2, largura: Math.min(1.2, comprimento), livre: 1.2 }
                    : { id: novoId('janela'), nome: 'Janela', tipo, parede, posicao: comprimento / 2, largura: Math.min(1.5, comprimento), livre: 0 };
                aoMudar({ ...evento, portas: [...evento.portas, nova] });
                aoSelecionar({ tipo: 'porta', id: nova.id });
              }}
            >
              <Icone nome="porta" /> {tipo === 'porta' ? 'Adicionar porta' : 'Adicionar janela'}
            </button>
          ))}
        </div>
      </Secao>

      <Secao titulo="Pilares, escadas e itens fixos" resumo={String(evento.fixos.length)} aberta>
        <p className="dica">Marque o que não pode receber mesa: pilares, escadas, desníveis, divisórias. Selecione na planta e puxe as alças pra mudar o tamanho.</p>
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
                <label className="campo">
                  <span>Tipo</span>
                  <select
                    value={fixo.tipo}
                    onChange={(e) => {
                      const tipo = e.target.value as TipoDeFixo;
                      salvar({ tipo, tapaVisao: FIXOS_PADRAO[tipo].tapaVisao, redondo: tipo === 'pilar' ? fixo.redondo : false, altura: undefined, corrimao: undefined, sentido: undefined, escada: undefined }, '');
                    }}
                  >
                    {TIPOS_DE_FIXO.map((t) => (
                      <option key={t} value={t}>
                        {NOMES_DE_FIXO[t]}
                      </option>
                    ))}
                  </select>
                </label>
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
              {(ROTULO_DA_ALTURA[fixo.tipo] || fixo.tipo === 'escada' || fixo.tipo === 'desnivel') && (
                <div className="linha">
                  {fixo.tipo === 'desnivel' && (
                    <label className="campo">
                      <span>O piso</span>
                      <select
                        value={desceDoFixo(fixo) ? 'desce' : 'sobe'}
                        onChange={(e) => salvar({ sentido: e.target.value as SentidoDoDesnivel, corrimao: undefined }, '')}
                      >
                        <option value="sobe">Sobe (palco, mezanino)</option>
                        <option value="desce">Desce (piso rebaixado)</option>
                      </select>
                    </label>
                  )}
                  {ROTULO_DA_ALTURA[fixo.tipo] && (
                    <Numero
                      rotulo={desceDoFixo(fixo) ? 'Quanto desce' : ROTULO_DA_ALTURA[fixo.tipo]!}
                      unidade="m"
                      passo={0.05}
                      minimo={0.05}
                      maximo={fixo.tipo === 'escada' ? 6 : 4}
                      valor={alturaDoFixo(fixo)}
                      aoMudar={(altura) => salvar({ altura }, 'altura')}
                    />
                  )}
                  {(fixo.tipo === 'escada' || fixo.tipo === 'desnivel') && (
                    <label className="campo">
                      <span>{fixo.tipo === 'escada' ? 'Corrimão' : 'Proteção'}</span>
                      <select value={corrimaoDoFixo(fixo)} onChange={(e) => salvar({ corrimao: e.target.value as Corrimao }, '')}>
                        {(fixo.tipo === 'escada' ? (['nenhum', 'um_lado', 'dois_lados'] as const) : (['nenhum', 'volta'] as const)).map((c) => (
                          <option key={c} value={c}>
                            {c === 'nenhum' && fixo.tipo === 'desnivel' ? 'Sem guarda-corpo' : NOMES_DE_CORRIMAO[c]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
              {fixo.tipo === 'desnivel' && !fixo.redondo && (
                <>
                  <Marcar rotulo="Escadinha na frente" valor={fixo.escada !== false} aoMudar={(escada) => salvar({ escada }, '')} />
                  <p className="dica">{explicarDesnivel(fixo)}</p>
                </>
              )}
              {fixo.tipo === 'escada' && (
                <p className="dica">
                  {degrausDaEscada(fixo)} degraus de {Math.round((alturaDoFixo(fixo) / degrausDaEscada(fixo)) * 100)} cm. A seta da planta aponta pra onde a escada sobe.
                </p>
              )}
              {fixo.tipo === 'pilar' && <Marcar rotulo="É redondo" valor={fixo.redondo} aoMudar={(redondo) => salvar({ redondo }, '')} />}
              <Marcar rotulo="Tapa a visão (pilar ou parede)" valor={fixo.tapaVisao} aoMudar={(tapaVisao) => salvar({ tapaVisao }, '')} />
            </div>
          );
        })}
        <label className="campo">
          <span>Adicionar</span>
          <select
            value=""
            disabled={evento.fixos.length >= 60}
            onChange={(e) => {
              const modelo = MODELOS_DE_FIXO.find((m) => m.id === e.target.value);
              if (!modelo) return;
              const { tipo, nome, largura, profundidade, altura, corrimao, sentido } = modelo;
              const novo: Fixo = { id: novoId('fixo'), nome, ...meio, largura, profundidade, rotacao: 0, redondo: false, tapaVisao: FIXOS_PADRAO[tipo].tapaVisao, tipo, altura, corrimao, sentido };
              aoMudar({ ...evento, fixos: [...evento.fixos, novo] });
              aoSelecionar({ tipo: 'fixo', id: novo.id });
            }}
          >
            <option value="" disabled>
              Pilar, escada, desnível, vidro...
            </option>
            {MODELOS_DE_FIXO.map((m) => (
              <option key={m.id} value={m.id}>
                {m.rotulo}
              </option>
            ))}
          </select>
        </label>
      </Secao>

      <Secao titulo="Setores (mapa de áreas)" resumo={String(evento.setores.length)} aberta={evento.setores.length > 0}>
        <p className="dica">
          Áreas com nome e cor por cima da planta (pista, VIP, camarotes, bares). Arraste o nome pra mover e o quadradinho do canto pra mudar o tamanho. Não aparecem no 3D.
        </p>
        {evento.setores.map((setor, i) => {
          const salvar = (parte: Partial<typeof setor>, campo: string) =>
            aoMudar({ ...evento, setores: trocar(evento.setores, i, parte) }, `setor-${setor.id}-${campo}`);
          return (
            <div className="cartao" key={setor.id}>
              <div className="linha">
                <input
                  type="color"
                  className="cor-do-setor"
                  value={setor.cor}
                  aria-label={`Cor de ${setor.nome}`}
                  onChange={(e) => salvar({ cor: e.target.value }, 'cor')}
                />
                <Texto rotulo="Nome" valor={setor.nome} aoMudar={(nome) => salvar({ nome }, 'nome')} />
                <button type="button" className="so-icone" aria-label={`Remover ${setor.nome}`} onClick={() => aoMudar({ ...evento, setores: tirar(evento.setores, i) })}>
                  <Icone nome="remover" />
                </button>
              </div>
              <div className="linha">
                <Numero rotulo="Largura" unidade="m" passo={0.5} minimo={1} maximo={300} valor={setor.largura} aoMudar={(largura) => salvar({ largura }, 'largura')} />
                <Numero rotulo="Profund." unidade="m" passo={0.5} minimo={1} maximo={300} valor={setor.profundidade} aoMudar={(profundidade) => salvar({ profundidade }, 'profundidade')} />
                <label className="campo">
                  <span>Área</span>
                  <input value={`${Math.round(setor.largura * setor.profundidade)} m²`} readOnly tabIndex={-1} />
                </label>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          disabled={evento.setores.length >= 30}
          onClick={() => {
            const nome = `Setor ${evento.setores.length + 1}`;
            const largura = Math.max(2, Math.round(Math.min(8, (b.x1 - b.x0) / 3)));
            const profundidade = Math.max(2, Math.round(Math.min(6, (b.y1 - b.y0) / 3)));
            const novo = { id: novoId('setor'), nome, cor: corDoSetor(nome, evento.setores.length), ...meio, largura, profundidade };
            aoMudar({ ...evento, setores: [...evento.setores, novo] });
          }}
        >
          <Icone nome="mais" /> Adicionar setor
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

function AbaMoveis({ evento, aoMudar, podeMudarEstoque }: Props) {
  return (
    <fieldset className="painel" disabled={!podeMudarEstoque}>
      <p className="dica">
        {podeMudarEstoque
          ? 'Cadastre o que o hotel tem. O layout nunca usa mais do que o estoque. As medidas abaixo são exemplos.'
          : 'Este é o estoque do hotel. O layout nunca usa mais do que isto. Só o perfil de gerente muda o estoque.'}
      </p>
      {evento.moveis.map((movel, i) => {
        const salvar = (parte: Partial<Movel>, campo = Object.keys(parte)[0]) =>
          aoMudar({ ...evento, moveis: trocar(evento.moveis, i, parte) }, `movel-${movel.id}-${campo}`);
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
                onClick={() =>
                  aoMudar({
                    ...evento,
                    moveis: tirar(evento.moveis, i),
                    mesasEscolhidas: evento.mesasEscolhidas?.movelId === movel.id ? null : evento.mesasEscolhidas,
                  })
                }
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
              visual: 'padrao',
              foraDoEstoque: false,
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
    </fieldset>
  );
}
