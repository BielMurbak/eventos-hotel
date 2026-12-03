import type { EtapaDoEvento, IdDaEtapa } from '../../compartilhado/etapas.ts';
import { Icone } from '../icones.tsx';

interface Props {
  etapas: EtapaDoEvento[];
  /** A etapa em que a pessoa está agora. */
  atual?: IdDaEtapa;
  /** Versão maior, com o detalhe de cada etapa (tela inicial). */
  grande?: boolean;
  bloqueado?: boolean;
  aoEscolher: (etapa: IdDaEtapa) => void;
}

/** O caminho do evento: cadastro → salão → montagem → conferência. */
export function Etapas({ etapas, atual, grande = false, bloqueado = false, aoEscolher }: Props) {
  return (
    <nav className="etapas" data-grande={grande} aria-label="Etapas do evento">
      <ol>
        {etapas.map((e) => (
          <li key={e.id} data-situacao={e.situacao}>
            <button
              type="button"
              aria-current={e.id === atual ? 'step' : undefined}
              disabled={bloqueado}
              title={grande ? undefined : `${e.nome}: ${e.detalhe}`}
              onClick={() => aoEscolher(e.id)}
            >
              <span className="etapa-marca" aria-hidden="true">
                {e.situacao === 'feita' ? <Icone nome="certo" tamanho={14} /> : e.situacao === 'atencao' ? '!' : e.numero}
              </span>
              <span className="etapa-texto">
                <b>{e.nome}</b>
                <small>{e.detalhe}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
