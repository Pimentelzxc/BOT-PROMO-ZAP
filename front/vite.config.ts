import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const { VITE_API_ORIGIN = '' } = loadEnv(mode, process.cwd(), 'VITE_');
  if (process.env.VERCEL && !VITE_API_ORIGIN)
    throw new Error(
      'Configure VITE_API_ORIGIN na Vercel com a origem HTTPS pública do backend (sem /api).',
    );
  if (VITE_API_ORIGIN) {
    let url: URL;
    try {
      url = new URL(VITE_API_ORIGIN);
    } catch {
      throw new Error(
        'VITE_API_ORIGIN deve ser uma URL absoluta, por exemplo https://api.seudominio.com.',
      );
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      (url.protocol !== 'https:' && (!local || Boolean(process.env.VERCEL))) ||
      (process.env.VERCEL && local) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error(
        'VITE_API_ORIGIN deve conter somente a origem HTTPS pública do backend, sem /api, credenciais ou parâmetros.',
      );
  }
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:3001', '/r': 'http://127.0.0.1:3001' },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: { react: ['react', 'react-dom'], supabase: ['@supabase/supabase-js'] },
        },
      },
    },
  };
});
