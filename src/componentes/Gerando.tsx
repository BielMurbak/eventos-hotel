import { useEffect, useState } from 'react';
import type { Etapa } from '../../compartilhado/tipos.ts';

const FRASES: Record<Etapa, string[]> = {
  preparando: ['Abrindo a planta do salão...'],
  planejando: [
    'Conhecendo o espaço...',
    'Escolhendo o melhor lugar pro palco...',
    'Pensando em quem chega pela entrada...',
    'Separando as áreas do salão...',
    'Abrindo caminho pra equipe...',
    'Distribuindo os lugares...',
    'Cuidando dos últimos detalhes...',
  ],
  conferindo: ['Conferindo portas e passagens...'],
  ajustando: ['Dando os últimos retoques...'],
  refazendo: ['Testando outra divisão do salão...', 'Procurando um encaixe melhor...', 'Reorganizando os lugares...'],
};

const ORDEM: Etapa[] = ['planejando', 'conferindo', 'ajustando'];
const NOMES = ['Organizar', 'Conferir', 'Ajustar'];

/** O aviso que aparece em cima da planta durante a geração. */
export function Gerando({ etapa, titulo, aoCancelar }: { etapa: Etapa; titulo: string; aoCancelar: () => void }) {
  const [vez, setVez] = useState(0);
  useEffect(() => {
    setVez(0);
    const relogio = setInterval(() => setVez((v) => v + 1), 2400);
    return () => clearInterval(relogio);
  }, [etapa]);
  const frases = FRASES[etapa];
  // Para na última frase em vez de recomeçar, pra não parecer travado.
  const frase = frases[Math.min(vez, frases.length - 1)];
  const passo = etapa === 'refazendo' || etapa === 'preparando' ? 0 : ORDEM.indexOf(etapa);

  return (
    <div className="gerando">
      <div className="gerando-cartao">
        <svg className="gerando-mesa" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
          <circle cx="36" cy="36" r="15" />
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x="31" y="8" width="10" height="7" rx="2.5" transform={`rotate(${i * 45} 36 36)`} style={{ animationDelay: `${i * 0.14}s` }} />
          ))}
        </svg>
        <strong>{titulo}</strong>
        <p role="status">{frase}</p>
        <ol aria-hidden="true">
          {NOMES.map((nome, i) => (
            <li key={nome} data-situacao={i < passo ? 'feito' : i === passo ? 'agora' : 'depois'}>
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
