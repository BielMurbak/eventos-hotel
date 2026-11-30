import { describe, expect, it } from 'vitest';
import { juntarFala } from '../src/componentes/Microfone.tsx';

describe('juntar o que foi falado ao texto', () => {
  it('começa com maiúscula num campo vazio', () => {
    expect(juntarFala('', 'palco perto da janela', 500)).toBe('Palco perto da janela');
  });
  it('continua a frase com espaço', () => {
    expect(juntarFala('Palco perto da janela', 'e buffet na entrada', 500)).toBe('Palco perto da janela e buffet na entrada');
  });
  it('usa maiúscula depois de ponto', () => {
    expect(juntarFala('Jantar para 80 pessoas.  ', 'palco no fundo', 500)).toBe('Jantar para 80 pessoas. Palco no fundo');
  });
  it('respeita o limite do campo', () => {
    expect(juntarFala('abc', 'defghij', 6)).toHaveLength(6);
  });
});
