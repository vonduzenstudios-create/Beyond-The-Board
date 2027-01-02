import { describeDice, edgeOf, type DiceRequest } from '@btb/rules';
import { signed } from '../view-models/character';

export function RollPreview({
  check,
  firstAid,
}: {
  check: DiceRequest | undefined;
  firstAid?: 'death-save' | 'medicine';
}) {
  if (!check) return null;
  const edges = check.edges ?? [];
  const edge = edgeOf(edges);
  const total = check.modifiers.reduce((sum, m) => sum + m.value, 0);
  const sources = firstAid
    ? check.modifiers.filter((m) => m.value !== 0).map((m) => m.label + ' ' + signed(m.value))
    : [];
  if (firstAid === 'medicine' && check.terms[1]?.sides === 4) sources.push('Guidance d4');
  return (
    <small>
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
    </small>
  );
}
