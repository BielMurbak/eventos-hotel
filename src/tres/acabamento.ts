import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Etiquetas e coisas transparentes, como as paredes da frente, não fazem sombra nos cantos. */
function semSombra(o: THREE.Object3D): boolean {
  if (o instanceof THREE.Sprite || o instanceof THREE.Points || o instanceof THREE.Line) return true;
  return o instanceof THREE.Mesh && ([o.material].flat() as THREE.Material[]).some((m) => m.transparent);
}

/** Troca a etapa interna do three.js que escolhe quais objetos entram na conta. */
class SombrasNosCantos extends GTAOPass {
  private readonly escondidos: THREE.Object3D[] = [];

  _overrideVisibility(): void {
    this.scene.traverse((o) => {
      if (!o.visible || !semSombra(o)) return;
      o.visible = false;
      this.escondidos.push(o);
    });
  }

  _restoreVisibility(): void {
    for (const o of this.escondidos) o.visible = true;
    this.escondidos.length = 0;
  }
}

/**
 * O desenho caprichado: sombra nos cantos, onde os móveis encostam, e brilho
 * nas velas e telas. É mais pesado, então só roda quando a câmera para.
 */
export class Acabamento {
  private readonly compositor: EffectComposer;
  private readonly sombras: SombrasNosCantos;
  private readonly brilho: UnrealBloomPass;
  private readonly saida = new OutputPass();

  constructor(desenhista: THREE.WebGLRenderer, cena: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const { x, y } = desenhista.getDrawingBufferSize(new THREE.Vector2());
    // Com 4 amostras por ponto, as bordas continuam lisas.
    const alvo = new THREE.WebGLRenderTarget(x, y, { type: THREE.HalfFloatType, samples: 4 });
    this.compositor = new EffectComposer(desenhista, alvo);
    this.compositor.addPass(new RenderPass(cena, camera));

    this.sombras = new SombrasNosCantos(cena, camera, x, y);
    this.sombras.blendIntensity = 0.85;
    this.sombras.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.3, thickness: 1, scale: 1.1, samples: 16 });
    this.compositor.addPass(this.sombras);

    this.brilho = new UnrealBloomPass(new THREE.Vector2(x, y), 0.15, 0.5, 1);
    this.compositor.addPass(this.brilho);
    this.compositor.addPass(this.saida);
  }

  redimensionar(largura: number, altura: number, proporcao: number): void {
    this.compositor.setPixelRatio(proporcao);
    this.compositor.setSize(largura, altura);
  }

  desenhar(): void {
    this.compositor.render();
  }

  descartar(): void {
    this.sombras.dispose();
    this.brilho.dispose();
    this.saida.dispose();
    this.compositor.dispose();
  }
}
