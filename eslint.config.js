// ESLint: typescript-eslint's type-checked rules, import hygiene (no cycles) and the architecture's layer
// boundaries: kernel <- platform <- libs <- game <- present (render, ui, audio; the game's panels) <- shell,
// and mods import the Mod API only (docs/architecture.md section 3). The portable core (kernel, platform, libs and
// the game's sim) may not touch three.js, the DOM or wall-clock time.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import importX from 'eslint-plugin-import-x';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

// The layers (docs/architecture.md section 3).
const PLATFORM = './src/platform',
  LIBS = './src/libs',
  GAME = './src/game',
  PRESENT = './src/present',
  SHELL = './src/shell',
  API = './src/api',
  EDITOR = './src/editor',
  MODS = './mods';

const GAME_SIM = ['session', 'construct', 'operate', 'develop', 'queries', 'content'].map((d) => `./src/game/owf/${d}`);

const GAME_UI = ['ui', 'chartroom', 'menu'].map((d) => `./src/game/owf/${d}`);

const CORE = [
  'src/kernel/**/*.ts',
  'src/platform/**/*.ts',
  'src/libs/**/*.ts',
  ...GAME_SIM.map((d) => `${d.slice(2)}/**/*.ts`),
];

const zone = (target, from, message) => ({ target, from, message });

export default tseslint.config(
  {
    ignores: [
      'node_modules',
      'dist',
      'coverage',
      'public',
      'desktop',
      'video',
      'tests/fixtures',
      '.husky',
      'tools/oxlint/anti-slop',
      // an agent's scratch modules: `module.check` lints them itself
      'mods/.scratch',
      '.oog',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser },
    },
    plugins: { 'import-x': importX },
    settings: { 'import-x/resolver': { typescript: true, node: true } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true, allowNullish: true },
      ],
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      // an augmentation may merge a table's type into an interface (`interface HudPanels extends ...`)
      '@typescript-eslint/no-empty-object-type': ['error', { allowInterfaces: 'with-single-extends' }],
      // (from cloudflare/oxlint-config, which upstream anti-slop now points to)
      '@typescript-eslint/no-confusing-non-null-assertion': 'error',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { allowDefaultCaseForExhaustiveSwitch: true, considerDefaultExhaustiveForUnions: true },
      ],
      // (`||` stays for booleans and strings, where false and '' mean "not given" too)
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignorePrimitives: { boolean: true, string: true }, ignoreMixedLogicalExpressions: true },
      ],
      '@typescript-eslint/no-shadow': 'error',
      'no-promise-executor-return': 'error',
      // (strict-type-checked rules with no false positives here)
      '@typescript-eslint/prefer-includes': 'error',
      '@typescript-eslint/prefer-regexp-exec': 'error',
      '@typescript-eslint/no-unnecessary-template-expression': 'error',
      '@typescript-eslint/no-meaningless-void-operator': 'error',
      '@typescript-eslint/no-deprecated': 'error',
      'import-x/no-cycle': ['error', { ignoreExternal: true }],
      'import-x/no-self-import': 'error',
      'import-x/no-duplicates': 'error',
      'max-lines': ['warn', { max: 600, skipBlankLines: true, skipComments: true }],
      // the longest functions split into their parts: none may grow past this
      complexity: ['error', 40],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'import-x/no-restricted-paths': [
        'error',
        {
          // docs/architecture.md section 3: imports point down, with no exceptions:
          // the maritime libraries import nothing of the game.
          zones: [
            zone(
              './src/kernel',
              [PLATFORM, LIBS, GAME, PRESENT, SHELL, EDITOR, API, MODS],
              'The kernel depends on nothing above it.',
            ),
            zone(
              './src/platform',
              [LIBS, GAME, PRESENT, SHELL, EDITOR, API, MODS],
              'The platform knows no maritime model and no game.',
            ),
            zone(LIBS, [PRESENT, SHELL, EDITOR, API, MODS], 'The maritime libraries never know their presentation.'),
            zone(
              LIBS,
              ['./src/game'],
              'The maritime libraries name no game: a game declares its types by augmenting GameTypes.',
            ),
            zone(
              GAME_SIM,
              [...GAME_UI, PRESENT, SHELL, EDITOR, API, MODS],
              "The game's sim never knows its presentation.",
            ),
            zone(
              './src/present/theme',
              [
                ...GAME_UI,
                './src/present/render',
                './src/present/ui',
                './src/present/audio',
                './src/present/director',
                SHELL,
                API,
                MODS,
              ],
              'The theme is below the adapters.',
            ),
            zone(
              './src/present/render',
              [
                ...GAME_UI,
                './src/present/ui',
                './src/present/audio',
                './src/present/director',
                SHELL,
                EDITOR,
                API,
                MODS,
              ],
              'Adapters do not import each other or the shell.',
            ),
            zone(
              './src/present/ui',
              [
                ...GAME_UI,
                './src/present/render',
                './src/present/audio',
                './src/present/director',
                SHELL,
                EDITOR,
                API,
                MODS,
              ],
              'Adapters do not import each other or the shell.',
            ),
            zone(
              './src/present/audio',
              [
                ...GAME_UI,
                './src/present/render',
                './src/present/ui',
                './src/present/director',
                SHELL,
                EDITOR,
                API,
                MODS,
              ],
              'Adapters do not import each other or the shell.',
            ),
            zone(
              './src/present/director',
              [...GAME_UI, './src/present/render', './src/present/audio', SHELL, EDITOR, API, MODS],
              'The director drives the shell from above, not from inside it.',
            ),
            zone(
              GAME_UI,
              ['./src/present/render', './src/present/audio', SHELL, EDITOR, API, MODS],
              "The game's panels are UI adapters.",
            ),
            zone(
              SHELL,
              [MODS],
              'The shell loads mods by their built code (shell/mod-manager.ts); it does not import them.',
            ),
            zone(SHELL, [API], 'The Mod API is for mods.'),
            zone(
              EDITOR,
              [SHELL, API, MODS, ...GAME_UI, './src/present/render', './src/present/audio', './src/present/director'],
              'The editors sit beside the shell: they reach the game through their host (shell/editor-host.ts).',
            ),
          ],
        },
      ],
    },
  },
  {
    files: CORE,
    languageOptions: { globals: { ...globals.es2022 } },
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['three', 'three/*'], message: 'The portable core does not use three.js.' }] },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'localStorage',
        'sessionStorage',
        'performance',
        'requestAnimationFrame',
        'navigator',
        'location',
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use a seeded Rng stream (src/kernel/rng.ts).' },
        { object: 'Date', property: 'now', message: 'Sim time comes from the Clock resource.' },
      ],
    },
  },
  {
    // No `!` anywhere in the code: a missing value is handled where it can be, or named by `found()` (and by the
    // readers for what a step, a cable, a site or a limit must have: `stepSite`, `childOf`, `jacketOf`, `limitHs`…).
    files: ['src/**/*.ts', 'tools/**/*.ts', 'mods/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'error' },
  },
  {
    // Mods import the Mod API only (docs/architecture.md section 3), and keep to the determinism rule (AGENTS.md rule
    // 1): module.check's determinism stage found a Math.random or a clock only as two runs parting, with no line to fix
    files: ['mods/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/src/**', '../**'], message: 'A mod imports @oog/api only.' }] },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message:
            "A session replays from its log: a mod's chance is a seeded stream (ctx.rng(name)), not Math.random.",
        },
        {
          object: 'Date',
          property: 'now',
          message: "A session replays from its log: a mod's time is the game's clock (ctx.t), not the wall clock.",
        },
      ],
    },
  },
  {
    // a module's own tests import its code (../src/...) and Node's, as the game's tests do
    files: ['mods/**/test/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/src/game/**', '**/src/shell/**', '../../**'],
              message: 'A module test imports its own code and @oog/api.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/**/*.ts', 'tools/**/*.{ts,mjs,js}', '*.config.{ts,js}', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
    rules: { 'no-console': 'off', 'max-lines': 'off', complexity: 'off' },
  },
  { files: ['**/*.{js,mjs}'], ...tseslint.configs.disableTypeChecked },
  prettier,
);
