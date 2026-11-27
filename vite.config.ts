import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Aplikacja publikowana na GitHub Pages pod https://<user>.github.io/arbitraz-pl-de/
export default defineConfig({
  base: '/arbitraz-pl-de/',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
