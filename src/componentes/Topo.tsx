import type { ReactNode } from 'react';
import { PERFIS, type Perfil } from '../perfil.ts';
import { Icone, Marca } from '../icones.tsx';

interface Props {
  perfil: Perfil;
  bloqueado?: boolean;
  aoTrocarPerfil: (perfil: Perfil) => void;
  /** Volta pra tela inicial. Sem isto, já está nela. */
  aoInicio?: () => void;
  /** O evento aberto (botão que abre a lista de eventos). */
  evento?: ReactNode;
  /** O meio do topo (Planta, 3D, Montagem). */
  centro?: ReactNode;
  /** Os botões da direita. */
  acoes?: ReactNode;
}

/** A barra de cima, igual em todas as telas: marca, evento, perfil e ações. */
export function Topo({ perfil, bloqueado = false, aoTrocarPerfil, aoInicio, evento, centro, acoes }: Props) {
  return (
    <header className="topo">
      <div className="identidade">
        {aoInicio ? (
          <button type="button" className="ir-inicio" title="Voltar pro início" disabled={bloqueado} onClick={aoInicio}>
            <Marca />
            <b>Eventos Hotel</b>
          </button>
        ) : (
          <span className="ir-inicio">
            <Marca />
            <b>Eventos Hotel</b>
          </span>
        )}
        {evento}
      </div>
      {centro ?? <span className="topo-vazio" />}
      <div className="topo-acoes">
        {acoes}
        <label className="perfil" title="Trocar de perfil">
          <Icone nome="pessoa" />
          <span className="so-leitor">Perfil</span>
          <select value={perfil} disabled={bloqueado} onChange={(e) => aoTrocarPerfil(e.target.value as Perfil)}>
            {PERFIS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
    </header>
  );
}
