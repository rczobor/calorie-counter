import js from '@eslint/js'
import globals from 'globals'
import reactPlugin from 'eslint-plugin-react'
import reactHooksPlugin from 'eslint-plugin-react-hooks'
import { plugin as shadcn } from '@shadcn/lint'
import tseslint from 'typescript-eslint'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// ESLint's cache ignores plugin versions and CSS (theme tokens feed the
// shadcn rules), so fold both into the config it hashes.
const cacheKey = createHash('sha256')
  .update(readFileSync(new URL('pnpm-lock.yaml', import.meta.url)))
  .update(readFileSync(new URL('src/styles.css', import.meta.url)))
  .digest('hex')

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.output/**',
      '.vercel/**',
      '.mcp-test/**',
      'coverage/**',
      'convex/_generated/**',
      'src/routeTree.gen.ts',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,jsx,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    settings: {
      react: {
        version: '19.2',
      },
      cacheKey,
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{jsx,tsx}'],
    ...reactPlugin.configs.flat.recommended,
  },
  {
    files: ['**/*.{jsx,tsx}'],
    ...reactPlugin.configs.flat['jsx-runtime'],
  },
  {
    files: ['**/*.{js,mjs,cjs,jsx,ts,tsx}'],
    ...reactHooksPlugin.configs.flat['recommended-latest'],
  },
  // Interface text follows the chosen language: words belong in a sibling
  // *.messages.ts (see src/i18n/README.md). Symbols, units and product names
  // read the same in every language.
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.test.tsx', 'src/testing/**'],
    rules: {
      'react/jsx-no-literals': [
        'error',
        {
          noStrings: false,
          ignoreProps: true,
          allowedStrings: [
            '·',
            '—',
            '–',
            '/',
            '%',
            '×',
            '+',
            '−',
            '-',
            ':',
            ',',
            '.',
            '(',
            ')',
            '…',
            '•',
            '≈',
            'kcal',
            'kcal/100',
            'kcal/100 g',
            'Calorie Counter',
            'ChatGPT',
            'Claude',
            'Scriptable',
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'convex/**/*.ts'],
    ignores: ['**/*.test.{ts,tsx}', 'src/testing/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'date-fns',
              importNames: [
                'format',
                'formatDistance',
                'formatDistanceToNow',
                'formatRelative',
                'lightFormat',
              ],
              message:
                'date-fns patterns are English-only. Use formatDate() from @/lib/dates or Intl with intlLocale(locale).',
            },
          ],
          patterns: [
            {
              regex:
                '^date-fns/(format|formatDistance|formatDistanceToNow|formatRelative|lightFormat)$',
              message:
                'date-fns patterns are English-only. Use formatDate() from @/lib/dates or Intl with intlLocale(locale).',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'JSXAttribute[name.name=/^(aria-label|aria-description|title|placeholder|alt)$/] > Literal[value=/[A-Za-z]{2}/]',
          message:
            'People read or hear this text: put it in the sibling *.messages.ts.',
        },
        {
          selector:
            "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]:matches([arguments.length=0], [arguments.0.type='Literal'], [arguments.0.type='Identifier'][arguments.0.name='undefined'])",
          message:
            'Pass intlLocale(locale) so the format follows the app language, not the browser.',
        },
        {
          selector:
            "NewExpression[callee.object.name='Intl']:matches([arguments.length=0], [arguments.0.type='Literal'], [arguments.0.type='Identifier'][arguments.0.name='undefined'])",
          message:
            'Pass intlLocale(locale) so the format follows the app language, not the browser.',
        },
      ],
    },
  },
  // Convex reads stay indexed and bounded, which also keeps them inside one
  // household: every household table's indexes lead with householdId.
  {
    files: ['convex/**/*.ts'],
    ignores: ['convex/**/*.test.ts', 'convex/_generated/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name='collect'][arguments.length=0]",
          message:
            'Unbounded read. Use .take(n), .first(), .unique() or .paginate() on an index.',
        },
        {
          selector:
            "CallExpression[callee.property.name='filter'][arguments.0.params.0.name='q']:not(:has(CallExpression[callee.property.name=/^with(Search)?Index$/]))",
          message:
            'Query .filter() scans the table. Read through withIndex, adding an index in schema.ts if none fits.',
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(take|first|unique|paginate)$/]:has(CallExpression[callee.property.name='query'][callee.object.property.name='db']):not(:has(CallExpression[callee.property.name=/^with(Search)?Index$/]))",
          message:
            'Read through withIndex or withSearchIndex so the query stays bounded and household-scoped.',
        },
      ],
    },
  },
  // Design-system rules start as warnings so we can measure their noise.
  // Promote a rule to "error" once its findings are fixed.
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { shadcn },
    rules: {
      'shadcn/no-restyle': ['warn', { allow: ['layout'] }],
      'shadcn/no-raw-colors': 'warn',
      'shadcn/no-arbitrary-values': ['warn', { allow: ['layout'] }],
      'shadcn/no-inline-styles': 'warn',
      'shadcn/no-unknown-classes': 'warn',
      'shadcn/require-static-classes': 'warn',
    },
  },
  {
    // The primitives own their appearance and may need structural values.
    files: ['src/components/ui/**'],
    rules: {
      'shadcn/no-restyle': 'off',
      'shadcn/no-arbitrary-values': 'off',
      'shadcn/require-static-classes': 'off',
    },
  },
]
