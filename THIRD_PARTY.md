# Third-party components

Ocean of Giants includes or depends on the following, each under its own licence.

## Libraries (shipped in the game)

| Component                                                                | Version                              | Licence      |
| ------------------------------------------------------------------------ | ------------------------------------ | ------------ |
| [three.js](https://threejs.org/)                                         | 0.186.1                              | MIT          |
| [lit-html](https://lit.dev/)                                             | 3.3.3                                | BSD-3-Clause |
| [TypeBox](https://github.com/sinclairzx81/typebox) (`@sinclair/typebox`) | 0.34.52                              | MIT          |
| [Neutralinojs](https://neutralino.js.org/) (the desktop build's shell)   | see `desktop/neutralino.config.json` | MIT          |

The development tools (TypeScript, Vite, Vitest, ESLint, Oxlint, Prettier and their plugins) are listed in
`package.json` and keep their licences; they are not part of the game.

## Fonts (SIL Open Font License 1.1)

Each font's licence is beside it.

| Font                                                                                                 | Where                                   | Licence file                             |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------- |
| Fraunces                                                                                             | `public/fonts/`                         | `OFL-Fraunces.txt`                       |
| Atkinson Hyperlegible                                                                                | `public/fonts/`                         | `OFL-AtkinsonHyperlegible.txt`           |
| Barlow                                                                                               | `public/data/skins/instrument/fonts/`   | `OFL-Barlow.txt`                         |
| Cormorant Garamond                                                                                   | `public/data/skins/night-watch/fonts/`  | `OFL-CormorantGaramond.txt`              |
| IBM Plex Sans (as "NightWatchSans", subset and renamed as the licence's Reserved Font Name requires) | `public/data/skins/night-watch/fonts/`  | `OFL-IBMPlexSans.txt`                    |
| Oxanium, Exo 2                                                                                       | `public/data/skins/bridge-glass/fonts/` | `OFL-Oxanium.txt`, `OFL-Exo2.txt`        |
| Saira, Archivo                                                                                       | `public/data/skins/blueprint/fonts/`    | `OFL-Saira.txt`, `OFL-Archivo.txt`       |
| Caveat, Courier Prime                                                                                | `public/data/skins/logbook/fonts/`      | `OFL-Caveat.txt`, `OFL-CourierPrime.txt` |

## Vendored code

| Component                                     | Where                                             | Licence                                |
| --------------------------------------------- | ------------------------------------------------- | -------------------------------------- |
| anti-slop Oxlint rules                        | `tools/oxlint/anti-slop/`                         | MIT (`tools/oxlint/anti-slop/LICENSE`) |
| eslint-stylistic (one rule, within anti-slop) | `tools/oxlint/anti-slop/vendor/eslint-stylistic/` | MIT (its `LICENSE`)                    |
