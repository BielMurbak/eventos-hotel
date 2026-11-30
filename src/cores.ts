import type { Visual } from '../compartilhado/tipos.ts';

/** Cores do desenho, usadas na planta e no 3D. As da interface ficam em estilo.css. */
export const CORES = {
  tinta: '#1b2a33',
  suave: '#5d6f78',
  piso: '#ffffff',
  grade: '#e9eef0',
  parede: '#22363f',
  porta: '#b7741a',
  portaLivre: 'rgba(183, 116, 26, 0.12)',
  fixo: '#8d9ba1',
  mesa: '#d5e8e6',
  mesaBorda: '#2c6b6b',
  cadeira: '#ffffff',
  travado: '#dfe5e7',
  foco: '#24475a',
  comida: '#9a5b2c',
  estrutura: '#5b6b73',
  pista: '#ece4f5',
  erro: '#c8321f',
  erroFundo: '#fbdcd6',
  aviso: '#c98a12',
  selecao: '#2563eb',
  guia: '#d6336c',
};

/**
 * Cor de cada tipo de estrutura na planta (e base do 3D). Os de piso (VIP,
 * área, pista) são claros, pra dar pra ver as mesas em cima.
 */
export const CORES_DO_VISUAL: Partial<Record<Visual, { fundo: string; texto: string }>> = {
  palco: { fundo: '#24475a', texto: '#ffffff' },
  dj: { fundo: '#151826', texto: '#ffffff' },
  backstage: { fundo: '#5b3a8e', texto: '#ffffff' },
  camarote: { fundo: '#a8741a', texto: '#ffffff' },
  vip: { fundo: '#f6dce6', texto: '#8a1f4b' },
  telao: { fundo: '#24475a', texto: '#ffffff' },
  bar: { fundo: '#6b4226', texto: '#ffffff' },
  buffet: { fundo: '#9a5b2c', texto: '#ffffff' },
  pista: { fundo: '#ece4f5', texto: '#1b2a33' },
  area: { fundo: '#e6eef2', texto: '#1b2a33' },
};
