import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // AGENTS.md "Code Structure Rules": split a source file by responsibility before it passes
    // 400 lines of code. Tests are exempt; blank lines and comments don't count.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // ADR-0008: expensive fitting runs only through the PkEngine seam (src/engine), never on the
    // UI thread. Add new expensive engine entry points to importNames.
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/pk', '**/pk/**'],
              importNames: ['identifyModels'],
              message:
                'Run Structural Model fitting through PkEngine (src/engine, usePkModeling), not on the UI thread. See ADR-0008.',
            },
            {
              group: ['**/engine', '**/engine/*'],
              importNames: ['runModelingRequest', 'createInProcessPkEngine'],
              message:
                'These run fitting synchronously. UI code gets an engine from createBrowserPkEngine or the App `engine` prop. See ADR-0008.',
            },
          ],
        },
      ],
    },
  },
);
