import { conferirEscolha } from './escolha.ts';
import { faltasDeEstoque } from './estoque.ts';
import { area, arestas, contorno, dentroDoPoligono, distancia, formaDoFixo, localizarPorta, paredesDaSala } from './geometria.ts';
import type { Evento } from './tipos.ts';

/** Problemas no cadastro. Se houver algum, nem vale a pena gerar. */
export function conferirCadastro(evento: Evento): string[] {
  const erros: string[] = [];
  const cantos = evento.sala.pontos;
  const sala = contorno(cantos);
  const paredes = paredesDaSala(cantos);
  if (area(sala) < 1) erros.push('O salão está com menos de 1 m². Confira as medidas.');
  if (area(sala) > 5000) erros.push('O salão passa de 5.000 m², o limite desta versão.');
  paredes.forEach((p, i) => {
    if (p.comprimento < 0.05) erros.push(`A parede ${i + 1} tem menos de 5 cm.`);
  });

  // Em parede curva, vários trechos seguidos pertencem à mesma parede.
  const dono = paredes.flatMap((p, i) => p.pontos.slice(1).map(() => i + 1));
  const trechos = arestas(sala);
  const cruzadas = new Set<string>();
  const separados = (a: number, b: number, c: number, d: number) =>
    Math.max(a, b) < Math.min(c, d) - 0.01 || Math.max(c, d) < Math.min(a, b) - 0.01;
  for (let i = 0; i < trechos.length; i++) {
    const [a, b] = trechos[i]!;
    for (let j = i + 2; j < trechos.length; j++) {
      if (i === 0 && j === trechos.length - 1) continue;
      const [c, d] = trechos[j]!;
      if (separados(a.x, b.x, c.x, d.x) || separados(a.y, b.y, c.y, d.y)) continue;
      const entre = distancia({ pontos: [a, b], raio: 0 }, { pontos: [c, d], raio: 0 });
      if (entre < 0.001) cruzadas.add(`${dono[i]} e ${dono[j]}`);
    }
  }
  for (const par of cruzadas) erros.push(`As paredes ${par} se cruzam ou se encostam.`);

  const portas = evento.portas.flatMap((porta) => {
    const local = localizarPorta(porta, cantos);
    if (!local) {
      erros.push(`A porta "${porta.nome}" está numa parede que não existe.`);
      return [];
    }
    const sobra = porta.posicao + porta.largura / 2 - local.comprimentoParede;
    if (porta.posicao - porta.largura / 2 < -0.001 || sobra > 0.001) {
      erros.push(
        `A porta "${porta.nome}" não cabe na parede ${porta.parede + 1}, que tem ${local.comprimentoParede.toFixed(2)} m.`,
      );
    }
    return [{ porta, local }];
  });
  portas.forEach(({ porta: a }, i) => {
    for (const { porta: b } of portas.slice(i + 1)) {
      const minimo = (a.largura + b.largura) / 2 - 0.001;
      if (a.parede === b.parede && Math.abs(a.posicao - b.posicao) < minimo) {
        erros.push(`As portas "${a.nome}" e "${b.nome}" estão uma em cima da outra.`);
      }
    }
  });
  for (const fixo of evento.fixos) {
    const forma = formaDoFixo(fixo);
    if (!dentroDoPoligono(fixo, sala)) erros.push(`"${fixo.nome}" está fora do salão.`);
    for (const { porta, local } of portas) {
      if (distancia(forma, local.areaLivre) < -0.01) {
        erros.push(`"${fixo.nome}" está na frente da porta "${porta.nome}".`);
      }
    }
  }

  for (const movel of evento.moveis) {
    if (movel.obrigatorio > movel.estoque) {
      erros.push(`"${movel.nome}": o evento exige ${movel.obrigatorio}, mas há ${movel.estoque} no estoque.`);
    }
  }
  erros.push(...conferirEscolha(evento), ...faltasDeEstoque(evento));
  const { lotacao } = evento.sala;
  if (lotacao > 0 && evento.pessoas > lotacao) {
    erros.push(`São ${evento.pessoas} pessoas, mas a lotação cadastrada do salão é ${lotacao}.`);
  }
  return erros;
}
