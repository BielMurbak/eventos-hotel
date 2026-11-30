import { useState } from 'react';
import { ehMesa } from '../../compartilhado/cena.ts';
import { conferirEscolha, escolher, lugaresDaEscolha, maximoPorMesa, sugerirEscolha, temLugar } from '../../compartilhado/escolha.ts';
import { faltasDeEstoque, sugestaoDeLugares } from '../../compartilhado/estoque.ts';
import { ESPACAMENTOS, type Escolha, type Espacamento, type Evento, type Item, type Movel } from '../../compartilhado/tipos.ts';
import { Icone } from '../icones.tsx';
import { Numero, Texto } from './Campos.tsx';

const NOMES_ESPACAMENTO: Record<Espacamento, string> = { compacto: 'Compacto', confortavel: 'Confortável', amplo: 'Amplo' };
const DICAS_ESPACAMENTO: Record<Espacamento, string> = {
  compacto: 'Usa as distâncias mínimas, pra caber mais gente.',
  confortavel: 'Dá mais espaço pra circular, se couber.',
  amplo: 'Espalha o máximo que o salão deixar.',
};

interface Props {
  evento: Evento;
  itens: Item[];
  aoMudar: (evento: Evento, grupo?: string) => void;
}

/** O que o hotel tem, quanto usar neste evento e se dá pra fazer. */
export function EscolhaDeMesas({ evento, itens, aoMudar }: Props) {
  const [criando, setCriando] = useState(false);
  const { escolha } = evento;
  const opcoes = evento.moveis.filter(temLugar);

  const escolhaDe = (movel: Movel): Escolha =>
    escolha?.find((e) => e.movelId === movel.id) ?? {
      movelId: movel.id,
      quantidade: 0,
      cadeiras: movel.categoria === 'cadeira' ? 0 : Math.min(8, maximoPorMesa(evento.tipo, movel)),
    };
  const salvarEscolha = (movel: Movel, parte: Partial<Escolha>) => {
    if (!escolha) return;
    const lista = [...escolha.filter((e) => e.movelId !== movel.id), { ...escolhaDe(movel), ...parte }];
    aoMudar(escolher(evento, lista), `escolha-${movel.id}-${Object.keys(parte)[0]}`);
  };
  const salvarMovel = (movel: Movel, parte: Partial<Movel>) =>
    aoMudar(
      { ...evento, moveis: evento.moveis.map((m) => (m.id === movel.id ? { ...m, ...parte } : m)) },
      `tenho-${movel.id}-${Object.keys(parte)[0]}`,
    );

  const total = escolha ? lugaresDaEscolha(escolha, evento.moveis) : evento.lugaresSentados;
  const faltas = [...conferirEscolha(evento), ...faltasDeEstoque(evento)];
  const sugestao = sugestaoDeLugares(evento);

  return (
    <section className="escolha" aria-labelledby="titulo-escolha">
      <h3 id="titulo-escolha">Mesas e cadeiras</h3>
      <div className="alternar" role="group" aria-label="Quem escolhe as quantidades">
        <button type="button" aria-pressed={!escolha} onClick={() => escolha && aoMudar(escolher(evento, null))}>
          Automático
        </button>
        <button type="button" aria-pressed={Boolean(escolha)} onClick={() => !escolha && aoMudar(escolher(evento, sugerirEscolha(evento, itens)))}>
          Eu escolho
        </button>
      </div>
      <p className="dica">
        {escolha
          ? 'O layout vai seguir exatamente o que você colocar em "Usar". Deixe 0 no que não quiser.'
          : `Diga o que você tem. O sistema escolhe o que usar pra chegar em ${evento.lugaresSentados} lugares.`}
      </p>

      {opcoes.map((movel) => {
        const atual = escolhaDe(movel);
        const solta = movel.categoria === 'cadeira';
        return (
          <div className="cartao" key={movel.id} data-usado={escolha ? atual.quantidade > 0 : movel.estoque > 0}>
            <strong>{solta ? movel.nome : `${movel.nome} (até ${maximoPorMesa(evento.tipo, movel)} lugares)`}</strong>
            <div className="linha">
              <Numero rotulo={solta ? 'Tenho, no total' : 'Tenho'} maximo={5000} valor={movel.estoque} aoMudar={(estoque) => salvarMovel(movel, { estoque })} />
              {escolha && (
                <Numero
                  rotulo={solta ? 'Usar sem mesa' : 'Usar'}
                  maximo={3000}
                  valor={atual.quantidade}
                  aoMudar={(quantidade) => salvarEscolha(movel, { quantidade })}
                />
              )}
              {escolha && !solta && (
                <Numero
                  rotulo="Cadeiras"
                  maximo={40}
                  valor={atual.cadeiras}
                  aoMudar={(cadeiras) => salvarEscolha(movel, { cadeiras })}
                />
              )}
            </div>
          </div>
        );
      })}

      {criando ? (
        <NovaMesa
          aoCancelar={() => setCriando(false)}
          aoCriar={(nova, cadeiras) => {
            const comNova = { ...evento, moveis: [...evento.moveis, nova] };
            aoMudar(escolha ? escolher(comNova, [...escolha, { movelId: nova.id, quantidade: nova.estoque, cadeiras }]) : comNova);
            setCriando(false);
          }}
        />
      ) : (
        <button type="button" disabled={evento.moveis.length >= 40} onClick={() => setCriando(true)}>
          <Icone nome="mais" /> Criar outra mesa
        </button>
      )}

      <h3 id="titulo-espaco">Espaço entre as mesas e fileiras</h3>
      <div className="alternar" role="group" aria-labelledby="titulo-espaco">
        {ESPACAMENTOS.map((e) => (
          <button key={e} type="button" aria-pressed={evento.espacamento === e} onClick={() => aoMudar({ ...evento, espacamento: e })}>
            {NOMES_ESPACAMENTO[e]}
          </button>
        ))}
      </div>
      <p className="dica">{DICAS_ESPACAMENTO[evento.espacamento]} Vale na próxima geração.</p>

      <div className={`viavel ${faltas.length > 0 ? 'erro' : sugestao ? 'aviso' : 'certo'}`} role="status">
        <strong>
          <Icone nome={faltas.length > 0 || sugestao ? 'alerta' : 'certo'} tamanho={17} />
          {faltas.length > 0 ? 'Com o que você tem, não dá' : `${total} lugares: o estoque dá`}
        </strong>
        {faltas.map((f) => (
          <p key={f}>{f}</p>
        ))}
        {sugestao && <p>{sugestao}</p>}
        {faltas.length === 0 && <small>O espaço do salão é conferido ao gerar.</small>}
      </div>
    </section>
  );
}

const FORMAS = { quadrada: 'Quadrada', redonda: 'Redonda', retangular: 'Retangular' } as const;
type Forma = keyof typeof FORMAS;
const MEDIDAS: Record<Forma, { largura: number; profundidade: number; lugares: number }> = {
  quadrada: { largura: 0.8, profundidade: 0.8, lugares: 4 },
  redonda: { largura: 1.5, profundidade: 1.5, lugares: 8 },
  retangular: { largura: 1.8, profundidade: 0.8, lugares: 6 },
};

interface NovaMesaProps {
  aoCriar: (mesa: Movel, cadeiras: number) => void;
  aoCancelar: () => void;
}

function NovaMesa({ aoCriar, aoCancelar }: NovaMesaProps) {
  const [forma, setForma] = useState<Forma>('quadrada');
  const [medidas, setMedidas] = useState(MEDIDAS.quadrada);
  const [nome, setNome] = useState('');
  const [quantidade, setQuantidade] = useState(10);
  const { largura, profundidade, lugares } = medidas;
  const igual = forma !== 'retangular';

  const mesa: Movel = {
    id: `mesa-${crypto.randomUUID().slice(0, 8)}`,
    nome: nome.trim() || `Mesa ${FORMAS[forma].toLowerCase()} de ${lugares} lugares`,
    categoria: forma === 'redonda' ? 'mesa_redonda' : 'mesa_retangular',
    papel: 'nenhum',
    largura,
    profundidade: igual ? largura : profundidade,
    lugares,
    estoque: quantidade,
    circulavel: false,
    obrigatorio: 0,
  };
  // Mesa comum, com o máximo de cadeiras que cabe em volta ou dos dois lados.
  const cabem = maximoPorMesa('banquete', mesa);

  return (
    <div className="cartao nova-mesa">
      <strong>Nova mesa</strong>
      <div className="alternar" role="group" aria-label="Formato da mesa">
        {(Object.keys(FORMAS) as Forma[]).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={forma === f}
            onClick={() => {
              setForma(f);
              setMedidas(MEDIDAS[f]);
            }}
          >
            {FORMAS[f]}
          </button>
        ))}
      </div>
      <Texto rotulo="Nome (opcional)" valor={nome} aoMudar={setNome} />
      <div className="linha" key={forma}>
        <Numero
          rotulo={forma === 'redonda' ? 'Diâmetro' : igual ? 'Lado' : 'Largura'}
          unidade="m"
          passo={0.05}
          minimo={0.3}
          maximo={20}
          valor={largura}
          aoMudar={(v) => setMedidas({ ...medidas, largura: v })}
        />
        {!igual && (
          <Numero rotulo="Profund." unidade="m" passo={0.05} minimo={0.3} maximo={20} valor={profundidade} aoMudar={(v) => setMedidas({ ...medidas, profundidade: v })} />
        )}
      </div>
      <div className="linha" key={`${forma}-lugares`}>
        <Numero rotulo="Cadeiras por mesa" minimo={1} maximo={40} valor={lugares} aoMudar={(v) => setMedidas({ ...medidas, lugares: v })} />
        <Numero rotulo="Quantas eu tenho" minimo={1} maximo={3000} valor={quantidade} aoMudar={setQuantidade} />
      </div>
      {cabem < lugares && <p className="dica alerta">Nesse tamanho, cabem até {cabem} cadeiras. Aumente a mesa ou diminua as cadeiras.</p>}
      <div className="linha">
        <button type="button" className="principal largo" disabled={!ehMesa(mesa) || cabem < lugares} onClick={() => aoCriar(mesa, lugares)}>
          Criar
        </button>
        <button type="button" className="largo" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
