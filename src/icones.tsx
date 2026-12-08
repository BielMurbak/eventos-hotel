/** Ícones de traço, desenhados numa área de 24 x 24. */
const DESENHOS = {
  desfazer: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  refazer: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  girar: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7',
  travar: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  destravar: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2',
  alfinete: 'M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6',
  remover: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5',
  copiar: 'M9 9h11v11H9zM5 15H4V4h11v1',
  mais: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  fechar: 'm6 6 12 12M18 6 6 18',
  certo: 'm5 12.5 4.5 4.5L19 7.5',
  alerta: 'M12 4 2.5 20h19zM12 10v4.5M12 17.2v.3',
  enquadrar: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  pasta: 'M3 6h6l2 2.5h10V19H3z',
  baixar: 'M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14',
  abrir: 'M12 16V5M7.5 9 12 4.5 16.5 9M5 20h14',
  imprimir: 'M7 8V4h10v4M7 17H4V8h16v9h-3M7 14h10v6H7z',
  celular: 'M7.5 3h9v18h-9zM11 18h2',
  papel: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  corrigir: 'm4 20 10-10M13 4l1 2.5L16.5 7 14 8l-1 2.5L12 8l-2.5-1L12 6.5zM19 12l.6 1.6 1.4.4-1.4.6L19 16l-.6-1.4-1.4-.6 1.4-.4z',
  planta: 'M4 4h16v16H4zM4 11h7M11 4v10M15 20v-6h5',
  cubo: 'm12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  lista: 'M9 6h11M9 12h11M9 18h11M4 6l.8.8L6.2 5M4 12l.8.8 1.4-1.8M4 18l.8.8 1.4-1.8',
  enviar: 'M4 12 20 4l-5 16-3.5-6.5zM11.5 13.5 20 4',
  seta: 'm9 5 7 7-7 7',
  outra: 'M4 8h11l-3-3M20 16H9l3 3',
  porta: 'M6 21V3h11v18M3 21h18M13.5 12v.5',
  pilar: 'M8 6h8v12H8zM5 3h14v3H5zM5 18h14v3H5z',
  alinharX: 'M12 3v18M6 7h12M8 16h8',
  alinharY: 'M3 12h18M7 6v12M16 8v8',
  distribuir: 'M4 4v16M20 4v16M9 8h6v8H9z',
  microfone: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7',
  parar: 'M7 7h10v10H7z',
  pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0',
  casa: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  caixa: 'M4 8 12 4l8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  salao: 'M3 20V8l9-5 9 5v12zM8 20v-6h8v6M3 20h18',
} as const;

export type NomeDoIcone = keyof typeof DESENHOS;

export function Icone({ nome, tamanho = 18 }: { nome: NomeDoIcone; tamanho?: number }) {
  return (
    <svg
      className="icone"
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={DESENHOS[nome]} />
    </svg>
  );
}

/** A marca: uma mesa redonda vista de cima, com as cadeiras em volta. */
export function Marca() {
  return (
    <svg className="marca" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <rect width="34" height="34" rx="9" fill="currentColor" />
      <circle cx="17" cy="17" r="6" fill="#fff" />
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x="14.7" y="5.6" width="4.6" height="3" rx="1.2" fill="#e3b565" transform={`rotate(${i * 60} 17 17)`} />
      ))}
    </svg>
  );
}
