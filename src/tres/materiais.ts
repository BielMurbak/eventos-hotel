import * as THREE from 'three';

export const PISOS = { madeira: 'Madeira', carpete: 'Carpete', marmore: 'Mármore' } as const;
export type Piso = keyof typeof PISOS;

export interface Estilo {
  piso: Piso;
  toalha: string;
  cadeira: string;
  destaque: string;
}

export const ESTILO_PADRAO: Estilo = { piso: 'madeira', toalha: '#fbfaf6', cadeira: '#2f6b69', destaque: '#c48a3a' };

/** Números "aleatórios" sempre iguais, pra textura não mudar a cada vez. */
function sorteio(semente: number) {
  let n = semente;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/** Desenha uma imagem que se repete a cada tantos metros. */
function textura(tamanhoEmMetros: number, desenhar: (ctx: CanvasRenderingContext2D, lado: number) => void): THREE.CanvasTexture {
  const lado = 1024;
  const tela = document.createElement('canvas');
  tela.width = lado;
  tela.height = lado;
  const ctx = tela.getContext('2d');
  if (ctx) desenhar(ctx, lado);
  const t = new THREE.CanvasTexture(tela);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tamanhoEmMetros, 1 / tamanhoEmMetros);
  t.anisotropy = 8;
  return t;
}

function pisoDeMadeira(): THREE.Texture {
  return textura(2.4, (ctx, lado) => {
    const acaso = sorteio(11);
    const tabuas = 12;
    const altura = lado / tabuas;
    for (let i = 0; i < tabuas; i++) {
      const emenda = acaso() * lado;
      for (const [x, largura] of [[0, emenda], [emenda, lado - emenda]] as const) {
        ctx.fillStyle = `hsl(${29 + acaso() * 5}, ${38 + acaso() * 8}%, ${50 + acaso() * 10}%)`;
        ctx.fillRect(x, i * altura, largura, altura);
        ctx.strokeStyle = 'rgba(70, 40, 15, 0.13)';
        for (let v = 0; v < 7; v++) {
          const y = i * altura + acaso() * altura;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + largura / 3, y + acaso() * 8 - 4, x + (largura * 2) / 3, y + acaso() * 8 - 4, x + largura, y);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(50, 28, 10, 0.5)';
        ctx.strokeRect(x, i * altura, largura, altura);
      }
    }
  });
}

function pisoDeCarpete(): THREE.Texture {
  return textura(2, (ctx, lado) => {
    const acaso = sorteio(7);
    ctx.fillStyle = '#5c6b78';
    ctx.fillRect(0, 0, lado, lado);
    ctx.strokeStyle = 'rgba(214, 190, 140, 0.55)';
    ctx.lineWidth = 7;
    const passo = lado / 4;
    for (let x = 0; x <= 4; x++) {
      for (let y = 0; y <= 4; y++) {
        ctx.beginPath();
        ctx.arc(x * passo, y * passo, passo / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 24000; i++) {
      ctx.fillStyle = acaso() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(acaso() * lado, acaso() * lado, 2, 2);
    }
  });
}

function pisoDeMarmore(): THREE.Texture {
  return textura(2.4, (ctx, lado) => {
    const acaso = sorteio(23);
    ctx.fillStyle = '#ece8e1';
    ctx.fillRect(0, 0, lado, lado);
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = `rgba(125, 118, 110, ${0.08 + acaso() * 0.2})`;
      ctx.lineWidth = 1 + acaso() * 3;
      let x = acaso() * lado;
      let y = acaso() * lado;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 9; k++) {
        x += 20 + acaso() * 50;
        y += acaso() * 90 - 45;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120, 112, 102, 0.5)';
    ctx.lineWidth = 3;
    for (const p of [0, lado / 2]) {
      ctx.strokeRect(p, -5, lado / 2, lado + 10);
      ctx.strokeRect(-5, p, lado + 10, lado / 2);
    }
  });
}

/** O xadrez da pista. Cada quadrado tem 50 cm. */
function xadrez(): THREE.Texture {
  return textura(1, (ctx, lado) => {
    const meio = lado / 2;
    ctx.fillStyle = '#f2efe9';
    ctx.fillRect(0, 0, lado, lado);
    ctx.fillStyle = '#23242b';
    ctx.fillRect(0, 0, meio, meio);
    ctx.fillRect(meio, meio, meio, meio);
  });
}

const DESENHO_DO_PISO: Record<Piso, { criar: () => THREE.Texture; aspereza: number }> = {
  madeira: { criar: pisoDeMadeira, aspereza: 0.55 },
  carpete: { criar: pisoDeCarpete, aspereza: 1 },
  marmore: { criar: pisoDeMarmore, aspereza: 0.22 },
};

export type Materiais = ReturnType<typeof criarMateriais>;

export function criarMateriais(estilo: Estilo, noite: boolean) {
  const cor = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
  const piso = DESENHO_DO_PISO[estilo.piso];
  return {
    piso: cor('#ffffff', { map: piso.criar(), roughness: piso.aspereza }),
    parede: cor('#efe9df', { roughness: 0.95 }),
    rodape: cor('#b9a88e'),
    madeira: cor('#8a5d3b', { roughness: 0.5 }),
    madeiraEscura: cor('#4d3426', { roughness: 0.45 }),
    porta: cor('#9a6a3f', { roughness: 0.5 }),
    pilar: cor('#e2dbcf', { roughness: 0.85 }),
    toalha: cor(estilo.toalha, { roughness: 0.92, side: THREE.DoubleSide }),
    destaque: cor(estilo.destaque, { roughness: 0.85, side: THREE.DoubleSide }),
    estofado: cor(estilo.cadeira, { roughness: 0.85 }),
    metal: cor('#c9a45c', { metalness: 0.85, roughness: 0.3 }),
    metalEscuro: cor('#3b4046', { metalness: 0.6, roughness: 0.45 }),
    inox: cor('#dfe3e6', { metalness: 0.95, roughness: 0.22 }),
    porcelana: cor('#ffffff', { roughness: 0.25 }),
    papel: cor('#ffffff', { roughness: 0.9 }),
    vidro: new THREE.MeshPhysicalMaterial({ color: '#f3fbff', roughness: 0.05, transparent: true, opacity: 0.38 }),
    garrafa: cor('#2f5d45', { roughness: 0.15 }),
    folha: cor('#4f7a4a'),
    flor: cor('#f1d9d6', { roughness: 0.8 }),
    chama: cor('#ffd690', { emissive: '#ffae42', emissiveIntensity: noite ? 5 : 1.5 }),
    bolo: cor('#fff5ea', { roughness: 0.65 }),
    cortina: cor('#5b2430', { roughness: 0.95, side: THREE.DoubleSide }),
    palco: cor('#2b2f38', { roughness: 0.6 }),
    preto: cor('#17181c', { roughness: 0.6 }),
    tela: cor('#dfeaf5', { emissive: '#9cc4ee', emissiveIntensity: noite ? 1.5 : 0.65, roughness: 0.4 }),
    pista: cor('#ffffff', { map: xadrez(), roughness: 0.16, metalness: 0.1 }),
    painel: cor('#f7f8f9', { roughness: 0.8, side: THREE.DoubleSide }),
  };
}

export function descartarMateriais(materiais: Materiais): void {
  for (const m of Object.values(materiais)) {
    if ('map' in m) m.map?.dispose();
    m.dispose();
  }
}

/** Plaquinha com o nome, sempre virada pra câmera. */
export function criarPlaca(texto: string): THREE.Sprite {
  const tela = document.createElement('canvas');
  const ctx = tela.getContext('2d');
  const fonte = '600 56px "Segoe UI", sans-serif';
  if (ctx) ctx.font = fonte;
  tela.width = Math.ceil((ctx?.measureText(texto).width ?? 120) + 56);
  tela.height = 96;
  if (ctx) {
    ctx.fillStyle = 'rgba(27, 42, 51, 0.88)';
    ctx.beginPath();
    ctx.roundRect(0, 0, tela.width, tela.height, 26);
    ctx.fill();
    // Mudar o tamanho da tela apaga a fonte, então ela precisa ser definida de novo.
    ctx.font = fonte;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, 28, 51);
  }
  const map = new THREE.CanvasTexture(tela);
  map.colorSpace = THREE.SRGBColorSpace;
  const placa = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
  placa.scale.set((tela.width / tela.height) * 0.42, 0.42, 1);
  placa.renderOrder = 10;
  return placa;
}
