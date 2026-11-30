import { ehMesa, maximoDeCadeiras } from '../../compartilhado/cena.ts';
import { ladoDoTipo } from '../../compartilhado/escolha.ts';
import { contorno, limites } from '../../compartilhado/geometria.ts';
import type { Evento, Item, Movel } from '../../compartilhado/tipos.ts';
import { Numero, Texto } from './Campos.tsx';

interface Props {
  evento: Evento;
  escolhidos: Item[];
  aoMudar: (mudar: (item: Item) => Item, grupo: string) => void;
}

/** Só troca um móvel por outro parecido: mesa por mesa, estrutura por estrutura. */
const parecidos = (a: Movel, b: Movel) => a.categoria === b.categoria || (ehMesa(a) && ehMesa(b));

/** Edita com números exatos o que estiver selecionado na planta. */
export function Detalhes({ evento, escolhidos, aoMudar }: Props) {
  const primeiro = escolhidos[0];
  const moveis = escolhidos.flatMap((i) => evento.moveis.find((m) => m.id === i.movelId) ?? []);
  const movel = moveis[0];
  if (!primeiro || !movel) return null;

  const unico = escolhidos.length === 1;
  const trocaveis = moveis.every((m) => parecidos(m, movel)) ? evento.moveis.filter((m) => parecidos(m, movel)) : [];
  const mesmoTipo = moveis.every((m) => m.id === movel.id) ? movel.id : '';
  const comCadeiras = moveis.every((m) => ehMesa(m) && m.lugares > 0);
  const b = limites(contorno(evento.sala.pontos));
  const id = primeiro.id;

  const trocarTipo = (novoId: string) => {
    const novo = evento.moveis.find((m) => m.id === novoId);
    if (!novo) return;
    aoMudar((i) => {
      if (!ehMesa(novo)) return { ...i, movelId: novo.id };
      const lado = ladoDoTipo(evento.tipo, novo);
      const maximo = maximoDeCadeiras({ lado }, novo);
      // Se a mesa antiga não tinha cadeiras, a nova já vem completa.
      return { ...i, movelId: novo.id, lado, cadeiras: i.cadeiras > 0 ? Math.min(i.cadeiras, maximo) : maximo };
    }, 'tipo');
  };

  return (
    <section className="detalhes" aria-label="Editar seleção">
      <h2>{unico ? primeiro.rotulo : `${escolhidos.length} itens selecionados`}</h2>
      {unico && (
        <Texto
          rotulo="Nome na planta"
          valor={primeiro.rotulo}
          maximo={40}
          // O nome não pode ficar vazio, porque é ele que aparece na folha da equipe.
          aoMudar={(rotulo) => rotulo.trim() && aoMudar((i) => ({ ...i, rotulo }), `nome-${id}`)}
        />
      )}
      {trocaveis.length > 1 && (
        <label className="campo">
          <span>Tipo</span>
          <select value={mesmoTipo} onChange={(e) => trocarTipo(e.target.value)}>
            {!mesmoTipo && (
              <option value="" disabled>
                Vários tipos
              </option>
            )}
            {trocaveis.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="linha" key={id}>
        {comCadeiras && (
          <Numero
            rotulo="Cadeiras em cada"
            maximo={40}
            valor={primeiro.cadeiras}
            aoMudar={(cadeiras) =>
              aoMudar((i) => {
                const m = evento.moveis.find((x) => x.id === i.movelId);
                if (!m) return i;
                const lado = i.lado === 'nenhum' ? ladoDoTipo(evento.tipo, m) : i.lado;
                return { ...i, lado, cadeiras: Math.min(cadeiras, maximoDeCadeiras({ lado }, m)) };
              }, `cadeiras-${id}`)
            }
          />
        )}
        <Numero
          rotulo="Giro"
          unidade="°"
          minimo={-360}
          maximo={360}
          valor={primeiro.rotacao}
          aoMudar={(rotacao) => aoMudar((i) => (i.travado ? i : { ...i, rotacao }), `giro-${id}`)}
        />
      </div>
      {unico && !primeiro.travado && (
        <div className="linha" key={`posicao-${id}`}>
          <Numero
            rotulo="Da esquerda"
            unidade="m"
            passo={0.05}
            valor={primeiro.x - b.x0}
            maximo={200}
            aoMudar={(v) => aoMudar((i) => ({ ...i, x: Math.min(200, b.x0 + v) }), `x-${id}`)}
          />
          <Numero
            rotulo="De cima"
            unidade="m"
            passo={0.05}
            valor={primeiro.y - b.y0}
            maximo={200}
            aoMudar={(v) => aoMudar((i) => ({ ...i, y: Math.min(200, b.y0 + v) }), `y-${id}`)}
          />
        </div>
      )}
      {unico && (
        <p className="dica">
          {primeiro.travado
            ? 'Este item está travado. Destrave na barra de cima pra mudar a posição.'
            : 'A posição vai até o centro do móvel, a partir das pontas do salão.'}
        </p>
      )}
    </section>
  );
}
