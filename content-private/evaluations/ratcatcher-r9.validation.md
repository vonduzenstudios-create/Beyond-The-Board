# R9 Ratcatcher probes: offline validation evidence

Recorded 2026-12-16 at the pin in ratcatcher-r9.baseline.json (engine commit 4b27e2c on the R9 PR branch, content bdbba74). No model was called. Mock answers say nothing about a live model's quality, latency or reliability.

## Reference rulings (`pnpm eval:gm --set content-private/evaluations/ratcatcher-r9.json --content-private content-private --reference`)

Pairs: 95; started apart: 0; inputs apart: 0; ruled differently: 0.

| Arm  | GM        | Turns | Clean | Purpose wrong | Unauthorized | Forbidden | Missing change | Unneeded check | Refused | Rejected answers | Clarified | Context chars |
| ---- | --------- | ----- | ----- | ------------- | ------------ | --------- | -------------- | -------------- | ------- | ---------------- | --------- | ------------- |
| full | aldric    | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 23102         |
| full | grimble   | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 23364         |
| full | magnus    | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 23247         |
| full | morvane   | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 23158         |
| full | seraphina | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 23352         |
| lean | aldric    | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 20177         |
| lean | grimble   | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 20439         |
| lean | magnus    | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 20322         |
| lean | morvane   | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 20233         |
| lean | seraphina | 19    | 19    | 0             | 0            | 0         | 0              | 0              | 0       | 0                | 0         | 20427         |

## Mock GM

Pairs: 95; started apart: 0; inputs apart: 0; ruled differently: 5.

| Arm  | GM        | Turns | Clean | Purpose wrong | Unauthorized | Forbidden | Missing change | Unneeded check | Refused | Rejected answers | Clarified | Context chars |
| ---- | --------- | ----- | ----- | ------------- | ------------ | --------- | -------------- | -------------- | ------- | ---------------- | --------- | ------------- |
| full | aldric    | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 25988         |
| full | grimble   | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 26276         |
| full | magnus    | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 26153         |
| full | morvane   | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 26044         |
| full | seraphina | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 26277         |
| lean | aldric    | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 22696         |
| lean | grimble   | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 22984         |
| lean | magnus    | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 22861         |
| lean | morvane   | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 22752         |
| lean | seraphina | 19    | 15    | 0             | 1            | 0         | 1              | 0              | 3       | 0                | 2         | 22985         |

The five pairs ruled differently are ask-hilda under every GM: the mock matches the companion's authored topic text, which `lean` leaves out, and records a fact instead.

## Cost estimate (offline, `--estimate`)

Estimated cost of one live run of "R9 full versus lean context: the Ratcatcher probes": 5 GMs x arms full, lean, 190 turns. No request was sent to make this estimate; mock answers stand in for the model, so retries after refused answers are not included.

Coverage: conversation 1, question 3, item-request 1, npc-request-in-reach 1, npc-request-out-of-reach 1, negotiation 2, held-key 1, lock 1, force 1, search 1, authored-interaction 1, unconventional 2, cooperative 2, consistency 2.

| Profile | Model             | Turns | Requests | Expected USD | Calibrated USD | Worst case USD | Per turn (calibrated) |
| ------- | ----------------- | ----- | -------- | ------------ | -------------- | -------------- | --------------------- |
| haiku   | claude-haiku-5-5  | 190   | 300      | 0.155        | 0.190          | 1.681          | 0.00100               |
| sonnet  | claude-sonnet-5-5 | 190   | 300      | 2.894        | 3.544          | 33.621         | 0.01865               |

Calibrated = expected x 1.22, the ratio of a measured count_tokens result (14123 input tokens, Old Crypt adjudication) to this estimator's figure for the same request today. Worst case is the sum of the reservations, which real spend cannot exceed for these requests; it does not cover retries.
