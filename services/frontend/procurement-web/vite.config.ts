import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: {
      port: parseInt(env.PROCUREMENT_WEB_PORT || '8443', 10),
      host: true,
      proxy: {
        // procurement-api (login, later business data), same path as the nginx proxy in Docker
        '/papi': {
          target: env.VITE_PROCUREMENT_API_PROXY_TARGET || 'http://localhost:8100',
          changeOrigin: true,
          // X-Forwarded-For: the login log keeps the user's address, not this proxy's.
          xfwd: true,
          rewrite: (path: string) => path.replace(/^\/papi/, ''),
        },
        // EMS simulator (purchase progress), same path as the nginx proxy in Docker
        '/ems': {
          target: env.VITE_EMS_PROXY_TARGET || 'http://localhost:9000',
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/ems/, ''),
        },
      },
    },
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom'],
            icons: ['lucide-react'],
          },
        },
      },
    },
  };
});
