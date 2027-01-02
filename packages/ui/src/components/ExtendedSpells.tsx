import {
  FamiliarSchema,
  type ExtendedBook,
  type ExtendedChoice,
  type PlayerView,
} from '@btb/protocol';
import { useEffect, useState } from 'preact/hooks';
import type { CombatModel } from '../view-models/combat';

type PartyHealth = ReadonlyMap<string, { readonly expended: number }>;

function PrayerChoices({
  spell,
  characterId,
  name,
  hp,
  start,
}: {
  spell: ExtendedBook['spells'][number];
  characterId: string;
  name: (id: string) => string;
  hp: PartyHealth | undefined;
  start: (choice: ExtendedChoice) => void;
}) {
  // Pin the displayed slot when the first recipient is picked. A book
  // update must never silently submit a smaller party or a different slot.
  // Undefined is a fresh draft. Null keeps the warning until a new choice.
  const [choice, choose] = useState<{ level: number; targets: string[] } | null | undefined>(
    undefined,
  );
  const changed =
    !!choice &&
    (!spell.slots.includes(choice.level) ||
      choice.targets.some((id) => !spell.targets?.includes(id)));
  useEffect(() => {
    if (changed) choose(null);
  }, [changed]);
  const selected = !changed && choice ? choice.targets : [];
  const level = !changed && choice ? choice.level : (spell.slots[0] ?? 2);
  return (
    <>
      <p>
        Up to five allies who stay within 30 ft gain Short Rest recovery and {level}d8 healing. Once
        per recipient until a Long Rest.
      </p>
      {(choice === null || changed) && (
        <p role="alert">
          A recipient or slot became unavailable. Check the level and choose recipients again.
        </p>
      )}
      <label>
        Spell slot{' '}
        <select
          value={level}
          onChange={(e) => choose({ level: Number(e.currentTarget.value), targets: selected })}
        >
          {spell.slots.map((l) => (
            <option key={l} value={l}>
              Level {l}
            </option>
          ))}
        </select>
      </label>
      {spell.targets?.map((id) => {
        const missing = hp?.get(id)?.expended;
        const checked = selected.includes(id);
        return (
          <label key={id}>
            <input
              type="checkbox"
              checked={checked}
              disabled={selected.length >= 5 && !checked}
              onChange={(e) =>
                choose({
                  level,
                  targets: e.currentTarget.checked
                    ? [...selected, id]
                    : selected.filter((t) => t !== id),
                })
              }
            />{' '}
            {name(id)}
            {id === characterId ? ' (you)' : ''}
            {missing !== undefined && (missing ? ' · ' + missing + ' HP missing' : ' · Full HP')}
          </label>
        );
      })}
      <p role="status">
        {selected.length} of 5 selected · Level {level}
      </p>
      <button
        type="button"
        class="chip"
        disabled={!selected.length || !spell.slots.includes(level)}
        onClick={() => start({ spellId: 'prayer-of-healing', targets: selected, level })}
      >
        Begin Prayer of Healing
      </button>
    </>
  );
}

export function ExtendedSpells({
  book,
  view,
  combat,
  hp,
}: {
  book: ExtendedBook;
  view: PlayerView;
  combat: CombatModel;
  hp?: PartyHealth;
}) {
  const { pending, characterId } = book;
  const [acquired, record] = useState(false);
  const [repair, describe] = useState('');
  const [inches, size] = useState('1');
  const [ritual, setRitual] = useState(true);
  const [form, setForm] = useState('owl');
  const [spirit, setSpirit] = useState('fey');
  const name = (id: string) => view.creatures.find((c) => c.entityId === id)?.name ?? 'Ally';
  const start = (choice: ExtendedChoice) => combat.beginCasting(characterId, view.seq, choice);
  const label = book.spells.find((s) => s.id === pending?.choice.spellId)?.name;
  return (
    <section class="extended-spells" aria-label="Extended casting">
      <h3>Extended casting</h3>

      {pending ? (
        <div role="status">
          <strong>
            {label} · {pending.minutes} min
          </strong>
          <p>
            {pending.choice.spellId === 'prayer-of-healing'
              ? 'Level ' +
                pending.choice.level +
                ' · ' +
                pending.choice.targets.map(name).join(', ')
              : pending.choice.spellId === 'mending'
                ? pending.choice.repair + ' · ' + pending.choice.inches + ' in.'
                : pending.choice.familiar.spirit + ' ' + pending.choice.familiar.form}
          </p>
          <p>
            Confirm only if the full time has passed uninterrupted at the table. Moving, starting
            another scene action, correcting resources or entering combat interrupts casting.
            {pending.choice.spellId === 'prayer-of-healing' &&
              ' Finishing spends the slot automatically.'}
          </p>
          <div class="play__chips">
            <button
              type="button"
              class="button button--small"
              onClick={() => combat.finishCasting(characterId, pending.castingId, true)}
            >
              Finish {label}
            </button>
            <button
              type="button"
              class="chip"
              onClick={() => combat.finishCasting(characterId, pending.castingId, false)}
            >
              Cancel casting
            </button>
          </div>
        </div>
      ) : (
        <>
          <p>
            Choose a spell between fights. Concentrate for its casting time, then confirm or cancel
            here. Costs apply on completion.
          </p>
          {book.spells.map((s) => {
            const summon = FamiliarSchema.parse({ form, spirit });
            const asRitual = !!s.ritualOnly || ritual;
            return (
              <details key={s.source + s.id} class="extended-spell">
                <summary>
                  {s.name} · {s.summary}
                </summary>
                {s.unavailable ? (
                  <>
                    <p>{s.unavailable}</p>
                    {s.id === 'find-familiar' && s.unavailable.includes('incense') && (
                      <>
                        <label>
                          <input
                            type="checkbox"
                            checked={acquired}
                            onChange={(e) => record(e.currentTarget.checked)}
                          />{' '}
                          I already obtained 10 GP of incense at the table.
                        </label>
                        <button
                          type="button"
                          class="chip"
                          disabled={!acquired}
                          onClick={() => {
                            record(false);
                            combat.familiar({ characterId, seq: view.seq, action: 'incense' });
                          }}
                        >
                          Record acquired incense
                        </button>
                      </>
                    )}
                  </>
                ) : s.id === 'prayer-of-healing' ? (
                  <PrayerChoices
                    key={characterId}
                    spell={s}
                    characterId={characterId}
                    name={name}
                    hp={hp}
                    start={start}
                  />
                ) : s.id === 'mending' ? (
                  <>
                    <p>
                      Touch an object with a single break or tear no larger than a foot. Physical
                      repair only. Does not restore magic or change map objects.
                    </p>
                    <label>
                      Object to mend{' '}
                      <input
                        maxLength={100}
                        placeholder="My torn cloak"
                        value={repair}
                        onInput={(e) => describe(e.currentTarget.value)}
                      />
                    </label>
                    <label>
                      Break length in inches{' '}
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={inches}
                        onInput={(e) => size(e.currentTarget.value)}
                      />
                    </label>
                    <button
                      type="button"
                      class="chip"
                      disabled={
                        !repair.trim() ||
                        !Number.isInteger(Number(inches)) ||
                        Number(inches) < 1 ||
                        Number(inches) > 12
                      }
                      onClick={() =>
                        start({ spellId: 'mending', repair: repair.trim(), inches: Number(inches) })
                      }
                    >
                      Begin Mending
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      Consumes 10 GP of incense. Your spirit appears in an open space within 10 ft.
                      Recasting replaces your current form.
                    </p>
                    <label>
                      Form{' '}
                      <select value={form} onChange={(e) => setForm(e.currentTarget.value)}>
                        {FamiliarSchema.shape.form.options.map((f) => (
                          <option>{f}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Spirit{' '}
                      <select value={spirit} onChange={(e) => setSpirit(e.currentTarget.value)}>
                        {FamiliarSchema.shape.spirit.options.map((f) => (
                          <option>{f}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={asRitual}
                        disabled={s.ritualOnly}
                        onChange={(e) => setRitual(e.currentTarget.checked)}
                      />{' '}
                      Ritual · 70 min · no slot
                    </label>
                    <button
                      type="button"
                      class="chip"
                      disabled={!asRitual && !s.slots.includes(1)}
                      onClick={() =>
                        start({ spellId: 'find-familiar', ritual: asRitual, familiar: summon })
                      }
                    >
                      Begin Find Familiar
                      {asRitual ? '' : s.freeInitiate ? ' · Magic Initiate' : ' · Level 1'}
                    </button>
                  </>
                )}
              </details>
            );
          })}
        </>
      )}
    </section>
  );
}
