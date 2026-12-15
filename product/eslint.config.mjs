// Lint for every workspace under app/. Each workspace runs `eslint .` from its
// own folder; ESLint finds this file by walking up.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/node_modules/**', '**/dist/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-irregular-whitespace': 'error',
    },
  },
  // Editor-time mirror of the registry rules in `ui:owner`. `ui:owner` stays
  // the full check; these give an inline message while editing.
  {
    files: [
      'apps/web/**/*.{ts,tsx}',
      'packages/board/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@base-ui/*',
                'lucide-react',
                'class-variance-authority',
                'clsx',
                'tailwind-merge',
                '@radix-ui/*',
                '@humanctl/ui/*/*/*',
              ],
              message: 'Compose a registry item; see product/packages/ui/AGENTS.md',
            },
            // Regex, not a group: a bare 'motion' glob also matches the
            // '@humanctl/ui/motion/*' registry items that screens may import.
            {
              regex: '^motion(/|$)',
              message: 'Compose a registry item; see product/packages/ui/AGENTS.md',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^[a-z]/]",
          message: 'Compose a registry item; see product/packages/ui/AGENTS.md',
        },
        {
          selector: 'JSXAttribute[name.name=/^(className|style)$/]',
          message: 'Compose a registry item; see product/packages/ui/AGENTS.md',
        },
      ],
    },
  },
  // Tests render fixtures and may use intrinsic JSX, className and style.
  {
    files: [
      'apps/web/**/test/**/*.{ts,tsx}',
      'packages/board/**/test/**/*.{ts,tsx}',
    ],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
