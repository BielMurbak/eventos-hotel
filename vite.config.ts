import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Prepara o 3D já na abertura. Sem isto, a página recarrega na primeira vez que alguém abre o 3D.
  optimizeDeps: { include: ['three', 'three/addons/controls/OrbitControls.js'] },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3340' },
  },
});
