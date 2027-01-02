import { describeDice, edgeOf, HIDE_DC, type DiceRequest } from '@btb/rules';
import { signed } from '../view-models/character';

export function RollPreview({
  check,
  firstAid,
  hide,
}: {
  check: DiceRequest | undefined;
  firstAid?: 'death-save' | 'medicine';
  hide?: 'ordinary' | 'primal';
}) {
  if (!check) return null;
  const edges = check.edges ?? [];
  const edge = edgeOf(edges);
  const total = check.modifiers.reduce((sum, m) => sum + m.value, 0);
  const sources = firstAid
    ? check.modifiers.filter((m) => m.value !== 0).map((m) => m.label + ' ' + signed(m.value))
    : [];
  if ((firstAid === 'medicine' || hide) && check.terms[1]?.sides === 4) sources.push('Guidance d4');
  return (
    <small>
      {hide && (hide === 'ordinary' ? ' · Stealth DC ' : ' · DC ') + HIDE_DC}
      {' · ' + describeDice(check) + ' ' + signed(total)}
      {sources.length > 0 && ' · ' + sources.join(', ')}
      {edges.length > 0 &&
        ' · ' +
          (edge === 'none'
            ? 'Advantage and Disadvantage cancel'
            : edge === 'advantage'
              ? 'Advantage'
              : 'Disadvantage') +
          ' (' +
          edges.map((e) => e.label).join(', ') +
          ')'}
      {hide && ' · Stay out of enemy sight'}
    </small>
  );
}
