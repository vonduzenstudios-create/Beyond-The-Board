import type { IntroductionContext } from '../introduction';
import { fill, pick, voiceFor } from './voices';

/**
 * The mock GM's greeting and portal introduction (the slice, issue #95): the GM's voice around
 * authored, player-safe facts. Deterministic, so a replay reads the same. Provenance:
 * implementation (presentation only; nothing here changes the game).
 */

/** Before anyone has chosen a GM, the table itself welcomes the player. */
const HOST_GREETING =
  'Welcome to the table, {player}. Take any seat you like. When you are ready, choose who will be your Game Master tonight.';

/**
 * The greeting when a player sits down: before a GM is chosen, the table's own welcome; once one
 * is, that GM's authored welcome (`campaignIntroduction` in its profile), addressed to the player
 * when their name is known.
 */
export function mockGreeting(
  gm?: { readonly campaignIntroduction: string },
  playerName?: string,
): string {
  const player = playerName?.trim();
  if (!gm) return fill(HOST_GREETING, { player: player || 'traveller' });
  return player ? `Hello, ${player}. ${gm.campaignIntroduction}` : gm.campaignIntroduction;
}

function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?…"”]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * The introduction read while the player looks into the portal: the GM opens the portal on the
 * adventure, gives its summary, sets the scene where the character starts, says what is asked of
 * them, and hands over. Paragraphs are separated by a blank line, for subtitles and speech.
 */
export function mockIntroduction(context: IntroductionContext): string {
  const voice = voiceFor(context.gm);
  const seed = `${context.gm.id}:introduction`;
  const actor = context.actor?.name ?? 'you';
  const paragraphs: string[] = [
    fill(pick(voice.portal, `${seed}:portal`), { title: context.adventure.title }),
    sentence(context.adventure.summary),
  ];
  const room = context.scene.room;
  if (room) {
    paragraphs.push(
      `${context.actor ? `${actor} stands in the ${room.name.toLowerCase()} of ${context.scene.locationName}.` : `It begins in ${context.scene.locationName}.`} ${sentence(room.description)}`,
    );
  } else {
    paragraphs.push(`It begins in ${context.scene.locationName}.`);
  }
  const required = context.objectives.filter((objective) => !objective.optional);
  const optional = context.objectives.filter((objective) => objective.optional);
  const asked: string[] = [];
  if (required.length > 0) {
    asked.push(`What matters most: ${required.map((o) => sentence(o.text)).join(' ')}`);
  }
  if (optional.length > 0) {
    asked.push(`If you can, also: ${optional.map((o) => sentence(o.text)).join(' ')}`);
  }
  if (asked.length > 0) paragraphs.push(asked.join(' '));
  paragraphs.push(fill(pick(voice.handoff, `${seed}:handoff`), { actor }));
  return paragraphs.join('\n\n');
}
