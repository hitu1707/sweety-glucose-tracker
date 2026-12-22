import { fileURLToPath } from 'node:url';
import { createLogger, defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const frontendDir = fileURLToPath(new URL('./', import.meta.url));
const workspaceDir = fileURLToPath(new URL('../', import.meta.url));

function privateDevLogger() {
  const logger = createLogger();
  return {
    ...logger,
    error: () => logger.error('Vite development server error.'),
    warn: () => logger.warn('Vite development server warning.'),
  };
}

export default defineConfig(({ mode, command }) => {
  const { PORT = '3000' } = command === 'serve' ? loadEnv(mode, workspaceDir, 'PORT') : {};
  return {
    envDir: false,
    envPrefix: [],
    customLogger: command === 'serve' ? privateDevLogger() : undefined,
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
