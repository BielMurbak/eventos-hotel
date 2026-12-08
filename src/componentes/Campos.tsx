import { useEffect, useState, type ReactNode } from 'react';

interface NumeroProps {
  rotulo: string;
  valor: number;
  aoMudar: (valor: number) => void;
  passo?: number;
  minimo?: number;
  maximo?: number;
  unidade?: string;
}

const mostrar = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/**
 * Lê o que a pessoa digitou. Aceita vírgula e, em campos de metro, centímetros:
 * "50 cm", "50cm" ou só "50" quando 50 metros não cabe no campo (vira 0,5 m).
 */
export function lerNumero(texto: string, { minimo = 0, maximo = 100000, inteiro = false, unidade = '' } = {}): number | null {
  let t = texto.trim().toLowerCase().replace(',', '.').replace(/\s+/g, '');
  let fator = 1;
  if (unidade === 'm') {
    if (t.endsWith('cm')) {
      t = t.slice(0, -2);
      fator = 0.01;
    } else if (t.endsWith('m')) t = t.slice(0, -1);
  }
  if (t === '') return null;
  let n = Number(t) * fator;
  if (!Number.isFinite(n)) return null;
  // "50" num campo de até 4 m: a pessoa pensou em centímetros.
  if (unidade === 'm' && fator === 1 && n > maximo && n >= 10 && n / 100 >= minimo && n / 100 <= maximo) n /= 100;
  if (n < minimo || n > maximo) return null;
  return inteiro ? Math.round(n) : Math.round(n * 1000) / 1000;
}

/** Campo de número que deixa apagar e digitar com vírgula sem perder o valor. */
export function Numero({ rotulo, valor, aoMudar, passo = 1, minimo = 0, maximo = 100000, unidade }: NumeroProps) {
  const inteiro = Number.isInteger(passo);
  const [texto, setTexto] = useState(mostrar(valor));
  const ler = (t: string) => lerNumero(t, { minimo, maximo, inteiro, unidade });
  const invalido = ler(texto) === null;
  const faixa = `Use de ${mostrar(minimo)} a ${mostrar(maximo)}${unidade ? ` ${unidade}` : ''}${unidade === 'm' ? ' (ex.: 0,5 ou 50 cm)' : ''}.`;
  useEffect(() => {
    // Só acompanha mudanças que vêm de fora, como arrastar um pilar.
    setTexto((atual) => (ler(atual) === valor ? atual : mostrar(valor)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <div className="entrada">
        <input
          value={texto}
          inputMode={unidade === 'm' ? 'text' : inteiro ? 'numeric' : 'decimal'}
          aria-invalid={invalido}
          title={invalido ? faixa : undefined}
          onChange={(e) => {
            setTexto(e.target.value);
            const n = ler(e.target.value);
            if (n !== null) aoMudar(n);
          }}
          onBlur={() => setTexto(mostrar(valor))}
        />
        {unidade && <i>{unidade}</i>}
      </div>
      {invalido && (
        <small className="campo-aviso" role="alert">
          {faixa}
        </small>
      )}
    </label>
  );
}

interface TextoProps {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: 'text' | 'date' | 'time';
  maximo?: number;
}

export function Texto({ rotulo, valor, aoMudar, tipo = 'text', maximo = 60 }: TextoProps) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <input type={tipo} value={valor} maxLength={tipo === 'text' ? maximo : undefined} onChange={(e) => aoMudar(e.target.value)} />
    </label>
  );
}

export function Marcar({ rotulo, valor, aoMudar }: { rotulo: string; valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <label className="marcar">
      <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} />
      {rotulo}
    </label>
  );
}

export function Secao({ titulo, resumo, aberta = false, children }: { titulo: string; resumo?: string; aberta?: boolean; children: ReactNode }) {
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
