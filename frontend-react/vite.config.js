import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_DEV_API_PROXY || 'http://127.0.0.1:5000',
        changeOrigin: true,
        timeout: 30000,
        proxyTimeout: 30000,
        configure(proxy) {
          proxy.on('error', (err, req, res) => {
            if (!res || res.headersSent || typeof res.writeHead !== 'function') return;
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                apiOffline: true,
                error:
                  'API server is starting or unreachable (http://127.0.0.1:5000). Retrying shortly...',
              })
            );
          });
        },
      },
    },
  },
});
