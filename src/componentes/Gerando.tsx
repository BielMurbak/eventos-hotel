import { useEffect, useState } from 'react';
import type { Etapa } from '../../compartilhado/tipos.ts';

const PASSOS = ['Analisar', 'Organizar', 'Conferir', 'Finalizar'] as const;

/** As frases da parte mais demorada. As primeiras são do passo Analisar, e as outras, do Organizar. */
const ANALISAR = ['Conhecendo o espaço...', 'Vendo portas, pilares e cantos...', 'Entendendo o que o evento precisa...'];
const ORGANIZAR = [
  'Escolhendo o melhor lugar pro palco...',
  'Pensando em quem chega pela entrada...',
  'Separando as áreas do salão...',
  'Abrindo caminho pra equipe...',
  'Espalhando bem os lugares...',
  'Cuidando dos últimos detalhes...',
];
const REFAZER = ['Testando outra divisão do salão...', 'Procurando um encaixe melhor...', 'Reorganizando os lugares...'];
const TEMPO_DA_FRASE = 2300;

/** Em que passo está e qual frase mostrar. `vez` conta as frases desde o começo da etapa. */
function acompanhar(etapa: Etapa, vez: number): { passo: number; frase: string } {
  // Para na última frase em vez de recomeçar, pra não parecer travado.
  const ultimaOu = (frases: string[], i: number) => frases[Math.min(i, frases.length - 1)]!;
  switch (etapa) {
    case 'preparando':
      return { passo: 0, frase: 'Abrindo a planta do salão...' };
    case 'planejando':
      return vez < ANALISAR.length
        ? { passo: 0, frase: ANALISAR[vez]! }
        : { passo: 1, frase: ultimaOu(ORGANIZAR, vez - ANALISAR.length) };
    case 'refazendo':
      return { passo: 1, frase: ultimaOu(REFAZER, vez) };
    case 'conferindo':
      return { passo: 2, frase: 'Conferindo medidas, portas e passagens...' };
    case 'ajustando':
      return { passo: 3, frase: 'Dando os últimos retoques...' };
  }
}

interface Props {
  etapa: Etapa;
  titulo: string;
  /** O layout já apareceu na planta, então o aviso vai pro canto. */
  comPrevia: boolean;
  aoCancelar: () => void;
}

/** O aviso que aparece em cima da planta durante a geração. */
export function Gerando({ etapa, titulo, comPrevia, aoCancelar }: Props) {
  const [vez, setVez] = useState(0);
  useEffect(() => {
    setVez(0);
    const relogio = setInterval(() => setVez((v) => v + 1), TEMPO_DA_FRASE);
    return () => clearInterval(relogio);
  }, [etapa]);
  const { passo, frase } = acompanhar(etapa, vez);

  return (
    <div className="gerando" data-previa={comPrevia}>
      <div className="gerando-cartao">
        <svg className="gerando-mesa" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
          <circle cx="36" cy="36" r="15" />
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x="31" y="8" width="10" height="7" rx="2.5" transform={`rotate(${i * 45} 36 36)`} style={{ animationDelay: `${i * 0.14}s` }} />
          ))}
        </svg>
        <strong>{titulo}</strong>
        <p role="status">{frase}</p>
        <ol aria-label="Andamento">
          {PASSOS.map((nome, i) => (
            <li key={nome} data-situacao={i < passo ? 'feito' : i === passo ? 'agora' : 'depois'} aria-current={i === passo ? 'step' : undefined}>
              {nome}
            </li>
          ))}
        </ol>
        <button type="button" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
