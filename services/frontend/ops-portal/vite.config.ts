import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = parseInt(env.VITE_PORT || env.OPS_PORTAL_PORT || '5174', 10);
  const target = env.VITE_API_PROXY_TARGET || 'http://localhost:8000';
  const emsTarget = env.VITE_EMS_PROXY_TARGET || 'http://localhost:9000';

  return {
    plugins: [react()],
    server: {
      port,
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
        },
        '/health': {
          target,
          changeOrigin: true,
        },
        '/metrics': {
          target,
          changeOrigin: true,
        },
        // EMS simulator, same path as the nginx proxy used in Docker
        '/ems': {
          target: emsTarget,
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/ems/, ''),
        },
      },
    },
  };
});

