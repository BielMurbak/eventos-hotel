import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ehMesa, lugaresDoItem } from '../../compartilhado/cena.ts';
import { contorno, localizarPorta, paredesDaSala, pontoNaParede, type Parede } from '../../compartilhado/geometria.ts';
import type { Evento, Item, Movel, TipoEvento } from '../../compartilhado/tipos.ts';
import { criarPlaca, type Materiais } from './materiais.ts';

/**
 * Monta o salão em 3D. O x da planta vira x, e o y da planta vira z.
 * Em cada móvel, o z positivo é a frente, como o "baixo" da planta.
 */

export const ALTURA_PAREDE = 2.8;
const ALTURA_PORTA = 2.15;
const ALTURA_MESA = 0.75;
const ESPESSURA = 0.12;

export const CAMADAS = ['mesas', 'cadeiras', 'estruturas', 'decoracao', 'paredes', 'nomes'] as const;
export type Camada = (typeof CAMADAS)[number];
export type Grupos = Record<Camada, THREE.Group>;

/** Eventos com refeição servida na mesa. */
const COM_REFEICAO: TipoEvento[] = ['banquete', 'casamento', 'cafe', 'mesa_unica'];
const COM_CADERNO: TipoEvento[] = ['escolar', 'espinha_de_peixe', 'formato_u', 'meia_lua'];

const rad = (graus: number) => (-graus * Math.PI) / 180;

/** Junta peças iguais e desenha todas de uma vez. Com centenas de cadeiras, faz muita diferença. */
class Lote {
  private readonly pecas = new Map<
    string,
    { geometria: THREE.BufferGeometry; material: THREE.Material; camada: Camada; matrizes: THREE.Matrix4[] }
  >();

  /** Coloca uma peça em relação à base. `criar` só roda na primeira vez de cada chave. */
  por(
    base: THREE.Matrix4,
    chave: string,
    camada: Camada,
    material: THREE.Material,
    criar: () => THREE.BufferGeometry,
    [x, y, z]: [number, number, number],
    giro = 0,
  ): void {
    const id = `${camada}/${chave}/${material.uuid}`;
    let peca = this.pecas.get(id);
    if (!peca) {
      peca = { geometria: criar(), material, camada, matrizes: [] };
      this.pecas.set(id, peca);
    }
    const local = new THREE.Matrix4().makeRotationY(giro).setPosition(x, y, z);
    peca.matrizes.push(new THREE.Matrix4().multiplyMatrices(base, local));
  }

  montar(grupos: Grupos): void {
    for (const { geometria, material, camada, matrizes } of this.pecas.values()) {
      const malha = new THREE.InstancedMesh(geometria, material, matrizes.length);
      matrizes.forEach((m, i) => malha.setMatrixAt(i, m));
      malha.castShadow = !material.transparent;
      malha.receiveShadow = true;
      grupos[camada].add(malha);
    }
  }
}

const base = (x: number, z: number, graus: number) => new THREE.Matrix4().makeRotationY(rad(graus)).setPosition(x, 0, z);
const caixa = (l: number, a: number, p: number) => () => new THREE.BoxGeometry(l, a, p);
const cilindro = (topo: number, pe: number, altura: number, lados = 20) => () => new THREE.CylinderGeometry(topo, pe, altura, lados);

function juntar(partes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Algumas formas têm índice e outras não. Pra juntar, todas precisam ser iguais.
  const iguais = partes.map((p) => (p.index ? p.toNonIndexed() : p));
  const junta = mergeGeometries(iguais);
  new Set([...partes, ...iguais]).forEach((p) => p.dispose());
  if (!junta) throw new Error('Não deu pra juntar as peças do modelo.');
  return junta;
}

/** Empurra a barra da toalha pra fora, em ondas, como um tecido caindo. */
function ondular(g: THREE.BufferGeometry, altura: number, ondas: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const raio = Math.hypot(x, z);
    const queda = Math.max(0, 1 - pos.getY(i) / altura);
    if (raio < 0.01 || queda === 0) continue;
    const abre = queda * (0.05 + 0.025 * Math.sin(Math.atan2(z, x) * ondas));
    pos.setX(i, x + (x / raio) * abre);
    pos.setZ(i, z + (z / raio) * abre);
  }
  g.computeVertexNormals();
  return g;
}

function toalhaRedonda(raio: number): THREE.BufferGeometry {
  const perfil = [new THREE.Vector2(0, ALTURA_MESA), new THREE.Vector2(raio - 0.02, ALTURA_MESA)];
  for (let i = 0; i <= 8; i++) perfil.push(new THREE.Vector2(raio, ALTURA_MESA - 0.015 - (i / 8) * (ALTURA_MESA - 0.035)));
  return ondular(new THREE.LatheGeometry(perfil, 96), ALTURA_MESA, 18);
}

function toalhaRetangular(largura: number, profundidade: number, altura = ALTURA_MESA): THREE.BufferGeometry {
  const h = altura - 0.02;
  const g = new THREE.BoxGeometry(largura, h, profundidade, 40, 6, 24);
  g.translate(0, h / 2 + 0.02, 0);
  return ondular(g, altura, 26);
}

function estofadoDaCadeira(): THREE.BufferGeometry {
  const assento = new RoundedBoxGeometry(0.43, 0.08, 0.42, 3, 0.03);
  assento.translate(0, 0.46, 0);
  const encosto = new RoundedBoxGeometry(0.4, 0.4, 0.05, 3, 0.024);
  encosto.rotateX(0.12);
  encosto.translate(0, 0.76, 0.215);
  return juntar([assento, encosto]);
}

function armacaoDaCadeira(): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  for (const x of [-0.185, 0.185]) {
    const frente = new THREE.CylinderGeometry(0.014, 0.011, 0.43, 8);
    frente.translate(x, 0.215, -0.17);
    const tras = new THREE.CylinderGeometry(0.014, 0.012, 0.98, 8);
    tras.rotateX(0.08);
    tras.translate(x, 0.49, 0.2);
    partes.push(frente, tras);
  }
  for (const [y, z] of [[0.98, 0.24], [0.2, 0.18]] as const) {
    const barra = new THREE.CylinderGeometry(0.013, 0.013, 0.38, 8);
    barra.rotateZ(Math.PI / 2);
    barra.translate(0, y, z);
    partes.push(barra);
  }
  return juntar(partes);
}

function pesDaMesa(largura: number, profundidade: number, altura: number): THREE.BufferGeometry {
  const x = Math.max(0.05, largura / 2 - 0.08);
  const z = Math.max(0.05, profundidade / 2 - 0.08);
  return juntar(
    [[-x, -z], [x, -z], [-x, z], [x, z]].map(([px, pz]) => {
      const pe = new THREE.CylinderGeometry(0.022, 0.018, altura, 10);
      pe.translate(px!, altura / 2, pz!);
      return pe;
    }),
  );
}

function taca(): THREE.BufferGeometry {
  const perfil = [[0.032, 0], [0.032, 0.004], [0.004, 0.01], [0.004, 0.09], [0.03, 0.12], [0.034, 0.16], [0.028, 0.2]];
  return new THREE.LatheGeometry(perfil.map(([x, y]) => new THREE.Vector2(x, y)), 18);
}

function buque(raio: number, flores: number): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < flores; i++) {
    // Espalha as flores em espiral, pra ficar cheio por igual.
    const t = (i + 0.5) / flores;
    const angulo = i * 2.39996;
    const aberto = Math.sqrt(t) * raio;
    const flor = new THREE.IcosahedronGeometry(raio * 0.36, 1);
    flor.translate(Math.cos(angulo) * aberto, (1 - t) * raio * 0.75, Math.sin(angulo) * aberto);
    partes.push(flor);
  }
  return juntar(partes);
}

function cortina(largura: number, altura: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(largura, altura, Math.max(40, Math.round(largura * 28)), 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 22) * 0.045);
  g.translate(0, altura / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** Flores, vaso e velas no meio de uma mesa. */
function arranjo(lote: Lote, b: THREE.Matrix4, m: Materiais, altura: number, pequeno: boolean): void {
  const raio = pequeno ? 0.08 : 0.15;
  const vaso = pequeno ? 0.1 : 0.22;
  lote.por(b, `vaso${vaso}`, 'decoracao', m.metal, cilindro(0.055, 0.035, vaso), [0, altura + vaso / 2, 0]);
  lote.por(b, `folhas${raio}`, 'decoracao', m.folha, () => buque(raio * 1.05, 12), [0, altura + vaso - 0.03, 0]);
  lote.por(b, `flores${raio}`, 'decoracao', m.flor, () => buque(raio, 24), [0, altura + vaso + 0.015, 0]);
  if (pequeno) return;
  for (const graus of [30, 150, 270]) {
    const x = Math.cos(rad(graus)) * 0.27;
    const z = Math.sin(rad(graus)) * 0.27;
    lote.por(b, 'vela', 'decoracao', m.porcelana, cilindro(0.025, 0.025, 0.08, 14), [x, altura + 0.04, z]);
    lote.por(b, 'chama', 'decoracao', m.chama, () => new THREE.SphereGeometry(0.014, 8, 8).scale(1, 1.9, 1), [x, altura + 0.11, z]);
  }
}

function colocarMesa(lote: Lote, item: Item, movel: Movel, m: Materiais, evento: Evento): void {
  const b = base(item.x, item.y, item.rotacao);
  const { largura, profundidade } = movel;
  const trabalho = COM_CADERNO.includes(evento.tipo);
  const redonda = movel.categoria === 'mesa_redonda';

  if (redonda && movel.lugares === 0) {
    // Bistrô alto, com capa.
    const raio = largura / 2;
    lote.por(b, `bistro${raio}`, 'mesas', m.toalha, () => {
      const perfil = [[0, 1.08], [raio, 1.08], [raio, 1.04], [raio * 0.42, 0.62], [raio * 0.36, 0.5], [raio * 0.85, 0.01]];
      return new THREE.LatheGeometry(perfil.map(([x, y]) => new THREE.Vector2(x, y)), 40);
    }, [0, 0, 0]);
    lote.por(b, `laco${raio}`, 'mesas', m.destaque, cilindro(raio * 0.43, raio * 0.43, 0.07, 28), [0, 0.55, 0]);
    arranjo(lote, b, m, 1.08, true);
    return;
  }
  if (redonda) {
    const raio = largura / 2;
    lote.por(b, `toalha${raio}`, 'mesas', m.toalha, () => toalhaRedonda(raio), [0, 0, 0]);
    if (!trabalho) arranjo(lote, b, m, ALTURA_MESA, largura < 1.2);
    return;
  }
  if (trabalho) {
    lote.por(b, `tampo${largura}x${profundidade}`, 'mesas', m.madeira, () => new RoundedBoxGeometry(largura, 0.035, profundidade, 2, 0.012), [0, ALTURA_MESA - 0.018, 0]);
    lote.por(b, `pes${largura}x${profundidade}`, 'mesas', m.metalEscuro, () => pesDaMesa(largura, profundidade, ALTURA_MESA - 0.035), [0, 0, 0]);
    return;
  }
  lote.por(b, `toalha${largura}x${profundidade}`, 'mesas', m.toalha, () => toalhaRetangular(largura, profundidade), [0, 0, 0]);
  if (largura > 1) {
    lote.por(b, `caminho${largura}`, 'decoracao', m.destaque, caixa(largura * 0.92, 0.004, Math.min(0.24, profundidade * 0.3)), [0, ALTURA_MESA + 0.004, 0]);
  }
  arranjo(lote, b, m, ALTURA_MESA, true);
}

function colocarCadeira(lote: Lote, lugar: { x: number; y: number; rotacao: number }, naMesa: boolean, m: Materiais, tipo: TipoEvento): void {
  const b = base(lugar.x, lugar.y, lugar.rotacao);
  lote.por(b, 'estofado', 'cadeiras', m.estofado, estofadoDaCadeira, [0, 0, 0]);
  lote.por(b, 'armacao', 'cadeiras', m.metal, armacaoDaCadeira, [0, 0, 0]);
  if (!naMesa) return;

  const y = ALTURA_MESA;
  if (COM_REFEICAO.includes(tipo)) {
    lote.por(b, 'prato', 'decoracao', m.porcelana, cilindro(0.125, 0.085, 0.014, 32), [0, y + 0.009, -0.385]);
    lote.por(b, 'guardanapo', 'decoracao', m.destaque, caixa(0.055, 0.012, 0.15), [0, y + 0.022, -0.385]);
    lote.por(b, 'garfo', 'decoracao', m.inox, caixa(0.011, 0.004, 0.17), [-0.155, y + 0.005, -0.385]);
    lote.por(b, 'faca', 'decoracao', m.inox, caixa(0.011, 0.004, 0.18), [0.155, y + 0.005, -0.385]);
    lote.por(b, 'taca', 'decoracao', m.vidro, taca, [0.135, y + 0.003, -0.54]);
  } else if (COM_CADERNO.includes(tipo)) {
    lote.por(b, 'caderno', 'decoracao', m.papel, caixa(0.2, 0.01, 0.27), [0, y + 0.008, -0.38]);
    lote.por(b, 'caneta', 'decoracao', m.metalEscuro, cilindro(0.005, 0.005, 0.14, 8), [0.14, y + 0.074, -0.4]);
    lote.por(b, 'copo', 'decoracao', m.vidro, cilindro(0.034, 0.028, 0.11), [0.19, y + 0.057, -0.48]);
  }
}

function colocarEstrutura(lote: Lote, item: Item, movel: Movel, m: Materiais): void {
  const b = base(item.x, item.y, item.rotacao);
  const { largura: l, profundidade: p } = movel;
  const nome = movel.nome.toLowerCase();
  const chave = `${movel.id}-${l}x${p}`;
  const por = (
    parte: string,
    material: THREE.Material,
    criar: () => THREE.BufferGeometry,
    posicao: [number, number, number],
    giro = 0,
    camada: Camada = 'estruturas',
  ) => lote.por(b, `${chave}-${parte}`, camada, material, criar, posicao, giro);

  if (movel.circulavel) {
    por('borda', m.metal, caixa(l, 0.022, p), [0, 0.011, 0]);
    por('piso', m.pista, () => {
      const g = new THREE.PlaneGeometry(l - 0.1, p - 0.1);
      // A textura usa metros. Assim, os quadrados têm sempre o mesmo tamanho.
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * l, uv.getY(i) * p);
      return g.rotateX(-Math.PI / 2);
    }, [0, 0.026, 0]);
    return;
  }

  if (movel.papel === 'foco' && p < 0.7) {
    // Telão com moldura e dois apoios.
    const altura = Math.min(1.7, l * 0.5625);
    por('moldura', m.preto, caixa(l, altura + 0.08, 0.06), [0, 0.85 + altura / 2, 0]);
    por('tela', m.tela, caixa(l - 0.1, altura - 0.02, 0.01), [0, 0.85 + altura / 2, 0.036]);
    for (const x of [-l * 0.35, l * 0.35]) {
      por('apoio', m.metalEscuro, cilindro(0.025, 0.025, 0.85, 12), [x, 0.425, 0]);
      por('pe', m.metalEscuro, caixa(0.07, 0.03, Math.max(0.2, p)), [x, 0.015, 0]);
    }
    return;
  }

  if (movel.papel === 'foco' && /palco|tablado/.test(nome)) {
    const altura = 0.45;
    por('saia', m.preto, caixa(l, altura, p), [0, altura / 2, 0]);
    por('tampo', m.palco, caixa(l, 0.04, p), [0, altura + 0.02, 0]);
    por('friso', m.metal, caixa(l, 0.03, 0.015), [0, altura, p / 2]);
    por('cortina', m.cortina, () => cortina(l * 0.98, 2.2), [0, altura + 0.04, -p / 2 + 0.12], 0, 'decoracao');
    por('varao', m.metal, () => cilindro(0.025, 0.025, l, 12)().rotateZ(Math.PI / 2), [0, altura + 2.26, -p / 2 + 0.12], 0, 'decoracao');
    for (const x of [-l / 2 + 0.3, l / 2 - 0.3]) {
      por('caixa-de-som', m.preto, () => new RoundedBoxGeometry(0.36, 0.95, 0.36, 2, 0.03), [x, altura + 0.52, p / 2 - 0.3], 0, 'decoracao');
      for (const [y, raio] of [[0.32, 0.12], [0.72, 0.07]] as const) {
        por(`falante${raio}`, m.metalEscuro, () => cilindro(raio, raio, 0.02, 28)().rotateX(Math.PI / 2), [x, altura + 0.04 + y, p / 2 - 0.115], 0, 'decoracao');
      }
    }
    por('pedestal', m.metalEscuro, cilindro(0.012, 0.012, 1.45, 10), [0, altura + 0.76, p / 2 - 0.5], 0, 'decoracao');
    por('base-do-microfone', m.metalEscuro, cilindro(0.15, 0.16, 0.02, 28), [0, altura + 0.05, p / 2 - 0.5], 0, 'decoracao');
    por('microfone', m.preto, () => new THREE.SphereGeometry(0.035, 16, 12).scale(1, 1.4, 1), [0, altura + 1.52, p / 2 - 0.5], 0, 'decoracao');
    return;
  }

  if (/bolo/.test(nome)) {
    por('toalha', m.toalha, () => toalhaRetangular(l, p), [0, 0, 0]);
    let y = ALTURA_MESA;
    for (const raio of [0.24, 0.175, 0.115]) {
      por(`bolo${raio}`, m.bolo, cilindro(raio, raio, 0.15, 40), [0, y + 0.075, 0]);
      por(`fita${raio}`, m.destaque, cilindro(raio + 0.003, raio + 0.003, 0.025, 40), [0, y + 0.02, 0]);
      y += 0.15;
    }
    por('topo', m.flor, () => buque(0.07, 12), [0, y, 0]);
    return;
  }

  if (movel.papel === 'comida' && /\bbar\b/.test(nome)) {
    const balcao = Math.min(0.55, p * 0.5);
    const frente = p / 2 - balcao / 2;
    por('balcao', m.madeiraEscura, caixa(l, 1.05, balcao), [0, 0.525, frente]);
    por('tampo', m.porcelana, () => new RoundedBoxGeometry(l, 0.05, balcao, 2, 0.02), [0, 1.075, frente]);
    por('friso', m.metal, caixa(l * 0.96, 0.02, 0.01), [0, 0.2, p / 2 + 0.002]);
    por('estante', m.madeiraEscura, caixa(l * 0.9, 2, 0.04), [0, 1, -p / 2 + 0.03]);
    const quantas = Math.max(2, Math.floor((l * 0.8) / 0.16));
    for (const y of [1.15, 1.6]) {
      por('prateleira', m.madeira, caixa(l * 0.86, 0.03, 0.2), [0, y, -p / 2 + 0.13]);
      for (let i = 0; i < quantas; i++) {
        const material = i % 3 === 0 ? m.destaque : i % 3 === 1 ? m.garrafa : m.vidro;
        const x = (i - (quantas - 1) / 2) * 0.16;
        por(`garrafa${i % 3}`, material, () => juntar([
          new THREE.CylinderGeometry(0.037, 0.037, 0.2, 14),
          new THREE.CylinderGeometry(0.013, 0.034, 0.12, 14).translate(0, 0.16, 0),
        ]), [x, y + 0.115, -p / 2 + 0.14], 0, 'decoracao');
      }
    }
    return;
  }

  if (movel.papel === 'comida') {
    por('toalha', m.toalha, () => toalhaRetangular(l, p, 0.88), [0, 0, 0]);
    por('caminho', m.destaque, caixa(l * 0.96, 0.006, p * 0.4), [0, 0.885, 0], 0, 'decoracao');
    const largura = 0.5;
    const quantos = Math.max(1, Math.floor((l - 0.3) / (largura + 0.2)));
    for (let i = 0; i < quantos; i++) {
      const x = (i - (quantos - 1) / 2) * (largura + 0.2);
      por('rechaud', m.inox, () => new RoundedBoxGeometry(largura, 0.13, 0.34, 2, 0.02), [x, 1.01, 0], 0, 'decoracao');
      por('tampa', m.inox, () => {
        // Meia-cana deitada: a tampa redonda do rechaud.
        const g = new THREE.CylinderGeometry(0.165, 0.165, largura - 0.03, 28, 1, false, 0, Math.PI);
        return g.rotateZ(Math.PI / 2);
      }, [x, 1.075, 0], 0, 'decoracao');
      por('puxador', m.metalEscuro, caixa(0.13, 0.022, 0.022), [x, 1.255, 0], 0, 'decoracao');
    }
    return;
  }

  if (movel.papel === 'foco') {
    // Mesa principal, com flores na frente e um painel atrás.
    const mesa = Math.min(p, 0.8);
    const z = p / 2 - mesa / 2;
    por('toalha', m.toalha, () => toalhaRetangular(l, mesa), [0, 0, z]);
    por('faixa', m.destaque, caixa(l * 0.96, 0.006, 0.26), [0, ALTURA_MESA + 0.004, z], 0, 'decoracao');
    for (let x = -l / 2 + 0.25; x <= l / 2 - 0.2; x += 0.3) {
      por('flores', m.flor, () => buque(0.13, 18), [x, ALTURA_MESA, z + mesa / 2 - 0.1], 0, 'decoracao');
      por('folhas', m.folha, () => buque(0.14, 10), [x + 0.13, ALTURA_MESA - 0.02, z + mesa / 2 - 0.08], 0, 'decoracao');
    }
    por('painel', m.painel, () => cortina(l, 2.3), [0, 0, -p / 2 + 0.08], 0, 'decoracao');
    return;
  }

  if (/estande|stand/.test(nome)) {
    por('piso', m.palco, caixa(l, 0.03, p), [0, 0.015, 0]);
    por('fundo', m.painel, caixa(l, 2.3, 0.05), [0, 1.18, -p / 2 + 0.03]);
    for (const x of [-l / 2 + 0.03, l / 2 - 0.03]) {
      por('lateral', m.painel, caixa(0.05, 2.3, p * 0.55), [x, 1.18, -p * 0.22]);
      por('coluna', m.metalEscuro, caixa(0.05, 2.3, 0.05), [x, 1.18, p / 2 - 0.03]);
    }
    por('testeira', m.estofado, caixa(l, 0.32, 0.06), [0, 2.2, p / 2 - 0.03]);
    por('balcao', m.porcelana, () => new RoundedBoxGeometry(l * 0.5, 0.95, 0.4, 2, 0.02), [0, 0.5, p / 2 - 0.35]);
    por('faixa', m.estofado, caixa(l * 0.5 + 0.005, 0.2, 0.405), [0, 0.65, p / 2 - 0.35]);
    return;
  }

  por('corpo', m.madeira, () => new RoundedBoxGeometry(l, 0.85, p, 3, Math.min(0.03, l / 4, p / 4)), [0, 0.425, 0]);
}

/** Pedaços da parede que não são porta, medidos a partir do começo dela. */
function semAsPortas(inicio: number, fim: number, portas: [number, number][]): [number, number][] {
  let partes: [number, number][] = [[inicio, fim]];
  for (const [a, b] of portas) {
    partes = partes.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]]));
  }
  return partes.filter(([p, q]) => q - p > 0.005);
}

function construirParedes(evento: Evento, grupo: THREE.Group, m: Materiais): void {
  const cantos = evento.sala.pontos;
  const sala = contorno(cantos);
  const area = sala.reduce((s, p, i) => {
    const q = sala[(i + 1) % sala.length]!;
    return s + p.x * q.y - q.x * p.y;
  }, 0);
  const sentido = area >= 0 ? 1 : -1;

  /** Coloca uma peça reta da parede e guarda pra que lado ela olha. */
  const peca = (parede: Parede, de: number, ate: number, y0: number, y1: number, material: THREE.Material, espessura: number) => {
    const a = pontoNaParede(parede, de);
    const b = pontoNaParede(parede, ate);
    const tamanho = Math.hypot(b.x - a.x, b.y - a.y);
    if (tamanho < 0.004 || y1 - y0 < 0.004) return;
    const fora = new THREE.Vector3(((b.y - a.y) / tamanho) * sentido, 0, (-(b.x - a.x) / tamanho) * sentido);
    const malha = new THREE.Mesh(new THREE.BoxGeometry(tamanho + 0.001, y1 - y0, espessura), material);
    malha.position.set((a.x + b.x) / 2, (y0 + y1) / 2, (a.y + b.y) / 2).addScaledVector(fora, ESPESSURA / 2);
    malha.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
    malha.castShadow = true;
    malha.receiveShadow = true;
    malha.userData.fora = fora;
    grupo.add(malha);
  };

  paredesDaSala(cantos).forEach((parede, indice) => {
    const portas = evento.portas
      .filter((p) => p.parede === indice)
      .map((p): [number, number] => [p.posicao - p.largura / 2, p.posicao + p.largura / 2]);
    let andou = 0;
    parede.pontos.slice(1).forEach((q, k) => {
      const p = parede.pontos[k]!;
      const fim = andou + Math.hypot(q.x - p.x, q.y - p.y);
      for (const [de, ate] of semAsPortas(andou, fim, portas)) {
        peca(parede, de, ate, 0, ALTURA_PAREDE, m.parede, ESPESSURA);
        peca(parede, de, ate, 0, 0.12, m.rodape, ESPESSURA + 0.03);
        peca(parede, de, ate, ALTURA_PAREDE - 0.07, ALTURA_PAREDE + 0.01, m.rodape, ESPESSURA + 0.04);
      }
      andou = fim;
    });
    for (const [de, ate] of portas) {
      peca(parede, de, ate, ALTURA_PORTA, ALTURA_PAREDE, m.parede, ESPESSURA);
      peca(parede, de - 0.06, ate + 0.06, ALTURA_PORTA, ALTURA_PORTA + 0.08, m.madeiraEscura, ESPESSURA + 0.06);
      peca(parede, de - 0.06, de, 0, ALTURA_PORTA, m.madeiraEscura, ESPESSURA + 0.06);
      peca(parede, ate, ate + 0.06, 0, ALTURA_PORTA, m.madeiraEscura, ESPESSURA + 0.06);
    }
  });

  // As folhas ficam abertas pra fora, sem ocupar espaço no salão.
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, cantos);
    if (!local) continue;
    const { inicio, fim, paraDentro } = local;
    const fora = new THREE.Vector3(-paraDentro.x, 0, -paraDentro.y);
    const dupla = porta.largura >= 1.4;
    const folha = dupla ? porta.largura / 2 : porta.largura;
    for (const p of dupla ? [inicio, fim] : [inicio]) {
      const malha = new THREE.Mesh(new RoundedBoxGeometry(folha, ALTURA_PORTA - 0.02, 0.045, 2, 0.01), m.porta);
      malha.position.set(p.x, ALTURA_PORTA / 2, p.y).addScaledVector(fora, folha / 2 + ESPESSURA);
      malha.rotation.y = -Math.atan2(fora.z, fora.x);
      malha.castShadow = true;
      malha.userData.fora = fora;
      grupo.add(malha);
    }
  }
}

export function construirSalao(evento: Evento, itens: Item[], m: Materiais): { raiz: THREE.Group; grupos: Grupos } {
  const raiz = new THREE.Group();
  const grupos = Object.fromEntries(CAMADAS.map((c) => [c, new THREE.Group()])) as Grupos;
  raiz.add(...Object.values(grupos));

  const forma = new THREE.Shape(contorno(evento.sala.pontos).map((p) => new THREE.Vector2(p.x, -p.y)));
  const piso = new THREE.Mesh(new THREE.ShapeGeometry(forma), m.piso);
  piso.rotation.x = -Math.PI / 2;
  piso.receiveShadow = true;
  raiz.add(piso);
  construirParedes(evento, grupos.paredes, m);

  const lote = new Lote();
  for (const f of evento.fixos) {
    const altura = f.tapaVisao ? ALTURA_PAREDE : 1;
    const b = base(f.x, f.y, f.redondo ? 0 : f.rotacao);
    const forma = f.redondo ? cilindro(f.largura / 2, f.largura / 2, altura, 32) : caixa(f.largura, altura, f.profundidade);
    lote.por(b, `fixo-${f.id}`, 'estruturas', m.pilar, forma, [0, altura / 2, 0]);
  }

  const moveis = new Map(evento.moveis.map((x) => [x.id, x]));
  for (const item of itens) {
    const movel = moveis.get(item.movelId);
    if (!movel) continue;
    if (ehMesa(movel)) colocarMesa(lote, item, movel, m, evento);
    else if (movel.categoria === 'estrutura') colocarEstrutura(lote, item, movel, m);
    for (const lugar of lugaresDoItem(item, movel)) colocarCadeira(lote, lugar, ehMesa(movel), m, evento.tipo);

    if (movel.categoria !== 'cadeira') {
      const placa = criarPlaca(item.rotulo);
      const alto = movel.circulavel ? 0.5 : movel.categoria === 'estrutura' ? 2.6 : 1.65;
      placa.position.set(item.x, alto, item.y);
      grupos.nomes.add(placa);
    }
  }
  lote.montar(grupos);
  return { raiz, grupos };
}

/** Libera a memória de vídeo. Os materiais são descartados à parte. */
export function descartarSalao(raiz: THREE.Object3D): void {
  raiz.traverse((o) => {
    if (o instanceof THREE.Sprite) {
      o.material.map?.dispose();
      o.material.dispose();
    } else if (o instanceof THREE.Mesh) {
      (o.geometry as THREE.BufferGeometry).dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    }
  });
}
