import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { lugaresDoItem } from '../../compartilhado/cena.ts';
import { contorno, dentroDoPoligono, limites, localizarPorta, paredesDaSala } from '../../compartilhado/geometria.ts';
import { PISOS, type Evento, type Item, type Movel, type Piso, type Ponto } from '../../compartilhado/tipos.ts';
import { CORES_DO_VISUAL } from '../cores.ts';
import { Icone } from '../icones.tsx';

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

/** Texturas desenhadas na hora, sem baixar imagens. */
function textura(tamanho: number, desenhar: (c: CanvasRenderingContext2D, t: number) => void, repetir: [number, number] = [1, 1]) {
  const tela = document.createElement('canvas');
  tela.width = tela.height = tamanho;
  desenhar(tela.getContext('2d')!, tamanho);
  const t = new THREE.CanvasTexture(tela);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repetir);
  t.anisotropy = 4;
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

/** Fundo de uma cor com pontinhos (carpete, concreto, granito). */
function granulado(fundo: string, pontos: string[], quantos: number, tamanho: number) {
  return (c: CanvasRenderingContext2D, t: number) => {
    c.fillStyle = fundo;
    c.fillRect(0, 0, t, t);
    const sorte = sorteio(11);
    for (let k = 0; k < quantos; k++) {
      c.fillStyle = pontos[k % pontos.length]!;
      c.fillRect(sorte() * t, sorte() * t, 1 + sorte() * tamanho, 1 + sorte() * tamanho);
    }
  };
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
};

/** Textura e brilho de cada piso. "metros" é quanto cada repetição da textura cobre. */
const PISOS_3D: Record<Piso, { desenhar: (c: CanvasRenderingContext2D, t: number) => void; metros: number; brilho: number }> = {
  madeira_clara: { desenhar: tacos(['#c9a074', '#d4ad80', '#be9268', '#cfa678', '#c39a6e'], 'rgb(90 60 35 / 30%)'), metros: 2, brilho: 0.55 },
  madeira_escura: { desenhar: tacos(['#6b4429', '#7a5032', '#5f3b23', '#734a2d', '#664027'], 'rgb(25 14 6 / 45%)'), metros: 2, brilho: 0.45 },
  porcelanato: { desenhar: placas('#e4e2dd', 'rgb(150 145 138 / 55%)', 2), metros: 1.2, brilho: 0.25 },
  marmore: { desenhar: placas('#f1efea', 'rgb(160 155 150 / 50%)', 1, 'rgb(120 118 115 / 28%)'), metros: 1.2, brilho: 0.15 },
  carpete: { desenhar: granulado('#4a2f3d', ['#5a3a4b', '#3d2632', '#6a4658'], 9000, 2), metros: 1, brilho: 1 },
  concreto: { desenhar: granulado('#a7a8a6', ['#9a9b99', '#b5b6b3', '#8f908e'], 7000, 2), metros: 2, brilho: 0.85 },
  granito: { desenhar: granulado('#2b2c2f', ['#4a4b50', '#1c1d20', '#6d6e73', '#8a7f74'], 12000, 3), metros: 1.2, brilho: 0.3 },
};

function materialDoPiso(tipo: Piso, largura: number, profundidade: number) {
  const piso = PISOS_3D[tipo] ?? PISOS_3D.madeira_clara;
  const mapa = textura(512, piso.desenhar, [largura / piso.metros, profundidade / piso.metros]);
  return new THREE.MeshStandardMaterial({ color: '#ffffff', map: mapa, roughness: piso.brilho });
}

/** Pista quadriculada, com 60 cm por quadrado. */
const quadriculado = (largura: number, profundidade: number) =>
  textura(
    128,
    (c, t) => {
      c.fillStyle = '#f4f1ec';
      c.fillRect(0, 0, t, t);
      c.fillStyle = '#1f1d24';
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
const ALTURA_DO_CAMAROTE = 0.9;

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
    vidro: material('#cfe8f2', { transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1 }),
    sofa: material('#2a2f3a', { roughness: 0.9 }),
    almofada: material('#a8741a', { roughness: 0.9 }),
    carpeteVip: material('#7a1638', { roughness: 1 }),
    dourado: material('#d4a83a', { metalness: 0.8, roughness: 0.3 }),
    cordao: material('#9b1030', { roughness: 0.7 }),
    areaPiso: material('#9fb8c4', { transparent: true, opacity: 0.35, roughness: 1 }),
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
  for (const parede of paredesDaSala(evento.sala.pontos)) {
    parede.pontos.slice(1).forEach((fim, k) => {
      const inicio = parede.pontos[k]!;
      const tamanho = Math.hypot(fim.x - inicio.x, fim.y - inicio.y);
      if (tamanho < 0.01) return;
      const meio = { x: (inicio.x + fim.x) / 2, y: (inicio.y + fim.y) / 2 };
      const normal = { x: -(fim.y - inicio.y) / tamanho, y: (fim.x - inicio.x) / tamanho };
      const paraDentro = dentroDoPoligono({ x: meio.x + normal.x * 0.05, y: meio.y + normal.y * 0.05 }, sala) ? 1 : -1;
      const fora = { x: -normal.x * paraDentro, y: -normal.y * paraDentro };
      const malha = new THREE.Mesh(
        caixa(tamanho + ESPESSURA_PAREDE, ALTURA_PAREDE, ESPESSURA_PAREDE),
        material('#f2ede4', { roughness: 0.9 }),
      );
      // Afasta metade da espessura pra fora, pra parede não invadir o salão.
      malha.position.set(meio.x + (fora.x * ESPESSURA_PAREDE) / 2, ALTURA_PAREDE / 2, meio.y + (fora.y * ESPESSURA_PAREDE) / 2);
      malha.rotation.y = -Math.atan2(fim.y - inicio.y, fim.x - inicio.x);
      malha.receiveShadow = true;
      const rodape = new THREE.Mesh(caixa(tamanho + ESPESSURA_PAREDE, 0.1, 0.02), m.rodape);
      // O rodapé fica do lado de dentro: o z local aponta pra dentro ou pra fora conforme o sentido da parede.
      const zDentro = new THREE.Vector3(-fora.x, 0, -fora.y).applyAxisAngle(new THREE.Vector3(0, 1, 0), -malha.rotation.y).z;
      rodape.position.set(0, -ALTURA_PAREDE / 2 + 0.05, Math.sign(zDentro) * (ESPESSURA_PAREDE / 2 + 0.01));
      malha.add(rodape);
      grupo.add(malha);
      paredes.push({ malha, meio: new THREE.Vector3(meio.x, ALTURA_PAREDE / 2, meio.y), paraFora: new THREE.Vector3(fora.x, 0, fora.y) });
    });
  }

  // Portas: batente claro e folha de madeira, saindo um pouco dos dois lados da parede.
  let entrada: Cenario['entrada'] = null;
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, evento.sala.pontos);
    if (!local) continue;
    const giro = Math.atan2(local.fim.y - local.inicio.y, local.fim.x - local.inicio.x);
    const g = noItem(local.centro.x - (local.paraDentro.x * ESPESSURA_PAREDE) / 2, local.centro.y - (local.paraDentro.y * ESPESSURA_PAREDE) / 2, 0);
    g.rotation.y = -giro;
    por(g, caixa(porta.largura, ALTURA_PORTA, ESPESSURA_PAREDE + 0.04), m.porta, 0, ALTURA_PORTA / 2, 0, false);
    por(g, caixa(porta.largura + 0.16, 0.1, ESPESSURA_PAREDE + 0.06), m.batente, 0, ALTURA_PORTA + 0.05, 0, false);
    for (const lado of [-1, 1]) por(g, caixa(0.08, ALTURA_PORTA, ESPESSURA_PAREDE + 0.06), m.batente, lado * (porta.largura / 2 + 0.04), ALTURA_PORTA / 2, 0, false);
    if (porta.largura > 1.3) por(g, caixa(0.02, ALTURA_PORTA - 0.05, ESPESSURA_PAREDE + 0.05), m.batente, 0, ALTURA_PORTA / 2, 0, false);
    if (!entrada) {
      const dentro = (d: number): Ponto => ({ x: local.centro.x + local.paraDentro.x * d, y: local.centro.y + local.paraDentro.y * d });
      const p = dentro(0.6);
      entrada = { posicao: new THREE.Vector3(p.x, 1.65, p.y), alvo: new THREE.Vector3(centro.x, 0.9, centro.y) };
    }
  }

  for (const f of evento.fixos) {
    const altura = f.tapaVisao ? ALTURA_PAREDE : 1;
    const g = noItem(f.x, f.y, f.rotacao);
    por(g, f.redondo ? cilindro(f.largura / 2, f.largura / 2, altura, 28) : caixa(f.largura, altura, f.profundidade), m.fixo, 0, altura / 2, 0);
  }

  const moveis = new Map(evento.moveis.map((mv) => [mv.id, mv]));
  const cadeiras: { x: number; y: number; rotacao: number; mesa: boolean }[] = [];
  const etiquetas = new THREE.Group();
  let palco: Cenario['palco'] = null;

  for (const item of itens) {
    const movel = moveis.get(item.movelId);
    if (!movel) continue;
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
          const m = moveis.get(outro.movelId);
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
      // Bistrô alta, com capa justa.
      por(g, cilindro(l / 2, l / 2, 0.04, 28), m.toalha, 0, 1.08, 0);
      por(g, cilindro(l / 2 - 0.02, 0.22, 1.06, 28, true), m.toalha, 0, 0.53, 0);
      return;
    }
    if (movel.categoria === 'mesa_redonda') {
      // Toalha até o chão e um arranjo no meio.
      por(g, cilindro(l / 2 + 0.03, l / 2 + 0.03, 0.02, 40), m.toalha, 0, ALTURA_MESA, 0);
      por(g, cilindro(l / 2 + 0.03, l / 2 + 0.12, ALTURA_MESA - 0.01, 40, true), m.toalha, 0, (ALTURA_MESA - 0.01) / 2, 0);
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

  function arranjo(g: THREE.Object3D, x: number, z: number, escala = 1) {
    por(g, cilindro(0.06 * escala, 0.05 * escala, 0.22 * escala, 16), m.vaso, x, ALTURA_MESA + 0.11 * escala, z);
    const flores = por(g, geo(`flor${escala}`, () => new THREE.IcosahedronGeometry(0.13 * escala, 1)), m.flores, x, ALTURA_MESA + 0.3 * escala, z);
    flores.scale.y = 0.75;
    por(g, geo(`folha${escala}`, () => new THREE.IcosahedronGeometry(0.1 * escala, 0)), m.folhas, x + 0.07 * escala, ALTURA_MESA + 0.24 * escala, z + 0.05 * escala);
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
    por(g, caixa(l, h - 0.04, p), m.preto, 0, (h - 0.04) / 2, 0);
    por(g, caixa(l - 0.04, 0.04, p - 0.04), m.palco, 0, h - 0.02, 0);
    // Faixa de LED na frente do palco (a frente é o +z do grupo).
    por(g, caixa(l, 0.06, 0.04), m.ledCiano, 0, h - 0.12, p / 2 + 0.01, false);
    const alto = 6;
    for (const sx of [-1, 1]) {
      trelica(g, sx * (l / 2 - 0.15), -p / 2 + 0.15, alto);
      trelica(g, sx * (l / 2 - 0.15), p / 2 - 0.15, alto);
    }
    viga(g, p / 2 - 0.15, alto - 0.15, l);
    viga(g, -p / 2 + 0.15, alto - 0.15, l);
    // Painel de LED no fundo.
    const telaAlta = Math.min(4, alto - h - 0.6);
    por(g, caixa(l - 1, telaAlta, 0.12), m.painel, 0, h + telaAlta / 2 + 0.2, -p / 2 + 0.35, false);
    // Refletores pendurados na viga da frente, com o feixe descendo.
    const quantos = Math.max(3, Math.round(l / 2));
    for (let i = 0; i < quantos; i++) {
      const x = -l / 2 + 0.8 + ((l - 1.6) / Math.max(1, quantos - 1)) * i;
      const cor = i % 2 ? m.ledRosa : m.ledCiano;
      por(g, caixa(0.28, 0.3, 0.28), m.preto, x, alto - 0.5, p / 2 - 0.15, false);
      por(g, cilindro(0.1, 0.1, 0.06, 16), cor, x, alto - 0.68, p / 2 - 0.15, false);
      const comprimento = alto - 0.7;
      const feixe = por(g, cilindro(0.08, 1.1, comprimento, 24, true), i % 2 ? m.feixe : m.feixeAzul, x, alto - 0.7 - comprimento / 2, p / 2 + 0.6, false);
      feixe.rotation.x = -0.22;
      feixe.castShadow = false;
      feixe.receiveShadow = false;
    }
    // Escada na lateral.
    for (let k = 0; k < 4; k++) {
      por(g, caixa(1.2, h * ((k + 1) / 4), 0.3), m.preto, l / 2 + 0.6, (h * ((k + 1) / 4)) / 2, -p / 2 + 1 + (3 - k) * 0.3);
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

  /** Backstage: cortina preta em volta, com uma passagem, e um sofá dentro. */
  function areaDeBackstage(g: THREE.Group, l: number, p: number) {
    const alto = 2.6;
    const vao = Math.min(1.2, l / 3);
    por(g, caixa(l, alto, 0.06), m.preto, 0, alto / 2, -p / 2);
    por(g, caixa(0.06, alto, p), m.preto, -l / 2, alto / 2, 0);
    por(g, caixa(0.06, alto, p), m.preto, l / 2, alto / 2, 0);
    const lado = (l - vao) / 2;
    por(g, caixa(lado, alto, 0.06), m.preto, -l / 2 + lado / 2, alto / 2, p / 2);
    por(g, caixa(lado, alto, 0.06), m.preto, l / 2 - lado / 2, alto / 2, p / 2);
    por(g, caixa(l - 0.2, 0.02, p - 0.2), m.carpete, 0, 0.01, 0, false);
    por(g, caixa(Math.min(2, l - 0.6), 0.45, 0.8), m.sofa, 0, 0.23, -p / 2 + 0.6);
    por(g, caixa(Math.min(2, l - 0.6), 0.5, 0.2), m.sofa, 0, 0.6, -p / 2 + 0.25);
  }

  /** Camarote: deck elevado, guarda-corpo de vidro, sofás e escada atrás. */
  function camarote(g: THREE.Group, l: number, p: number) {
    const h = ALTURA_DO_CAMAROTE;
    por(g, caixa(l, h, p), m.preto, 0, h / 2, 0);
    por(g, caixa(l, 0.05, p), m.madeiraClara, 0, h + 0.025, 0);
    // Vidro na frente e nos lados (a frente, +z, olha pro palco ou pro salão).
    por(g, caixa(l, 1, 0.03), m.vidro, 0, h + 0.55, p / 2 - 0.02, false);
    por(g, caixa(0.03, 1, p), m.vidro, -l / 2 + 0.02, h + 0.55, 0, false);
    por(g, caixa(0.03, 1, p), m.vidro, l / 2 - 0.02, h + 0.55, 0, false);
    por(g, caixa(l, 0.04, 0.06), m.dourado, 0, h + 1.05, p / 2 - 0.02, false);
    const sofas = Math.max(1, Math.floor(l / 2));
    for (let i = 0; i < sofas; i++) {
      const x = -l / 2 + (l / sofas) * (i + 0.5);
      por(g, caixa(1.6, 0.4, 0.75), m.sofa, x, h + 0.25, -p / 2 + 0.7);
      por(g, caixa(1.6, 0.45, 0.18), m.sofa, x, h + 0.55, -p / 2 + 0.3);
      por(g, caixa(0.45, 0.12, 0.45), m.almofada, x - 0.45, h + 0.5, -p / 2 + 0.6, false);
      por(g, cilindro(0.3, 0.3, 0.45, 20), m.dourado, x, h + 0.27, -p / 2 + 1.6);
    }
    for (let k = 0; k < 3; k++) {
      por(g, caixa(1, h * ((k + 1) / 3), 0.3), m.preto, -l / 2 + 0.8, (h * ((k + 1) / 3)) / 2, -p / 2 - 0.15 - (2 - k) * 0.3);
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
      const pista = new THREE.MeshStandardMaterial({ map: quadriculado(l, p), roughness: 0.15, metalness: 0.1 });
      por(g, caixa(l, 0.03, p), pista, 0, 0.015, 0, false);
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
      por(g, caixa(l, ALTURA_MESA, p), m.toalha, 0, ALTURA_MESA / 2, 0);
      [0.34, 0.26, 0.18].forEach((r, i) => por(g, cilindro(r, r, 0.16, 32), m.bolo, 0, ALTURA_MESA + 0.08 + i * 0.16, 0));
      por(g, geo('topo-bolo', () => new THREE.IcosahedronGeometry(0.07, 1)), m.flores, 0, ALTURA_MESA + 0.56, 0);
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
      por(g, caixa(l, 1.1, p), m.balcao, 0, 0.55, 0);
      por(g, caixa(l + 0.06, 0.05, p + 0.06), m.tampo, 0, 1.12, 0);
      for (let i = 0; i < Math.max(2, Math.round(l * 2)); i++) {
        por(g, cilindro(0.035, 0.03, 0.16, 12), m.copo, -l / 2 + 0.2 + i * ((l - 0.4) / Math.max(1, Math.round(l * 2) - 1)), 1.22, 0);
      }
      return;
    }
    if (movel.papel === 'comida') {
      // Buffet: mesa com toalha e réchauds de inox.
      por(g, caixa(l + 0.05, ALTURA_MESA + 0.15, p + 0.05), m.toalha, 0, (ALTURA_MESA + 0.15) / 2, 0);
      const quantos = Math.max(1, Math.floor(l / 0.6));
      for (let i = 0; i < quantos; i++) {
        const x = -l / 2 + (l / quantos) * (i + 0.5);
        por(g, caixa(0.5, 0.12, Math.min(0.35, p * 0.6)), m.inox, x, ALTURA_MESA + 0.21, 0);
        por(g, cilindro(0.17, 0.17, 0.04, 20), m.inox, x, ALTURA_MESA + 0.29, 0).scale.set(1.35, 1, Math.min(0.35, p * 0.6) / 0.34);
      }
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
  // Quem senta olha pro -z local; o encosto fica no +z.
  instancias(caixa(0.42, 0.06, 0.42), m.assento, cadeiras, (o) => o.translateY(0.46));
  instancias(caixa(0.4, 0.42, 0.04), m.cadeira, cadeiras, (o) => {
    o.translateY(0.71);
    o.translateZ(0.19);
  });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    instancias(cilindro(0.015, 0.015, 0.44, 6), m.cadeira, cadeiras, (o) => {
      o.translateX(sx * 0.18);
      o.translateY(0.22);
      o.translateZ(sz * 0.18);
    });
  }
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

    const cena = new THREE.Scene();
    cena.background = new THREE.Color('#dfe6ea');
    const b = limites(contorno(evento.sala.pontos));
    const centro = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
    const tamanho = Math.max(b.x1 - b.x0, b.y1 - b.y0, 4);

    const modelo = montarCena(evento, itens);
    modelo.etiquetas.visible = numeros;
    cena.add(modelo.grupo);

    // Chão em volta do salão, pra sombra das paredes cair em algum lugar.
    const entorno = new THREE.Mesh(new THREE.PlaneGeometry(tamanho * 8, tamanho * 8), new THREE.MeshStandardMaterial({ color: '#cdd6db', roughness: 1 }));
    entorno.rotation.x = -Math.PI / 2;
    entorno.position.set(centro.x, -0.005, centro.z);
    entorno.receiveShadow = true;
    cena.add(entorno);

    cena.add(new THREE.HemisphereLight('#ffffff', '#b59f80', 1.5));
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
      if (mexeu || animacao || paredesMudando) pedir();
    };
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
        desenhista.render(cena, cam);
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
      controles.dispose();
      descartar(modelo.grupo);
      descartar(entorno);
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
