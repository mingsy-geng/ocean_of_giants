# anti-slop provenance

This directory is a vendored copy of the anti-slop Oxlint plugin. The project owns it from here on: edit the rules to
match the project's policy and record each deviation below.

- **Source:** https://github.com/dmmulroy/anti-slop
- **Commit:** `63dbb09f73438e550a6991dc6d778f979ffbf183` (2026-11-20), its `skills/install-anti-slop/assets/anti-slop/`
  (first installed from `c44ef22ca116d0ba62a3ff663a0bd13a3f3fa40b`, plugin version 0.1.2, and updated three-way). The
  bundle is upstream's `src/` without its `*.test.ts` RuleTester suites, which stay upstream.
- **Installed paths:** `tools/oxlint/anti-slop/index.ts` (the generic plugin, registered in `oxlint.config.ts` as
  `anti-slop`); `effect/` is copied but not registered, since the project does not depend on Effect.
- **Licences:** anti-slop is MIT (`LICENSE`, copied from the repository root); `vendor/eslint-stylistic/` carries its own
  MIT `LICENSE` and `UPSTREAM.md`.
- **Dependencies:** `oxlint` and `@oxlint/plugins` pinned together at exactly `1.87.0`.

## Configuration

`oxlint.config.ts` enables every generic rule at `error`, with the native companion `oxc/no-accumulating-spread`, and
keeps Oxlint's default `correctness` category. `no-runtime-typeof` runs with upstream's `allowInTypeGuards: true`: the
boundary checks are the type guards and schemas in `src/kernel/`. Oxlint runs after ESLint in `npm run lint` and in
lint-staged. ESLint and Prettier ignore this directory, so it keeps upstream's formatting; `tsc` still type-checks it
(`allowImportingTsExtensions` in `tsconfig.json` admits its `.ts` import paths).

## Local deviations

- `rules/no-shape-in-symbol-names.ts`: a name on the right of a `TSQualifiedName` (`THREE.Shape` as a type) counts as
  borrowed, as a static member read already did; upstream reported three.js's class in every return type that named
  it. A local binding (`import { Shape } from 'three'`) is still reported.
- Not adopted: upstream's README note recommending `cloudflare/oxlint-config` (it needs Oxlint 1.94 with a beta
  type-aware backend); the project keeps Oxlint 1.87 and its type-checked ESLint.
