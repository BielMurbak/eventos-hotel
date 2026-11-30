import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * O desenho caprichado: sombra nos cantos, onde os móveis encostam, e brilho
 * nas velas e telas. É mais pesado, então só roda quando a câmera para.
 */
export class Acabamento {
  private readonly compositor: EffectComposer;
  private readonly sombras: GTAOPass;
  private readonly brilho: UnrealBloomPass;
  private readonly saida = new OutputPass();

  constructor(desenhista: THREE.WebGLRenderer, cena: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const { x, y } = desenhista.getDrawingBufferSize(new THREE.Vector2());
    // Com 4 amostras por ponto, as bordas continuam lisas.
    const alvo = new THREE.WebGLRenderTarget(x, y, { type: THREE.HalfFloatType, samples: 4 });
    this.compositor = new EffectComposer(desenhista, alvo);
    this.compositor.addPass(new RenderPass(cena, camera));

    this.sombras = new GTAOPass(cena, camera, x, y);
    this.sombras.blendIntensity = 0.85;
    this.sombras.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.3, thickness: 1, scale: 1.1, samples: 16 });
    this.compositor.addPass(this.sombras);

    this.brilho = new UnrealBloomPass(new THREE.Vector2(x, y), 0, 0.5, 1);
    this.compositor.addPass(this.brilho);
    this.compositor.addPass(this.saida);
  }

  redimensionar(largura: number, altura: number, proporcao: number): void {
    this.compositor.setPixelRatio(proporcao);
    this.compositor.setSize(largura, altura);
  }

  /** `semSombras`: as placas com nomes não combinam com esse tipo de sombra. */
  desenhar(noite: boolean, semSombras: boolean): void {
    this.sombras.enabled = !semSombras;
    this.brilho.strength = noite ? 0.4 : 0.08;
    this.compositor.render();
  }

  descartar(): void {
    this.sombras.dispose();
    this.brilho.dispose();
    this.saida.dispose();
    this.compositor.dispose();
  }
}
