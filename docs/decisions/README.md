# Architecture decision records

Short records of decisions that are expensive to reverse. Status says whether each is implemented.
Full reasoning for D1 to D14 is in `../ARCHITECTURE_REVIEW.md`.

| ADR                                                                    | Decision                                                 | Status                                                      |
| ---------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------- |
| [0001](0001-authoritative-session-runs-on-a-server-in-production.md)   | Authoritative session runs on a server in production     | Accepted. Local host implemented; server planned (phase 3). |
| [0002](0002-packages-and-enforced-dependency-direction.md)             | Packages and enforced dependency direction               | Accepted. Implemented and enforced.                         |
| [0003](0003-state-model-commands-events-pure-reducers-snapshots.md)    | State model: commands, events, pure reducers, snapshots  | Accepted. Implemented.                                      |
| [0004](0004-fixed-point-positions-grid-occupancy-derived.md)           | Fixed-point positions; grid occupancy derived            | Accepted (supersedes review D3). Implemented.               |
| [0005](0005-content-secrecy.md)                                        | Content secrecy                                          | Accepted. Partly implemented.                               |
| [0006](0006-visibility-by-audience-and-per-player-projection.md)       | Visibility by audience and per-player projection         | Accepted. Implemented.                                      |
| [0007](0007-zod-as-the-single-schema-source.md)                        | Zod as the single schema source                          | Accepted. Implemented for content, protocol and saves.      |
| [0008](0008-transport-agnostic-protocol.md)                            | Transport-agnostic protocol                              | Accepted. Local transport implemented; network planned.     |
| [0009](0009-ai-authority-the-gm-issues-commands-never-writes-state.md) | AI authority: the GM issues commands, never writes state | Accepted. Implemented (mock provider).                      |
| [0010](0010-data-driven-rules-effects.md)                              | Data-driven rules effects                                | Accepted. Planned (phase 6).                                |
| [0011](0011-rendering-webgl2-merged-vertex-coloured-low-poly-art.md)   | Rendering: WebGL2, merged vertex-coloured low-poly art   | Accepted. Implemented.                                      |
| [0012](0012-naming-game-master-everywhere.md)                          | Naming: Game Master everywhere                           | Accepted. Implemented.                                      |
| [0013](0013-tooling.md)                                                | Tooling                                                  | Accepted. Implemented.                                      |
| [0014](0014-ui-preact-on-desktop-shared-view-models.md)                | UI: Preact on desktop, shared view-models                | Accepted. Desktop implemented; VR panels planned.           |
| [0015](0015-board-scale-fits-the-table.md)                             | Board scale fits the table                               | Provisional. Implemented.                                   |
| [0016](0016-asynchronous-adjudication.md)                              | Asynchronous adjudication: GM attention, action queue    | Accepted. Planned (phase 3, session side first).            |
| [0017](0017-server-durability-recovery-and-ai-spend.md)                | Server durability, recovery and AI spend accounting      | Accepted. Planned (phase 3, before paid calls).             |
| [0018](0018-issuers-and-the-command-ledger.md)                         | Issuers and the command ledger                           | Accepted. Implemented.                                      |
| [0019](0019-player-roll-input-virtual-and-manual.md)                   | Player roll input: virtual dice and manual entry         | Accepted. Implemented (physical dice phase 5).              |
| [0020](0020-gm-package-runs-on-the-server-and-in-local-play.md)        | The GM package runs on the server and in local play      | Accepted. Implemented.                                      |
| [0021](0021-claude-provider-and-live-play-on-the-server.md)            | The Claude provider and live play on the server          | Accepted. Implemented; paid calls await authorization.      |
| [0022](0022-interim-spoken-narration-in-the-browser.md)                | Interim spoken narration in the browser                  | Accepted. Implemented (client only; phase 9 replaces it).   |
| [0023](0023-validating-proposed-effects.md)                            | Validating proposed effects against the world            | Accepted. Implemented.                                      |
| [0024](0024-adventure-modules.md)                                      | Adventure modules: declared state, authored interactions | Accepted. Planned (phase 3 step 5).                         |
| [0025](0025-physical-dice-prototype.md)                                | Physical dice prototype: pre-simulation and symmetry     | Proposed. Prototype implemented (dev only, D1).             |
| [0026](0026-desktop-dice-throwing.md)                                  | Desktop dice throwing with a concealing cup              | Proposed. Prototype implemented (dev only, D2).             |
| [0027](0027-shared-storytelling-and-character-knowledge.md)            | Shared storytelling: world state, knowledge and audience | Accepted. Implemented for knowledge outcomes.               |
| [0028](0028-derived-character-statistics.md)                           | Derived character statistics                             | Accepted. Implemented for C1a and C1b.                      |
| [0029](0029-equipment-and-armor-class.md)                              | Equipment definitions and Armor Class                    | Accepted. Implemented for C2a to C2c.                       |
| [0030](0030-lighter-check-answers.md)                                  | Lighter check answers from the GM model                  | Proposed. Design for review; not implemented.               |
| [0031](0031-character-origins-features-and-choices.md)                 | Character origins, features and choices                  | Accepted. Implemented for C3a; C3b to C3g planned.          |
| [0032](0032-tracked-character-resources.md)                            | Tracked character resources (honor system)               | Accepted. Implemented for C5b.                              |
| [0033](0033-character-choice-per-party-slot.md)                        | Character choice per party slot                          | Accepted. Implemented for slice S3.                         |
| [0034](0034-world-packs.md)                                            | World packs (private 3D presentation of a location)      | Accepted. Implemented for the slice (#95).                  |
| [0035](0035-minimal-combat.md)                                         | Minimal combat for the first playable slice              | Accepted. Implemented for slice part S4.                    |
| [0036](0036-character-focus-and-separate-maps.md)                      | Character focus and separate maps                        | Accepted. Focus implemented, travel planned.                |
