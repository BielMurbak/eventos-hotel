import type { ReactNode } from 'react';
import { Icone } from '../icones.tsx';

/** Botão que abre uma lista de filtros em cima da planta ou do 3D. */
export function Filtros({ children }: { children: ReactNode }) {
  return (
    <details className="filtros">
      <summary>
        <Icone nome="olho" /> Mostrar
      </summary>
      <div>{children}</div>
    </details>
  );
}
