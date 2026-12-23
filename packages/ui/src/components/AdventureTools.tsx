import type { PlayerView } from '@btb/protocol';
import { useEffect, useState } from 'preact/hooks';
import { signed, type CharacterSheet } from '../view-models/character';
import { reachHint, type CombatModel } from '../view-models/combat';
import type { HandoutReader } from '../view-models/adventure';
import { currentRegion, type PlayModel } from '../view-models/play';
import { ResourceTrackerView } from './ResourceTrackerView';

interface Props {
  view: PlayerView;
  play: PlayModel;
  character: CharacterSheet | undefined;
  combat: CombatModel | undefined;
  handouts: HandoutReader;
}

export function AdventureTools({ view, play, character, handouts, combat }: Props) {
  const [tab, setTab] = useState('');
  const fighting = !!view.encounter;
  const roll = view.encounter?.roll?.rollId;
  useEffect(() => setTab(''), [fighting, roll]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'm' ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.defaultPrevented ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches('input,textarea,select')))
      )
        return;
      setTab((old) => (old === 'Travel' ? '' : 'Travel'));
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  const [search, setSearch] = useState('');
  const details = character?.details;
  const actor = play.actorId.value;
  const tracker = play.tracker.value;
  const here = currentRegion(view, actor);
  const carried = view.objects.filter((o) => actor && o.carriedBy === actor);
  const entries = view.journal.filter((e) =>
    (e.title + ' ' + e.text).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const prepare = (action: string, target?: string) => {
    if (!play.prepareAction(action, target)) return;
    setTab('');
    document.getElementById('play-text')?.focus();
  };
  const draft = (label: string, action: string, target?: string) => (
    <button
      class="chip"
      type="button"
      disabled={
        !!play.blocked.value ||
        !!play.clarification.value ||
        !!play.rollPrompt.value ||
        !!play.draft.value.trim()
      }
      onClick={() => prepare(action, target)}
    >
      {label}
    </button>
  );
  const tabs = [
    'Inventory',
    'Equipment',
    ...(fighting ? ['Spellbook'] : details?.spellcasting.length ? ['Spells'] : []),
    'Journal',
    'Travel',
  ];
  return (
    <section class="adventure-tools" aria-label="Adventure tools">
      <div class="adventure-nav">
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            class="chip"
            aria-expanded={tab === name}
            onClick={() => setTab(tab === name ? '' : name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab && (
        <div class="adventure-page" key={tab}>
          {tab === 'Inventory' && (
            <>
              <h3>In your possession</h3>
              {carried.length === 0 && <p>No adventure items carried.</p>}
              {carried.map((o) => (
                <div key={o.id}>
                  <div class="adventure-row">
                    {o.name}
                    {draft('Use', 'I use the ' + o.name + '.', o.id)}
                  </div>
                  <small>{o.description}</small>
                </div>
              ))}
              {details && (
                <>
                  <h3>Starting pack</h3>
                  <p>
                    {details.coins}
                    {details.load &&
                      ' · ' + details.load.carriedLb + ' / ' + details.load.capacityLb + ' lb'}
                  </p>
                  {details.equipment
                    .filter((e) => !e.equipped)
                    .map((e, i) => (
                      <div class="adventure-row" key={i}>
                        {e.name} × {e.quantity * (e.bundleOf ?? 1)}
                        {draft('Use', 'I use my ' + e.name + '.')}
                      </div>
                    ))}
                </>
              )}
            </>
          )}
          {tab === 'Equipment' && (
            <>
              <h3>Starting equipment</h3>
              <p>Ask the GM about changes. Sheet bonuses stay as printed.</p>
              {!details && <p>No equipment listed for this character.</p>}
              {details &&
                [true, false].map((worn) => (
                  <div key={String(worn)}>
                    <h4>{worn ? 'Equipped' : 'In pack'}</h4>
                    {details.equipment
                      .filter((e) => e.equipped === worn)
                      .map((e, i) => (
                        <div key={i} class="adventure-row">
                          {e.name} × {e.quantity * (e.bundleOf ?? 1)}
                          {draft(
                            worn ? 'Stow' : 'Ready',
                            'I ' + (worn ? 'stow' : 'ready') + ' my ' + e.name + '.',
                          )}
                        </div>
                      ))}
                  </div>
                ))}
            </>
          )}
          {tab === 'Spellbook' && combat && <AttackBook combat={combat} close={() => setTab('')} />}
          {(tab === 'Spells' || tab === 'Spellbook') && !!details?.spellcasting.length && (
            <>
              <h3>Spell slots</h3>
              {tracker && (
                <ResourceTrackerView tracker={tracker} correct={play.correctResource} slotsOnly />
              )}
              <p>
                {fighting
                  ? 'Spell casting is not available in combat yet.'
                  : 'Draft a spell, add a target, then send it to the GM. Record any slot spent after the ruling.'}
              </p>
              {details?.spellcasting.map((s) => (
                <div key={s.label}>
                  <h4>
                    {s.label} · DC {s.saveDc.total} · {s.ability}
                  </h4>
                  {[...s.cantrips, ...s.prepared].map((spell, i) => (
                    <div class="adventure-row" key={i}>
                      <span>
                        {spell.name}
                        <small>
                          {spell.level ? 'Level ' + spell.level : 'Cantrip'} · {spell.school}
                          {spell.alwaysPrepared ? ' · Always prepared' : ''}
                        </small>
                      </span>
                      {!fighting && draft('Draft', 'I cast ' + spell.name + ' ')}
                    </div>
                  ))}
                  {s.spellbook?.length ? (
                    <details>
                      <summary>{fighting ? 'Known spells' : 'Spellbook'}</summary>
                      {s.spellbook.map((spell) => (
                        <p key={spell.name}>
                          {spell.name} · Level {spell.level}
                        </p>
                      ))}
                    </details>
                  ) : null}
                </div>
              ))}
            </>
          )}
          {tab === 'Journal' && (
            <>
              <h3>Journal · {view.journal.length}</h3>
              <input
                type="search"
                value={search}
                aria-label="Search journal"
                placeholder="Search discoveries"
                onInput={(e) => setSearch(e.currentTarget.value)}
              />
              {entries.length === 0 && (
                <p>{view.journal.length ? 'No matching entries.' : 'Nothing learned yet.'}</p>
              )}
              <ul class="play__journal">
                {entries.map((entry, i) => (
                  <li key={i}>
                    <strong>{entry.title}</strong>
                    {entry.private && <span class="badge">Only you</span>}
                    <p>{entry.text}</p>
                  </li>
                ))}
              </ul>
              {view.handouts.length > 0 && <h4>Handouts</h4>}
              {view.handouts.map((h) => (
                <div class="adventure-row" key={h.id}>
                  {h.title}
                  {h.private && <span class="badge">Only you</span>}
                  <button
                    type="button"
                    class="chip"
                    aria-label={'Read ' + h.title}
                    onClick={() => handouts.show(h.id)}
                  >
                    Read
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === 'Travel' && (
            <>
              <h3>Known places</h3>
              <p>
                {view.encounter
                  ? 'Use combat movement during a fight.'
                  : 'Travel follows known paths. Closed doors still block the way.'}
              </p>
              {view.location.map.regions.map((r) => (
                <div class="adventure-row" key={r.id}>
                  {r.name}
                  {r.id === here ? (
                    <small>You are here</small>
                  ) : (
                    <button
                      type="button"
                      class="chip"
                      aria-label={'Travel to ' + r.name}
                      disabled={!!view.encounter || !!play.blocked.value}
                      onClick={() => play.travel(r.id)}
                    >
                      Go
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {['Inventory', 'Equipment', 'Spells'].includes(tab) && (
            <small>
              {play.draft.value.trim()
                ? 'Finish your current action before drafting another.'
                : 'Actions go into the text box for review.'}
            </small>
          )}
        </div>
      )}
    </section>
  );
}

/** Only attacks the session actually offers are actionable here. No local
 * rolls, slot spending or guesses based on names on the character sheet. */
function AttackBook({ combat, close }: { combat: CombatModel; close: () => void }) {
  const encounter = combat.encounter.value;
  if (!encounter) return null;
  if (!combat.yourTurn.value) return <p>{combat.status.value}</p>;
  if (encounter.turn?.actionUsed) return <p>Action spent. Move or end your turn.</p>;
  return (
    <section aria-label="Weapon attacks">
      <h3>Weapon attacks</h3>
      <p>Choose a target under a weapon to roll its attack.</p>
      {encounter.attacks.map((weapon) => (
        <div class="combat__weapon" key={weapon.attackId}>
          <strong>
            {weapon.name} {signed(weapon.attackBonus)}
          </strong>
          <small>
            {weapon.damage} ·{' '}
            {weapon.type === 'melee'
              ? 'Reach ' + (weapon.reachFeet ?? 5) + ' ft'
              : 'Range ' + weapon.range?.normal + '/' + weapon.range?.long + ' ft'}
          </small>
          <div class="play__chips">
            {combat.rows.value.map((row, i) => {
              if (row.side !== 'foes' || row.status !== 'fighting') return null;
              const problem = reachHint(weapon, row.feet);
              const label =
                row.name +
                ' · ' +
                (i + 1) +
                (row.feet === undefined ? '' : ' · ' + row.feet + ' ft');
              return (
                <button
                  key={row.creatureId}
                  type="button"
                  class="chip chip--target"
                  disabled={!!problem}
                  title={problem}
                  aria-label={
                    weapon.name + ' attack against ' + label + (problem ? ' · Out of reach' : '')
                  }
                  onClick={() => {
                    combat.chooseAttack(weapon.attackId);
                    combat.attack(row.creatureId, weapon.attackId);
                    close();
                  }}
                >
                  {label}
                  {problem && ' · Out of reach'}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
