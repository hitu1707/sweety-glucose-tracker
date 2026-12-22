import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const frontendDir = fileURLToPath(new URL('./', import.meta.url));
const workspaceDir = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '3000' } = loadEnv(mode, workspaceDir, 'PORT');
  return {
    envDir: false,
    envPrefix: [],
    plugins: [react()],
    server: {
      fs: {
        allow: [
          frontendDir,
          fileURLToPath(new URL('../shared/', import.meta.url)),
          fileURLToPath(new URL('../node_modules/', import.meta.url)),
        ],
      },
      proxy: { '/api': `http://127.0.0.1:${PORT}` },
    },
  };
});
