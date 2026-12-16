# BTB 07 · Skills and the roll prompt

16 December 2026 · [Main at 17edaf2](https://github.com/vonduzenstudios-create/Beyond-The-Board/commit/17edaf29ba9c4751da3959b28419b378d099e79c) · Desktop design review, no implementation authorization

## What carries forward

Keep the compact desktop layout, 82% frosted glass, larger display options, contextual statistics, right dock, player pins and independent turn tracker. The frosted direction has owner support. Glass 06 behavior remains a proposal. The later Glass 06 with Hearth 11 is the latest combined build found. Hearth 12 is a separate environment study and was not used for these results.

[Roadmap](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/ROADMAP.md#L40) lists C4 as content only and C5 as planned. The level 3 text-only Phase 3 scenario retains its existing acceptance criteria. Neither the level 5 sheet nor a VR panel is required to pass it. [Vision](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/PROJECT_VISION.md#L1089) §§10–11, 14–15 and Appendix A govern presentation. Follow [ADRs](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/docs/decisions/README.md) 0006, 0014, 0019, 0027–0029 and 0031. Use desktop Preact and share the read model and intents with world-space UI where practical.

## Skills → Stealth

| Surface | Verified input | Display boundary |
| --- | --- | --- |
| Character | [Client selection](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/apps/client/src/app/bootstrap.ts#L215) uses the player's own entity and public template. [Projection](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/session/src/projection.ts#L79) limits visible creatures. | Match by entity ID. If the authorized template is absent, omit the mechanical panel. Never infer identity from a miniature or reveal a hidden template. |
| Base skill | [CharacterSheet.skills](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/ui/src/view-models/character.ts#L20) carries skill, name, ability, total and proficient. [CharacterCard](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/ui/src/components/PlayPanel.tsx#L399) renders the total and proficiency highlight. | Read the supplied signed total. The current boolean cannot distinguish Expertise. Wren's +9, Dexterity +3 and Expertise +6 in Glass are illustrative. |
| Explanation | [Rules](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/rules/src/statistics.ts#L99) already exposes skillProficiency and [skillModifiers](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/rules/src/statistics.ts#L292) with labelled, sourced parts. | Pass the exact proficiency level and parts through the shared read model. Show the usual ability as the baseline. Never reconstruct a rank from the total. No new durable derived fields. |
| Action | [Adjudication view](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/protocol/src/view.ts#L79) supplies actorId, status and roll with ability, optional skill/tool, request, yours, deadline and optional DC. | Inspect or pin without rolling. A declaration enters the existing validated flow. Only offer live input when the matching request is pending and belongs to the player. Honor the session's actual ability, dice terms, modifiers and edges. Omit withheld DCs. |
| Result | [Transcript](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/protocol/src/view.ts#L131) exposes roll items with raw dice, kept values, modifiers, total and openEnded. | Render confirmed results once from the recipient's transcript. Suppress success labels on open-ended checks. History supplies label/value pairs, so never invent absent provenance. Keep conversation audience and character knowledge separate. |

The existing [session implementation](https://github.com/vonduzenstudios-create/Beyond-The-Board/blob/17edaf29ba9c4751da3959b28419b378d099e79c/packages/session/src/adjudication/resolution.ts#L126) adds feature and situational modifiers and handles sources of Advantage and Disadvantage. A pinned skill is a pointer to the character and skill, never a cached bonus. Glass uses local practice math, dice, sample HP, spell slots, equipment, turn order and undo. None should write production state.

## Browser evidence

Offline desktop Chrome, 1440 × 900, 95% interface scale, 82% opacity. Both Glass 06 and Glass 06 with Hearth 11 were exercised on the Timber bridge and in the Workshop. Each reported ratio is the minimum among these two builds for the specified element.

| Skills element | Sunlit bridge | Dim workshop |
| --- | ---: | ---: |
| Roll button | 6.75∶1 | 6.83∶1 |
| Selected bonus | 8.47∶1 | 8.47∶1 |
| Detail title | 8.84∶1 | 8.84∶1 |
| Explanation | 11.41∶1 | 11.53∶1 |

Compared computed foreground colors with sampled rendered backgrounds beneath temporarily hidden glyphs. Eight text regions per scene per build. This checks those states only, without a full accessibility certification.

**Reproduced focus defect** — Open the sheet from the lower-left badge. Tab to Skills and press Enter. The sheet changes page but focus lands on the document body. Tab returns to Overview. Escape from the roll prompt correctly returns to Roll. After closing the sheet, focus moves to the scene frame even when the opener was the badge. The prototype rebuilds the dialog contents and unconditionally refocuses the scene after the last dialog closes.

**VR desk check** — Small bonuses measured 12 CSS px across a 1,254 px sheet. If mapped unchanged onto a flat one-metre-wide panel one metre away, that is about 0.55° for the font box, with smaller actual glyphs. This is a geometry estimate only. Trial a single-column skill list with an adjacent or replacement detail view. On Quest 3/3S verify seated reading of signed bonuses, proficiency labels without color, controller selection, visible focus, and return to the same row across a perspective switch. No headset, legibility or performance sign-off.

## Handoffs for existing owners · prepared only

**Rules** — Please confirm the C5 baseline for the shared Skills adapter using existing skillProficiency, skillModifiers and skillTotals against the same creatureStatistics input. CharacterSheet.skills currently flattens Expertise to a boolean. No new arithmetic or wire fields requested. Passing test — untrained, proficient and expert fixtures retain distinct ranks and labelled parts with provenance. Each total matches rules.skillTotals and a situational check changes only the committed request, never the base row.

**Tabletop** — Please define focus ownership for sheet entry from a desktop badge, miniature or controller. In both Glass 06 builds the Skills rerender drops focus and final close redirects to the frame. Passing test — keyboard activation keeps focus on Skills or its selected row, Tab continues inside the panel, movement input stays suppressed while it is open, Escape unwinds one layer at a time, and final close restores the actual opener or its valid scene fallback without moving the character.

BTB 07 owns the panel rerender and focus restoration inside the sheet. Tabletop owns scene input and the handback to the opener. These requests authorize no new milestone, review or external action.

