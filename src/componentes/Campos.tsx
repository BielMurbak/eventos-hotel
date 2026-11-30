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

/** Campo de número que deixa apagar e digitar com vírgula sem perder o valor. */
export function Numero({ rotulo, valor, aoMudar, passo = 1, minimo = 0, maximo = 100000, unidade }: NumeroProps) {
  const inteiro = Number.isInteger(passo);
  const [texto, setTexto] = useState(mostrar(valor));
  const ler = (t: string) => {
    const n = Number(t.trim().replace(',', '.'));
    if (t.trim() === '' || !Number.isFinite(n) || n < minimo || n > maximo) return null;
    return inteiro ? Math.round(n) : n;
  };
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
          inputMode={inteiro ? 'numeric' : 'decimal'}
          value={texto}
          aria-invalid={ler(texto) === null}
          onChange={(e) => {
            setTexto(e.target.value);
            const n = ler(e.target.value);
            if (n !== null) aoMudar(n);
          }}
          onBlur={() => setTexto(mostrar(valor))}
        />
        {unidade && <i>{unidade}</i>}
      </div>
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
