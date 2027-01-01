import type { ComponentChildren } from 'preact';
import { PackContents } from './PackContents';
import type { RollModifier } from '@btb/rules';
import {
  provenanceLabel,
  signed,
  type CharacterDetails,
  type CharacterSheet,
  type SheetFeature,
  type SheetSpell,
  type SheetTotal,
} from '../view-models/character';

/**
 * The read-only character sheet (C5a): plain sections in the existing drawer style. Layout and
 * visual design belong to the UI track; this only shows what the view model holds. Used by the
 * play panel's drawer and by the development character gallery (C5a+).
 */
export function CharacterSheetBody({ sheet }: { readonly sheet: CharacterSheet }) {
  const details = sheet.details;
  return (
    <div class="sheet">
      {details && (
        <p class="sheet__identity">
          {[details.classLine, details.species, details.background].filter(Boolean).join(' · ')}
        </p>
      )}
      <p class="play__small">{sheet.description}</p>
      <dl class="sheet__abilities">
        {sheet.abilities.map((a) => {
          const parts = details?.abilityScores.find((s) => s.ability === a.ability)?.score.parts;
          return (
            <div key={a.ability}>
              <dt>{a.name.slice(0, 3)}</dt>
              <dd title={parts ? partsTitle(parts) : undefined}>
                {a.score} <span>({signed(a.modifier)})</span>
              </dd>
            </div>
          );
        })}
      </dl>
      {details && <Vitals details={details} proficiencyBonus={sheet.proficiencyBonus} />}
      {details && (
        <Section title="Saving throws">
          <ul class="sheet__list sheet__rows">
            {details.savingThrows.map((s) => (
              <li key={s.ability} class={s.proficient ? 'sheet__skill--proficient' : ''}>
                {s.name} {signed(s.total)} <Parts parts={s.parts} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Skills" open={!details}>
        {details ? (
          <ul class="sheet__list sheet__rows">
            {details.skillChecks.map((c) => (
              <li key={c.skill} class={c.proficiency !== 'none' ? 'sheet__skill--proficient' : ''}>
                {c.name} ({c.ability}) {signed(c.total)} <Parts parts={c.parts} />
                {c.edges.length > 0 && <span class="sheet__edges"> · {c.edges.join(', ')}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <ul class="sheet__skills">
            {sheet.skills.map((s) => (
              <li key={s.skill} class={s.proficient ? 'sheet__skill--proficient' : ''}>
                {s.name} <span>{signed(s.total)}</span>
              </li>
            ))}
          </ul>
        )}
        {details && details.expertise.length > 0 && (
          <p class="play__small">Expertise: {details.expertise.join(', ')}.</p>
        )}
      </Section>
      {details && <Rest details={details} />}
      <p class="play__small">
        Proficiency bonus {signed(sheet.proficiencyBonus)}. Highlighted skills are proficient. SRD
        5.2.1 arithmetic.
        {details &&
          ' Hit Points, spell slots and uses shown here are maximums; in play, the tracker above the sheet records what is spent.'}
      </p>
    </div>
  );
}

function Section({
  title,
  open = false,
  children,
}: {
  readonly title: string;
  readonly open?: boolean;
  readonly children: ComponentChildren;
}) {
  return (
    <details class="sheet__section" open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** A total with its parts in a tooltip: "17" titled "Chain Mail 16 + Defense 1". */
function Total({ value, sign = false }: { readonly value: SheetTotal; readonly sign?: boolean }) {
  return <span title={partsTitle(value.parts)}>{sign ? signed(value.total) : value.total}</span>;
}

function partsTitle(parts: readonly RollModifier[]): string {
  return parts
    .map((p) => `${p.label} ${signed(p.value)} (${provenanceLabel(p.provenance)})`)
    .join('\n');
}

/** The parts of a total, visible: "(Intelligence −1, Proficiency (Arcana) +3, Thaumaturge +4)". */
function Parts({ parts }: { readonly parts: readonly RollModifier[] }) {
  return (
    <span class="sheet__parts" title={partsTitle(parts)}>
      ({parts.map((p) => `${p.label} ${signed(p.value)}`).join(', ')})
    </span>
  );
}

/** A total written out with its parts and their provenance, for the "How totals add up" list. */
function Breakdown({
  name,
  value,
  sign = false,
}: {
  readonly name: string;
  readonly value: SheetTotal;
  readonly sign?: boolean;
}) {
  return (
    <li>
      <strong>{name}</strong> {sign ? signed(value.total) : value.total} ={' '}
      {value.parts.map((p, index) => (
        <span key={`${p.label}-${index}`}>
          {index > 0 && ' '}
          {index > 0 || p.value < 0 ? signed(p.value) : p.value} {p.label}{' '}
          <span class="sheet__parts">[{provenanceLabel(p.provenance)}]</span>
        </span>
      ))}
    </li>
  );
}

function Vitals({
  details,
  proficiencyBonus,
}: {
  readonly details: CharacterDetails;
  readonly proficiencyBonus: number;
}) {
  return (
    <dl class="sheet__vitals">
      {details.exhaustion && (
        <div>
          <dt>Exhaustion</dt>
          <dd>
            {details.exhaustion === 6
              ? '6 · Dead'
              : details.exhaustion + ' · −' + details.exhaustion * 2 + ' on D20 Tests'}
          </dd>
        </div>
      )}
      <div>
        <dt>Armor Class</dt>
        <dd>
          <Total value={details.armorClass} />
        </dd>
      </div>
      <div>
        <dt>Hit Point max</dt>
        <dd>
          <Total value={details.hitPointMaximum} />
        </dd>
      </div>
      <div>
        <dt>Hit Point Dice</dt>
        <dd>{details.hitPointDice}</dd>
      </div>
      <div>
        <dt>Initiative</dt>
        <dd>
          <Total value={details.initiative} sign />
        </dd>
      </div>
      <div>
        <dt>Speed</dt>
        <dd>
          <Total value={details.speed} /> ft
          {details.climbSpeedFeet !== undefined && `, climb ${details.climbSpeedFeet} ft`}
        </dd>
      </div>
      <div>
        <dt>Passive Perception</dt>
        <dd>
          <Total value={details.passivePerception} />
        </dd>
      </div>
      {details.darkvision && (
        <div>
          <dt>Darkvision</dt>
          <dd>
            <Total value={details.darkvision} /> ft
          </dd>
        </div>
      )}
      <div>
        <dt>Proficiency</dt>
        <dd>{signed(proficiencyBonus)}</dd>
      </div>
      <div>
        <dt>Level</dt>
        <dd>{details.level}</dd>
      </div>
    </dl>
  );
}

function Rest({ details }: { readonly details: CharacterDetails }) {
  return (
    <>
      <Section title="How totals add up">
        <ul class="sheet__list">
          {details.abilityScores.map((a) => (
            <Breakdown key={a.ability} name={a.name} value={a.score} />
          ))}
          <Breakdown name="Armor Class" value={details.armorClass} />
          <Breakdown name="Hit Point maximum" value={details.hitPointMaximum} />
          <Breakdown name="Initiative" value={details.initiative} sign />
          <Breakdown name="Passive Perception" value={details.passivePerception} />
          <Breakdown name="Speed (feet)" value={details.speed} />
          {details.darkvision && (
            <Breakdown name="Darkvision range (feet)" value={details.darkvision} />
          )}
          {details.darkvision && (
            <li>Darkvision range is calculated. Map discovery still follows the party.</li>
          )}
        </ul>
      </Section>
      {details.penalties.length > 0 && (
        <ul class="sheet__list sheet__warnings">
          {details.penalties.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <Section title="Attacks">
        <ul class="sheet__list">
          {details.attacks.map((a, index) => (
            <li key={`${a.name}-${index}`}>
              <strong>{a.name}</strong> <Total value={a.attackBonus} sign /> to hit, {a.damage}
              {a.versatile && ` (${a.versatile})`}
              {a.mastery && ` · ${a.mastery}`}
              {!a.proficient && ' · not proficient'}
              {a.edges.length > 0 && ` · ${a.edges.join(', ')}`}
              {a.masteryNote && <div class="play__small">{a.masteryNote}</div>}
            </li>
          ))}
        </ul>
        <p class="play__small">
          On your turn, open Spellbook and click a target under a weapon to attack.
        </p>
      </Section>
      {details.spellcasting.map((source) => (
        <Section key={source.label} title={`Spellcasting: ${source.label}`}>
          <p class="play__small">
            {source.ability} · spell save DC <Total value={source.saveDc} /> · spell attack{' '}
            <Total value={source.attackBonus} sign />
            {source.slots.length > 0 &&
              ` · slots ${source.slots.flatMap((count, i) => (count ? [`level ${i + 1}: ${count}`] : [])).join(', ')}`}
          </p>
          <SpellList title="Cantrips" spells={source.cantrips} />
          <SpellList title="Prepared" spells={source.prepared} />
          {source.spellbook && <SpellList title="Spellbook" spells={source.spellbook} />}
          <p class="play__small">
            Choose supported spells in Spellbook during combat or Spells outside combat. Check the
            tracker before recording any slot cost by hand.
          </p>
        </Section>
      ))}
      <Section title="Features and traits">
        <ul class="sheet__list">
          {details.features.map((f, index) => (
            <Feature key={`${f.source}-${f.name}-${index}`} feature={f} />
          ))}
        </ul>
      </Section>
      {details.resources.length > 0 && (
        <Section title="Limited uses">
          <ul class="sheet__list">
            {details.resources.map((r) => (
              <li key={r.name}>
                <strong>{r.name}</strong> {r.uses} · {r.recovery}
                {r.amount && ` · ${r.amount}`}
              </li>
            ))}
          </ul>
          <p class="play__small">
            These are maximums. Check the tracker for uses left. Finish a rest in Rest to recover
            eligible uses.
          </p>
        </Section>
      )}
      <Section title="Proficiencies and languages">
        <dl class="sheet__pairs">
          <dt>Armor</dt>
          <dd>{details.armorTraining.join(', ') || 'None'}</dd>
          <dt>Weapons</dt>
          <dd>{details.weaponProficiencies.join(', ') || 'None'}</dd>
          <dt>Tools</dt>
          <dd>
            {details.tools.map((t) => `${t.name} (${t.sources.join(', ')})`).join('; ') || 'None'}
          </dd>
          <dt>Languages</dt>
          <dd>{details.languages.map((l) => `${l.name} (${l.sources.join(', ')})`).join('; ')}</dd>
        </dl>
      </Section>
      <Section title="Equipment">
        <ul class="sheet__list">
          {details.equipment.map((e, index) => (
            <li key={`${e.name}-${index}`}>
              {e.quantity > 1 ? `${e.quantity} × ` : ''}
              {e.name}
              {e.remaining !== undefined
                ? ' · ' + e.remaining + ' remaining'
                : e.bundleOf !== undefined &&
                  (e.quantity > 1
                    ? ` (bundles of ${e.bundleOf}: ${e.quantity * e.bundleOf} in all)`
                    : ` (bundle of ${e.bundleOf})`)}
              {e.equipped && ' (equipped)'}
              {e.contents && <small> · {e.contents}</small>}
              <PackContents entry={e} />
            </li>
          ))}
        </ul>
        <p class="play__small">
          Coins: {details.coins}.
          {details.load && ` Carrying ${details.load.carriedLb} of ${details.load.capacityLb} lb.`}
        </p>
      </Section>
      {details.coverage.length > 0 && (
        <ul class="sheet__list sheet__warnings">
          {details.coverage.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function Feature({ feature }: { readonly feature: SheetFeature }) {
  const status = feature.automation;
  return (
    <li>
      <strong>{feature.name}</strong>{' '}
      <span class={`sheet__status sheet__status--${status.status}`}>
        {status.label}
        {status.needs.length > 0 && `: needs ${status.needs.join(', ')}`}
      </span>
      <br />
      <span class="play__small">
        {feature.source}
        {feature.level !== undefined && `, level ${feature.level}`} ·{' '}
        {/* The reference names the document; without one, the provenance alone. */}
        {feature.reference ?? feature.provenanceLabel}. {feature.summary}
      </span>
    </li>
  );
}

function SpellList({
  title,
  spells,
}: {
  readonly title: string;
  readonly spells: readonly SheetSpell[];
}) {
  if (spells.length === 0) return null;
  return (
    <p class="sheet__spells">
      <strong>{title}:</strong>{' '}
      {spells
        .map((s) => `${s.name}${s.level > 0 ? ` (${s.level})` : ''}${s.alwaysPrepared ? '*' : ''}`)
        .join(', ')}
      {spells.some((s) => s.alwaysPrepared) && (
        <span class="play__small"> (* always prepared)</span>
      )}
    </p>
  );
}
