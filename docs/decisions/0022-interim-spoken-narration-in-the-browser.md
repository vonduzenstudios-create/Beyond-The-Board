# ADR 0022: Interim spoken narration in the browser

**Owner amendment, 2026-12-17 (#106).** For the public Pages playtest, The Ratcatcher,
its cast, its full 3D pack and recorded dialogue are published from the same sources as
the desktop game. This supersedes server-only delivery for this module. Players can inspect
downloaded assets. The local session retains normal discovery and uses the free mock GM.
The welcome, Aldric opening and Aldric skill prompts use existing recordings with browser
speech fallback. Other adventures designated private, custom roots, server projections,
credentials and live providers retain their existing restrictions.

Status: Accepted. **Implemented** (interim playtesting aid ahead of phase 9).
Date: 2026-12-15

## Context

Playtesting the text game is more enjoyable, and shows problems with pacing and persona sooner,
when the Game Master and the characters are heard. Phase 9 (voice) is not started and will bring
paid providers, streaming audio, speech input and cost tracking. The owner asked (2026-12-15) for
a lightweight stand-in, like the Drowned Lantern prototype: the browser's `speechSynthesis` with
voices installed on the device, no API calls, no subscription, no cost.

## Decision

1. **Client-only, outside the game.** `apps/client/src/speech` observes what the client already
   receives: the narration stream, committed events and the player's view. It never submits
   commands, reads session or GM state, or adds anything to the protocol, so the session stays
   authoritative and unchanged (ADR 0009). Settings live in this browser (`btb.voice`), validated
   with Zod on load.
2. **One seam for later providers.** `SpeechEngine` (`engine.ts`) is the only code that touches
   `speechSynthesis`: list voices, say one utterance, stop. Phase 9 adds an engine that plays
   streamed audio from a provider; the script, the queue and the panel do not change. Provider
   voices will resolve from the GM profile's `voice.voiceRef`; until then pitch and rate come from
   `profiles.ts`.
3. **Best browser voices, not only stored ones.** The first version used only voices stored on the
   device and sounded like a handful of joke voices. The owner's Drowned Lantern prototype sounded
   far better because it used any English voice the browser lists, which in Edge includes the
   neural "Online (Natural)" voices (Aria, Jenny, Guy, Christopher...). The same applies here:
   every English voice is offered, ranked best first (Natural/Neural/Online, then Premium/Enhanced,
   then Google, then the old system voices), and the narrator gets the best of their gender. Those
   voices are free, with no key or account, but the browser's vendor serves them over the network,
   so the narration text then leaves the device. **Only voices stored on this device** in the panel
   turns them off. If a network voice fails, the line is said again once in a stored voice. With no
   English voice at all, or no `speechSynthesis`, the panel says so and play stays text.
4. **Voices per speaker.** Each Game Master has a fixed pitch and rate (Magnus 0.95/1.00, Aldric
   0.80/0.90, Grimble 1.35/1.15, Morvane 0.60/0.80, Seraphina 1.05/0.95). Characters keep a voice
   per creature template (Old Tobin 0.75/0.85), others get a stable pitch, rate and gender from
   their template. The voice is the best unused one of their gender (read from common voice names,
   including Edge's neural names) and is kept for the session; the player can choose a voice for
   the GM and for each character in the scene (kept by creature template). The player's speed
   and pitch settings scale every speaker; volume is absolute.
5. **Speaker identification.** The narration prompt asks for creature replies as direct speech in
   quotation marks (`AI_GM_SPEC.md`, conversation). The script reads a quoted passage as a
   creature's only when the sentence names them (the tag after the quote, `"Go," Tobin says.`, or
   a lead-in that names exactly one character), or the conversation does (the creature who spoke
   last in this narration, then the creature the player's action was aimed at, from
   `IntentDeclared.targetIds`). A tag naming a player's character means the GM repeats that
   character's words. Anything else is the GM's voice, so a line is never given to the wrong
   character. No server change was needed. This depends on the prompt convention; a structured
   speaker field in narration would be more reliable and is a phase 9 candidate.
   Amended 2026-12-15 (playtest log 02): a name counts as the speaker only where it acts, at the
   start of its sentence or clause (`Tobin squints`, `With a snort, Tobin turns`). A name later in
   the clause is a listener (`He stares at Wren`, `he says to Wren`) and decides nothing, so the
   conversation (last speaker, then the single creature aimed at, unless named only as a
   listener) still applies. Two creatures aimed at with nothing else to go on is the GM's voice.
   Only sentences that passed the grounding check are ever streamed (AI_GM_SPEC.md), so speech
   never reads prose that the chat later drops.
6. **What is spoken.** GM narration (streamed or from the chronicle), character dialogue and a
   the engine's room descriptions (the `room` items of the view's transcript: first entry, a changed
   room on return, a requested look), each once, in the GM's voice. Not spoken:
   the player's own words, the transcript's action and roll items, roll and difficulty lines (`DC 15`, `rolls ...: 17`), notices and other
   interface text. History on page load is not read aloud.
7. **Early, complete sentences, no repeats.** Streamed text is split into groups (a sentence with
   its quotes); a group is spoken as soon as its end is certain. Streamed text is validated
   narration: the orchestrator holds it until consequences are committed (ADR 0016). Each
   narration keeps a count of groups already said, so the stream and the later chronicle entry
   never play twice. Long sentences are chunked (about 220 characters) for engines that cut off.
8. **Queue, skip, replay, interrupt.** One utterance at a time, so voices never overlap; a stuck
   utterance is skipped after a timeout. Skip silences what is being said and what is waiting,
   and anything still streaming for it. Replay says the last narration again. The player's own
   `DeclareIntent`, `AnswerClarification`, `RollCheck` or `SkipPresentation` also cuts speech off.
9. **Presentation timing.** The GM, not the client, ends presentation (ADR 0016 section 7: no client
   acknowledgement). With speech on, local play gives the GM a slower narration pacing (about 13
   characters per second times the speed setting, up to 75 s) so attention is held about as long
   as the text takes to say, instead of as long as it takes to read. On a game server the same
   knob is `orchestrator.pacing` in its GM configuration. The host's Skip narration button and
   the voice panel's Skip are the player's way to move on.

## Consequences

- Playtesting is audible without any account, key or cost. Voice quality is whatever the browser
  offers (Edge is by far the best); some devices have one voice only, so characters then differ by pitch and pace alone.
- Chrome and Edge refuse speech until the page has been clicked; the player is told once, and
  Replay works afterwards.
- Narration that is not in quotation marks, or that does not name its speaker, is read by the GM.
- Speech state is per client. In multiplayer each player hears their own narration at their own
  pace; the table's attention is still held by the GM's pacing, not by every listener.
- Not done here (phase 9): provider voices, streaming audio, speech input, voice for the GM
  avatar's mouth, per-character voice assignment by content, and spend tracking for TTS.
- The Drowned Lantern prototype also used "Claude voices" (`window.claude.use('tts')`: buttery,
  airy, glassy, rounded), a service that exists only inside Claude artifacts. It is not available to
  a page on GitHub Pages and is the likeliest reason that prototype sounded better still than any
  browser voice. Matching it needs a provider voice, which is phase 9 (the `SpeechEngine` seam).

## Desktop playtest controls

The owner requested room descriptions, concise spoken dialogue and voice typing.
By default the client reads authored first-entry prose, NPC speech, answers to
direct questions, requested looks and check results. Routine door and movement
confirmations remain in the log. The player can enable additional GM narration,
including room changes, in Voice settings. Voiced results keep their configured
pacing. A silent local movement confirmation or written handout need not block
the next action.

Dictate starts a single browser recognition request only on the player's click.
The control discloses that the browser may send audio to its speech service.
The browser controls microphone permission. The game receives a draft for
editing and sends text only on submission. Device dictation also works in the
same field. This does not provision a paid speech provider.
