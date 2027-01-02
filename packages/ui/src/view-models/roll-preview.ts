import { describeDice, edgeOf, HIDE_DC, type DiceRequest } from '@btb/rules';
import { signed } from './character';

export interface RollPreviewOptions {
  check: DiceRequest | undefined;
  firstAid?: 'death-save' | 'medicine';
  hide?: 'ordinary' | 'primal';
}

/** Both a button and an exact typed order use the current request. */
export function rollPreviewText({ check, firstAid, hide }: RollPreviewOptions): string {
  if (!check) return '';
  const edges = check.edges ?? [];
  const edge = edgeOf(edges);
  const total = check.modifiers.reduce((sum, m) => sum + m.value, 0);
  const parts: string[] = [];
  if (hide) parts.push((hide === 'ordinary' ? 'Stealth DC ' : 'DC ') + HIDE_DC);
  parts.push(describeDice(check) + ' ' + signed(total));
  const sources = firstAid
    ? check.modifiers.filter((m) => m.value !== 0).map((m) => m.label + ' ' + signed(m.value))
    : [];
  if ((firstAid === 'medicine' || hide) && check.terms[1]?.sides === 4) sources.push('Guidance d4');
  if (sources.length) parts.push(sources.join(', '));
  if (edges.length) {
    const label =
      edge === 'none'
        ? 'Advantage and Disadvantage cancel'
        : edge === 'advantage'
          ? 'Advantage'
          : 'Disadvantage';
    parts.push(label + ' (' + edges.map((e) => e.label).join(', ') + ')');
  }
  if (hide) parts.push('Stay out of enemy sight');
  return ' · ' + parts.join(' · ');
}
