import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // eslint-plugin-react-hooks v7 ships "React Compiler" rules that are on as errors in its
      // recommended preset. They flag patterns this codebase uses deliberately and correctly (e.g.
      // `useEffect(() => { load() }, [load])` to fetch on mount), and none of the current findings
      // are runtime bugs. They stay visible as warnings so they can be worked down over time
      // without blocking CI. The rules that catch real bugs (rules-of-hooks, exhaustive-deps,
      // no-explicit-any, no-unused-vars) are unchanged.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      // Context files export a provider and its hook together; that only affects dev hot-reload.
      'react-refresh/only-export-components': 'warn',
    },
  },
])
