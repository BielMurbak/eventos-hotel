import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { z } from 'zod';
import { lugaresDoItem } from '../../compartilhado/cena.ts';
import { contorno, dentroDoPoligono, limites, localizarPorta } from '../../compartilhado/geometria.ts';
import type { Evento, Item } from '../../compartilhado/tipos.ts';
import { baixar, nomeDeArquivo } from '../exportar.ts';
import { Icone } from '../icones.tsx';
import { Acabamento } from '../tres/acabamento.ts';
import { criarMateriais, descartarMateriais, ESTILO_PADRAO, PISOS, type Piso } from '../tres/materiais.ts';
import { construirSalao, descartarSalao, type Camada, type Grupos } from '../tres/modelos.ts';
import { Marcar } from './Campos.tsx';
import { Filtros } from './Filtros.tsx';

const PAREDES = { auto: 'Esconder as da frente', todas: 'Mostrar todas', nenhuma: 'Esconder todas' } as const;
type ModoDasParedes = keyof typeof PAREDES;
type CamadaComFiltro = Exclude<Camada, 'paredes'>;

const NOMES_DAS_CAMADAS: Record<CamadaComFiltro, string> = {
  mesas: 'Mesas',
  cadeiras: 'Cadeiras',
  estruturas: 'Palco, buffet e pilares',
  decoracao: 'Decoração e louças',
  nomes: 'Nomes',
};

const cor = z.string().regex(/^#[0-9a-f]{6}$/i);
const preferenciasSchema = z.object({
  noite: z.boolean(),
  realista: z.boolean().default(true),
  paredes: z.enum(['auto', 'todas', 'nenhuma']),
  estilo: z.object({ piso: z.enum(['madeira', 'carpete', 'marmore']), toalha: cor, cadeira: cor, destaque: cor }),
  camadas: z.object({ mesas: z.boolean(), cadeiras: z.boolean(), estruturas: z.boolean(), decoracao: z.boolean(), nomes: z.boolean() }),
});
type Preferencias = z.infer<typeof preferenciasSchema>;

const CHAVE = 'eventos-hotel-3d';
const PADRAO: Preferencias = {
  noite: false,
  realista: true,
  paredes: 'auto',
  estilo: ESTILO_PADRAO,
  camadas: { mesas: true, cadeiras: true, estruturas: true, decoracao: true, nomes: false },
};

function lerPreferencias(): Preferencias {
  try {
    const lido = preferenciasSchema.safeParse(JSON.parse(localStorage.getItem(CHAVE) ?? 'null'));
    return lido.success ? lido.data : PADRAO;
  } catch {
    return PADRAO;
  }
}

interface Palco {
  desenhista: THREE.WebGLRenderer;
  cena: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controles: OrbitControls;
  ambiente: THREE.Texture;
  grupos: Grupos | null;
  paredes: ModoDasParedes;
  noite: boolean;
  realista: boolean;
  /** Rápido, usado enquanto a câmera se mexe. Quando ela para, chama o caprichado. */
  desenhar: () => void;
  caprichar: () => void;
}

interface Camera {
  de: THREE.Vector3;
  para: THREE.Vector3;
  /** Na altura dos olhos, dentro do salão. */
  dentro?: boolean;
}

const OLHOS_EM_PE = 1.65;
const OLHOS_SENTADO = 1.2;

/** Quanto tempo a câmera precisa ficar parada pro desenho caprichado. */
const ESPERA = 160;

/** Esconde as paredes que ficam entre a câmera e o salão. */
function ajustarParedes({ grupos, paredes, camera }: Palco): void {
  if (!grupos) return;
  grupos.paredes.visible = paredes !== 'nenhuma';
  const ate = new THREE.Vector3();
  for (const parede of grupos.paredes.children) {
    const fora = parede.userData.fora as THREE.Vector3;
    parede.visible = paredes === 'todas' || ate.subVectors(camera.position, parede.position).dot(fora) < 0.1;
  }
}

function iluminar(cena: THREE.Scene, evento: Evento, itens: Item[], noite: boolean): THREE.Group {
  const luzes = new THREE.Group();
  const sala = contorno(evento.sala.pontos);
  const b = limites(sala);
  const centro = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
  const tamanho = Math.max(b.x1 - b.x0, b.y1 - b.y0);

  cena.background = new THREE.Color(noite ? '#18202b' : '#dfe6ea');
  cena.environmentIntensity = noite ? 0.16 : 0.5;
  luzes.add(new THREE.HemisphereLight(noite ? '#8fa6cf' : '#ffffff', noite ? '#3a2a1c' : '#c9b699', noite ? 0.3 : 1));

  const sol = new THREE.DirectionalLight(noite ? '#9db4e0' : '#fff1da', noite ? 0.45 : 2.4);
  sol.position.set(centro.x - tamanho * 0.55, tamanho * 1.1, centro.z + tamanho * 0.5);
  sol.target.position.copy(centro);
  sol.castShadow = true;
  sol.shadow.mapSize.set(4096, 4096);
  sol.shadow.bias = -0.0003;
  sol.shadow.normalBias = 0.025;
  const raio = tamanho * 0.8;
  Object.assign(sol.shadow.camera, { left: -raio, right: raio, top: raio, bottom: -raio, near: 0.5, far: tamanho * 4 });
  luzes.add(sol, sol.target);

  if (noite) {
    // Até 6 luzes quentes, espalhadas pelo salão.
    const colunas = b.x1 - b.x0 >= b.y1 - b.y0 ? 3 : 2;
    const linhas = colunas === 3 ? 2 : 3;
    for (let c = 0; c < colunas; c++) {
      for (let l = 0; l < linhas; l++) {
        const p = { x: b.x0 + ((c + 0.5) / colunas) * (b.x1 - b.x0), y: b.y0 + ((l + 0.5) / linhas) * (b.y1 - b.y0) };
        if (!dentroDoPoligono(p, sala)) continue;
        const luz = new THREE.PointLight('#ffc98a', tamanho * 2.1, tamanho * 0.9, 1.9);
        luz.position.set(p.x, 3, p.y);
        luzes.add(luz);
      }
    }
    const foco = itens.find((i) => evento.moveis.find((m) => m.id === i.movelId)?.papel === 'foco');
    if (foco) {
      const refletor = new THREE.SpotLight('#ffe9c7', 160, 0, 0.5, 0.6, 1.9);
      const angulo = (foco.rotacao * Math.PI) / 180;
      refletor.position.set(foco.x - Math.sin(angulo) * 5, 5, foco.y + Math.cos(angulo) * 5);
      refletor.target.position.set(foco.x, 0.8, foco.y);
      luzes.add(refletor, refletor.target);
    }
  }
  return luzes;
}

interface Props {
  evento: Evento;
  itens: Item[];
  nome: string;
}

export default function Vista3D({ evento, itens, nome }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const palco = useRef<Palco | null>(null);
  const viagem = useRef(0);
  const [situacao, setSituacao] = useState<'abrindo' | 'pronto' | 'sem-suporte'>('abrindo');
  const [prefs, setPrefs] = useState(lerPreferencias);
  const [girando, setGirando] = useState(false);
  const { noite, realista, paredes, camadas, estilo } = prefs;

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(prefs));
    } catch {
      // Sem espaço no navegador: as preferências valem só até fechar a página.
    }
  }, [prefs]);

  // Cria o 3D uma vez só. A câmera continua no lugar quando o layout ou as cores mudam.
  useEffect(() => {
    const alvo = caixa.current;
    if (!alvo) return;
    let desenhista: THREE.WebGLRenderer;
    try {
      desenhista = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setSituacao('sem-suporte');
      return;
    }
    desenhista.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    desenhista.shadowMap.enabled = true;
    desenhista.shadowMap.type = THREE.PCFShadowMap;
    desenhista.toneMapping = THREE.ACESFilmicToneMapping;
    alvo.append(desenhista.domElement);

    const cena = new THREE.Scene();
    // Um ambiente simples, pros metais e as taças terem o que refletir.
    const gerador = new THREE.PMREMGenerator(desenhista);
    const estudio = new RoomEnvironment();
    const ambiente = gerador.fromScene(estudio, 0.04).texture;
    cena.environment = ambiente;
    estudio.dispose();
    gerador.dispose();

    const camera = new THREE.PerspectiveCamera(45, 1, 0.08, 500);
    const controles = new OrbitControls(camera, desenhista.domElement);
    const acabamento = new Acabamento(desenhista, cena, camera);
    let espera = 0;
    const atual: Palco = {
      desenhista,
      cena,
      camera,
      controles,
      ambiente,
      grupos: null,
      paredes: 'auto',
      noite: false,
      realista: true,
      desenhar() {
        clearTimeout(espera);
        ajustarParedes(atual);
        desenhista.render(cena, camera);
        if (atual.realista) espera = window.setTimeout(atual.caprichar, ESPERA);
      },
      caprichar() {
        clearTimeout(espera);
        ajustarParedes(atual);
        acabamento.desenhar(atual.noite, atual.grupos?.nomes.visible ?? false);
      },
    };
    palco.current = atual;
    // Só desenha quando algo muda, pra não gastar bateria à toa.
    controles.addEventListener('change', atual.desenhar);
    // Se a pessoa mexer na câmera, o movimento automático para.
    const parar = () => cancelAnimationFrame(viagem.current);
    controles.addEventListener('start', parar);

    const observador = new ResizeObserver(([entrada]) => {
      const { width, height } = entrada!.contentRect;
      if (width === 0 || height === 0) return;
      desenhista.setSize(width, height);
      acabamento.redimensionar(width, height, desenhista.getPixelRatio());
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      atual.desenhar();
    });
    observador.observe(alvo);
    setSituacao('pronto');

    return () => {
      parar();
      clearTimeout(espera);
      observador.disconnect();
      controles.dispose();
      acabamento.descartar();
      ambiente.dispose();
      desenhista.dispose();
      desenhista.domElement.remove();
      palco.current = null;
    };
  }, []);

  // Monta o salão de novo quando o layout, as cores ou a luz mudam.
  useEffect(() => {
    const atual = palco.current;
    if (!atual || situacao !== 'pronto') return;
    const materiais = criarMateriais(estilo, noite);
    const { raiz, grupos } = construirSalao(evento, itens, materiais);
    const luzes = iluminar(atual.cena, evento, itens, noite);
    atual.desenhista.toneMappingExposure = noite ? 1.15 : 0.95;
    atual.cena.add(raiz, luzes);
    atual.grupos = grupos;
    return () => {
      atual.cena.remove(raiz, luzes);
      atual.grupos = null;
      descartarSalao(raiz);
      descartarMateriais(materiais);
      luzes.traverse((l) => {
        if (l instanceof THREE.Light) l.dispose();
      });
    };
  }, [evento, itens, estilo, noite, situacao]);

  // Filtros: só mostram ou escondem o que já está montado.
  useEffect(() => {
    const atual = palco.current;
    if (!atual?.grupos) return;
    for (const nomeDaCamada of Object.keys(camadas) as CamadaComFiltro[]) atual.grupos[nomeDaCamada].visible = camadas[nomeDaCamada];
    atual.paredes = paredes;
    atual.noite = noite;
    atual.realista = realista;
    atual.desenhar();
  }, [camadas, paredes, realista, evento, itens, estilo, noite, situacao]);

  const sala = contorno(evento.sala.pontos);
  const b = limites(sala);
  const meio = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2);
  const tamanho = Math.max(b.x1 - b.x0, b.y1 - b.y0, 4);
  const foco = itens.find((i) => evento.moveis.find((m) => m.id === i.movelId)?.papel === 'foco');
  const alvoDoPublico = foco ? new THREE.Vector3(foco.x, 1.2, foco.y) : meio.clone().setY(1.2);

  const cameras: { nome: string; criar: () => Camera }[] = [
    { nome: 'Geral', criar: () => ({ de: new THREE.Vector3(meio.x + tamanho * 0.3, tamanho * 0.85, meio.z + tamanho * 1.05), para: meio }) },
    // O desvio mínimo evita que a câmera gire sem controle quando fica exatamente em cima.
    { nome: 'De cima', criar: () => ({ de: new THREE.Vector3(meio.x, tamanho * 1.5, meio.z + 0.01), para: meio }) },
  ];
  const entrada = evento.portas[0] && localizarPorta(evento.portas[0], evento.sala.pontos);
  if (entrada) {
    const { centro, paraDentro } = entrada;
    cameras.push({
      nome: 'Da entrada',
      criar: () => ({
        de: new THREE.Vector3(centro.x + paraDentro.x * 0.5, OLHOS_EM_PE, centro.y + paraDentro.y * 0.5),
        para: meio.clone().setY(1.1),
        dentro: true,
      }),
    });
  }
  if (foco) {
    cameras.push({
      nome: 'Do palco',
      criar: () => {
        const movel = evento.moveis.find((m) => m.id === foco.movelId);
        const angulo = (foco.rotacao * Math.PI) / 180;
        // Fica um pouco à frente, pra não ter nada tapando a câmera.
        const passo = (movel?.profundidade ?? 1) / 2 + 0.35;
        const frente = new THREE.Vector3(-Math.sin(angulo), 0, Math.cos(angulo));
        const de = new THREE.Vector3(foco.x, OLHOS_EM_PE + 0.35, foco.y).addScaledVector(frente, passo);
        return { de, para: de.clone().addScaledVector(frente, 5).setY(0.9), dentro: true };
      },
    });
  }

  const lugares = itens.flatMap((item) => {
    const movel = evento.moveis.find((m) => m.id === item.movelId);
    const lista = movel ? lugaresDoItem(item, movel) : [];
    return lista.map((lugar, i) => ({ ...lugar, nome: lista.length > 1 ? `${item.rotulo}, lugar ${i + 1}` : item.rotulo }));
  });

  const irPara = ({ de, para, dentro = false }: Camera) => {
    const atual = palco.current;
    if (!atual) return;
    cancelAnimationFrame(viagem.current);
    setGirando(false);
    const { camera, controles } = atual;
    // De dentro, o ponto de giro fica perto da câmera. Assim, arrastar vira a cabeça.
    const direcao = para.clone().sub(de).normalize();
    const novoAlvo = dentro ? de.clone().addScaledVector(direcao, 1) : para.clone();
    controles.maxPolarAngle = dentro ? Math.PI * 0.75 : Math.PI / 2 - 0.05;
    controles.minDistance = dentro ? 0.2 : 2;
    controles.maxDistance = dentro ? tamanho : tamanho * 4;

    const posicao = camera.position.clone();
    const alvo = controles.target.clone();
    const semAnimacao = posicao.lengthSq() === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duracao = semAnimacao ? 0 : 800;
    const inicio = performance.now();
    const andar = (agora: number) => {
      const t = duracao === 0 ? 1 : Math.min(1, Math.max(0, (agora - inicio) / duracao));
      const suave = t * t * (3 - 2 * t);
      camera.position.lerpVectors(posicao, de, suave);
      controles.target.lerpVectors(alvo, novoAlvo, suave);
      camera.lookAt(controles.target);
      atual.desenhar();
      if (t < 1) viagem.current = requestAnimationFrame(andar);
      else controles.update();
    };
    if (duracao === 0) andar(inicio);
    else viagem.current = requestAnimationFrame(andar);
  };

  // Na abertura, e quando o salão muda, mostra tudo.
  useEffect(() => {
    if (situacao === 'pronto') irPara(cameras[0]!.criar());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situacao, evento.sala]);

  useEffect(() => {
    const atual = palco.current;
    if (!atual || !girando) return;
    atual.controles.autoRotate = true;
    atual.controles.autoRotateSpeed = 0.9;
    let quadro = 0;
    const girar = () => {
      atual.controles.update();
      quadro = requestAnimationFrame(girar);
    };
    quadro = requestAnimationFrame(girar);
    return () => {
      cancelAnimationFrame(quadro);
      atual.controles.autoRotate = false;
    };
  }, [girando]);

  const fotografar = () => {
    const atual = palco.current;
    if (!atual) return;
    // O desenho precisa ser refeito logo antes, senão a foto pode sair vazia.
    if (atual.realista) atual.caprichar();
    else atual.desenhar();
    baixar(atual.desenhista.domElement.toDataURL('image/png'), `${nomeDeArquivo(nome)}-3d.png`);
  };

  if (situacao === 'sem-suporte') {
    return <p className="aviso-3d">Este navegador não consegue mostrar o 3D. A planta continua funcionando normalmente.</p>;
  }
  return (
    <div className="vista3d">
      <div className="vista3d-tela" ref={caixa} role="img" aria-label="Salão em 3D" />
      <Filtros>
        {(Object.keys(NOMES_DAS_CAMADAS) as CamadaComFiltro[]).map((c) => (
          <Marcar key={c} rotulo={NOMES_DAS_CAMADAS[c]} valor={camadas[c]} aoMudar={(v) => setPrefs({ ...prefs, camadas: { ...camadas, [c]: v } })} />
        ))}
        <Marcar
          rotulo="Sombras e brilho realistas"
          valor={realista}
          aoMudar={(v) => setPrefs({ ...prefs, realista: v })}
        />
        <label className="campo">
          <span>Paredes</span>
          <select value={paredes} onChange={(e) => setPrefs({ ...prefs, paredes: e.target.value as ModoDasParedes })}>
            {Object.entries(PAREDES).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Piso</span>
          <select value={estilo.piso} onChange={(e) => setPrefs({ ...prefs, estilo: { ...estilo, piso: e.target.value as Piso } })}>
            {Object.entries(PISOS).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
        <div className="cores">
          {([['toalha', 'Toalhas'], ['cadeira', 'Cadeiras'], ['destaque', 'Detalhes']] as const).map(([campo, rotulo]) => (
            <label key={campo}>
              <input type="color" value={estilo[campo]} onChange={(e) => setPrefs({ ...prefs, estilo: { ...estilo, [campo]: e.target.value } })} />
              {rotulo}
            </label>
          ))}
        </div>
        <button type="button" onClick={() => setPrefs(PADRAO)}>
          Voltar ao padrão
        </button>
      </Filtros>

      <div className="acoes-3d">
        <div className="alternar" role="group" aria-label="Iluminação">
          <button type="button" aria-pressed={!noite} onClick={() => setPrefs({ ...prefs, noite: false })}>
            Dia
          </button>
          <button type="button" aria-pressed={noite} onClick={() => setPrefs({ ...prefs, noite: true })}>
            Noite
          </button>
        </div>
        <button type="button" onClick={fotografar}>
          <Icone nome="camera" /> Baixar foto
        </button>
      </div>

      <div className="cameras" role="group" aria-label="Câmeras">
        {cameras.map((c) => (
          <button key={c.nome} type="button" onClick={() => irPara(c.criar())}>
            {c.nome}
          </button>
        ))}
        {lugares.length > 0 && (
          <select
            aria-label="Ver de um lugar"
            value=""
            onChange={(e) => {
              const lugar = lugares[Number(e.target.value)];
              if (lugar) irPara({ de: new THREE.Vector3(lugar.x, OLHOS_SENTADO, lugar.y), para: alvoDoPublico, dentro: true });
            }}
          >
            <option value="" disabled>
              De um lugar...
            </option>
            {lugares.map((l, i) => (
              <option key={i} value={i}>
                {l.nome}
              </option>
            ))}
          </select>
        )}
        <button type="button" aria-pressed={girando} onClick={() => setGirando(!girando)}>
          <Icone nome="girar" tamanho={16} /> Girar sozinho
        </button>
      </div>
    </div>
  );
}
