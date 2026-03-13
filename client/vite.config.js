import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },

  server: {
    port: 3000,
    proxy: {
      // Proxy /api/* → backend at :5000
      '/api': {
        target:       'http://localhost:5001',
        changeOrigin: true,
        secure:       false,
      },
      // Proxy Socket.io WS upgrade requests
      '/socket.io': {
        target:    'http://localhost:5001',
        ws:        true,
        changeOrigin: true,
      },
    },
  },

  build: {
    outDir:        'dist',
    sourcemap:     false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: {
          // Vendor splitting for caching
          vendor:    ['react', 'react-dom'],
          router:    ['react-router-dom'],
          socket:    ['socket.io-client'],
          http:      ['axios'],
        },
      },
    },
  },
});
