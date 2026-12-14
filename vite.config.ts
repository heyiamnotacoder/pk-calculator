/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { bundleBudget } from './tooling/bundleBudgetPlugin';
import { manualChunks } from './tooling/chunking';

const BASE_EXCLUDES = ['node_modules', 'dist', 'e2e/**'];
const DOM_TS_TESTS = ['src/export/plotExport.test.ts'];
const SHARED_TEST_CONFIG = {
  globals: true,
  css: false,
  testTimeout: 15000,
} as const;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    bundleBudget({
      // Initial JS (entry + react-vendor) measured 179.9 KiB gzip when this was set (issue #73),
      // ~6% headroom. Raise it deliberately, with the reason in the PR, never to silence a failure.
      maxInitialJsGzipBytes: 191 * 1024,
    }),
  ],
  build: {
    rollupOptions: { output: { manualChunks } },
  },
  test: {
    projects: [
      {
        test: {
          ...SHARED_TEST_CONFIG,
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tooling/**/*.test.ts'],
          exclude: [...DOM_TS_TESTS, ...BASE_EXCLUDES],
        },
      },
      {
        plugins: [react()],
        test: {
          ...SHARED_TEST_CONFIG,
          name: 'ui',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.tsx', ...DOM_TS_TESTS],
          exclude: BASE_EXCLUDES,
        },
      },
    ],
  },
});
