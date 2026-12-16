BTB 10 / SFX-01 & SFX-02 audit / 2026-12-16
Reference main 17edaf29ba9c4751da3959b28419b378d099e79c. Standalone test only.
Enchanted Glass direction approved. Takes, timing and limits are audition proposals.
Run node audit.cjs from the extracted directory with Chrome and Playwright available.
The fixture injects an isolated event filter into a temporary page. The original lab remains unchanged.
IDs are synthetic test data. The in-memory set lives for one fixture run. Do not ship it as an unbounded event ledger.
Only pass visible, recipient-authorized events to audio. No raw private data, command writes or session randomness.
DICE / Start at first visible virtual throw playback. Never on planning, hidden rolls, manual entry, retry or restored history.
One timeline per presentation. Default 62% strength. Seven contacts at 303 507 648 746 813 859 891 ms in this mock.
The mock uses a fixed synthesized sequence with declining impact amplitude x0.69. For later Dice playback use actual contact times.
Candidate variation pool is 6 First impact takes. Use a single transient per later contact. Bounce WAVs have two taps each.
Never layer the full Roll or Bounce sequence over individual contacts. No automatic outcome sting for ability checks.
Stop on cancellation, presentation replacement, hidden view or teardown. Let natural tails finish otherwise.
UI / Trigger once on visible closed-to-open character sheet transition. Three Open sheet takes in rotation, 949 ms.
One voice, 150 ms minimum between openings. Stop on close, replacement, teardown or cancellation. No rerender sounds.
Caller must wire stop('sheet'), stop('throw') and stopAll() on the corresponding lifecycle edges.
Mix / original gains, master 65%, speech multiplier 0.72, target time constants 40 ms down and 130 ms up.
Mock tests measured FX only, excluding voice and music. No actual headset, narration intelligibility or production test.
Chrome results in dBFS before master were -6.33 single roll, -11.34 first sheet and -5.72 paired throw.
At 65% master with steady ducking, paired throw plus sheet offset 300 ms peaked at -11.93 dBFS.
The unchanged lab stops previous effects globally. Replay is deliberate audition. The sidecar tests automatic deduplication separately.
Provenance / BTB Sound Lab 01, original project procedural synthesis, 2026-12-16. No third-party assets or external attribution.
Unmodified WAV paths and SHA-256 in manifest.tsv refer to BTB-SFX-01-02.zip
