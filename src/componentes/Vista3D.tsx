import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lugaresDoItem } from '../../compartilhado/cena.ts';
import {
  alturaDoFixo,
  alturasDaAbertura,
  contorno,
  corrimaoDoFixo,
  degrausDaEscada,
  desceDoFixo,
  escadaDoDesnivel,
  dentroDoPoligono,
  ehPorta,
  formaDoFixo,
  limites,
  localizarPorta,
  noTamanho,
  paredesDaSala,
} from '../../compartilhado/geometria.ts';
import { PISOS, type Evento, type Item, type Movel, type Piso, type Ponto } from '../../compartilhado/tipos.ts';
import { CORES_DO_VISUAL } from '../cores.ts';
import { Icone } from '../icones.tsx';
import { Acabamento } from '../tres/acabamento.ts';
import { andarDeBolo, cortina, saiaPregueada, saiaRedonda, suporteDeBolo } from '../tres/formas.ts';

const ALTURA_PAREDE = 2.8;
const ESPESSURA_PAREDE = 0.12;
const ALTURA_PORTA = 2.2;
const ALTURA_MESA = 0.75;
/** Parede entre a câmera e o salão fica quase transparente, pra não tapar a vista. */
const OPACIDADE_ESCONDIDA = 0.1;
const rad = (graus: number) => (-graus * Math.PI) / 180;

type Camera = 'geral' | 'cima' | 'entrada' | 'palco';
const CAMERAS: { id: Camera; nome: string }[] = [
  { id: 'geral', nome: 'Visão geral' },
  { id: 'cima', nome: 'De cima' },
  { id: 'entrada', nome: 'Da entrada' },
  { id: 'palco', nome: 'Do palco' },
];

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtro das texturas vistas de lado. O máximo da placa de vídeo tira as listras do piso de longe. */
let anisotropia = 4;

/** Texturas desenhadas na hora, sem baixar imagens. */
function textura(tamanho: number, desenhar: (c: CanvasRenderingContext2D, t: number) => void, repetir: [number, number] = [1, 1]) {
  const tela = document.createElement('canvas');
  tela.width = tela.height = tamanho;
  desenhar(tela.getContext('2d')!, tamanho);
  const t = new THREE.CanvasTexture(tela);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repetir);
  t.anisotropy = anisotropia;
  return t;
}

/** Números "aleatórios" que se repetem igual toda vez, pra textura não mudar a cada abertura. */
function sorteio(semente: number) {
  return () => (semente = (semente * 9301 + 49297) % 233280) / 233280;
}

/** Tacos de madeira. Cada repetição da textura cobre 2 x 2 m. */
function tacos(tons: string[], linha: string) {
  return (c: CanvasRenderingContext2D, t: number) => {
    const linhas = 8;
    const altura = t / linhas;
    const sorte = sorteio(7);
    for (let l = 0; l < linhas; l++) {
      const desvio = (l % 2) * (t / 4);
      for (let x = -t / 2; x < t; x += t / 2) {
        c.fillStyle = tons[Math.floor(sorte() * tons.length)]!;
        c.fillRect(x + desvio, l * altura, t / 2, altura);
        c.strokeStyle = linha;
        c.lineWidth = 2;
        c.strokeRect(x + desvio, l * altura, t / 2, altura);
        // Veios da madeira.
        c.strokeStyle = 'rgb(60 40 20 / 12%)';
        c.lineWidth = 1;
        for (let v = 0; v < 3; v++) {
          const y = l * altura + altura * (0.2 + sorte() * 0.6);
          c.beginPath();
          c.moveTo(x + desvio, y);
          c.bezierCurveTo(x + desvio + t / 6, y + 3, x + desvio + t / 3, y - 3, x + desvio + t / 2, y);
          c.stroke();
        }
      }
    }
  };
}

/**
 * Fundo de uma cor com manchinhas suaves (carpete, concreto, granito).
 * Pontinhos finos e de alto contraste tremem e fazem listras quando a câmera
 * mexe; por isso as manchas são borradas e de pouco contraste.
 */
function granulado(fundo: string, pontos: string[], quantos: number, tamanho: number) {
  return (c: CanvasRenderingContext2D, t: number) => {
    c.fillStyle = fundo;
    c.fillRect(0, 0, t, t);
    const sorte = sorteio(11);
    for (let k = 0; k < quantos; k++) {
      c.globalAlpha = 0.35 + sorte() * 0.35;
      c.fillStyle = pontos[k % pontos.length]!;
      const r = 1.5 + sorte() * tamanho;
      c.beginPath();
      c.arc(sorte() * t, sorte() * t, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    borrar(c, t, 1.2);
  };
}

/** Borra a textura inteira de uma vez (bem mais rápido que borrar cada mancha). */
function borrar(c: CanvasRenderingContext2D, t: number, raio: number) {
  const copia = document.createElement('canvas');
  copia.width = copia.height = t;
  copia.getContext('2d')!.drawImage(c.canvas, 0, 0);
  c.filter = `blur(${raio}px)`;
  c.drawImage(copia, 0, 0);
  c.filter = 'none';
}

/** Grama: verde com folhinhas de vários tons. */
function grama(c: CanvasRenderingContext2D, t: number) {
  c.fillStyle = '#5f8f3e';
  c.fillRect(0, 0, t, t);
  const sorte = sorteio(5);
  const tons = ['#6fa047', '#558236', '#7aab50', '#4c7731', '#86b55c'];
  for (let k = 0; k < 9000; k++) {
    c.strokeStyle = tons[k % tons.length]!;
    c.globalAlpha = 0.5 + sorte() * 0.4;
    c.lineWidth = 1 + sorte() * 1.5;
    const x = sorte() * t;
    const y = sorte() * t;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (sorte() - 0.5) * 6, y - 4 - sorte() * 8);
    c.stroke();
  }
  c.globalAlpha = 1;
  borrar(c, t, 0.6);
}

/** Placas lisas com rejunte (porcelanato e mármore). */
function placas(fundo: string, rejunte: string, divisoes: number, veios?: string) {
  return (c: CanvasRenderingContext2D, t: number) => {
    c.fillStyle = fundo;
    c.fillRect(0, 0, t, t);
    if (veios) {
      const sorte = sorteio(3);
      c.strokeStyle = veios;
      for (let k = 0; k < 14; k++) {
        c.lineWidth = 0.5 + sorte() * 1.5;
        c.beginPath();
        let x = sorte() * t;
        let y = sorte() * t;
        c.moveTo(x, y);
        for (let passo = 0; passo < 6; passo++) {
          x += (sorte() - 0.3) * t * 0.25;
          y += (sorte() - 0.5) * t * 0.15;
          c.lineTo(x, y);
        }
        c.stroke();
      }
    }
    c.strokeStyle = rejunte;
    c.lineWidth = 2;
    for (let k = 0; k <= divisoes; k++) {
      const p = (k / divisoes) * t;
      c.beginPath();
      c.moveTo(p, 0);
      c.lineTo(p, t);
      c.moveTo(0, p);
      c.lineTo(t, p);
      c.stroke();
    }
  };
}

export const NOMES_DOS_PISOS: Record<Piso, string> = {
  madeira_clara: 'Madeira clara',
  madeira_escura: 'Madeira escura',
  porcelanato: 'Porcelanato',
  marmore: 'Mármore',
  carpete: 'Carpete',
  concreto: 'Concreto',
  granito: 'Granito escuro',
  grama: 'Grama',
};

/** Textura e brilho de cada piso. "metros" é quanto cada repetição da textura cobre. */
const PISOS_3D: Record<Piso, { desenhar: (c: CanvasRenderingContext2D, t: number) => void; metros: number; brilho: number }> = {
  madeira_clara: { desenhar: tacos(['#c9a074', '#d4ad80', '#be9268', '#cfa678', '#c39a6e'], 'rgb(90 60 35 / 30%)'), metros: 2, brilho: 0.55 },
  madeira_escura: { desenhar: tacos(['#6b4429', '#7a5032', '#5f3b23', '#734a2d', '#664027'], 'rgb(25 14 6 / 45%)'), metros: 2, brilho: 0.45 },
  porcelanato: { desenhar: placas('#e4e2dd', 'rgb(150 145 138 / 55%)', 2), metros: 1.2, brilho: 0.25 },
  marmore: { desenhar: placas('#f1efea', 'rgb(160 155 150 / 50%)', 1, 'rgb(120 118 115 / 28%)'), metros: 1.2, brilho: 0.15 },
  carpete: { desenhar: granulado('#4a2f3d', ['#56374a', '#402834', '#5e4152'], 2500, 3), metros: 2, brilho: 1 },
  concreto: { desenhar: granulado('#a7a8a6', ['#9d9e9c', '#b1b2af', '#959694'], 2200, 5), metros: 3, brilho: 0.85 },
  granito: { desenhar: granulado('#2e2f33', ['#3f4045', '#26272a', '#55565b', '#6b6258'], 3500, 3), metros: 2, brilho: 0.35 },
  grama: { desenhar: grama, metros: 2, brilho: 1 },
};

function materialDoPiso(tipo: Piso, largura: number, profundidade: number) {
  const piso = PISOS_3D[tipo] ?? PISOS_3D.madeira_clara;
  const mapa = textura(1024, piso.desenhar, [largura / piso.metros, profundidade / piso.metros]);
  return new THREE.MeshStandardMaterial({ color: '#ffffff', map: mapa, roughness: piso.brilho });
}

/** Pista quadriculada, com 60 cm por quadrado. */
const quadriculado = (largura: number, profundidade: number) =>
  textura(
    128,
    (c, t) => {
      c.fillStyle = '#efeae1';
      c.fillRect(0, 0, t, t);
      c.fillStyle = '#0d0d10';
      c.fillRect(0, 0, t / 2, t / 2);
      c.fillRect(t / 2, t / 2, t / 2, t / 2);
    },
    [largura / 1.2, profundidade / 1.2],
  );

/** Número da mesa, sempre virado pra câmera. */
function etiqueta(texto: string): THREE.Sprite {
  const t = textura(128, (c, s) => {
    c.fillStyle = 'rgb(20 58 71 / 92%)';
    c.beginPath();
    c.arc(s / 2, s / 2, s / 2 - 4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = `600 ${texto.length > 3 ? 34 : 46}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(texto, s / 2, s / 2 + 2);
  });
  // Tamanho fixo na tela, perto ou longe.
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.scale.set(0.04, 0.04, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Nome de uma estrutura (palco, backstage...), sempre virado pra câmera. */
function placa(texto: string, cor: string): THREE.Sprite {
  const t = textura(512, (c, s) => {
    const altura = s / 4;
    c.clearRect(0, 0, s, s);
    c.font = '600 56px system-ui, sans-serif';
    const largura = Math.min(s - 8, c.measureText(texto).width + 64);
    c.fillStyle = cor;
    c.beginPath();
    c.roundRect((s - largura) / 2, (s - altura) / 2, largura, altura, altura / 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(texto, s / 2, s / 2 + 3, s - 40);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.scale.set(0.16, 0.16, 1);
  sprite.renderOrder = 11;
  return sprite;
}

/** Painel de LED: faixas de cor que lembram a tela de um show. */
const painelDeLed = () =>
  textura(256, (c, s) => {
    const g = c.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, '#2b0b5e');
    g.addColorStop(0.5, '#a3127a');
    g.addColorStop(1, '#0b6aa8');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
    c.strokeStyle = 'rgb(255 255 255 / 10%)';
    for (let k = 0; k < s; k += 8) {
      c.beginPath();
      c.moveTo(k, 0);
      c.lineTo(k, s);
      c.moveTo(0, k);
      c.lineTo(s, k);
      c.stroke();
    }
  });

/** Altura do piso de cada estrutura que tem gente em cima. */
const ALTURA_DO_PALCO = 1;
const ALTURA_DO_CAMAROTE = 0.6;

interface Cenario {
  grupo: THREE.Group;
  paredes: { malha: THREE.Mesh; meio: THREE.Vector3; paraFora: THREE.Vector3 }[];
  etiquetas: THREE.Group;
  entrada: { posicao: THREE.Vector3; alvo: THREE.Vector3 } | null;
  palco: { posicao: THREE.Vector3; alvo: THREE.Vector3 } | null;
}

/** Monta o salão em 3D. O x da planta vira x, e o y da planta vira z. */
function montarCena(evento: Evento, itens: Item[]): Cenario {
  const grupo = new THREE.Group();
  const sala = contorno(evento.sala.pontos);
  const b = limites(sala);
  const centro = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };

  const material = (cor: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: cor, roughness: 0.75, ...extra });
  const m = {
    piso: materialDoPiso(evento.sala.piso, b.x1 - b.x0, b.y1 - b.y0),
    rodape: material('#6d5a4a'),
    porta: material('#7a4f2c', { roughness: 0.5 }),
    batente: material('#efe7da'),
    fixo: material('#c9ced1', { roughness: 0.9 }),
    toalha: material('#fbfaf6', { roughness: 0.95 }),
    tampo: material('#8a6242', { roughness: 0.45 }),
    cadeira: material('#c9a44c', { metalness: 0.55, roughness: 0.35 }),
    assento: material('#7d2433', { roughness: 0.85 }),
    prato: material('#ffffff', { roughness: 0.25 }),
    copo: material('#d8eef5', { roughness: 0.05, transparent: true, opacity: 0.55 }),
    vaso: material('#d7d2c4', { roughness: 0.3, metalness: 0.2 }),
    flores: material('#e58fa3', { roughness: 0.9 }),
    folhas: material('#5f8a4e', { roughness: 0.9 }),
    palco: material('#26313a', { roughness: 0.6 }),
    carpete: material('#3a2a33', { roughness: 1 }),
    caixaSom: material('#15181b', { roughness: 0.5 }),
    tela: material('#dfeaf2', { emissive: '#a9c8e0', emissiveIntensity: 0.55, roughness: 0.3 }),
    moldura: material('#1c2226'),
    inox: material('#cfd5d8', { metalness: 0.85, roughness: 0.25 }),
    balcao: material('#4a3426', { roughness: 0.4 }),
    bolo: material('#f6efe6', { roughness: 0.7 }),
    estande: material('#eef1f3'),
    estrutura: material('#7b8a92'),
    preto: material('#121318', { roughness: 0.95 }),
    trelica: material('#b9c1c6', { metalness: 0.85, roughness: 0.3 }),
    ledCiano: material('#7fe3ff', { emissive: '#36c9ff', emissiveIntensity: 1.6 }),
    ledRosa: material('#ff7ad9', { emissive: '#ff2fb3', emissiveIntensity: 1.6 }),
    painel: new THREE.MeshStandardMaterial({ map: painelDeLed(), emissive: '#ffffff', emissiveMap: painelDeLed(), emissiveIntensity: 0.9 }),
    feixe: new THREE.MeshBasicMaterial({ color: '#ffd9fb', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false }),
    feixeAzul: new THREE.MeshBasicMaterial({ color: '#b9e8ff', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false }),
    madeiraClara: material('#c8a273', { roughness: 0.5 }),
    sofa: material('#2a2f3a', { roughness: 0.9 }),
    almofada: material('#a8741a', { roughness: 0.9 }),
    carpeteVip: material('#7a1638', { roughness: 1 }),
    dourado: material('#d4a83a', { metalness: 0.8, roughness: 0.3 }),
    cordao: material('#9b1030', { roughness: 0.7 }),
    areaPiso: material('#9fb8c4', { transparent: true, opacity: 0.35, roughness: 1 }),
    pedra: material('#ece9e4', { roughness: 0.2, metalness: 0.05 }),
    rebaixo: material('#b9b2a8', { roughness: 0.7 }),
    ripado: material('#7a5234', { roughness: 0.55 }),
    ledQuente: material('#ffd9a0', { emissive: '#ffb347', emissiveIntensity: 1.2 }),
    tecidoPreto: material('#18191d', { roughness: 1 }),
    garrafas: [material('#2f6b3a', { roughness: 0.15 }), material('#8a3b1e', { roughness: 0.15 }), material('#d9cfa8', { roughness: 0.15 }), material('#3b2a5a', { roughness: 0.15 })],
    planta: material('#4f7f3a', { roughness: 0.9 }),
    cromado: material('#dfe3e6', { metalness: 0.55, roughness: 0.28 }),
    faixaAmarela: material('#f2c230', { roughness: 0.6 }),
    veludo: new THREE.MeshPhysicalMaterial({ color: '#1c1b22', roughness: 0.95, sheen: 1, sheenColor: new THREE.Color('#4a4a5e'), sheenRoughness: 0.6, side: THREE.DoubleSide }),
    saia: new THREE.MeshPhysicalMaterial({ color: '#fbfaf6', roughness: 0.9, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), side: THREE.DoubleSide }),
    aluminio: material('#c3c9ce', { metalness: 0.9, roughness: 0.32 }),
    vidro: new THREE.MeshPhysicalMaterial({
      color: '#d6eaf1',
      metalness: 0,
      roughness: 0.04,
      transparent: true,
      opacity: 0.2,
      envMapIntensity: 1.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    caixilho: material('#3a3f44', { metalness: 0.6, roughness: 0.4 }),
    ceu: new THREE.MeshBasicMaterial({
      map: textura(64, (c, t) => {
        const degrade = c.createLinearGradient(0, 0, 0, t);
        degrade.addColorStop(0, '#8fbfe3');
        degrade.addColorStop(0.62, '#e4f0f7');
        degrade.addColorStop(0.7, '#a9c49a');
        degrade.addColorStop(1, '#7f9f72');
        c.fillStyle = degrade;
        c.fillRect(0, 0, t, t);
      }),
      side: THREE.FrontSide,
    }),
    folhaDaPorta: material('#6b4426', { roughness: 0.45 }),
    almofadaDaPorta: material('#5c3a20', { roughness: 0.5 }),
    grade: material('#0f1113', { roughness: 0.75, metalness: 0.2 }),
    lampada: material('#fff3d6', { emissive: '#ffe2a8', emissiveIntensity: 2 }),
    coberturaBranca: new THREE.MeshPhysicalMaterial({ color: '#fbf8f2', roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color('#ffffff') }),
    coberturaRosa: new THREE.MeshPhysicalMaterial({ color: '#f3d3d8', roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color('#ffffff') }),
    perola: material('#fffdf6', { roughness: 0.25, metalness: 0.15 }),
    porcelana: material('#ffffff', { roughness: 0.15, metalness: 0.05 }),
    cetim: new THREE.MeshPhysicalMaterial({ color: '#d9b77a', roughness: 0.35, sheen: 1, sheenColor: new THREE.Color('#fff0cc') }),
  };

  // Geometrias repetidas são criadas uma vez só.
  const cache = new Map<string, THREE.BufferGeometry>();
  const geo = <T extends THREE.BufferGeometry>(chave: string, criar: () => T): T => {
    if (!cache.has(chave)) cache.set(chave, criar());
    return cache.get(chave) as T;
  };
  const caixa = (l: number, a: number, p: number) => geo(`caixa${l}|${a}|${p}`, () => new THREE.BoxGeometry(l, a, p));
  const cilindro = (r1: number, r2: number, a: number, lados = 32, aberto = false) =>
    geo(`cil${r1}|${r2}|${a}|${lados}|${aberto}`, () => new THREE.CylinderGeometry(r1, r2, a, lados, 1, aberto));

  const por = (pai: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sombra = true) => {
    const malha = new THREE.Mesh(g, mat);
    malha.position.set(x, y, z);
    malha.castShadow = sombra;
    malha.receiveShadow = true;
    pai.add(malha);
    return malha;
  };
  /** Um grupo no ponto do item, já girado. Dentro dele, x é a largura e z a profundidade. */
  const noItem = (x: number, y: number, rotacao: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, y);
    g.rotation.y = rad(rotacao);
    grupo.add(g);
    return g;
  };

  // Piso e chão em volta.
  const forma = new THREE.Shape(sala.map((p) => new THREE.Vector2(p.x, -p.y)));
  // Piso rebaixado: um buraco no piso do salão, com o fundo desenhado mais abaixo.
  for (const f of evento.fixos) {
    if (!desceDoFixo(f) || f.redondo || !dentroDoPoligono(f, sala)) continue;
    forma.holes.push(new THREE.Path(formaDoFixo(f).pontos.map((p) => new THREE.Vector2(p.x, -p.y))));
  }
  const chao = new THREE.Mesh(new THREE.ShapeGeometry(forma), m.piso);
  chao.rotation.x = -Math.PI / 2;
  chao.receiveShadow = true;
  // A textura segue os metros da planta.
  const uv = chao.geometry.attributes.uv!;
  const posicoes = chao.geometry.attributes.position!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (posicoes.getX(i) - b.x0) / (b.x1 - b.x0), (posicoes.getY(i) + b.y1) / (b.y1 - b.y0));
  grupo.add(chao);

  // Paredes. Cada trecho sabe pra que lado fica a rua, pra sumir quando a câmera estiver lá.
  const paredes: Cenario['paredes'] = [];
  const aberto = evento.sala.aberto;
  const listaDeParedes = aberto ? [] : paredesDaSala(evento.sala.pontos);
  listaDeParedes.forEach((parede, indiceDaParede) => {
    // Onde ficam as portas e janelas desta parede: em metros a partir do começo dela, e do chão.
    const vaos = evento.portas
      .filter((porta) => porta.parede === indiceDaParede)
      .map((porta) => {
        const folga = ehPorta(porta) ? 0.04 : 0;
        const { peitoril, altura } = alturasDaAbertura(porta);
        const topo = ehPorta(porta) ? ALTURA_PORTA + 0.1 : Math.min(ALTURA_PAREDE, peitoril + altura);
        return { de: porta.posicao - porta.largura / 2 - folga, ate: porta.posicao + porta.largura / 2 + folga, baixo: peitoril, topo };
      });
    let andado = 0;
    parede.pontos.slice(1).forEach((fim, k) => {
      const inicio = parede.pontos[k]!;
      const tamanho = Math.hypot(fim.x - inicio.x, fim.y - inicio.y);
      if (tamanho < 0.01) return;
      const d0 = andado;
      andado += tamanho;
      const normal = { x: -(fim.y - inicio.y) / tamanho, y: (fim.x - inicio.x) / tamanho };
      const meioDoTrecho = { x: (inicio.x + fim.x) / 2, y: (inicio.y + fim.y) / 2 };
      const paraDentro = dentroDoPoligono({ x: meioDoTrecho.x + normal.x * 0.05, y: meioDoTrecho.y + normal.y * 0.05 }, sala) ? 1 : -1;
      const fora = { x: -normal.x * paraDentro, y: -normal.y * paraDentro };
      const ponto = (d: number): Ponto => ({ x: inicio.x + ((fim.x - inicio.x) * (d - d0)) / tamanho, y: inicio.y + ((fim.y - inicio.y) * (d - d0)) / tamanho });

      // Pedaços cheios (do chão ao teto), vergas (em cima das portas e janelas) e peitoris (embaixo das janelas).
      const cortes = vaos
        .filter((v) => v.ate > d0 && v.de < d0 + tamanho)
        .map((v) => ({ ...v, de: Math.max(v.de, d0), ate: Math.min(v.ate, d0 + tamanho) }))
        .sort((x, y) => x.de - y.de);
      const pedacos: { de: number; ate: number; y0: number; y1: number }[] = [];
      let cursor = d0;
      for (const v of cortes) {
        if (v.de > cursor + 0.01) pedacos.push({ de: cursor, ate: v.de, y0: 0, y1: ALTURA_PAREDE });
        const de = Math.max(v.de, cursor);
        if (v.ate > de + 0.01) {
          if (v.topo < ALTURA_PAREDE - 0.01) pedacos.push({ de, ate: v.ate, y0: v.topo, y1: ALTURA_PAREDE });
          if (v.baixo > 0.01) pedacos.push({ de, ate: v.ate, y0: 0, y1: v.baixo });
        }
        cursor = Math.max(cursor, v.ate);
      }
      if (d0 + tamanho > cursor + 0.01) pedacos.push({ de: cursor, ate: d0 + tamanho, y0: 0, y1: ALTURA_PAREDE });

      for (const { de, ate, y0, y1 } of pedacos) {
        const a = ponto(de);
        const b = ponto(ate);
        const comprimento = Math.hypot(b.x - a.x, b.y - a.y);
        const alto = y1 - y0;
        // Pedaço de ponta ganha a espessura da parede pra fechar o canto com a vizinha.
        const sobra = (de <= d0 + 0.001 ? ESPESSURA_PAREDE / 2 : 0) + (ate >= d0 + tamanho - 0.001 ? ESPESSURA_PAREDE / 2 : 0);
        const desvio = ((ate >= d0 + tamanho - 0.001 ? 1 : 0) - (de <= d0 + 0.001 ? 1 : 0)) * (ESPESSURA_PAREDE / 4);
        const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const giro = -Math.atan2(fim.y - inicio.y, fim.x - inicio.x);
        const malha = new THREE.Mesh(caixa(comprimento + sobra, alto, ESPESSURA_PAREDE), material('#f2ede4', { roughness: 0.9 }));
        // Afasta metade da espessura pra fora, pra parede não invadir o salão.
        malha.position.set(meio.x + (fora.x * ESPESSURA_PAREDE) / 2, y0 + alto / 2, meio.y + (fora.y * ESPESSURA_PAREDE) / 2);
        malha.rotation.y = giro;
        malha.translateX(desvio);
        malha.receiveShadow = true;
        malha.castShadow = true;
        if (y0 === 0) {
          const rodape = new THREE.Mesh(caixa(comprimento + sobra, 0.1, 0.02), m.rodape);
          // O rodapé fica do lado de dentro: o z local aponta pra dentro ou pra fora conforme o sentido da parede.
          const zDentro = new THREE.Vector3(-fora.x, 0, -fora.y).applyAxisAngle(new THREE.Vector3(0, 1, 0), -giro).z;
          rodape.position.set(0, -alto / 2 + 0.05, Math.sign(zDentro) * (ESPESSURA_PAREDE / 2 + 0.01));
          malha.add(rodape);
        }
        grupo.add(malha);
        paredes.push({ malha, meio: new THREE.Vector3(meio.x, ALTURA_PAREDE / 2, meio.y), paraFora: new THREE.Vector3(fora.x, 0, fora.y) });
      }
    });
  });

  // Portas: batente claro e folha de madeira, saindo um pouco dos dois lados da parede.
  let entrada: Cenario['entrada'] = null;
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, evento.sala.pontos);
    if (!local) continue;
    const giro = Math.atan2(local.fim.y - local.inicio.y, local.fim.x - local.inicio.x);
    const g = noItem(local.centro.x - (local.paraDentro.x * ESPESSURA_PAREDE) / 2, local.centro.y - (local.paraDentro.y * ESPESSURA_PAREDE) / 2, 0);
    g.rotation.y = -giro;
    if (!ehPorta(porta)) {
      // Janela ou vidro: ninguém entra por aqui, então não vira a câmera da entrada.
      if (!aberto) janela(g, porta, Math.sign(-Math.sin(giro) * local.paraDentro.x + Math.cos(giro) * local.paraDentro.y) || 1);
      continue;
    }
    if (aberto) {
      // Ao ar livre, a entrada é um pórtico: dois postes e uma faixa em cima.
      for (const lado of [-1, 1]) por(g, cilindro(0.08, 0.08, 3, 12), m.balcao, lado * (porta.largura / 2 + 0.1), 1.5, 0);
      por(g, caixa(porta.largura + 0.5, 0.5, 0.06), m.palco, 0, 2.85, 0);
    } else {
      // O z do grupo aponta pra um lado da parede; "s" diz se é o lado de dentro do salão.
      const s = Math.sign(-Math.sin(giro) * local.paraDentro.x + Math.cos(giro) * local.paraDentro.y) || 1;
      portaDeMadeira(g, porta.largura, s);
    }
    if (!entrada) {
      const dentro = (d: number): Ponto => ({ x: local.centro.x + local.paraDentro.x * d, y: local.centro.y + local.paraDentro.y * d });
      // Um passo depois das folhas abertas.
      const p = dentro(1.4);
      entrada = { posicao: new THREE.Vector3(p.x, 1.65, p.y), alvo: new THREE.Vector3(centro.x, 0.9, centro.y) };
    }
  }

  for (const f of evento.fixos) {
    const g = noItem(f.x, f.y, f.rotacao);
    const alturaFixo = alturaDoFixo(f);
    const corrimao = corrimaoDoFixo(f);
    if (f.tipo === 'escada' && !f.redondo) {
      // Degraus de uns 17 cm subindo pro fundo (o -z da peça), com faixa antiderrapante na ponta.
      const degraus = degrausDaEscada(f);
      const passo = f.profundidade / degraus;
      const espelho = alturaFixo / degraus;
      for (let k = 0; k < degraus; k++) {
        const alto = espelho * (k + 1);
        por(g, caixa(f.largura, alto, passo), m.pedra, 0, alto / 2, f.profundidade / 2 - passo * (k + 0.5));
        por(g, caixa(f.largura, 0.012, 0.04), m.faixaAmarela, 0, alto + 0.006, f.profundidade / 2 - passo * k - 0.02, false);
      }
      // Corrimão a 90 cm de cada degrau, acompanhando a subida, com uma ponta reta no alto.
      const lados = corrimao === 'dois_lados' ? [-1, 1] : corrimao === 'um_lado' ? [-1] : [];
      for (const lado of lados) {
        const x = lado * (f.largura / 2 - 0.06);
        const zBaixo = f.profundidade / 2 - passo / 2;
        const zAlto = -f.profundidade / 2 + passo / 2;
        const baixo = new THREE.Vector3(x, espelho + 0.9, zBaixo);
        const alto = new THREE.Vector3(x, alturaFixo + 0.9, zAlto);
        tubo(g, baixo, alto, 0.022, m.aluminio);
        tubo(g, alto, new THREE.Vector3(x, alturaFixo + 0.9, -f.profundidade / 2), 0.022, m.aluminio);
        for (let k = 0; k < degraus; k += Math.max(1, Math.floor(degraus / 3))) {
          const z = f.profundidade / 2 - passo * (k + 0.5);
          tubo(g, new THREE.Vector3(x, espelho * (k + 1), z), new THREE.Vector3(x, espelho * (k + 1) + 0.9, z), 0.016, m.aluminio);
        }
        tubo(g, new THREE.Vector3(x, alturaFixo, zAlto), new THREE.Vector3(x, alturaFixo + 0.9, zAlto), 0.016, m.aluminio);
      }
    } else if (f.tipo === 'desnivel' && !f.redondo) {
      const h = alturaFixo;
      const desce = desceDoFixo(f);
      const escada = escadaDoDesnivel(f);
      const L = f.largura;
      const P = f.profundidade;
      // A escadinha fica no meio da frente (+z) e entra no desnível.
      const escL = escada ? escada.largura : 0;
      const escP = escada ? escada.profundidade : 0;
      const lateral = (L - escL) / 2;
      if (desce) {
        // Piso rebaixado: o piso do salão tem um buraco aqui (veja "buracos"); embaixo, o fundo e as paredes.
        por(g, caixa(L, 0.02, P), m.piso, 0, -h - 0.01, 0);
        for (const lado of [-1, 1]) {
          por(g, caixa(L, h, 0.04), m.rebaixo, 0, -h / 2, lado * (P / 2 - 0.02));
          por(g, caixa(0.04, h, P), m.rebaixo, lado * (L / 2 - 0.02), -h / 2, 0);
        }
        if (escada) {
          // Cada degrau é um bloco do fundo até o seu piso, descendo da borda pra dentro.
          for (let k = 0; k < escada.degraus - 1; k++) {
            const topo = -escada.espelho * (k + 1);
            const alto = h + topo;
            por(g, caixa(escL, alto, escada.piso), m.pedra, 0, -h + alto / 2, P / 2 - escada.piso * (k + 0.5));
            por(g, caixa(escL, 0.012, 0.04), m.faixaAmarela, 0, topo + 0.006, P / 2 - escada.piso * k - 0.02, false);
          }
        }
        // Faixa amarela na borda, no nível do salão.
        for (const lado of [-1, 1]) {
          por(g, caixa(L, 0.012, 0.06), m.faixaAmarela, 0, 0.006, lado * (P / 2 + 0.03), false);
          por(g, caixa(0.06, 0.012, P), m.faixaAmarela, lado * (L / 2 + 0.03), 0.006, 0, false);
        }
      } else {
        // Piso mais alto: o fundo inteiro e, na frente, os dois lados da escada.
        por(g, caixa(L, h, P - escP), m.pedra, 0, h / 2, -escP / 2);
        if (escP > 0 && lateral > 0.01) {
          for (const lado of [-1, 1]) por(g, caixa(lateral, h, escP), m.pedra, lado * (escL / 2 + lateral / 2), h / 2, P / 2 - escP / 2);
        }
        if (escada) {
          for (let k = 0; k < escada.degraus - 1; k++) {
            const alto = escada.espelho * (k + 1);
            por(g, caixa(escL, alto, escada.piso), m.pedra, 0, alto / 2, P / 2 - escada.piso * (k + 0.5));
            por(g, caixa(escL, 0.012, 0.04), m.faixaAmarela, 0, alto + 0.006, P / 2 - escada.piso * k - 0.02, false);
          }
        }
        for (const lado of [-1, 1]) {
          por(g, caixa(L, 0.012, 0.06), m.faixaAmarela, 0, h + 0.006, lado * (P / 2 - 0.03), false);
          por(g, caixa(0.06, 0.012, P), m.faixaAmarela, lado * (L / 2 - 0.03), h + 0.006, 0, false);
        }
      }
      // Guarda-corpo de vidro no fundo, nos lados e na frente, com o vão da escada aberto.
      if (corrimao === 'volta') {
        const y = desce ? 0 : h;
        const lados: [number, number, number, number][] = [
          [0, -P / 2 + 0.04, L - 0.08, 0],
          [-L / 2 + 0.04, 0, P - 0.08, Math.PI / 2],
          [L / 2 - 0.04, 0, P - 0.08, Math.PI / 2],
        ];
        const frente = escada ? lateral - 0.04 : L - 0.08;
        if (frente > 0.3) {
          if (escada) for (const lado of [-1, 1]) lados.push([lado * (escL / 2 + lateral / 2), P / 2 - 0.04, frente, 0]);
          else if (desce) lados.push([0, P / 2 - 0.04, frente, 0]);
        }
        for (const [x, z, comprimento, giro] of lados) {
          const painel = new THREE.Group();
          painel.position.set(x, y, z);
          painel.rotation.y = giro;
          guardaCorpo(painel, comprimento);
          g.add(painel);
        }
      }
    } else if (f.tipo === 'divisoria' && !f.redondo) {
      por(g, caixa(f.largura, alturaFixo, Math.max(0.08, f.profundidade)), m.fixo, 0, alturaFixo / 2, 0);
    } else if (f.tipo === 'vidro' && !f.redondo) {
      // Divisória de vidro: painéis com montantes a cada 1,2 m e trilhos em cima e embaixo.
      const comprimento = f.largura;
      por(g, caixa(comprimento, alturaFixo - 0.08, 0.012), m.vidro, 0, alturaFixo / 2, 0, false);
      por(g, caixa(comprimento, 0.05, 0.06), m.caixilho, 0, 0.025, 0);
      por(g, caixa(comprimento, 0.04, 0.06), m.caixilho, 0, alturaFixo - 0.02, 0);
      const vaos = Math.max(1, Math.round(comprimento / 1.2));
      for (let k = 0; k <= vaos; k++) por(g, caixa(0.04, alturaFixo, 0.05), m.caixilho, -comprimento / 2 + (comprimento / vaos) * k, alturaFixo / 2, 0);
    } else if (f.tipo === 'balcao' && !f.redondo) {
      por(g, caixa(f.largura, alturaFixo - 0.03, f.profundidade), m.balcao, 0, (alturaFixo - 0.03) / 2, 0);
      por(g, caixa(f.largura + 0.06, 0.04, f.profundidade + 0.06), m.pedra, 0, alturaFixo - 0.01, 0);
    } else {
      const altura = f.tapaVisao ? ALTURA_PAREDE : 1;
      por(g, f.redondo ? cilindro(f.largura / 2, f.largura / 2, altura, 28) : caixa(f.largura, altura, f.profundidade), m.fixo, 0, altura / 2, 0);
    }
  }

  const moveis = new Map(evento.moveis.map((mv) => [mv.id, mv]));
  const cadeiras: { x: number; y: number; rotacao: number; mesa: boolean }[] = [];
  const etiquetas = new THREE.Group();
  let palco: Cenario['palco'] = null;

  for (const item of itens) {
    const cadastrado = moveis.get(item.movelId);
    if (!cadastrado) continue;
    const movel = noTamanho(item, cadastrado);
    const lugares = lugaresDoItem(item, movel);
    const temGente = movel.categoria !== 'cadeira' && lugares.length > 0;
    cadeiras.push(...lugares.map((l) => ({ ...l, mesa: temGente })));
    const g = noItem(item.x, item.y, item.rotacao);

    if (movel.categoria === 'mesa_redonda' || movel.categoria === 'mesa_retangular') {
      mesa(g, movel, temGente);
      if (temGente && item.rotulo) {
        const e = etiqueta(item.rotulo);
        e.position.set(item.x, 1.75, item.y);
        etiquetas.add(e);
      }
    } else if (movel.categoria === 'estrutura') {
      // A mesa de DJ em cima do palco sobe junto.
      const sobrePalco =
        movel.visual === 'dj' &&
        itens.some((outro) => {
          const achado = moveis.get(outro.movelId);
          const m = achado && noTamanho(outro, achado);
          return m?.visual === 'palco' && Math.abs(outro.x - item.x) < m.largura / 2 && Math.abs(outro.y - item.y) < m.largura / 2;
        });
      estrutura(g, movel, sobrePalco ? ALTURA_DO_PALCO : 0);
      if (movel.visual !== 'padrao' || movel.foraDoEstoque) {
        const cor = CORES_DO_VISUAL[movel.visual]?.fundo ?? '#24475a';
        const p = placa(item.rotulo || movel.nome, movel.circulavel ? '#5d6f78' : cor);
        const alto = { palco: 6.6, dj: 2.6, backstage: 3.2, camarote: 2.6, telao: 3.8 }[movel.visual as string] ?? 1.4;
        p.position.set(item.x, alto + (movel.visual === 'dj' ? 0.6 : 0), item.y);
        etiquetas.add(p);
      }
      if (movel.papel === 'foco' && (!palco || movel.visual === 'palco')) {
        // Na beira do palco, na altura de quem está em pé nele, olhando pra frente do palco.
        // A frente é o +y da peça girada (o montador vira o palco pro salão).
        const giro = (item.rotacao * Math.PI) / 180;
        const frente = { x: -Math.sin(giro), y: Math.cos(giro) };
        const alto = movel.visual === 'palco' ? ALTURA_DO_PALCO + 1.7 : 2.4;
        const recuo = movel.visual === 'palco' ? Math.max(0, movel.profundidade / 2 - 2.2) : movel.profundidade / 2 + 0.2;
        const p = { x: item.x + frente.x * recuo, y: item.y + frente.y * recuo };
        palco = { posicao: new THREE.Vector3(p.x, alto, p.y), alvo: new THREE.Vector3(p.x + frente.x * 10, 0.8, p.y + frente.y * 10) };
      }
    }
  }

  function mesa(g: THREE.Group, movel: Movel, comToalha: boolean) {
    const { largura: l, profundidade: p } = movel;
    if (movel.categoria === 'mesa_redonda' && !comToalha) {
      // Mesa bistrô alta: tampo claro com borda, coluna cromada, base redonda e uma vela no meio.
      const alto = 1.08;
      por(g, cilindro(l / 2, l / 2, 0.035, 32), m.pedra, 0, alto, 0);
      por(g, cilindro(l / 2 + 0.005, l / 2 + 0.005, 0.012, 32), m.cromado, 0, alto - 0.022, 0, false);
      por(g, cilindro(0.03, 0.03, alto - 0.04, 14), m.cromado, 0, (alto - 0.04) / 2 + 0.02, 0);
      por(g, cilindro(0.08, 0.06, 0.06, 16), m.cromado, 0, alto - 0.06, 0, false);
      por(g, cilindro(0.24, 0.26, 0.025, 28), m.cromado, 0, 0.0125, 0);
      por(g, cilindro(0.04, 0.04, 0.08, 14), m.copo, 0, alto + 0.058, 0, false);
      por(g, cilindro(0.025, 0.025, 0.05, 10), m.ledQuente, 0, alto + 0.045, 0, false);
      return;
    }
    if (movel.categoria === 'mesa_redonda') {
      // Toalha até o chão e um arranjo no meio.
      por(g, cilindro(l / 2 + 0.03, l / 2 + 0.03, 0.02, 40), m.toalha, 0, ALTURA_MESA, 0);
      // Toalha caindo em dobras até o chão.
      por(g, geo(`saia-redonda${l}`, () => saiaRedonda(l / 2 + 0.03, ALTURA_MESA - 0.01, 26, 0.03)), m.saia, 0, 0, 0);
      arranjo(g, 0, 0);
    } else if (comToalha) {
      por(g, caixa(l + 0.04, 0.02, p + 0.04), m.toalha, 0, ALTURA_MESA, 0);
      por(g, caixa(l + 0.05, ALTURA_MESA - 0.02, p + 0.05), m.toalha, 0, (ALTURA_MESA - 0.02) / 2, 0);
      const arranjos = Math.max(1, Math.round(l / 1.8));
      for (let i = 0; i < arranjos; i++) arranjo(g, -l / 2 + (l / arranjos) * (i + 0.5), 0, 0.6);
    } else {
      por(g, caixa(l, 0.05, p), m.tampo, 0, ALTURA_MESA - 0.025, 0);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        por(g, caixa(0.05, ALTURA_MESA - 0.05, 0.05), m.cadeira, sx * (l / 2 - 0.06), (ALTURA_MESA - 0.05) / 2, sz * (p / 2 - 0.06));
      }
    }
  }

  /** Arranjo de centro: vaso de vidro, um buquê de flores pequenas em duas cores e folhas caindo. */
  function arranjo(g: THREE.Object3D, x: number, z: number, escala = 1) {
    const e = escala;
    por(g, cilindro(0.055 * e, 0.045 * e, 0.2 * e, 20), m.copo, x, ALTURA_MESA + 0.1 * e, z, false);
    por(g, cilindro(0.05 * e, 0.04 * e, 0.012 * e, 20), m.dourado, x, ALTURA_MESA + 0.006 * e, z, false);
    const flor = geo(`flor${e}`, () => new THREE.SphereGeometry(0.045 * e, 12, 8));
    const folha = geo(`folha${e}`, () => new THREE.SphereGeometry(0.04 * e, 8, 6));
    // Sete flores em domo: uma no topo e seis em volta.
    const posicoes: [number, number, number][] = [[0, 0.33, 0]];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      posicoes.push([Math.cos(a) * 0.07, 0.29, Math.sin(a) * 0.07]);
    }
    posicoes.forEach(([dx, dy, dz], k) => por(g, flor, k % 3 === 0 ? m.perola : m.flores, x + dx * e, ALTURA_MESA + dy * e, z + dz * e, false));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      const f = por(g, folha, m.folhas, x + Math.cos(a) * 0.1 * e, ALTURA_MESA + 0.24 * e, z + Math.sin(a) * 0.1 * e, false);
      f.scale.set(1.4, 0.45, 0.8);
      f.rotation.y = -a;
    }
  }

  /**
   * Porta de madeira: batente com guarnição dos dois lados, soleira, e uma ou
   * duas folhas com almofadas e maçaneta de alavanca, entreabertas pro salão.
   * `s` = 1 quando o lado de dentro é o +z do grupo.
   */
  /** Tubo reto entre dois pontos (corrimão, montante). */
  function tubo(pai: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, raio: number, mat: THREE.Material) {
    const direcao = b.clone().sub(a);
    const malha = new THREE.Mesh(cilindro(raio, raio, direcao.length(), 10), mat);
    malha.position.copy(a).add(b).multiplyScalar(0.5);
    malha.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direcao.normalize());
    malha.castShadow = true;
    pai.add(malha);
    return malha;
  }

  /** Guarda-corpo de vidro de 1,05 m, com corrimão de alumínio e montantes. No eixo x local, a partir do chão do grupo. */
  function guardaCorpo(pai: THREE.Object3D, comprimento: number) {
    const alto = 1.05;
    por(pai, caixa(comprimento, alto - 0.12, 0.012), m.vidro, 0, (alto - 0.12) / 2 + 0.05, 0, false);
    tubo(pai, new THREE.Vector3(-comprimento / 2, alto, 0), new THREE.Vector3(comprimento / 2, alto, 0), 0.025, m.aluminio);
    const montantes = Math.max(1, Math.round(comprimento / 1.5));
    for (let k = 0; k <= montantes; k++) {
      const x = -comprimento / 2 + (comprimento / montantes) * k;
      tubo(pai, new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, alto, 0), 0.018, m.aluminio);
    }
  }

  /**
   * Janela ou vidro na parede: caixilho escuro, vidro, montantes a cada 1,2 m e,
   * na janela, o peitoril de pedra pros dois lados. O grupo fica no meio da parede.
   */
  function janela(g: THREE.Group, porta: Evento['portas'][number], s: number) {
    const { peitoril, altura: alturaPedida } = alturasDaAbertura(porta);
    const altura = Math.min(alturaPedida, ALTURA_PAREDE - peitoril);
    if (altura <= 0.05) return;
    const l = porta.largura;
    const e = ESPESSURA_PAREDE;
    const perfil = 0.05;
    const meio = peitoril + altura / 2;
    por(g, caixa(l - perfil * 2, altura - perfil * 2, 0.012), m.vidro, 0, meio, 0, false);
    // Caixilho: em volta e montantes.
    por(g, caixa(l, perfil, 0.07), m.caixilho, 0, peitoril + perfil / 2, 0);
    por(g, caixa(l, perfil, 0.07), m.caixilho, 0, peitoril + altura - perfil / 2, 0);
    for (const lado of [-1, 1]) por(g, caixa(perfil, altura, 0.07), m.caixilho, lado * (l / 2 - perfil / 2), meio, 0);
    const folhas = Math.max(1, Math.round(l / 1.2));
    for (let k = 1; k < folhas; k++) por(g, caixa(0.035, altura, 0.06), m.caixilho, -l / 2 + (l / folhas) * k, meio, 0);
    // Lá fora: um céu claro, que só aparece olhando de dentro (de fora, a parede some e ele não tapa nada).
    const ceu = new THREE.Mesh(geo(`ceu${l}x${altura}`, () => new THREE.PlaneGeometry(l + 0.4, altura + 0.4)), m.ceu);
    ceu.position.set(0, meio, -s * (e / 2 + 0.6));
    if (s < 0) ceu.rotation.y = Math.PI;
    g.add(ceu);
    // A janela alta ganha uma travessa, como bandeira.
    if (porta.tipo === 'janela' && altura > 1.6) por(g, caixa(l, 0.035, 0.06), m.caixilho, 0, peitoril + altura * 0.72, 0);
    if (peitoril > 0.05) por(g, caixa(l + 0.1, 0.03, e + 0.1), m.pedra, 0, peitoril - 0.015, 0);
    // Contorno da abertura dos dois lados da parede, pra parede não parecer cortada.
    for (const face of [-1, 1]) {
      const z = face * (e / 2 + 0.008);
      por(g, caixa(l + 0.12, 0.06, 0.016), m.batente, 0, peitoril + altura + 0.03, z, false);
      for (const lado of [-1, 1]) por(g, caixa(0.06, altura, 0.016), m.batente, lado * (l / 2 + 0.03), meio, z, false);
    }
  }

  function portaDeMadeira(g: THREE.Group, largura: number, s: number) {
    const h = ALTURA_PORTA;
    const e = ESPESSURA_PAREDE;
    // Batente e guarnição (a moldura em volta, nos dois lados da parede).
    for (const lado of [-1, 1]) por(g, caixa(0.06, h, e + 0.02), m.batente, lado * (largura / 2 + 0.03), h / 2, 0);
    por(g, caixa(largura + 0.12, 0.06, e + 0.02), m.batente, 0, h + 0.03, 0);
    for (const face of [-1, 1]) {
      const z = face * (e / 2 + 0.012);
      for (const lado of [-1, 1]) por(g, caixa(0.08, h + 0.08, 0.02), m.batente, lado * (largura / 2 + 0.07), (h + 0.08) / 2, z, false);
      por(g, caixa(largura + 0.3, 0.08, 0.02), m.batente, 0, h + 0.1, z, false);
    }
    por(g, caixa(largura, 0.012, e), m.aluminio, 0, 0.006, 0, false);

    const duas = largura >= 1.2;
    const folha = duas ? largura / 2 - 0.005 : largura - 0.01;
    const abertura = THREE.MathUtils.degToRad(duas ? 28 : 35);
    const dobradicas = duas ? [-1, 1] : [-1];
    for (const lado of dobradicas) {
      // O pivô fica na dobradiça, rente à face de dentro da parede.
      const pivo = new THREE.Group();
      pivo.position.set(lado * (largura / 2), 0, (s * e) / 2);
      pivo.rotation.y = lado === -1 ? -s * abertura : s * abertura;
      g.add(pivo);
      const meio = -lado * (folha / 2);
      por(pivo, caixa(folha, h - 0.01, 0.045), m.folhaDaPorta, meio, (h - 0.01) / 2, (-s * 0.045) / 2);
      // Duas almofadas em cada face e o chute de metal embaixo.
      for (const face of [-1, 1]) {
        const z = (-s * 0.045) / 2 + face * 0.0235;
        por(pivo, caixa(folha - 0.18, h * 0.42, 0.012), m.almofadaDaPorta, meio, h * 0.7, z, false);
        por(pivo, caixa(folha - 0.18, h * 0.3, 0.012), m.almofadaDaPorta, meio, h * 0.28, z, false);
        por(pivo, caixa(folha - 0.04, 0.18, 0.004), m.aluminio, meio, 0.1, z + face * 0.006, false);
        // Maçaneta de alavanca do lado que abre.
        const xMacaneta = -lado * (folha - 0.08);
        por(pivo, cilindro(0.03, 0.03, 0.012, 16), m.cromado, xMacaneta, 1.05, z + face * 0.008, false).rotation.x = Math.PI / 2;
        const alavanca = por(pivo, cilindro(0.01, 0.01, 0.13, 10), m.cromado, xMacaneta + lado * 0.065, 1.05, z + face * 0.045, false);
        alavanca.rotation.z = Math.PI / 2;
      }
      for (const y of [0.25, h - 0.3]) por(pivo, cilindro(0.012, 0.012, 0.1, 8), m.cromado, 0, y, (-s * 0.045) / 2, false);
    }
  }

  /** Treliça de alumínio em pé, com 4 tubos e travessas. */
  function trelica(pai: THREE.Object3D, x: number, z: number, altura: number) {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      por(t, cilindro(0.025, 0.025, altura, 8), m.trelica, dx * 0.14, altura / 2, dz * 0.14);
    }
    for (let y = 0.4; y < altura; y += 0.5) {
      por(t, caixa(0.3, 0.02, 0.02), m.trelica, 0, y, -0.14, false);
      por(t, caixa(0.3, 0.02, 0.02), m.trelica, 0, y, 0.14, false);
      por(t, caixa(0.02, 0.02, 0.3), m.trelica, -0.14, y, 0, false);
      por(t, caixa(0.02, 0.02, 0.3), m.trelica, 0.14, y, 0, false);
    }
    pai.add(t);
  }

  /** Treliça deitada, de uma ponta à outra no eixo x do grupo. */
  function viga(pai: THREE.Object3D, z: number, y: number, comprimento: number) {
    for (const [dy, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const tubo = por(pai, cilindro(0.025, 0.025, comprimento, 8), m.trelica, 0, y + dy * 0.14, z + dz * 0.14);
      tubo.rotation.z = Math.PI / 2;
    }
    for (let x = -comprimento / 2 + 0.25; x < comprimento / 2; x += 0.5) {
      por(pai, caixa(0.02, 0.3, 0.02), m.trelica, x, y, z - 0.14, false);
      por(pai, caixa(0.02, 0.3, 0.02), m.trelica, x, y, z + 0.14, false);
    }
  }

  /** Palco de show: tablado alto, treliça, painel de LED, refletores com feixe de luz e escada. */
  function palcoDeShow(g: THREE.Group, l: number, p: number) {
    const h = ALTURA_DO_PALCO;
    // Tablado com saia pregueada de veludo e borda de alumínio.
    por(g, caixa(l - 0.04, h - 0.04, p - 0.04), m.preto, 0, (h - 0.04) / 2, 0);
    por(g, saiaPregueada(l, p, h - 0.05, 0.035, 0.18), m.veludo, 0, 0, 0, false);
    por(g, caixa(l, 0.04, p), m.palco, 0, h - 0.02, 0);
    for (const lado of [-1, 1]) {
      por(g, caixa(l + 0.02, 0.05, 0.03), m.aluminio, 0, h - 0.02, lado * (p / 2 + 0.005), false);
      por(g, caixa(0.03, 0.05, p + 0.02), m.aluminio, lado * (l / 2 + 0.005), h - 0.02, 0, false);
    }
    // Faixa de LED na frente do palco (a frente é o +z do grupo).
    por(g, caixa(l - 0.2, 0.03, 0.02), m.ledCiano, 0, h - 0.07, p / 2 + 0.03, false);

    // Treliças com sapata e vigas em cima.
    const alto = 6;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        trelica(g, sx * (l / 2 - 0.15), sz * (p / 2 - 0.15), alto);
        por(g, caixa(0.6, 0.02, 0.6), m.aluminio, sx * (l / 2 - 0.15), h + 0.01, sz * (p / 2 - 0.15), false);
      }
    }
    viga(g, p / 2 - 0.15, alto - 0.15, l);
    viga(g, -p / 2 + 0.15, alto - 0.15, l);

    // Painel de LED com moldura no fundo.
    const telaAlta = Math.min(4, alto - h - 0.8);
    por(g, caixa(l - 0.8, telaAlta + 0.12, 0.16), m.moldura, 0, h + telaAlta / 2 + 0.3, -p / 2 + 0.4);
    por(g, caixa(l - 1, telaAlta, 0.02), m.painel, 0, h + telaAlta / 2 + 0.3, -p / 2 + 0.49, false);

    // Moving heads na viga da frente: base, garfo, cabeça com lente acesa e o feixe.
    const quantos = Math.max(3, Math.round(l / 2));
    for (let i = 0; i < quantos; i++) {
      const x = -l / 2 + 0.8 + ((l - 1.6) / Math.max(1, quantos - 1)) * i;
      const cor = i % 2 ? m.ledRosa : m.ledCiano;
      const zLuz = p / 2 - 0.15;
      por(g, caixa(0.32, 0.12, 0.32), m.preto, x, alto - 0.38, zLuz, false);
      for (const lado of [-1, 1]) por(g, caixa(0.04, 0.26, 0.12), m.preto, x + lado * 0.15, alto - 0.55, zLuz, false);
      const cabeca = por(g, cilindro(0.12, 0.1, 0.26, 18), m.preto, x, alto - 0.66, zLuz + 0.04, false);
      cabeca.rotation.x = -0.45;
      por(g, cilindro(0.08, 0.08, 0.02, 18), cor, x, alto - 0.75, zLuz + 0.1, false).rotation.x = -0.45;
      const comprimento = alto - 0.8;
      const feixe = por(g, cilindro(0.07, 1.1, comprimento, 24, true), i % 2 ? m.feixe : m.feixeAzul, x, alto - 0.8 - comprimento / 2, zLuz + 0.75, false);
      feixe.rotation.x = -0.24;
      feixe.receiveShadow = false;
    }

    // Line array pendurado dos dois lados, fora do palco, e subwoofers no chão.
    for (const sx of [-1, 1]) {
      const x = sx * (l / 2 + 0.7);
      por(g, caixa(0.06, 0.6, 0.06), m.aluminio, x, alto - 0.3, p / 2 - 0.6, false);
      for (let k = 0; k < 6; k++) {
        const caixaDeSom = por(g, caixa(0.7, 0.24, 0.5), m.caixaSom, x, alto - 0.75 - k * 0.25, p / 2 - 0.6 + k * 0.03);
        caixaDeSom.rotation.x = -k * 0.05;
        por(g, caixa(0.66, 0.2, 0.01), m.grade, x, alto - 0.75 - k * 0.25, p / 2 - 0.34 + k * 0.03, false).rotation.x = -k * 0.05;
      }
      for (let k = 0; k < 2; k++) {
        por(g, caixa(0.9, 0.55, 0.7), m.caixaSom, x, 0.275 + k * 0.56, p / 2 - 0.2);
        por(g, caixa(0.84, 0.5, 0.01), m.grade, x, 0.275 + k * 0.56, p / 2 + 0.155, false);
      }
    }
    // Retornos (monitores inclinados) na beira do palco.
    for (const x of [-l / 4, l / 4]) {
      const retorno = por(g, caixa(0.6, 0.32, 0.4), m.caixaSom, x, h + 0.16, p / 2 - 0.35);
      retorno.rotation.x = 0.5;
    }
    // Pedestal de microfone na frente.
    por(g, cilindro(0.12, 0.12, 0.02, 16), m.moldura, 0, h + 0.01, p / 2 - 0.9, false);
    por(g, cilindro(0.012, 0.012, 1.5, 8), m.moldura, 0, h + 0.75, p / 2 - 0.9, false);
    por(g, geo('microfone', () => new THREE.SphereGeometry(0.03, 12, 8)), m.grade, 0, h + 1.52, p / 2 - 0.85, false);

    // Escada com corrimão na lateral.
    const degraus = 4;
    for (let k = 0; k < degraus; k++) {
      const altura = h * ((k + 1) / degraus);
      por(g, caixa(1.2, altura, 0.3), m.preto, l / 2 + 0.6, altura / 2, -p / 2 + 1 + (degraus - 1 - k) * 0.3);
      por(g, caixa(1.2, 0.012, 0.04), m.faixaAmarela, l / 2 + 0.6, altura + 0.006, -p / 2 + 1 + (degraus - 1 - k) * 0.3 + 0.13, false);
    }
    for (const xr of [l / 2 + 0.03, l / 2 + 1.17]) {
      por(g, cilindro(0.02, 0.02, 1, 8), m.aluminio, xr, h + 0.5, -p / 2 + 0.85, false);
      por(g, cilindro(0.02, 0.02, 1, 8), m.aluminio, xr, 0.5 + 0.9, -p / 2 + 1.95, false);
      const corrimao = por(g, cilindro(0.02, 0.02, 1.4, 8), m.aluminio, xr, 1.45, -p / 2 + 1.4, false);
      corrimao.rotation.x = Math.atan2(1.1, 0.6) - Math.PI / 2;
    }
  }

  /** Mesa de DJ: frente iluminada, tampo, dois toca-discos e o mixer. */
  function mesaDeDj(g: THREE.Group, l: number, p: number, base: number) {
    const alto = 1.05;
    por(g, caixa(l, alto, p), m.preto, 0, base + alto / 2, 0);
    por(g, caixa(l - 0.1, alto - 0.2, 0.02), m.painel, 0, base + alto / 2, p / 2 + 0.011, false);
    por(g, caixa(l + 0.06, 0.04, p + 0.06), m.moldura, 0, base + alto + 0.02, 0);
    const y = base + alto + 0.09;
    for (const x of [-0.55, 0.55]) {
      por(g, caixa(0.34, 0.1, 0.42), m.preto, x, y, 0);
      por(g, cilindro(0.12, 0.12, 0.015, 24), m.inox, x, y + 0.06, -0.02, false);
    }
    por(g, caixa(0.32, 0.1, 0.38), m.moldura, 0, y, 0);
    por(g, caixa(0.3, 0.012, 0.22), m.ledCiano, 0, y + 0.06, -0.03, false);
  }

  /**
   * Backstage: estrutura de tubos com cortina de veludo em dobras, passagem na
   * frente com as cortinas presas de lado, e um camarim dentro (espelho com
   * lâmpadas, arara de roupas e sofá).
   */
  function areaDeBackstage(g: THREE.Group, l: number, p: number) {
    const alto = 2.6;
    const vao = Math.min(1.4, l / 3);
    // Tubos: postes com sapata a cada 2,5 m no máximo e travessas em cima.
    const postes: [number, number][] = [];
    const ao = (de: number, ate: number) => {
      const n = Math.max(1, Math.ceil(Math.abs(ate - de) / 2.5));
      return Array.from({ length: n + 1 }, (_, k) => de + ((ate - de) * k) / n);
    };
    for (const x of ao(-l / 2, l / 2)) postes.push([x, -p / 2]);
    for (const z of ao(-p / 2, p / 2).slice(1)) postes.push([-l / 2, z], [l / 2, z]);
    postes.push([-vao / 2, p / 2], [vao / 2, p / 2]);
    for (const [x, z] of postes) {
      por(g, cilindro(0.025, 0.025, alto + 0.1, 10), m.aluminio, x, (alto + 0.1) / 2, z, false);
      por(g, caixa(0.35, 0.012, 0.35), m.aluminio, x, 0.006, z, false);
    }
    const travessa = (x: number, z: number, comprimento: number, giro: number) => {
      const t = por(g, cilindro(0.02, 0.02, comprimento, 8), m.aluminio, x, alto + 0.05, z, false);
      t.rotation.z = Math.PI / 2;
      t.rotation.y = giro;
    };
    travessa(0, -p / 2, l, 0);
    travessa(-l / 2, 0, p, Math.PI / 2);
    travessa(l / 2, 0, p, Math.PI / 2);
    travessa(0, p / 2, l, 0);

    // Cortinas: fundo, laterais e a frente com a passagem no meio.
    const pano = (comprimento: number, x: number, z: number, giro: number, franzida = 0) => {
      const c = por(g, cortina(comprimento, alto, 0.24, 0.05, franzida), m.veludo, x, 0, z, false);
      c.rotation.y = giro;
      c.castShadow = true;
    };
    pano(l, 0, -p / 2, 0);
    pano(p, -l / 2, 0, Math.PI / 2);
    pano(p, l / 2, 0, Math.PI / 2);
    const lado = (l - vao) / 2;
    pano(lado, -l / 2 + lado / 2, p / 2, 0, 0.6);
    pano(lado, l / 2 - lado / 2, p / 2, Math.PI, 0.6);
    // Faixa dourada que segura as cortinas abertas.
    for (const sx of [-1, 1]) por(g, cilindro(0.06, 0.06, 0.05, 12), m.dourado, sx * (vao / 2 + 0.1), 1.1, p / 2, false);

    // Dentro: carpete, sofá, espelho de camarim com lâmpadas, arara com roupas.
    por(g, caixa(l - 0.2, 0.015, p - 0.2), m.carpete, 0, 0.008, 0, false);
    const sofa = Math.min(2, l - 1.6);
    por(g, caixa(sofa, 0.42, 0.8), m.sofa, -l / 2 + 0.3 + sofa / 2, 0.21, -p / 2 + 0.6);
    por(g, caixa(sofa, 0.45, 0.2), m.sofa, -l / 2 + 0.3 + sofa / 2, 0.62, -p / 2 + 0.3);
    if (l >= 3) {
      const x = l / 2 - 0.8;
      por(g, caixa(1, 0.75, 0.45), m.balcao, x, 0.375, -p / 2 + 0.35);
      por(g, caixa(0.9, 0.9, 0.04), m.moldura, x, 1.35, -p / 2 + 0.15);
      por(g, caixa(0.8, 0.8, 0.01), m.vidro, x, 1.35, -p / 2 + 0.175, false);
      for (let k = 0; k < 4; k++) {
        for (const sx of [-1, 1]) por(g, geo('lampada', () => new THREE.SphereGeometry(0.035, 10, 8)), m.lampada, x + sx * 0.47, 1.0 + k * 0.23, -p / 2 + 0.18, false);
      }
    }
    if (p >= 2.5) {
      const z = p / 2 - 0.9;
      for (const sx of [-1, 1]) por(g, cilindro(0.015, 0.015, 1.7, 8), m.cromado, -l / 2 + 0.4, 0.85, z + sx * 0.6, false);
      por(g, cilindro(0.015, 0.015, 1.2, 8), m.cromado, -l / 2 + 0.4, 1.7, z, false).rotation.x = Math.PI / 2;
      for (let k = 0; k < 5; k++) por(g, caixa(0.06, 0.9, 0.45), m.garrafas[k % 4]!, -l / 2 + 0.4, 1.2, z - 0.45 + k * 0.22);
    }
  }

  /**
   * Mesa do bolo: toalha com saia pregueada e caminho de cetim; bolo de três
   * andares num pé de porcelana, com cobertura, cordão de pérolas, cascata de
   * flores e topo; pratinhos e garfos do lado.
   */
  function boloDeFesta(g: THREE.Group, l: number, p: number) {
    const h = ALTURA_MESA;
    const redonda = Math.abs(l - p) < 0.15;
    if (redonda) {
      por(g, cilindro(l / 2 + 0.03, l / 2 + 0.03, 0.02, 48), m.toalha, 0, h, 0);
      por(g, saiaRedonda(l / 2 + 0.03, h - 0.01, 30, 0.025), m.saia, 0, 0, 0, false);
    } else {
      por(g, caixa(l + 0.04, 0.02, p + 0.04), m.toalha, 0, h, 0);
      por(g, saiaPregueada(l + 0.04, p + 0.04, h - 0.01, 0.025, 0.14), m.saia, 0, 0, 0, false);
      por(g, caixa(0.35, 0.004, p + 0.06), m.cetim, 0, h + 0.013, 0, false);
    }
    // Pé de bolo de porcelana.
    const pe = 0.14;
    por(g, suporteDeBolo(0.25, pe), m.porcelana, 0, h + 0.01, 0);
    let y = h + 0.01 + pe;
    const andares: [number, number, THREE.Material][] = [
      [0.22, 0.16, m.coberturaBranca],
      [0.165, 0.15, m.coberturaRosa],
      [0.11, 0.14, m.coberturaBranca],
    ];
    andares.forEach(([raio, altura, cobertura], k) => {
      por(g, andarDeBolo(raio, altura), cobertura, 0, y, 0);
      // Cordão de pérolas na base e um friso fino no meio de cada andar.
      por(g, geo(`perolas${raio}`, () => new THREE.TorusGeometry(raio + 0.004, 0.009, 8, 64)), m.perola, 0, y + 0.01, 0, false).rotation.x = Math.PI / 2;
      por(g, geo(`friso${raio}`, () => new THREE.TorusGeometry(raio + 0.002, 0.003, 6, 64)), m.cetim, 0, y + altura * 0.55, 0, false).rotation.x = Math.PI / 2;
      // Flores descendo em espiral pela lateral.
      const flores = 5 - k;
      for (let f = 0; f < flores; f++) {
        const a = 0.9 + f * 0.55 + k * 0.4;
        const r = raio + 0.012;
        const flor = por(g, geo('flor-bolo', () => new THREE.IcosahedronGeometry(0.026, 1)), f % 2 ? m.flores : m.perola, Math.cos(a) * r, y + altura * (0.25 + (f / flores) * 0.6), Math.sin(a) * r, false);
        flor.scale.set(1, 0.7, 1);
        por(g, geo('folha-bolo', () => new THREE.IcosahedronGeometry(0.014, 0)), m.folhas, Math.cos(a + 0.12) * r, y + altura * (0.2 + (f / flores) * 0.6), Math.sin(a + 0.12) * r, false);
      }
      y += altura;
    });
    // Topo: buquê de flores com folhas.
    for (let f = 0; f < 5; f++) {
      const a = (f / 5) * Math.PI * 2;
      por(g, geo('flor-topo', () => new THREE.IcosahedronGeometry(0.03, 1)), f % 2 ? m.flores : m.perola, Math.cos(a) * 0.035, y + 0.03, Math.sin(a) * 0.035, false);
    }
    por(g, geo('flor-centro', () => new THREE.IcosahedronGeometry(0.035, 1)), m.flores, 0, y + 0.06, 0, false);
    // Pratinhos e garfos de sobremesa.
    const zPratos = Math.min(p / 2 - 0.15, 0.32);
    for (let k = 0; k < 8; k++) por(g, cilindro(0.085, 0.07, 0.01, 24), m.porcelana, l / 2 - 0.2, h + 0.017 + k * 0.011, zPratos, false);
    for (let k = 0; k < 4; k++) por(g, caixa(0.012, 0.004, 0.15), m.cromado, -l / 2 + 0.2 + k * 0.025, h + 0.014, zPratos, false);
  }

  /** Camarote: deck elevado, guarda-corpo de vidro, sofás e escada atrás. */
  function camarote(g: THREE.Group, l: number, p: number) {
    const h = ALTURA_DO_CAMAROTE;
    // Base com tecido preto, friso dourado e luz quente embaixo da borda.
    por(g, caixa(l, h - 0.05, p), m.tecidoPreto, 0, (h - 0.05) / 2, 0);
    por(g, caixa(l + 0.04, 0.05, p + 0.04), m.madeiraClara, 0, h - 0.025, 0);
    por(g, caixa(l + 0.05, 0.015, 0.02), m.dourado, 0, h - 0.06, p / 2 + 0.02, false);
    por(g, caixa(l - 0.2, 0.02, 0.02), m.ledQuente, 0, 0.08, p / 2 + 0.005, false);
    por(g, caixa(l - 0.3, 0.012, p - 0.3), m.carpete, 0, h + 0.006, 0, false);
    // Guarda-corpo de vidro com postes de inox e corrimão, deixando a escada livre.
    const vidros: [number, number, number, number][] = [
      [0, p / 2 - 0.04, l - 0.1, 0],
      [-l / 2 + 0.04, 0.2, p - 0.4, Math.PI / 2],
      [l / 2 - 0.04, 0, p - 0.1, Math.PI / 2],
    ];
    for (const [x, z, comprimento, giro] of vidros) {
      const vidro = por(g, caixa(comprimento, 0.9, 0.02), m.vidro, x, h + 0.5, z, false);
      vidro.rotation.y = giro;
      const corrimao = por(g, caixa(comprimento, 0.04, 0.05), m.cromado, x, h + 0.97, z, false);
      corrimao.rotation.y = giro;
      const postes = Math.max(2, Math.round(comprimento));
      for (let k = 0; k <= postes; k++) {
        const d = -comprimento / 2 + (comprimento / postes) * k;
        por(g, cilindro(0.02, 0.02, 0.97, 8), m.cromado, x + (giro ? 0 : d), h + 0.49, z + (giro ? d : 0), false);
      }
    }
    // Lounge: sofá em L, poltrona, mesinha de centro e plantas nos cantos.
    const sofaL = Math.min(2.4, l - 1.2);
    por(g, caixa(sofaL, 0.4, 0.8), m.sofa, -l / 2 + 0.4 + sofaL / 2, h + 0.2, -p / 2 + 0.6);
    por(g, caixa(sofaL, 0.4, 0.18), m.sofa, -l / 2 + 0.4 + sofaL / 2, h + 0.6, -p / 2 + 0.29);
    por(g, caixa(0.8, 0.4, Math.min(1.6, p - 1.6)), m.sofa, -l / 2 + 0.8, h + 0.2, -p / 2 + 0.6 + Math.min(1.6, p - 1.6) / 2 + 0.4);
    for (let k = 0; k < 3; k++) por(g, caixa(0.42, 0.14, 0.42), m.almofada, -l / 2 + 0.8 + k * 0.7, h + 0.47, -p / 2 + 0.55, false);
    por(g, cilindro(0.38, 0.38, 0.04, 28), m.pedra, -l / 2 + 0.4 + sofaL / 2, h + 0.42, -p / 2 + 1.6);
    por(g, cilindro(0.05, 0.12, 0.4, 14), m.dourado, -l / 2 + 0.4 + sofaL / 2, h + 0.2, -p / 2 + 1.6, false);
    por(g, caixa(0.75, 0.4, 0.75), m.sofa, l / 2 - 0.8, h + 0.2, -p / 2 + 0.9);
    por(g, caixa(0.75, 0.35, 0.15), m.sofa, l / 2 - 0.8, h + 0.55, -p / 2 + 0.6);
    for (const [x, z] of [[l / 2 - 0.35, -p / 2 + 0.35], [l / 2 - 0.35, p / 2 - 0.4]] as const) {
      por(g, cilindro(0.18, 0.14, 0.4, 16), m.vaso, x, h + 0.2, z);
      por(g, geo('folhagem', () => new THREE.IcosahedronGeometry(0.3, 1)), m.planta, x, h + 0.6, z);
    }
    // Escada de dois degraus na frente, do lado esquerdo.
    for (let k = 0; k < 2; k++) {
      por(g, caixa(1, (h * (k + 1)) / 3, 0.32), m.tecidoPreto, -l / 2 + 0.7, (h * (k + 1)) / 6, p / 2 + 0.16 + (1 - k) * 0.32);
    }
  }

  /** Área VIP: carpete, pedestais dourados e cordão, com a entrada na frente. */
  function areaVip(g: THREE.Group, l: number, p: number) {
    por(g, caixa(l, 0.02, p), m.carpeteVip, 0, 0.01, 0, false);
    const postes: [number, number][] = [];
    const passo = 1.5;
    const nx = Math.max(2, Math.round(l / passo));
    const nz = Math.max(2, Math.round(p / passo));
    for (let i = 0; i <= nx; i++) postes.push([-l / 2 + (l / nx) * i, -p / 2]);
    for (let k = 1; k <= nz; k++) postes.push([l / 2, -p / 2 + (p / nz) * k]);
    for (let i = nx - 1; i >= 0; i--) postes.push([-l / 2 + (l / nx) * i, p / 2]);
    for (let k = nz - 1; k >= 1; k--) postes.push([-l / 2, -p / 2 + (p / nz) * k]);
    postes.forEach(([x, z], i) => {
      por(g, cilindro(0.025, 0.025, 0.95, 10), m.dourado, x, 0.48, z);
      por(g, cilindro(0.15, 0.17, 0.04, 16), m.dourado, x, 0.02, z, false);
      const seguinte = postes[(i + 1) % postes.length]!;
      // Deixa a passagem no meio da frente.
      const meioDaFrente = Math.abs(z - p / 2) < 0.01 && Math.abs(seguinte[1] - p / 2) < 0.01 && Math.abs((x + seguinte[0]) / 2) < passo * 0.6;
      if (meioDaFrente) return;
      const dx = seguinte[0] - x;
      const dz = seguinte[1] - z;
      const corda = por(g, cilindro(0.015, 0.015, Math.hypot(dx, dz), 6), m.cordao, (x + seguinte[0]) / 2, 0.82, (z + seguinte[1]) / 2, false);
      corda.rotation.z = Math.PI / 2;
      corda.rotation.y = -Math.atan2(dz, dx);
    });
  }

  function estrutura(g: THREE.Group, movel: Movel, base = 0) {
    const { largura: l, profundidade: p } = movel;
    const nome = semAcento(`${movel.id} ${movel.nome}`);
    if (movel.visual === 'palco') return palcoDeShow(g, l, p);
    if (movel.visual === 'dj') return mesaDeDj(g, l, p, base);
    if (movel.visual === 'backstage') return areaDeBackstage(g, l, p);
    if (movel.visual === 'camarote') return camarote(g, l, p);
    if (movel.visual === 'vip') return areaVip(g, l, p);
    if (movel.visual === 'area') {
      por(g, caixa(l, 0.015, p), m.areaPiso, 0, 0.008, 0, false);
      return;
    }
    if (movel.circulavel) {
      // Pista: placas com verniz (o reflexo vem do ambiente), borda de alumínio
      // em rampa, pra ninguém tropeçar, e uma luz baixa contornando.
      const placas = new THREE.MeshPhysicalMaterial({
        map: quadriculado(l, p),
        roughness: 0.2,
        clearcoat: 0.45,
        clearcoatRoughness: 0.08,
        // Reflexo mais fraco que o do cromado, pra o preto continuar preto.
        envMapIntensity: 0.2,
      });
      por(g, caixa(l - 0.12, 0.035, p - 0.12), placas, 0, 0.0175, 0, false);
      for (const lado of [-1, 1]) {
        const frente = por(g, caixa(l, 0.012, 0.09), m.aluminio, 0, 0.022, lado * (p / 2 - 0.03), false);
        frente.rotation.x = lado * 0.32;
        const ponta = por(g, caixa(0.09, 0.012, p), m.aluminio, lado * (l / 2 - 0.03), 0.022, 0, false);
        ponta.rotation.z = -lado * 0.32;
        por(g, caixa(l - 0.2, 0.006, 0.012), m.ledCiano, 0, 0.004, lado * (p / 2 + 0.02), false);
        por(g, caixa(0.012, 0.006, p - 0.2), m.ledCiano, lado * (l / 2 + 0.02), 0.004, 0, false);
      }
      return;
    }
    if (movel.visual === 'telao' || (movel.papel === 'foco' && p < 0.6)) {
      // Telão sobre pés, com a imagem acesa dos dois lados.
      const altura = Math.min(l * 0.5625, 2.4);
      const base = 0.9;
      por(g, caixa(l + 0.1, altura + 0.1, 0.08), m.moldura, 0, base + altura / 2, 0);
      for (const lado of [-1, 1]) por(g, caixa(l, altura, 0.01), m.tela, 0, base + altura / 2, lado * 0.045, false);
      for (const lado of [-1, 1]) {
        por(g, caixa(0.05, base + 0.05, 0.05), m.moldura, lado * (l / 2 - 0.1), (base + 0.05) / 2, 0);
        por(g, caixa(0.08, 0.04, p), m.moldura, lado * (l / 2 - 0.1), 0.02, 0);
      }
      return;
    }
    if (movel.papel === 'foco' && l >= 3) {
      // Palco: tablado com saia, carpete e caixas de som nas pontas.
      const altura = 0.5;
      por(g, caixa(l, altura - 0.02, p), m.palco, 0, (altura - 0.02) / 2, 0);
      por(g, caixa(l - 0.06, 0.02, p - 0.06), m.carpete, 0, altura - 0.01, 0);
      for (const lado of [-1, 1]) por(g, caixa(0.45, 1.1, 0.4), m.caixaSom, lado * (l / 2 - 0.35), altura + 0.55, 0);
      // Pedestal de microfone no meio.
      por(g, cilindro(0.015, 0.015, 1.4, 8), m.moldura, 0, altura + 0.7, 0);
      por(g, cilindro(0.12, 0.12, 0.02, 16), m.moldura, 0, altura + 0.01, 0);
      return;
    }
    if (movel.papel === 'foco') {
      // Mesa principal: toalha longa e arranjos.
      por(g, caixa(l + 0.05, ALTURA_MESA, p + 0.05), m.toalha, 0, ALTURA_MESA / 2, 0);
      const arranjos = Math.max(1, Math.round(l / 1.2));
      for (let i = 0; i < arranjos; i++) arranjo(g, -l / 2 + (l / arranjos) * (i + 0.5), 0, 0.8);
      return;
    }
    if (nome.includes('bolo')) {
      boloDeFesta(g, l, p);
      return;
    }
    if (nome.includes('estande') || nome.includes('stand')) {
      // Estande de feira: fundo, laterais baixas e balcão na frente.
      const alto = 2.4;
      por(g, caixa(l, alto, 0.05), m.estande, 0, alto / 2, -p / 2 + 0.025);
      for (const lado of [-1, 1]) por(g, caixa(0.05, alto, p), m.estande, lado * (l / 2 - 0.025), alto / 2, 0);
      por(g, caixa(l, 0.25, 0.05), m.palco, 0, alto - 0.125, -p / 2 + 0.06);
      por(g, caixa(Math.min(1.2, l * 0.6), 1, 0.5), m.balcao, 0, 0.5, p / 2 - 0.35);
      return;
    }
    if (movel.papel === 'comida' && (movel.visual === 'bar' || nome.includes('bar'))) {
      // Bar: balcão ripado com luz na base e tampo de pedra na frente; prateleira com garrafas atrás.
      const balcao = Math.min(0.7, p * 0.55);
      const zBalcao = p / 2 - balcao / 2;
      por(g, caixa(l, 1.05, balcao), m.ripado, 0, 0.525, zBalcao);
      for (let x = -l / 2 + 0.06; x < l / 2; x += 0.12) por(g, caixa(0.03, 0.95, 0.02), m.balcao, x, 0.55, p / 2 + 0.005, false);
      por(g, caixa(l - 0.1, 0.03, 0.02), m.ledQuente, 0, 0.05, p / 2 + 0.012, false);
      por(g, caixa(l + 0.1, 0.05, balcao + 0.18), m.pedra, 0, 1.075, zBalcao + 0.05);
      const copos = Math.max(2, Math.round(l * 1.5));
      for (let i2 = 0; i2 < copos; i2++) {
        por(g, cilindro(0.035, 0.028, 0.15, 12), m.copo, -l / 2 + 0.25 + i2 * ((l - 0.5) / Math.max(1, copos - 1)), 1.175, zBalcao + 0.12, false);
      }
      por(g, cilindro(0.13, 0.1, 0.22, 16), m.inox, l / 2 - 0.35, 1.21, zBalcao - 0.05, false);
      if (p >= 1.1) {
        const zFundo = -p / 2 + 0.18;
        por(g, caixa(l, 1.9, 0.3), m.balcao, 0, 0.95, zFundo);
        for (const y of [1.15, 1.6]) {
          por(g, caixa(l - 0.1, 0.03, 0.26), m.pedra, 0, y, zFundo + 0.02, false);
          const garrafas = Math.max(3, Math.floor((l - 0.3) / 0.16));
          for (let k = 0; k < garrafas; k++) {
            const x = -l / 2 + 0.2 + k * ((l - 0.4) / Math.max(1, garrafas - 1));
            const mat = m.garrafas[(k + Math.round(y * 10)) % m.garrafas.length]!;
            por(g, cilindro(0.035, 0.035, 0.22, 10), mat, x, y + 0.13, zFundo + 0.04, false);
            por(g, cilindro(0.012, 0.03, 0.07, 8), mat, x, y + 0.27, zFundo + 0.04, false);
          }
        }
        por(g, caixa(l - 0.1, 0.02, 0.02), m.ledQuente, 0, 1.88, zFundo + 0.16, false);
      }
      return;
    }
    if (movel.papel === 'comida') {
      // Buffet: toalha até o chão com saia, réchauds de tampa redonda, pilha de pratos e arranjo.
      const alto = ALTURA_MESA + 0.15;
      por(g, caixa(l + 0.05, 0.03, p + 0.05), m.toalha, 0, alto, 0);
      por(g, caixa(l + 0.07, alto - 0.02, p + 0.07), m.toalha, 0, (alto - 0.02) / 2, 0);
      por(g, caixa(l + 0.08, 0.18, 0.02), m.dourado, 0, alto - 0.1, p / 2 + 0.04, false);
      const util = l - 0.9;
      const quantos = Math.max(1, Math.floor(util / 0.62));
      const funda = Math.min(0.36, p * 0.6);
      for (let i2 = 0; i2 < quantos; i2++) {
        const x = -l / 2 + 0.75 + (util / quantos) * (i2 + 0.5);
        por(g, caixa(0.56, 0.03, funda + 0.06), m.cromado, x, alto + 0.05, 0, false);
        for (const lado of [-1, 1]) por(g, cilindro(0.012, 0.012, 0.1, 6), m.cromado, x + lado * 0.24, alto + 0.03, 0, false);
        por(g, caixa(0.5, 0.1, funda), m.inox, x, alto + 0.12, 0);
        const tampa = por(g, geo('tampa', () => new THREE.SphereGeometry(0.25, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), m.cromado, x, alto + 0.17, 0);
        tampa.scale.set(1, 0.45, funda / 0.5);
        por(g, geo('puxador', () => new THREE.SphereGeometry(0.022, 10, 8)), m.dourado, x, alto + 0.29, 0, false);
      }
      // Pilha de pratos e talheres na ponta onde a fila começa.
      for (let k = 0; k < 10; k++) por(g, cilindro(0.12, 0.1, 0.012, 24), m.prato, -l / 2 + 0.3, alto + 0.02 + k * 0.013, 0, false);
      por(g, caixa(0.22, 0.05, 0.3), m.cromado, -l / 2 + 0.3, alto + 0.03, funda / 2 + 0.05, false);
      arranjo(g, l / 2 - 0.25, 0, 0.8);
      return;
    }
    por(g, caixa(l, 0.8, p), m.estrutura, 0, 0.4, 0);
  }

  // Cadeiras, pratos e copos: centenas de cópias desenhadas de uma vez.
  const instancias = (g: THREE.BufferGeometry, mat: THREE.Material, lista: typeof cadeiras, ajustar: (o: THREE.Object3D) => void) => {
    if (lista.length === 0) return;
    const malha = new THREE.InstancedMesh(g, mat, lista.length);
    malha.castShadow = true;
    malha.receiveShadow = true;
    const o = new THREE.Object3D();
    lista.forEach((c, i) => {
      o.position.set(c.x, 0, c.y);
      o.rotation.set(0, rad(c.rotacao), 0);
      o.scale.set(1, 1, 1);
      ajustar(o);
      o.updateMatrix();
      malha.setMatrixAt(i, o.matrix);
    });
    grupo.add(malha);
  };
  // Cadeira de evento (tipo Tiffany). Quem senta olha pro -z local; o encosto fica no +z.
  // Assento estofado sobre a moldura, pernas finas, dois montantes, travessa e varetas no encosto.
  instancias(geo('assento', () => new RoundedBoxGeometry(0.4, 0.055, 0.4, 2, 0.02)), m.assento, cadeiras, (o) => o.translateY(0.475));
  instancias(caixa(0.42, 0.03, 0.42), m.cadeira, cadeiras, (o) => o.translateY(0.44));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    instancias(cilindro(0.013, 0.01, 0.43, 8), m.cadeira, cadeiras, (o) => {
      o.translateX(sx * 0.18);
      o.translateY(0.215);
      o.translateZ(sz * 0.18);
    });
  }
  for (const sx of [-1, 1]) {
    instancias(cilindro(0.013, 0.013, 0.5, 8), m.cadeira, cadeiras, (o) => {
      o.translateX(sx * 0.18);
      o.translateY(0.7);
      o.translateZ(0.19);
    });
  }
  instancias(caixa(0.38, 0.05, 0.025), m.cadeira, cadeiras, (o) => {
    o.translateY(0.93);
    o.translateZ(0.19);
  });
  for (const sx of [-0.09, 0, 0.09]) {
    instancias(cilindro(0.007, 0.007, 0.42, 6), m.cadeira, cadeiras, (o) => {
      o.translateX(sx);
      o.translateY(0.7);
      o.translateZ(0.19);
    });
  }
  // Travessa baixa entre as pernas, que dá firmeza (e aparece de perto).
  instancias(caixa(0.36, 0.012, 0.012), m.cadeira, cadeiras, (o) => {
    o.translateY(0.16);
    o.translateZ(0.18);
  });
  const naMesa = cadeiras.filter((c) => c.mesa);
  // Sousplat dourado e prato branco por cima, pra aparecer na toalha branca.
  instancias(cilindro(0.165, 0.165, 0.008, 28), m.cadeira, naMesa, (o) => {
    o.translateY(ALTURA_MESA + 0.014);
    o.translateZ(-0.47);
  });
  instancias(cilindro(0.125, 0.09, 0.02, 24), m.prato, naMesa, (o) => {
    o.translateY(ALTURA_MESA + 0.028);
    o.translateZ(-0.47);
  });
  instancias(cilindro(0.035, 0.028, 0.14, 12), m.copo, naMesa, (o) => {
    o.translateY(ALTURA_MESA + 0.08);
    o.translateZ(-0.6);
    o.translateX(0.14);
  });

  grupo.add(etiquetas);
  return { grupo, paredes, etiquetas, entrada, palco };
}

function descartar(objeto: THREE.Object3D) {
  const feitos = new Set<object>();
  const largar = (x: { dispose(): void } | null | undefined) => {
    if (!x || feitos.has(x)) return;
    feitos.add(x);
    x.dispose();
  };
  objeto.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
    largar(o.geometry as THREE.BufferGeometry);
    for (const mat of [o.material].flat() as THREE.Material[]) {
      largar((mat as THREE.MeshStandardMaterial).map);
      largar(mat);
    }
  });
}

interface Comandos {
  irPara: (camera: Camera) => void;
  numeros: (mostrar: boolean) => void;
  baixar: () => void;
}

interface Props {
  evento: Evento;
  itens: Item[];
  aoMudarPiso?: (piso: Piso) => void;
}

export default function Vista3D({ evento, itens, aoMudarPiso }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const ultimaVista = useRef<{ chave: string; posicao: THREE.Vector3; alvo: THREE.Vector3 } | null>(null);
  const comandos = useRef<Comandos | null>(null);
  const [semSuporte, setSemSuporte] = useState(false);
  const [camera, setCamera] = useState<Camera | null>('geral');
  const [numeros, setNumeros] = useState(true);
  const [disponiveis, setDisponiveis] = useState<Camera[]>(['geral', 'cima']);

  useEffect(() => {
    const alvo = caixa.current;
    if (!alvo) return;
    let desenhista: THREE.WebGLRenderer;
    try {
      desenhista = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setSemSuporte(true);
      return;
    }
    desenhista.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    desenhista.shadowMap.enabled = true;
    desenhista.shadowMap.type = THREE.PCFShadowMap;
    desenhista.toneMapping = THREE.ACESFilmicToneMapping;
    desenhista.toneMappingExposure = 1.05;
    alvo.append(desenhista.domElement);

    anisotropia = desenhista.capabilities.getMaxAnisotropy();
    const cena = new THREE.Scene();
    const aberto = evento.sala.aberto;
    // Ao ar livre: céu azul e chão de grama (ou de pedra clara) em volta.
    cena.background = new THREE.Color(aberto ? '#cfe5f5' : '#dfe6ea');
    const b = limites(contorno(evento.sala.pontos));
    const centro = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
    const tamanho = Math.max(b.x1 - b.x0, b.y1 - b.y0, 4);

    const modelo = montarCena(evento, itens);
    modelo.etiquetas.visible = numeros;
    cena.add(modelo.grupo);

    // Chão em volta do salão, pra sombra das paredes cair em algum lugar.
    const corEmVolta = aberto ? (evento.sala.piso === 'grama' ? '#6f9a4a' : '#9fb38a') : '#cdd6db';
    // Com piso rebaixado, o chão em volta também ganha o buraco, senão ele tampa o rebaixo.
    const metade = tamanho * 4;
    const volta = new THREE.Shape([
      new THREE.Vector2(centro.x - metade, -centro.z - metade),
      new THREE.Vector2(centro.x + metade, -centro.z - metade),
      new THREE.Vector2(centro.x + metade, -centro.z + metade),
      new THREE.Vector2(centro.x - metade, -centro.z + metade),
    ]);
    for (const f of evento.fixos) {
      if (desceDoFixo(f) && !f.redondo) volta.holes.push(new THREE.Path(formaDoFixo(f).pontos.map((p) => new THREE.Vector2(p.x, -p.y))));
    }
    const entorno = new THREE.Mesh(new THREE.ShapeGeometry(volta), new THREE.MeshStandardMaterial({ color: corEmVolta, roughness: 1 }));
    entorno.rotation.x = -Math.PI / 2;
    entorno.position.set(0, -0.005, 0);
    entorno.receiveShadow = true;
    cena.add(entorno);

    // Reflexo do ambiente: sem ele, cromado, vidro e pista envernizada ficam escuros e sem brilho.
    const gerador = new THREE.PMREMGenerator(desenhista);
    const ambiente = gerador.fromScene(new RoomEnvironment(), 0.04).texture;
    gerador.dispose();
    cena.environment = ambiente;
    cena.environmentIntensity = 0.22;
    cena.add(new THREE.HemisphereLight('#ffffff', '#b59f80', 1.25));
    const sol = new THREE.DirectionalLight('#fff1d6', 2.2);
    sol.position.set(centro.x - tamanho * 0.5, tamanho * 1.1, centro.z + tamanho * 0.35);
    sol.target.position.copy(centro);
    sol.castShadow = true;
    sol.shadow.mapSize.set(4096, 4096);
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.02;
    sol.shadow.radius = 3;
    const meio = tamanho * 0.8;
    Object.assign(sol.shadow.camera, { left: -meio, right: meio, top: meio, bottom: -meio, far: tamanho * 4 });
    cena.add(sol, sol.target);
    // Luz de preenchimento do outro lado, sem sombra, pra nada ficar preto.
    const preenchimento = new THREE.DirectionalLight('#dce8ff', 0.6);
    preenchimento.position.set(centro.x + tamanho, tamanho * 0.6, centro.z - tamanho);
    cena.add(preenchimento);

    const cam = new THREE.PerspectiveCamera(42, 1, 0.05, tamanho * 14);
    const controles = new OrbitControls(cam, desenhista.domElement);
    controles.enableDamping = true;
    // A rodinha aproxima de onde o mouse está, não do meio da cena.
    controles.zoomToCursor = true;
    controles.dampingFactor = 0.12;
    controles.maxPolarAngle = Math.PI / 2 - 0.03;
    controles.minDistance = 0.5;
    controles.maxDistance = tamanho * 4;

    const posicoes: Record<Camera, { posicao: THREE.Vector3; alvo: THREE.Vector3 } | null> = {
      geral: { posicao: new THREE.Vector3(centro.x + tamanho * 0.3, tamanho * 0.75, centro.z + tamanho * 0.95), alvo: centro.clone() },
      cima: { posicao: new THREE.Vector3(centro.x, tamanho * 1.45, centro.z + 0.01), alvo: centro.clone() },
      entrada: modelo.entrada,
      palco: modelo.palco,
    };
    setDisponiveis(CAMERAS.map((c) => c.id).filter((c) => posicoes[c]));
    // Quando a cena é refeita (troca de piso, um móvel mudou), a câmera fica onde estava.
    const chave = `${b.x0},${b.y0},${b.x1},${b.y1}`;
    const anterior = ultimaVista.current?.chave === chave ? ultimaVista.current : null;
    cam.position.copy(anterior?.posicao ?? posicoes.geral!.posicao);
    controles.target.copy(anterior?.alvo ?? posicoes.geral!.alvo);

    /**
     * Esconde aos poucos as paredes entre a câmera e o salão. Tem uma folga de
     * meio metro pra parede não ficar piscando quando a câmera passa bem no limite.
     * Devolve true enquanto alguma parede ainda está mudando.
     */
    const escondidas = new Set<THREE.Mesh>();
    const ajustarParedes = (): boolean => {
      let mudando = false;
      for (const p of modelo.paredes) {
        const lado = cam.position.clone().sub(p.meio).setY(0).dot(p.paraFora);
        if (escondidas.has(p.malha) ? lado < -0.5 : lado > 0.5) {
          if (escondidas.has(p.malha)) escondidas.delete(p.malha);
          else escondidas.add(p.malha);
        }
        const alvo = escondidas.has(p.malha) ? OPACIDADE_ESCONDIDA : 1;
        const mat = p.malha.material as THREE.MeshStandardMaterial;
        if (mat.opacity === alvo) continue;
        const nova = Math.abs(alvo - mat.opacity) < 0.02 ? alvo : mat.opacity + (alvo - mat.opacity) * 0.25;
        // Só fica transparente enquanto não está inteira: parede opaca não atrapalha o vidro e as luzes.
        const transparente = nova < 1;
        if (mat.transparent !== transparente) {
          mat.transparent = transparente;
          mat.needsUpdate = true;
        }
        mat.opacity = nova;
        mat.depthWrite = !transparente;
        p.malha.castShadow = !transparente;
        if (nova !== alvo) mudando = true;
      }
      return mudando;
    };

    // Só desenha quando algo muda, pra não gastar bateria à toa.
    let pedido = 0;
    let animacao: { de: { p: THREE.Vector3; a: THREE.Vector3 }; para: { posicao: THREE.Vector3; alvo: THREE.Vector3 }; inicio: number } | null = null;
    const quadro = (agora: number) => {
      pedido = 0;
      if (animacao) {
        const t = Math.min(1, (agora - animacao.inicio) / 750);
        const suave = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        cam.position.lerpVectors(animacao.de.p, animacao.para.posicao, suave);
        controles.target.lerpVectors(animacao.de.a, animacao.para.alvo, suave);
        if (t >= 1) animacao = null;
      }
      const mexeu = controles.update();
      const paredesMudando = ajustarParedes();
      desenhista.render(cena, cam);
      clearTimeout(espera);
      if (mexeu || animacao || paredesMudando) pedir();
      // Com a câmera parada, faz o desenho caprichado. Em movimento, usa o rápido, pra não travar.
      else espera = window.setTimeout(() => acabamento.desenhar(), 160);
    };
    const acabamento = new Acabamento(desenhista, cena, cam);
    let espera = 0;
    const pedir = () => {
      if (!pedido) pedido = requestAnimationFrame(quadro);
    };
    controles.addEventListener('change', pedir);
    // Girar com o mouse sai da câmera pronta.
    controles.addEventListener('start', () => {
      if (!animacao) setCamera(null);
    });

    comandos.current = {
      irPara(c) {
        const destino = posicoes[c];
        if (!destino) return;
        animacao = { de: { p: cam.position.clone(), a: controles.target.clone() }, para: destino, inicio: performance.now() };
        pedir();
      },
      numeros(mostrar) {
        modelo.etiquetas.visible = mostrar;
        pedir();
      },
      baixar() {
        acabamento.desenhar();
        const link = document.createElement('a');
        link.href = desenhista.domElement.toDataURL('image/png');
        link.download = `${evento.nome || 'evento'} - 3D.png`;
        link.click();
      },
    };

    const observador = new ResizeObserver(([entrada]) => {
      const { width, height } = entrada!.contentRect;
      if (width === 0 || height === 0) return;
      desenhista.setSize(width, height);
      acabamento.redimensionar(width, height, desenhista.getPixelRatio());
      cam.aspect = width / height;
      cam.updateProjectionMatrix();
      pedir();
    });
    observador.observe(alvo);

    return () => {
      ultimaVista.current = { chave, posicao: cam.position.clone(), alvo: controles.target.clone() };
      if (pedido) cancelAnimationFrame(pedido);
      comandos.current = null;
      observador.disconnect();
      clearTimeout(espera);
      acabamento.descartar();
      controles.dispose();
      descartar(modelo.grupo);
      descartar(entorno);
      ambiente.dispose();
      desenhista.dispose();
      desenhista.domElement.remove();
    };
    // Mostrar os números não remonta a cena; o efeito abaixo cuida disso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evento, itens]);

  useEffect(() => comandos.current?.numeros(numeros), [numeros]);

  if (semSuporte) return <p className="aviso-3d">Este navegador não consegue mostrar o 3D. A planta continua funcionando normalmente.</p>;
  return (
    <div className="vista3d">
      <div className="vista3d-tela" ref={caixa} role="img" aria-label="Salão em 3D" />
      <div className="vista3d-barra" role="toolbar" aria-label="Câmera do 3D">
        {CAMERAS.filter((c) => disponiveis.includes(c.id)).map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={camera === c.id}
            onClick={() => {
              setCamera(c.id);
              comandos.current?.irPara(c.id);
            }}
          >
            {c.nome}
          </button>
        ))}
        <span className="vista3d-separador" aria-hidden="true" />
        <button type="button" aria-pressed={numeros} onClick={() => setNumeros((n) => !n)}>
          Nomes
        </button>
        {aoMudarPiso && (
          <label className="vista3d-piso">
            <span>Piso</span>
            <select value={evento.sala.piso} onChange={(e) => aoMudarPiso(e.target.value as Piso)}>
              {PISOS.map((p) => (
                <option key={p} value={p}>
                  {NOMES_DOS_PISOS[p]}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="so-icone" aria-label="Baixar imagem do 3D" title="Baixar imagem do 3D" onClick={() => comandos.current?.baixar()}>
          <Icone nome="baixar" />
        </button>
      </div>
      <p className="dica-flutuante">Arraste pra girar, use a rodinha pra aproximar e o botão direito pra mover.</p>
    </div>
  );
}
