import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('peerjs') || id.includes('webrtc-adapter')) return 'peerjs-vendor';
          if (id.includes('i18next') || id.includes('react-i18next')) return 'i18n-vendor';
          if (id.includes('react-dom') || id.includes('react/') || id.includes('scheduler') || id.includes('zustand')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
  },
});
