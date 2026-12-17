# Asset licenses

## Character selection portraits

`packages/ui/src/party.webp` (Nora, Finn, Ava and Eli) and
`packages/ui/src/tamsin-aldric.webp` (Tamsin and Aldric) are original Beyond the Board
playtest art generated with OpenAI image generation on 2026-12-17 from the project's
character descriptions and miniature palettes. Generated for this project under the owner's
OpenAI account terms. No external source image, third-party asset license or attribution.
Encoded as WebP with FFmpeg and framed in CSS. Appearance is provisional.

## Existing assets

| Asset                                               | Source                                                   | License                                                             |
| --------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------- |
| Tavern, table, chair, board, miniatures, GM avatars | Generated procedurally in `packages/rendering`           | Project code                                                        |
| Dice lab d20 (numbers drawn on a canvas) and tray   | Generated procedurally in `apps/client/src/dev/dice-lab` | Project code                                                        |
| GM profiles, creatures, the Old Crypt map           | Original writing in `content/`                           | Project content                                                     |
| Rules terms and mechanics                           | SRD 5.2.1 by Wizards of the Coast LLC                    | CC BY 4.0 (attribution in `README.md` and `docs/RULES_COVERAGE.md`) |
| UI font                                             | System font stack, nothing bundled                       | n/a                                                                 |

Code dependencies (three.js, Preact, Zod and others) are npm packages under their own licenses,
listed in `pnpm-lock.yaml`. `iwer` (Meta's WebXR emulator) is a development dependency and is not
included in production builds.

When an external asset is added, record: name, author, source URL, license, whether attribution is
required, and any changes made.
