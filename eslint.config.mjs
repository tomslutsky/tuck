import { defineConfig, globalIgnores } from 'eslint/config'
import { tanstackConfig } from '@tanstack/eslint-config'

export default defineConfig([
  ...tanstackConfig,
  {
    files: ['apps/desktop/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: ['apps/desktop/tsconfig.web.json', 'apps/desktop/tsconfig.node.json'],
      },
    },
  },
  globalIgnores(['**/dist/**', '**/drizzle/**', '.agents/**', '.claude/**']),
])
