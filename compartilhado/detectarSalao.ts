import type { Ponto } from './tipos.ts';

/**
 * Acha o contorno do salão numa imagem de planta baixa, sem IA.
 *
 * 1. Separa o que é escuro (paredes, traços e textos) do que é claro (piso).
 * 2. Apaga os traços finos (móveis, cotas, textos) e deixa as paredes grossas.
 * 3. Fecha os vãos das portas, aumentando as paredes aos poucos, até sobrar
 *    um espaço claro grande, fechado e que não encosta na borda da imagem.
 * 4. Tira o contorno desse espaço e simplifica, endireitando as paredes.
 *
 * Funciona melhor com plantas limpas, de paredes pretas e fundo branco. Se
 * não achar, a pessoa contorna clicando nos cantos.
 */

export interface Imagem {
  largura: number;
  altura: number;
  /** RGBA, 4 bytes por pixel, como o ImageData do navegador. */
  dados: Uint8ClampedArray | Uint8Array;
}

export interface SalaoDetectado {
  /** Cantos do salão em pixels da imagem original, no sentido horário. */
  pontos: Ponto[];
  /** Parte da imagem ocupada pelo salão (0 a 1). Serve pra desconfiar do resultado. */
  ocupacao: number;
}

/** Lado maior da grade usada nas contas. Maior fica mais fiel e mais lento. */
const LADO_DA_GRADE = 640;
/** Quanto as paredes engrossam, em pixels da grade, pra fechar os vãos das portas. */
const FECHAMENTOS = [0, 2, 4, 7, 10, 14, 19, 25, 32, 40, 50];

export function detectarSalao(imagem: Imagem): SalaoDetectado | null {
  const reducao = Math.min(1, LADO_DA_GRADE / Math.max(imagem.largura, imagem.altura));
  const w = Math.max(8, Math.round(imagem.largura * reducao));
  const h = Math.max(8, Math.round(imagem.altura * reducao));
  const luz = luminancia(imagem, w, h);
  const limite = Math.min(200, Math.max(70, otsu(luz)));
  const escuro = new Uint8Array(w * h);
  for (let i = 0; i < luz.length; i++) escuro[i] = luz[i]! < limite ? 1 : 0;

  // Paredes grossas primeiro; se o desenho for de traço fino, usa o traço do jeito que veio.
  const raioDoTraco = Math.max(1, Math.round(Math.max(w, h) * 0.003));
  for (const paredes of [abrir(escuro, w, h, raioDoTraco), escuro]) {
    // Testa todos os fechamentos e fica com o maior espaço fechado. Uma porta
    // pequena (cozinha) fecha antes da entrada; parar no primeiro pegaria a cozinha.
    let melhor: { salao: Uint8Array; area: number } | null = null;
    for (const g of FECHAMENTOS) {
      const fechadas = g > 0 ? dilatar(paredes, w, h, g) : paredes;
      const achado = maiorEspacoFechado(fechadas, w, h);
      if (!achado) continue;
      preencherBuracos(achado, w, h);
      // Devolve o que as paredes engrossaram, pra o salão voltar ao tamanho certo.
      const salao = g > 0 ? dilatar(achado, w, h, g) : achado;
      const area = contar(salao);
      if (!melhor || area > melhor.area) melhor = { salao, area };
    }
    if (!melhor) continue;
    const borda = contornar(melhor.salao, w, h);
    if (borda.length < 4) continue;
    const diagonal = Math.hypot(w, h);
    const pontos = arrumarCantos(simplificar(borda, Math.max(1.5, diagonal * 0.008)), diagonal);
    if (pontos.length < 3) continue;
    const escala = 1 / reducao;
    return {
      pontos: pontos.map((p) => ({ x: Math.round(p.x * escala), y: Math.round(p.y * escala) })),
      ocupacao: melhor.area / (w * h),
    };
  }
  return null;
}

/** Brilho de cada pixel, já reduzido pra grade. Transparente conta como branco. */
function luminancia({ largura, altura, dados }: Imagem, w: number, h: number): Uint8Array {
  const luz = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * altura) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * altura) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * largura) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * largura) / w));
      // Pega o pixel mais escuro do bloco, pra não perder traço fino ao reduzir.
      let menor = 255;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const k = (yy * largura + xx) * 4;
          const a = dados[k + 3]! / 255;
          const l = (0.299 * dados[k]! + 0.587 * dados[k + 1]! + 0.114 * dados[k + 2]!) * a + 255 * (1 - a);
          if (l < menor) menor = l;
        }
      }
      luz[y * w + x] = menor;
    }
  }
  return luz;
}

/** Limite entre claro e escuro que melhor separa os dois grupos (método de Otsu). */
function otsu(luz: Uint8Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const l of luz) hist[l]!++;
  const total = luz.length;
  let soma = 0;
  for (let i = 0; i < 256; i++) soma += i * hist[i]!;
  let somaFundo = 0;
  let pesoFundo = 0;
  let melhor = 0;
  let limite = 128;
  for (let t = 0; t < 256; t++) {
    pesoFundo += hist[t]!;
    if (pesoFundo === 0) continue;
    const pesoFrente = total - pesoFundo;
    if (pesoFrente === 0) break;
    somaFundo += t * hist[t]!;
    const mediaFundo = somaFundo / pesoFundo;
    const mediaFrente = (soma - somaFundo) / pesoFrente;
    const entre = pesoFundo * pesoFrente * (mediaFundo - mediaFrente) ** 2;
    if (entre > melhor) {
      melhor = entre;
      limite = t;
    }
  }
  return limite;
}

/** Marca o pixel se houver algum marcado num quadrado de lado 2r+1 em volta. */
function dilatar(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return passar(passar(m, w, h, r, true, true), w, h, r, false, true);
}

/** Mantém o pixel só se o quadrado inteiro em volta estiver marcado. */
function erodir(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return passar(passar(m, w, h, r, true, false), w, h, r, false, false);
}

/** Apaga traços mais finos que 2r+1 e mantém os grossos com o mesmo tamanho. */
function abrir(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return dilatar(erodir(m, w, h, r), w, h, r);
}

/** Uma passada de dilatação (algum) ou erosão (todos) numa direção, com soma acumulada. */
function passar(m: Uint8Array, w: number, h: number, r: number, horizontal: boolean, algum: boolean): Uint8Array {
  const saida = new Uint8Array(w * h);
  const linhas = horizontal ? h : w;
  const tamanho = horizontal ? w : h;
  const acumulado = new Int32Array(tamanho + 1);
  for (let l = 0; l < linhas; l++) {
    const idx = (k: number) => (horizontal ? l * w + k : k * w + l);
    for (let k = 0; k < tamanho; k++) acumulado[k + 1] = acumulado[k]! + m[idx(k)]!;
    for (let k = 0; k < tamanho; k++) {
      const a = Math.max(0, k - r);
      const b = Math.min(tamanho, k + r + 1);
      const marcados = acumulado[b]! - acumulado[a]!;
      // Fora da imagem conta como vazio na erosão, pra a parede da borda não sumir à toa.
      saida[idx(k)] = algum ? (marcados > 0 ? 1 : 0) : marcados === b - a ? 1 : 0;
    }
  }
  return saida;
}

/** O maior espaço claro que não encosta na borda da imagem. */
function maiorEspacoFechado(paredes: Uint8Array, w: number, h: number): Uint8Array | null {
  const rotulo = new Int32Array(w * h).fill(-1);
  const fila = new Int32Array(w * h);
  let melhor: { inicio: number; tamanho: number } | null = null;
  let proximo = 0;
  for (let inicio = 0; inicio < w * h; inicio++) {
    if (paredes[inicio] || rotulo[inicio] !== -1) continue;
    let tamanho = 0;
    let encostou = false;
    let ini = 0;
    let fim = 0;
    fila[fim++] = inicio;
    rotulo[inicio] = proximo;
    while (ini < fim) {
      const i = fila[ini++]!;
      tamanho++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) encostou = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && !paredes[j] && rotulo[j] === -1) {
          rotulo[j] = proximo;
          fila[fim++] = j;
        }
      }
    }
    if (!encostou && tamanho > (melhor?.tamanho ?? 0)) melhor = { inicio, tamanho };
    proximo++;
  }
  // Pequeno demais é um armário ou uma mesa desenhada, não o salão.
  if (!melhor || melhor.tamanho < w * h * 0.03) return null;
  const alvo = rotulo[melhor.inicio]!;
  const salao = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (rotulo[i] === alvo) salao[i] = 1;
  return salao;
}

/** Pilares, mesas e textos desenhados dentro do salão viram parte do piso. */
function preencherBuracos(salao: Uint8Array, w: number, h: number): void {
  const fora = new Uint8Array(w * h);
  const fila = new Int32Array(w * h);
  let fim = 0;
  const entrar = (i: number) => {
    if (!salao[i] && !fora[i]) {
      fora[i] = 1;
      fila[fim++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    entrar(x);
    entrar((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    entrar(y * w);
    entrar(y * w + w - 1);
  }
  for (let ini = 0; ini < fim; ini++) {
    const i = fila[ini]!;
    const x = i % w;
    if (x > 0) entrar(i - 1);
    if (x < w - 1) entrar(i + 1);
    if (i >= w) entrar(i - w);
    if (i < w * (h - 1)) entrar(i + w);
  }
  for (let i = 0; i < w * h; i++) if (!fora[i]) salao[i] = 1;
}

const contar = (m: Uint8Array) => m.reduce((s, v) => s + v, 0);

/** Segue a borda de fora da região, pixel a pixel (vizinhança de Moore). */
function contornar(m: Uint8Array, w: number, h: number): Ponto[] {
  const marcado = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  let inicio = -1;
  for (let i = 0; i < w * h && inicio < 0; i++) if (m[i]) inicio = i;
  if (inicio < 0) return [];
  // Vizinhos no sentido horário, começando pela esquerda.
  const passos = [
    [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1],
  ] as const;
  const x0 = inicio % w;
  const y0 = (inicio - x0) / w;
  const borda: Ponto[] = [{ x: x0, y: y0 }];
  let x = x0;
  let y = y0;
  let de = 0; // de onde viemos: começa olhando pra esquerda, que está vazia
  for (let volta = 0; volta < w * h * 4; volta++) {
    let achou = false;
    for (let k = 1; k <= 8; k++) {
      const d = (de + k) % 8;
      const [dx, dy] = passos[d]!;
      if (marcado(x + dx, y + dy)) {
        x += dx;
        y += dy;
        // Volta dois passos no sentido anti-horário pra continuar colado na borda.
        de = (d + 5) % 8;
        achou = true;
        break;
      }
    }
    if (!achou || (x === x0 && y === y0)) break;
    borda.push({ x, y });
  }
  return borda;
}

/** Douglas-Peucker num contorno fechado: tira os pontos que quase não mudam a forma. */
function simplificar(pontos: Ponto[], tolerancia: number): Ponto[] {
  if (pontos.length < 4) return pontos;
  // Corta o anel no ponto mais longe do primeiro, pra ter duas linhas abertas.
  let longe = 0;
  for (let i = 1; i < pontos.length; i++) {
    if (dist(pontos[i]!, pontos[0]!) > dist(pontos[longe]!, pontos[0]!)) longe = i;
  }
  const ida = linha(pontos.slice(0, longe + 1), tolerancia);
  const volta = linha([...pontos.slice(longe), pontos[0]!], tolerancia);
  return [...ida.slice(0, -1), ...volta.slice(0, -1)];
}

function linha(pontos: Ponto[], tolerancia: number): Ponto[] {
  if (pontos.length < 3) return pontos;
  const a = pontos[0]!;
  const b = pontos[pontos.length - 1]!;
  let maior = 0;
  let indice = 0;
  for (let i = 1; i < pontos.length - 1; i++) {
    const d = distanciaDaReta(pontos[i]!, a, b);
    if (d > maior) {
      maior = d;
      indice = i;
    }
  }
  if (maior <= tolerancia) return [a, b];
  return [...linha(pontos.slice(0, indice + 1), tolerancia).slice(0, -1), ...linha(pontos.slice(indice), tolerancia)];
}

const dist = (a: Ponto, b: Ponto) => Math.hypot(a.x - b.x, a.y - b.y);

function distanciaDaReta(p: Ponto, a: Ponto, b: Ponto): number {
  const comprimento = dist(a, b);
  if (comprimento === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / comprimento;
}

/**
 * Endireita as paredes quase retas, tira cantos repetidos e os que ficaram
 * no meio de uma parede reta.
 */
function arrumarCantos(entrada: Ponto[], diagonal: number): Ponto[] {
  let pontos = entrada.map((p) => ({ ...p }));
  const LIMITE = Math.tan((8 * Math.PI) / 180);
  for (let rodada = 0; rodada < 3; rodada++) {
    for (let i = 0; i < pontos.length; i++) {
      const a = pontos[i]!;
      const b = pontos[(i + 1) % pontos.length]!;
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      if (dy <= dx * LIMITE) a.y = b.y = (a.y + b.y) / 2;
      else if (dx <= dy * LIMITE) a.x = b.x = (a.x + b.x) / 2;
    }
  }
  const curta = diagonal * 0.012;
  for (let mudou = true; mudou && pontos.length > 3; ) {
    mudou = false;
    for (let i = 0; i < pontos.length && pontos.length > 3; i++) {
      const anterior = pontos[(i - 1 + pontos.length) % pontos.length]!;
      const atual = pontos[i]!;
      const seguinte = pontos[(i + 1) % pontos.length]!;
      const reto = Math.abs((atual.x - anterior.x) * (seguinte.y - anterior.y) - (atual.y - anterior.y) * (seguinte.x - anterior.x));
      // Altura do canto em relação à reta entre os vizinhos: quase zero = canto no meio da parede.
      const altura = reto / Math.max(1e-9, dist(anterior, seguinte));
      if (dist(atual, seguinte) < curta || altura < curta * 0.5) {
        pontos = pontos.filter((_, k) => k !== i);
        mudou = true;
      }
    }
  }
  return pontos.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
}
