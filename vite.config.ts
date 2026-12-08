/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          globals: true,
          css: false,
          testTimeout: 15000,
          include: ['src/**/*.test.ts'],
          exclude: ['src/export/plotExport.test.ts', 'node_modules', 'dist', 'e2e/**'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'ui',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['./src/test/setup.ts'],
          css: false,
          testTimeout: 15000,
          include: ['src/**/*.test.tsx', 'src/export/plotExport.test.ts'],
          exclude: ['node_modules', 'dist', 'e2e/**'],
        },
      },
    ],
  },
});
