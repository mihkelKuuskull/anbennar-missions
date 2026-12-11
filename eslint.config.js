import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import svelte from 'eslint-plugin-svelte';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist/', 'src-tauri/', 'node_modules/'] },

  js.configs.recommended,
  ...ts.configs.recommendedTypeChecked,
  ...svelte.configs.recommended,

  {
    languageOptions: {
      parserOptions: {
        // Type-aware rules use the same tsconfig as svelte-check.
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.svelte'],
      },
    },
  },

  // <script lang="ts"> in .svelte files is parsed with the TypeScript parser.
  // typescript-eslint already turns no-undef off for .ts files; it's off here too, since
  // svelte-check reports undefined names and ESLint would otherwise need a list of browser globals.
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: { parser: ts.parser },
    },
    rules: { 'no-undef': 'off' },
  },

  // This config file itself isn't in tsconfig, so lint it without type info.
  {
    files: ['eslint.config.js'],
    ...ts.configs.disableTypeChecked,
  },

  {
    plugins: { '@stylistic': stylistic },
    rules: {
      // Always use braces for if/else/for/while/do bodies, even one-liners.
      curly: ['error', 'all'],
      // ...and put those bodies on their own lines: no `if (m) { return m[1]; }`.
      // Function and arrow bodies may still be one-liners.
      '@stylistic/curly-newline': ['error', {
        IfStatementConsequent: 'always',
        IfStatementAlternative: 'always',
        ForStatement: 'always',
        ForInStatement: 'always',
        ForOfStatement: 'always',
        WhileStatement: 'always',
        DoWhileStatement: 'always',
        // Other blocks (functions etc.): either style, as long as both braces match.
        consistent: true,
      }],
      // The describe tables give every handler the same (value, ctx) signature, so unused
      // parameters are normal; unused variables are still errors.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      // Script values (string | Block) and unknown args are deliberately turned into text all over the
      // describe/loc code; these rules flag every such String()/template use.
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/restrict-plus-operands': 'off',
      // Mission and tooltip text is HTML built by describe.ts and loc.ts.
      'svelte/no-at-html-tags': 'off',
      // Lists are re-rendered whole, and some (mission names in requirements) may repeat, which
      // a keyed each would reject.
      'svelte/require-each-key': 'off',
    },
  },

  // typescript-eslint can't see the types of .svelte imports from inside a .svelte file, so
  // these report false positives there (svelte-check covers those files' types).
  {
    files: ['**/*.svelte'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-redundant-type-constituents': 'off',
    },
  },
);
