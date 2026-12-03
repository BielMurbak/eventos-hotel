import { useEffect, useState } from 'react';

/**
 * Quem está usando o sistema. Ainda não tem login: a pessoa escolhe o perfil
 * no topo e o sistema mostra só o que aquele perfil faz.
 */

export type Perfil = 'gerente' | 'comercial' | 'montagem';

export interface Permissoes {
  /** Criar, duplicar e apagar eventos. */
  criarEventos: boolean;
  /** Mudar nome, data, pessoas, mesas escolhidas e regras. */
  editarEvento: boolean;
  /** Desenhar paredes, portas, pilares e trocar o salão. */
  editarSalao: boolean;
  /** Apagar salões de Meus salões. */
  apagarSaloes: boolean;
  /** Mudar o estoque de móveis do hotel. */
  editarEstoque: boolean;
  /** Gerar, mover, girar e mudar os móveis do layout. */
  editarLayout: boolean;
}

export const PERFIS: { id: Perfil; nome: string; curto: string; descricao: string; permissoes: Permissoes }[] = [
  {
    id: 'gerente',
    nome: 'Gerente / admin',
    curto: 'Gerente',
    descricao: 'Faz tudo: eventos, salões e o estoque de móveis do hotel.',
    permissoes: { criarEventos: true, editarEvento: true, editarSalao: true, apagarSaloes: true, editarEstoque: true, editarLayout: true },
  },
  {
    id: 'comercial',
    nome: 'Eventos / comercial',
    curto: 'Comercial',
    descricao: 'Cadastra os eventos e monta os layouts. O estoque fica com o gerente.',
    permissoes: { criarEventos: true, editarEvento: true, editarSalao: true, apagarSaloes: false, editarEstoque: false, editarLayout: true },
  },
  {
    id: 'montagem',
    nome: 'Equipe de montagem',
    curto: 'Montagem',
    descricao: 'Vê a planta, o 3D e a folha de montagem, e exporta. Não muda nada.',
    permissoes: { criarEventos: false, editarEvento: false, editarSalao: false, apagarSaloes: false, editarEstoque: false, editarLayout: false },
  },
];

export const dadosDoPerfil = (perfil: Perfil) => PERFIS.find((p) => p.id === perfil) ?? PERFIS[0]!;

const CHAVE = 'eventos-hotel:perfil';

function lerPerfil(): Perfil {
  try {
    const salvo = localStorage.getItem(CHAVE);
    return PERFIS.some((p) => p.id === salvo) ? (salvo as Perfil) : 'gerente';
  } catch {
    return 'gerente';
  }
}

/** O perfil escolhido, guardado neste navegador. */
export function usePerfil() {
  const [perfil, setPerfil] = useState<Perfil>(lerPerfil);
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, perfil);
    } catch {
      // Sem espaço: o perfil vale até fechar a página.
    }
  }, [perfil]);
  return { perfil, setPerfil, ...dadosDoPerfil(perfil) };
}
