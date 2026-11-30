import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { lugaresDoItem } from '../../compartilhado/cena.ts';
import { contorno, limites, localizarPorta, paredesDaSala } from '../../compartilhado/geometria.ts';
import type { Evento, Item } from '../../compartilhado/tipos.ts';

const ALTURA_PAREDE = 1.5;
const ALTURA_PILAR = 2.8;
const rad = (graus: number) => (-graus * Math.PI) / 180;

const cor = (hex: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, ...extra });

/** Monta o salão em 3D. O x da planta vira x, e o y da planta vira z. */
function montarCena(evento: Evento, itens: Item[]): THREE.Group {
  const grupo = new THREE.Group();
  const sala = contorno(evento.sala.pontos);
  const materiais = {
    piso: cor('#d9c7ab'),
    parede: cor('#f3efe8', { side: THREE.DoubleSide }),
    porta: cor('#b7741a'),
    fixo: cor('#b9c0c4'),
    toalha: cor('#fdfdfb'),
    tampo: cor('#8a6242'),
    cadeira: cor('#2c6b6b'),
    foco: cor('#24475a'),
    comida: cor('#9a5b2c'),
    pista: cor('#4b3f63', { roughness: 0.25, metalness: 0.15 }),
    estrutura: cor('#6f7f87'),
  };
  const por = (geometria: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, giro = 0) => {
    const malha = new THREE.Mesh(geometria, material);
    malha.position.set(x, y, z);
    malha.rotation.y = giro;
    malha.castShadow = true;
    malha.receiveShadow = true;
    grupo.add(malha);
    return malha;
  };

  const forma = new THREE.Shape(sala.map((p) => new THREE.Vector2(p.x, -p.y)));
  const piso = por(new THREE.ShapeGeometry(forma), materiais.piso, 0, 0, 0);
  piso.rotation.x = -Math.PI / 2;
  piso.castShadow = false;

  for (const parede of paredesDaSala(evento.sala.pontos)) {
    parede.pontos.slice(1).forEach((b, k) => {
      const a = parede.pontos[k]!;
      const tamanho = Math.hypot(b.x - a.x, b.y - a.y);
      const giro = -Math.atan2(b.y - a.y, b.x - a.x);
      por(new THREE.BoxGeometry(tamanho + 0.1, ALTURA_PAREDE, 0.1), materiais.parede, (a.x + b.x) / 2, ALTURA_PAREDE / 2, (a.y + b.y) / 2, giro);
    });
  }
  for (const porta of evento.portas) {
    const local = localizarPorta(porta, evento.sala.pontos);
    if (!local) continue;
    const giro = -Math.atan2(local.fim.y - local.inicio.y, local.fim.x - local.inicio.x);
    por(new THREE.BoxGeometry(porta.largura, ALTURA_PAREDE + 0.1, 0.2), materiais.porta, local.centro.x, (ALTURA_PAREDE + 0.1) / 2, local.centro.y, giro);
  }
  for (const f of evento.fixos) {
    const altura = f.tapaVisao ? ALTURA_PILAR : 1;
    const geometria = f.redondo
      ? new THREE.CylinderGeometry(f.largura / 2, f.largura / 2, altura, 24)
      : new THREE.BoxGeometry(f.largura, altura, f.profundidade);
    por(geometria, materiais.fixo, f.x, altura / 2, f.y, rad(f.rotacao));
  }

  const moveis = new Map(evento.moveis.map((m) => [m.id, m]));
  const cadeiras: { x: number; y: number; rotacao: number }[] = [];
  for (const item of itens) {
    const movel = moveis.get(item.movelId);
    if (!movel) continue;
    cadeiras.push(...lugaresDoItem(item, movel));
    const { largura, profundidade } = movel;
    const giro = rad(item.rotacao);
    if (movel.categoria === 'mesa_redonda') {
      const raio = largura / 2;
      if (movel.lugares > 0) {
        por(new THREE.CylinderGeometry(raio, raio * 1.03, 0.74, 36), materiais.toalha, item.x, 0.38, item.y);
        por(new THREE.CylinderGeometry(0.1, 0.07, 0.24, 12), materiais.comida, item.x, 0.87, item.y);
      } else {
        por(new THREE.CylinderGeometry(raio, raio, 0.05, 28), materiais.tampo, item.x, 1.08, item.y);
        por(new THREE.CylinderGeometry(0.04, 0.16, 1.06, 12), materiais.estrutura, item.x, 0.53, item.y);
      }
    } else if (movel.categoria === 'mesa_retangular') {
      por(new THREE.BoxGeometry(largura, 0.06, profundidade), materiais.tampo, item.x, 0.73, item.y, giro);
      por(new THREE.BoxGeometry(largura * 0.94, 0.6, profundidade * 0.82), materiais.toalha, item.x, 0.4, item.y, giro);
    } else if (movel.categoria === 'estrutura') {
      const telao = movel.papel === 'foco' && profundidade < 0.6;
      const altura = movel.circulavel ? 0.03 : telao ? 2 : movel.papel === 'foco' && largura >= 3 ? 0.5 : movel.papel === 'comida' ? 0.95 : 0.8;
      const material = movel.circulavel ? materiais.pista : movel.papel === 'foco' ? materiais.foco : movel.papel === 'comida' ? materiais.comida : materiais.estrutura;
      por(new THREE.BoxGeometry(largura, altura, profundidade), material, item.x, altura / 2 + 0.005, item.y, giro);
    }
  }

  // Todas as cadeiras são desenhadas de uma vez, pra ficar leve com centenas delas.
  const partes = [
    { geometria: new THREE.BoxGeometry(0.42, 0.07, 0.42), y: 0.45, z: 0 },
    { geometria: new THREE.BoxGeometry(0.42, 0.5, 0.05), y: 0.73, z: 0.19 },
    { geometria: new THREE.BoxGeometry(0.34, 0.42, 0.34), y: 0.21, z: 0 },
  ];
  for (const { geometria, y, z } of partes) {
    const malha = new THREE.InstancedMesh(geometria, materiais.cadeira, cadeiras.length);
    malha.castShadow = true;
    malha.receiveShadow = true;
    const posicao = new THREE.Object3D();
    cadeiras.forEach((c, i) => {
      posicao.position.set(c.x, 0, c.y);
      posicao.rotation.y = rad(c.rotacao);
      posicao.translateY(y);
      posicao.translateZ(z);
      posicao.updateMatrix();
      malha.setMatrixAt(i, posicao.matrix);
      posicao.position.set(0, 0, 0);
    });
    grupo.add(malha);
  }
  return grupo;
}

function descartar(objeto: THREE.Object3D) {
  objeto.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    (o.geometry as THREE.BufferGeometry).dispose();
    for (const m of [o.material].flat() as THREE.Material[]) m.dispose();
  });
}

export default function Vista3D({ evento, itens }: { evento: Evento; itens: Item[] }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [semSuporte, setSemSuporte] = useState(false);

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
    alvo.append(desenhista.domElement);

    const cena = new THREE.Scene();
    cena.background = new THREE.Color('#e4eaed');
    const b = limites(contorno(evento.sala.pontos));
    const centro = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
    const tamanho = Math.max(b.x1 - b.x0, b.y1 - b.y0);

    const modelo = montarCena(evento, itens);
    cena.add(modelo, new THREE.HemisphereLight('#ffffff', '#b7a58a', 1.9));
    const sol = new THREE.DirectionalLight('#fff3df', 2.1);
    sol.position.set(centro.x - tamanho * 0.6, tamanho, centro.z + tamanho * 0.4);
    sol.target.position.copy(centro);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.bias = -0.0005;
    Object.assign(sol.shadow.camera, { left: -tamanho, right: tamanho, top: tamanho, bottom: -tamanho, far: tamanho * 4 });
    cena.add(sol, sol.target);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, tamanho * 12);
    camera.position.set(centro.x + tamanho * 0.25, tamanho * 0.95, centro.z + tamanho * 1.05);
    const controles = new OrbitControls(camera, desenhista.domElement);
    controles.target.copy(centro);
    controles.maxPolarAngle = Math.PI / 2 - 0.06;
    controles.minDistance = 2;
    controles.maxDistance = tamanho * 4;

    // Só desenha quando algo muda, pra não gastar bateria à toa.
    const desenhar = () => desenhista.render(cena, camera);
    controles.addEventListener('change', desenhar);
    controles.update();
    const observador = new ResizeObserver(([entrada]) => {
      const { width, height } = entrada!.contentRect;
      if (width === 0 || height === 0) return;
      desenhista.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      desenhar();
    });
    observador.observe(alvo);

    return () => {
      observador.disconnect();
      controles.dispose();
      descartar(modelo);
      desenhista.dispose();
      desenhista.domElement.remove();
    };
  }, [evento, itens]);

  if (semSuporte) return <p className="aviso-3d">Este navegador não consegue mostrar o 3D. A planta continua funcionando normalmente.</p>;
  return (
    <div className="vista3d">
      <div className="vista3d-tela" ref={caixa} role="img" aria-label="Salão em 3D" />
      <p className="dica-flutuante">Arraste pra girar, use a rodinha pra aproximar e o botão direito pra mover.</p>
    </div>
  );
}
