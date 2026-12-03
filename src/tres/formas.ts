import * as THREE from 'three';

/**
 * Formas que o three.js não traz prontas: tecido com dobras (saias de mesa,
 * cortinas) e o perfil do bolo. Tudo em metros, com o chão em y = 0.
 */

/**
 * Saia pregueada em volta de um retângulo (mesa de bolo, buffet, palco).
 * As dobras saem pra fora da borda: `dobra` é o quanto, `passo` a distância entre elas.
 */
export function saiaPregueada(largura: number, profundidade: number, altura: number, dobra = 0.03, passo = 0.16): THREE.BufferGeometry {
  // Caminho em volta do retângulo, no sentido horário visto de cima.
  const cantos: [number, number][] = [
    [-largura / 2, -profundidade / 2],
    [largura / 2, -profundidade / 2],
    [largura / 2, profundidade / 2],
    [-largura / 2, profundidade / 2],
  ];
  const pontos: { x: number; z: number; nx: number; nz: number }[] = [];
  for (let lado = 0; lado < 4; lado++) {
    const [ax, az] = cantos[lado]!;
    const [bx, bz] = cantos[(lado + 1) % 4]!;
    const comprimento = Math.hypot(bx - ax, bz - az);
    // Normal pra fora do retângulo.
    const nx = (bz - az) / comprimento;
    const nz = -(bx - ax) / comprimento;
    const fatias = Math.max(4, Math.round((comprimento / passo) * 4));
    for (let i = 0; i < fatias; i++) {
      const t = i / fatias;
      const onda = (Math.sin((t * comprimento * Math.PI * 2) / passo) + 1) / 2;
      pontos.push({ x: ax + (bx - ax) * t + nx * dobra * onda, z: az + (bz - az) * t + nz * dobra * onda, nx, nz });
    }
  }
  pontos.push(pontos[0]!);
  return fita(pontos.map((p) => new THREE.Vector2(p.x, p.z)), altura);
}

/** Saia redonda com dobras (mesa redonda de bolo ou de convidados). */
export function saiaRedonda(raio: number, altura: number, dobras = 28, dobra = 0.025): THREE.BufferGeometry {
  const fatias = dobras * 6;
  const pontos: THREE.Vector2[] = [];
  for (let i = 0; i <= fatias; i++) {
    const a = (i / fatias) * Math.PI * 2;
    const r = raio + dobra * (Math.sin(a * dobras) + 1) / 2;
    pontos.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  // Abre um pouco embaixo, como o tecido caindo.
  return fita(pontos, altura, 1.04);
}

/** Parede de tecido seguindo um caminho fechado ou aberto, do chão até `altura`. */
function fita(caminho: THREE.Vector2[], altura: number, abreEmbaixo = 1): THREE.BufferGeometry {
  const posicoes: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  caminho.forEach((p, i) => {
    posicoes.push(p.x * abreEmbaixo, 0, p.y * abreEmbaixo, p.x, altura, p.y);
    uvs.push(i / (caminho.length - 1), 0, i / (caminho.length - 1), 1);
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Cortina pendurada: um pano reto com dobras em onda. `franzida` (0 a 1)
 * aperta as dobras perto da ponta, como cortina presa de lado.
 */
export function cortina(comprimento: number, altura: number, passo = 0.24, dobra = 0.05, franzida = 0): THREE.BufferGeometry {
  const fatias = Math.max(8, Math.round((comprimento / passo) * 6));
  const g = new THREE.PlaneGeometry(comprimento, altura, fatias, 2);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const t = (x + comprimento / 2) / comprimento;
    // Perto da ponta presa, as dobras ficam mais juntas e mais fundas.
    const aperto = 1 + franzida * t * 2;
    pos.setZ(i, Math.sin((x * Math.PI * 2 * aperto) / passo) * dobra * aperto);
  }
  g.translate(0, altura / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** Andar de bolo: cilindro com a borda de cima arredondada, como a cobertura. */
export function andarDeBolo(raio: number, altura: number): THREE.BufferGeometry {
  const curva = Math.min(0.02, altura * 0.2);
  const perfil = [new THREE.Vector2(0, 0), new THREE.Vector2(raio, 0), new THREE.Vector2(raio, altura - curva)];
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    perfil.push(new THREE.Vector2(raio - curva + Math.cos(a) * curva, altura - curva + Math.sin(a) * curva));
  }
  perfil.push(new THREE.Vector2(0, altura));
  return new THREE.LatheGeometry(perfil, 48);
}

/** Prato de bolo com pé: base, coluna e prato, girados num perfil. */
export function suporteDeBolo(raio: number, altura: number): THREE.BufferGeometry {
  const perfil = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(raio * 0.6, 0),
    new THREE.Vector2(raio * 0.55, 0.015),
    new THREE.Vector2(raio * 0.12, altura * 0.3),
    new THREE.Vector2(raio * 0.1, altura - 0.03),
    new THREE.Vector2(raio, altura - 0.015),
    new THREE.Vector2(raio + 0.01, altura),
    new THREE.Vector2(0, altura),
  ];
  return new THREE.LatheGeometry(perfil, 40);
}
