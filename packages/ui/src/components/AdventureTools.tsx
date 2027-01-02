import {
  combatSpellRule,
  COMMAND_WORDS,
  ENERGY_TYPES,
  RESISTANCE_TYPES,
  SkillSchema,
  skillName,
} from '@btb/rules';
import type { PlayerView, CombatSpell } from '@btb/protocol';
import { landingLabels } from '../view-models/compass';
import { RestPanel, CompanionPanel } from './Camp';
import { ExhaustionPanel } from './Recovery';
import { ExtendedSpells } from './ExtendedSpells';
import { WeaponChoices } from './CombatPanel';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signed, type CharacterSheet } from '../view-models/character';
import {
  aidHint,
  healingHint,
  foesOnlyArea,
  spellSide,
  weaponRestriction,
  spellTargetHint,
  spellSaveHint,
  groupCastPreview,
  attackTargetHint,
  attackerHint,
  areaTargetHint,
  areaTargetName,
  shieldHint,
  replacementHint,
  masteryHint,
  masteryName,
  sneakText,
  castCommand,
  spellProblem,
  usesMagicInitiate,
  type CombatModel,
} from '../view-models/combat';
import type { HandoutReader } from '../view-models/adventure';
import {
  adventureShortcut,
  shortcutForPanel,
  currentRegion,
  travelGround,
  nearbyBearing,
  nearbyGuide,
  spellBearing,
  objectsHere,
  heldKeys,
  type PlayModel,
} from '../view-models/play';
import { ResourceTrackerView } from './ResourceTrackerView';
import { EventReview } from './EventReview';
import { ConversationHistory } from './ConversationHistory';
import { PackContents } from './PackContents';
import { PartyPanel } from './PartyPanel';
import type { UiState } from '../view-models/ui-state';
import { JournalNotes } from './JournalNotes';
import { QuestJournal } from './QuestJournal';

/** Keep an identity, never a cached name, description or position. */
type DirectionPin = { scope: string; kind: 'person' | 'object'; id: string };
function pinnedDirection(
  view: PlayerView,
  actor: string | undefined,
  pin: DirectionPin | undefined,
  facing: UiState['walkFacing'] | undefined,
) {
  if (!pin || !actor) return;
  const entry =
    pin.kind === 'person'
      ? view.creatures.find((c) => c.entityId === pin.id && c.entityId !== actor)
      : view.objects.find((o) => o.id === pin.id && !o.carriedBy);
  if (!entry) return;
  const compass = facing?.value;
  const bearing = nearbyBearing(
    view,
    actor,
    compass?.actor === actor ? compass.heading : undefined,
  )?.(entry);
  if (!bearing) return;
  const { heading, label } = bearing;
  const turn = compass?.actor === actor ? compass.face : undefined;
  return {
    name: entry.name,
    bearing: label,
    face: heading && turn ? () => turn(view, actor, heading) : undefined,
  };
}

interface Props {
  view: PlayerView;
  play: PlayModel;
  character: CharacterSheet | undefined;
  combat: CombatModel | undefined;
  handouts: HandoutReader;
  shortcutsPaused?: boolean;
  facing?: UiState['walkFacing'];
}

export function AdventureTools({
  view,
  play,
  character,
  handouts,
  combat,
  shortcutsPaused,
  facing,
}: Props) {
  const [tab, setTab] = useState('');
  const tools = useRef<HTMLElement>(null);
  const shortcutFocus = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const requested = shortcutFocus.current;
    shortcutFocus.current = undefined;
    if (!requested) return;
    // Explicit shortcut toggles alone own focus. Closing for a roll,
    // clicking a control or refreshing the view must not take it back.
    if (tab === requested) {
      tools.current?.querySelector<HTMLElement>('[data-adventure-panel]')?.focus();
    } else if (!tab) {
      tools.current
        ?.querySelector<HTMLButtonElement>(
          '[aria-keyshortcuts="' + shortcutForPanel(requested) + '"]',
        )
        ?.focus();
    }
  }, [tab]);
  const fighting = !!view.encounter;
  const roll = view.encounter?.roll?.rollId;
  // Finish closing the previous roll's panels before a new key can
  // open one on this turn, even when the next paint is delayed.
  useLayoutEffect(() => setTab(''), [fighting, roll]);
  useLayoutEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const next = adventureShortcut(event.key, fighting);
      if (
        !next ||
        shortcutsPaused ||
        handouts.current.value ||
        event.isComposing ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.defaultPrevented ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches('input,textarea,select')))
      )
        return;
      event.preventDefault();
      shortcutFocus.current = next;
      setTab((old) => (old === next ? '' : next));
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [shortcutsPaused, handouts, fighting]);
  const [review, setReview] = useState<
    'notes' | 'quests' | 'personal' | 'dice' | 'combat' | 'conversation' | 'events'
  >('notes');
  useEffect(() => {
    if (tab !== 'Journal' || (!view.you.isHost && review === 'events')) setReview('notes');
  }, [tab, view.you.isHost, review]);
  const details = character?.details;
  const wearer = view.creatures.find(
    (c) => c.entityId === character?.entityId && c.controlledBy === view.you.playerId,
  );
  const actor = play.actorId.value;
  const camp = view.camps?.find((c) => c.characterId === actor);
  const camper =
    camp &&
    view.creatures.find(
      (c) => c.entityId === camp.characterId && c.controlledBy === view.you.playerId,
    );
  const companion = view.companions?.find((c) => c.characterId === actor);
  const book = view.extendedBooks?.find((b) => b.characterId === actor);
  const tracker = play.tracker.value;
  const here = currentRegion(view, actor);
  const scope = JSON.stringify([
    view.sessionId,
    view.adventureId,
    view.you.playerId,
    actor,
    view.location?.id,
    here,
  ]);
  const [pin, remember] = useState<DirectionPin>();
  const current = pin?.scope === scope && here ? pin : undefined;
  const landmark = pinnedDirection(view, actor, current, facing);
  const face = landmark?.face;
  useEffect(() => {
    if (!face || shortcutsPaused) return;
    const facePin = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'p' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        handouts.current.value ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches('input,textarea,select')))
      )
        return;
      event.preventDefault();
      face();
    };
    window.addEventListener('keydown', facePin);
    return () => window.removeEventListener('keydown', facePin);
  }, [face, shortcutsPaused, handouts]);
  const invalid = !!pin && !landmark;
  useEffect(() => {
    if (invalid) remember((old) => (old === pin ? undefined : old));
  }, [pin, invalid]);
  const carried = view.objects.filter((o) => actor && o.carriedBy === actor);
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
  const pinControl = (kind: DirectionPin['kind'], id: string, name: string) => (
    <button
      type="button"
      class="chip"
      aria-label={'Pin direction to ' + name}
      aria-pressed={!!landmark && current?.kind === kind && current.id === id}
      onClick={() =>
        remember(current?.kind === kind && current.id === id ? undefined : { scope, kind, id })
      }
    >
      Pin direction
    </button>
  );
  const travelFacing = tab === 'Travel' ? facing?.value : undefined;
  const terrain =
    tab === 'Travel'
      ? travelGround(
          view,
          actor,
          travelFacing && travelFacing.actor === actor ? travelFacing.heading : undefined,
        )
      : undefined;
  const tabs = [
    'Inventory',
    'Equipment',
    ...(fighting ? ['Spellbook'] : details?.spellcasting.length ? ['Spells'] : []),
    ...(camp ||
    (view.you.isHost && !fighting && view.creatures.some((c) => c.controlledBy && c.exhaustion))
      ? ['Rest']
      : []),
    'Party',
    'Journal',
    'Nearby',
    'Travel',
  ];
  return (
    <section class="adventure-tools" aria-label="Adventure tools" ref={tools}>
      <div class="adventure-nav">
        {tabs.map((name) => {
          const key = shortcutForPanel(name);
          return (
            <button
              key={name}
              type="button"
              class="chip"
              aria-expanded={tab === name}
              aria-keyshortcuts={key}
              title={key ? name + ' (' + key + ')' : undefined}
              onClick={() => setTab(tab === name ? '' : name)}
            >
              {name}
            </button>
          );
        })}
      </div>
      {landmark && (
        <div class="nearby-pin" role="group" aria-label="Pinned direction">
          <span>
            <strong>{landmark.name}</strong> · {landmark.bearing}
          </span>
          {face && (
            <button
              class="chip"
              type="button"
              onClick={face}
              disabled={shortcutsPaused || !!handouts.current.value}
              aria-keyshortcuts="P"
            >
              P · Face pin
            </button>
          )}
          <button class="chip" type="button" onClick={() => remember(undefined)}>
            Clear direction
          </button>
        </div>
      )}
      {tab && (
        <div
          class="adventure-page"
          key={tab}
          role="group"
          aria-label={tab + ' panel'}
          tabIndex={-1}
          data-adventure-panel=""
        >
          {tab === 'Rest' && camp && combat && (
            <RestPanel
              key={camp.characterId + '-' + camp.pending?.restId}
              camp={camp}
              gear={camper?.gear}
              temporaryHp={camper?.temporaryHp}
              combat={combat}
              seq={view.seq}
            />
          )}
          {tab === 'Rest' && view.you.isHost && combat && (
            <ExhaustionPanel view={view} combat={combat} />
          )}
          {tab === 'Spells' && companion && combat && (
            <CompanionPanel companion={companion} combat={combat} view={view} />
          )}
          {tab === 'Inventory' && (
            <>
              <h3>In your possession</h3>
              {!carried.length && !heldKeys(view, actor).length && (
                <p>No adventure items carried.</p>
              )}
              <CarriedKeys view={view} actor={actor} />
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
                  <h3>Pack</h3>
                  {wearer?.recoverableAmmo && combat ? (
                    <button
                      type="button"
                      class="chip"
                      disabled={!!play.blocked.value}
                      onClick={() =>
                        combat.recoverAmmo({ seq: view.seq, characterId: wearer.entityId })
                      }
                    >
                      Recover ammunition · {wearer.recoverableAmmo} · Search 1 min
                    </button>
                  ) : null}
                  <p>
                    {details.coins}
                    {details.load &&
                      ' · ' + details.load.carriedLb + ' / ' + details.load.capacityLb + ' lb'}
                  </p>
                  {details.equipment
                    .filter((e) => !e.equipped)
                    .map((e, i) => (
                      <div class="adventure-row" key={i}>
                        {e.name} × {e.remaining ?? e.quantity * (e.bundleOf ?? 1)}
                        {e.contents && <small>{e.contents}</small>}
                        {e.remaining !== 0 && draft('Use', 'I use my ' + e.name + '.')}
                        <PackContents
                          entry={e}
                          action={
                            wearer && wearer.entityId === actor
                              ? (name) => draft('Use ' + name, 'I use my ' + name + '.')
                              : undefined
                          }
                        />
                      </div>
                    ))}
                </>
              )}
            </>
          )}
          {tab === 'Equipment' && (
            <>
              <h3>Equipment</h3>
              {wearer?.gear?.some((g) => g.cost) && (
                <p>
                  {wearer.canEquip
                    ? 'Wear or stow armor and shields after spending the listed time. Stow the current piece before replacing it.'
                    : 'Change armor and shields when free between fights.'}
                </p>
              )}
              {!details && <p>No equipment listed for this character.</p>}
              {details &&
                [true, false].map((worn) => (
                  <div key={String(worn)}>
                    <h4>{worn ? 'Equipped' : 'In pack'}</h4>
                    {details.equipment.map((e, i) => {
                      if (e.equipped !== worn) return null;
                      const gear = wearer?.gear?.[i];
                      const verb = worn ? 'Stow' : 'Wear';
                      return (
                        <div key={gear?.instanceId ?? i} class="adventure-row">
                          {e.name} × {e.remaining ?? e.quantity * (e.bundleOf ?? 1)}
                          {e.contents && <small>{e.contents}</small>}
                          {e.remaining === 0 ? null : gear?.cost && wearer && combat ? (
                            <button
                              type="button"
                              class="chip"
                              disabled={!wearer.canEquip || !!play.blocked.value}
                              aria-label={verb + ' ' + e.name + ' · ' + gear.cost}
                              onClick={() =>
                                combat.equip({
                                  seq: view.seq,
                                  characterId: wearer.entityId,
                                  item: { kind: 'item', instanceId: gear.instanceId },
                                  equipped: !gear.equipped,
                                })
                              }
                            >
                              {verb} · {gear.cost}
                            </button>
                          ) : (
                            draft(
                              worn ? 'Stow' : 'Ready',
                              'I ' + (worn ? 'stow' : 'ready') + ' my ' + e.name + '.',
                            )
                          )}
                          <PackContents entry={e} />
                        </div>
                      );
                    })}
                  </div>
                ))}
            </>
          )}
          {tab === 'Spellbook' &&
            combat &&
            combat.yourTurn.value &&
            !!view.encounter?.spells?.length && (
              <section aria-label="Combat spells">
                <h3>Combat spells</h3>
                <p>Choose a spell, then its target or effect. Casting pays the listed cost.</p>
                {view.encounter.spells.map((spell) => (
                  <SpellRow
                    key={view.encounter!.turn!.turnId + ':' + spell.source + ':' + spell.id}
                    spell={spell}
                    facing={facing}
                    combat={combat}
                    close={() => setTab('')}
                  />
                ))}
              </section>
            )}
          {tab === 'Spellbook' && combat && <AttackBook combat={combat} close={() => setTab('')} />}
          {tab === 'Spells' && combat && book && (
            <ExtendedSpells
              book={book}
              combat={combat}
              view={view}
              key={book.characterId}
              hp={play.partyHp.value}
            />
          )}
          {(tab === 'Spells' || tab === 'Spellbook') && !!details?.spellcasting.length && (
            <>
              <h3>Spell slots</h3>
              {tracker && (
                <ResourceTrackerView tracker={tracker} correct={play.correctResource} slotsOnly />
              )}
              <p>
                {fighting
                  ? 'Your full spell list is below. Only combat spells above can be cast here.'
                  : 'Use extended casting above when available. For other spells, draft a request and record any slot spent after the ruling.'}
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
                      {!fighting &&
                        !book?.spells.some((s) => s.name === spell.name) &&
                        draft('Draft', 'I cast ' + spell.name + ' ')}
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
          {tab === 'Party' && (
            <PartyPanel
              view={view}
              hp={play.partyHp.value}
              actor={actor}
              facing={facing}
              pinControl={(member) => pinControl('person', member.entityId, member.name)}
            />
          )}
          {tab === 'Journal' && (
            <>
              <div class="adventure-nav" role="group" aria-label="Journal view">
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'notes'}
                  onClick={() => setReview('notes')}
                >
                  Discoveries
                </button>
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'quests'}
                  onClick={() => setReview('quests')}
                >
                  Quests
                </button>
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'personal'}
                  onClick={() => setReview('personal')}
                >
                  Only you
                </button>
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'dice'}
                  onClick={() => setReview('dice')}
                >
                  Dice history
                </button>
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'combat'}
                  onClick={() => setReview('combat')}
                >
                  Combat log
                </button>
                <button
                  type="button"
                  class="chip"
                  aria-pressed={review === 'conversation'}
                  onClick={() => setReview('conversation')}
                >
                  Conversation history
                </button>
                {view.you.isHost && (
                  <button
                    type="button"
                    class="chip"
                    aria-pressed={review === 'events'}
                    onClick={() => setReview('events')}
                  >
                    Event review
                  </button>
                )}
              </div>
              {review === 'quests' ? (
                <QuestJournal
                  key={JSON.stringify([view.sessionId, view.adventureId, view.you.playerId])}
                  view={view}
                />
              ) : review === 'conversation' ? (
                <ConversationHistory
                  key={JSON.stringify([view.sessionId, view.adventureId, view.you.playerId])}
                  log={play.log.value}
                />
              ) : review === 'dice' ||
                review === 'combat' ||
                (review === 'events' && view.you.isHost) ? (
                <EventReview
                  key={JSON.stringify([view.sessionId, view.you.playerId, review])}
                  log={play.log.value}
                  mode={review}
                />
              ) : (
                <JournalNotes
                  key={JSON.stringify([
                    view.sessionId,
                    view.adventureId,
                    view.you.playerId,
                    review,
                  ])}
                  view={view}
                  handouts={handouts}
                  personal={review === 'personal'}
                />
              )}
            </>
          )}
          {tab === 'Nearby' && (
            <Nearby
              key={scope}
              pinControl={pinControl}
              view={view}
              actor={actor}
              here={here}
              facing={facing}
            />
          )}
          {tab === 'Travel' && (
            <>
              <h3>Known places</h3>
              <p>
                {view.attention
                  ? 'Movement is paused until the Game Master finishes.'
                  : view.encounter
                    ? 'Use combat movement during a fight.'
                    : 'Travel follows known paths. Closed doors still block the way.'}
              </p>
              {view.location.map.regions.map((r) => {
                const ground = terrain?.rows.get(r.key);
                const crossing = view.location.stairs?.find((s) => s.acrossMaps && s.via === r.id);
                return (
                  <div class="adventure-row" key={r.id}>
                    {crossing?.label ?? r.name}
                    {ground?.map(({ layer, label, nearest }) => (
                      <small class="travel__terrain" key={layer}>
                        <span>{label}</span>
                        {nearest && <span class="nearby__bearing"> · Nearest · {nearest}</span>}
                      </small>
                    ))}
                    {r.id === here && !crossing ? (
                      <small>You are here</small>
                    ) : (
                      <button
                        type="button"
                        class="chip"
                        aria-label={crossing?.label ?? 'Travel to ' + r.name}
                        disabled={!!view.attention || !!view.encounter || !!play.blocked.value}
                        onClick={() => play.travel(r.id)}
                      >
                        Go
                      </button>
                    )}
                  </div>
                );
              })}
              {!!terrain?.rows.size && (
                <small>
                  Directions use grid distance. Walls can change the route.
                  {terrain.hasCover
                    ? ' Cover can improve AC against ranged attacks and some Dexterity saves. Only the strongest bonus applies. Standing on a mark alone gives no bonus.'
                    : ''}
                </small>
              )}
            </>
          )}
          {tab === 'Equipment' && wearer?.gear?.some((g) => g.cost) ? (
            <small>
              Armor and shield changes apply immediately. Other actions go into the text box.
            </small>
          ) : (
            ['Inventory', 'Equipment', 'Spells'].includes(tab) && (
              <small>
                {play.draft.value.trim()
                  ? 'Finish your current action before drafting another.'
                  : 'Actions go into the text box for review.'}
              </small>
            )
          )}
        </div>
      )}
    </section>
  );
}

/** Use the same disclosed names as inspection. No template or room catalog lookup. */
function Nearby({
  view,
  actor,
  here,
  facing,
  pinControl,
}: {
  facing: Props['facing'];
  pinControl: (kind: DirectionPin['kind'], id: string, name: string) => ComponentChildren;
  view: PlayerView;
  actor: string | undefined;
  here: string | undefined;
}) {
  const area = here && view.location.map.regions.find((r) => r.id === here);
  if (!area || !actor) return <p>No known area for this character.</p>;
  const creatures = view.creatures.filter(
    (c) => c.entityId !== actor && currentRegion(view, c.entityId) === here,
  );
  const objects = objectsHere(view, actor).filter((o) => !o.carriedBy);
  const compass = facing?.value;
  const guide = nearbyGuide(view, actor, compass?.actor === actor ? compass.heading : undefined);
  const direction = (entry: PlayerView['objects'][number] | PlayerView['creatures'][number]) => {
    const text = guide?.(entry);
    return text && <small class="nearby__bearing"> · {text}</small>;
  };
  return (
    <section class="nearby" aria-label="Known surroundings">
      <h3>{area.name}</h3>
      <small>
        Known in this area. Inspecting a description takes no action. Compass distances are grid
        estimates. Walls and terrain can change the route.
      </small>
      {creatures.length > 0 && <h4>People and creatures</h4>}
      {creatures.map((c) => (
        <details key={'person-' + c.entityId}>
          <summary>
            {c.name}
            {c.down ? ' · Down' : ''}
            {direction(c)}
          </summary>
          <p>{c.description || 'No further description.'}</p>
          {pinControl('person', c.entityId, c.name)}
        </details>
      ))}
      {objects.length > 0 && <h4>Objects and exits</h4>}
      {objects.map((o) => (
        <details key={'object-' + o.id}>
          <summary>
            {o.name}
            {o.kind === 'door' && o.use !== 'passage' ? ' · ' + o.state : ''}
            {direction(o)}
          </summary>
          <p>{o.description || 'No further description.'}</p>
          {pinControl('object', o.id, o.name)}
        </details>
      ))}
      {!creatures.length && !objects.length && <p>No other creatures or objects listed here.</p>}
    </section>
  );
}

function CarriedKeys({ view, actor }: { view: PlayerView; actor: string | undefined }) {
  const keys = heldKeys(view, actor);
  if (!keys.length) return null;
  const matches = view.objects.filter((o) => keys.includes(o.id));
  const unknown = keys.length - matches.length;
  return (
    <section aria-label="Carried keys">
      <h4>Keys</h4>
      {matches.map((o) => (
        <div key={o.id} class="adventure-row">
          <span>Key to {o.name}</span>
          <small>{o.state}</small>
        </div>
      ))}
      {unknown > 0 && (
        <small>
          {unknown} {unknown === 1 ? 'key' : 'keys'} · Lock outside this view
        </small>
      )}
    </section>
  );
}

function SpellRow({
  combat,
  spell,
  close,
  facing,
}: {
  facing: Props['facing'];
  combat: CombatModel;
  spell: CombatSpell;
  close: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Undefined follows the initial offer. Null requires an explicit new
  // choice, even if the same level returns in a later projection.
  const [selected, setSelected] = useState<number | null | undefined>(undefined);
  const [picks, setPicks] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const encounter = combat.encounter.value!;
  const turn = encounter.turn!;
  const levels = spell.slots;
  const usesLevel = spell.level > 0 && !spell.repeat && spell.kind !== 'shield';
  const expired = usesLevel && typeof selected === 'number' && !levels.includes(selected);
  const needsLevel = usesLevel && (selected === null || expired);
  useLayoutEffect(() => {
    if (expired) {
      setSelected(null);
      setPicks([]);
    }
  }, [expired]);
  const initial = levels.includes(spell.level) ? spell.level : (levels[0] ?? spell.level);
  const level = usesLevel && !needsLevel ? (selected ?? initial) : initial;
  const problem = spellProblem(spell, turn, level) ?? (needsLevel ? 'Choose a slot.' : undefined);
  const preview = combat.areaPreview.value;
  const area = preview?.spell === spell ? preview : undefined;
  const shortcut = open && !problem ? foesOnlyArea(spell, encounter) : undefined;
  const landing = area?.landing;
  const choice = landing ?? area?.direction;
  const compass = open && choice ? facing?.value : undefined;
  const view = compass && combat.tableView.value;
  const actor = turn.creatureId;
  const landingLabel =
    open && !problem && spell.destinations
      ? landingLabels(combat.tableView.value!, actor)
      : undefined;
  const look = compass?.actor === actor ? compass.face : undefined;
  const bearing =
    view && choice && compass && look && !view.pausedByHost && view.you.characterIds[0] === actor
      ? spellBearing(view, actor, compass.heading, choice)
      : undefined;
  // The first selection can arrive before paint. A closed row must
  // never clear the preview that its newly opened controls just made.
  useLayoutEffect(() => {
    if (!open || problem || (!spell.areas && !spell.destinations)) return;
    return () => combat.previewArea(spell);
  }, [spell, combat, open, problem]);
  const [split, setSplit] = useState(false);
  const [word, setWord] = useState(
    spell.id === 'blindness-deafness'
      ? 'blinded'
      : spell.id === 'guidance'
        ? 'perception'
        : spell.kind === 'command'
          ? 'halt'
          : spell.id === 'protection-from-energy'
            ? 'fire'
            : 'piercing',
  );
  const choices =
    spell.id === 'blindness-deafness'
      ? ['blinded', 'deafened']
      : spell.id === 'guidance'
        ? SkillSchema.options
        : spell.kind === 'command'
          ? COMMAND_WORDS
          : spell.id === 'protection-from-energy'
            ? ENERGY_TYPES
            : spell.kind === 'resistance'
              ? RESISTANCE_TYPES
              : [];
  const rule = combatSpellRule(spell.id, level, 1);
  const count = rule?.rays ?? rule?.extra;
  const max = split && count ? count : (rule?.limit ?? 1);
  const multi = max > 1;
  const group =
    open && multi && picks.length
      ? groupCastPreview(
          combat.tableView.value!,
          spell,
          level,
          picks,
          choices.length ? word : undefined,
        )
      : undefined;
  const cast = (
    id?: string,
    detail?: string,
    destination?: { col: number; row: number },
    viaFamiliar = false,
  ) => {
    if (problem || combat.encounter.peek() !== encounter) return;
    combat.act(
      castCommand(turn, spell, level, id, {
        ...(multi && !viaFamiliar ? { targets: picks } : {}),
        ...(viaFamiliar ? { viaFamiliar: true } : {}),
        ...(detail ? { detail } : {}),
        ...(destination ? { destination } : {}),
      }),
    );
    close();
  };
  const name = (id: string) => areaTargetName(combat.tableView.value, id);
  if (spell.kind === 'shield')
    return (
      <div class="combat__weapon">
        <button
          type="button"
          class="chip"
          aria-pressed={!!turn.shieldAuto}
          disabled={!levels.length && !turn.shieldAuto}
          onClick={() => {
            if (combat.encounter.peek() !== encounter) return;
            combat.act({
              type: 'CombatAction',
              payload: { action: 'shield-auto', characterId: turn.creatureId, turnId: turn.turnId },
            });
          }}
        >
          Shield · {turn.shieldAuto ? 'Automatic' : 'Off'}
        </button>
        <small>{shieldHint(encounter, spell)}</small>
      </div>
    );
  const summary =
    spell.repeat || level === spell.level
      ? spell.summary
      : combatSpellRule(spell.id, level, 1)?.summary;
  return (
    <div class="combat__weapon">
      <div class="play__chips">
        <button
          type="button"
          class="chip"
          aria-expanded={open && !problem}
          disabled={!!problem}
          onClick={() => {
            if (!open && usesLevel) setSelected(level);
            setOpen(!open);
          }}
        >
          {spell.name}
        </button>
        {spell.repeat ? (
          'Level ' + level
        ) : spell.level === 0 ? (
          'Cantrip'
        ) : levels.length ? (
          <select
            aria-label={spell.name + ' slot'}
            value={needsLevel ? '' : String(level)}
            onChange={(e) => {
              setSelected(Number(e.currentTarget.value));
              setPicks([]);
            }}
          >
            {needsLevel && (
              <option value="" disabled>
                Choose a level
              </option>
            )}
            {levels.map((n) => (
              <option key={n} value={String(n)}>
                Level {n}
              </option>
            ))}
          </select>
        ) : (
          'Out of slots'
        )}
        <small>
          {spell.kind === 'lengthy' ? 'Extended casting' : spell.bonus ? 'Bonus Action' : 'Action'}
          {!spell.repeat && ' · ' + spell.rangeFeet + ' ft'}
        </small>
      </div>
      {needsLevel && (
        <small role="alert">
          {spell.name} slot changed.{' '}
          {levels.length ? 'Choose the level and targets again.' : 'Targets cleared.'}
        </small>
      )}
      <small>
        {needsLevel ? spell.summary : summary}
        {spellSaveHint(spell)}
        {!needsLevel && usesMagicInitiate(spell, level) && ' · Magic Initiate · no slot'}
        {spell.concentration && ' · Concentration'}
        {replacementHint(turn, spell)}
        {problem ? ' · ' + problem : ''}
      </small>
      {open && !problem && (
        <div class="play__chips" role="group" aria-label={spell.name + ' targets'}>
          {shortcut && (
            <button
              type="button"
              class="chip"
              aria-pressed={area?.direction === shortcut.direction}
              onClick={() =>
                combat.previewArea(
                  spell,
                  area?.direction === shortcut.direction ? undefined : shortcut.direction,
                )
              }
            >
              Preview foes only · {shortcut.targets.length}{' '}
              {shortcut.targets.length === 1 ? 'foe' : 'foes'} · {shortcut.direction}
            </button>
          )}
          {spell.areas?.map((a) => (
            <button
              type="button"
              class="chip"
              key={a.direction}
              aria-pressed={area?.direction === a.direction}
              onClick={() =>
                combat.previewArea(spell, area?.direction === a.direction ? undefined : a.direction)
              }
            >
              {a.direction} ·{' '}
              {a.targets
                .map((id) => name(id) + areaTargetHint(encounter, spell, a, id))
                .join(', ') || 'Empty'}
            </button>
          ))}
          {view && area && bearing && look && (
            <button
              type="button"
              class="chip"
              title="Turn toward the preview without casting"
              onClick={() => {
                if (
                  facing?.peek() === compass &&
                  combat.tableView.peek() === view &&
                  combat.yourTurn.peek() === actor &&
                  combat.areaPreview.peek() === area
                )
                  look(view, actor, bearing.heading);
              }}
            >
              Face preview · {bearing.heading} · {bearing.relative}
            </button>
          )}
          {spell.areas &&
            (area ? (
              <>
                <small role="status">
                  {area.direction}
                  {area.spell.areas?.find((a) => a.direction === area.direction)?.cells
                    ? ' · ' + area.cells.length + (area.cells.length === 1 ? ' square' : ' squares')
                    : ''}
                  {area.allies.length
                    ? ' · Allies in blast · ' + area.allies.map(name).join(', ')
                    : ''}
                </small>
                <button
                  type="button"
                  class="chip"
                  disabled={!area.targets.length}
                  onClick={() => cast(undefined, area.direction)}
                >
                  Cast {spell.name} {area.direction}
                </button>
              </>
            ) : (
              <small>
                {spell.kind === 'sphere'
                  ? 'Choose a combatant’s square to preview ' +
                    spell.name +
                    '. The caster can be caught in the blast.' +
                    (spell.id === 'shatter' ? ' Only creatures take damage here.' : '')
                  : 'Choose a direction to preview the blast.'}
              </small>
            ))}
          {spell.destinations && landingLabel && (
            <>
              <label>
                Column, row · distance · direction
                <select
                  aria-label="Misty Step destination"
                  value={landing ? landing.col + ',' + landing.row : ''}
                  onChange={(e) => {
                    const key = e.currentTarget.value;
                    combat.previewArea(
                      spell,
                      spell.destinations?.find((d) => d.col + ',' + d.row === key),
                    );
                  }}
                >
                  <option value="">Pick a square</option>
                  {spell.destinations.map((d) => (
                    <option value={d.col + ',' + d.row} key={d.col + ',' + d.row}>
                      {landingLabel(d)}
                    </option>
                  ))}
                </select>
              </label>
              <small role="status">
                {landing
                  ? 'Misty Step landing · ' + landingLabel(landing) + ' · Level ' + level
                  : spell.destinations.length
                    ? 'Choose a square to preview your landing.'
                    : 'No available landing square.'}
              </small>
              <button
                type="button"
                class="chip"
                disabled={!landing}
                onClick={() => {
                  if (landing) cast(undefined, undefined, { col: landing.col, row: landing.row });
                }}
              >
                Teleport
              </button>
            </>
          )}
          {!!choices.length && (
            <select
              value={word}
              aria-label={
                spell.id === 'guidance'
                  ? 'Guidance skill'
                  : spell.id === 'blindness-deafness'
                    ? 'Choose condition'
                    : spell.kind === 'command'
                      ? 'Command word'
                      : 'Damage type'
              }
              onChange={(e) => setWord(e.currentTarget.value)}
            >
              {choices.map((c) => (
                <option key={c} value={c}>
                  {spell.id === 'guidance' ? skillName(SkillSchema.parse(c)) : c}
                </option>
              ))}
            </select>
          )}
          {!!count && (
            <button
              type="button"
              class="chip"
              aria-pressed={split}
              onClick={() => {
                setSplit(!split);
                setPicks([]);
              }}
            >
              {split ? 'Use one target' : 'Split ' + (rule?.rays ? 'rays' : 'darts')}
            </button>
          )}
          {multi && (
            <>
              <small aria-live="polite">
                {split ? 'Assign each hit' : 'Choose up to ' + max} · {picks.length}/{max}{' '}
                {group?.label}
              </small>
              <button
                type="button"
                class="chip"
                disabled={!picks.length}
                onClick={() => setPicks(picks.slice(0, -1))}
              >
                Undo
              </button>
              <button
                type="button"
                class="chip"
                disabled={
                  !group?.available || (split && picks.length !== max) || picks.length > max
                }
                onClick={() => cast(picks[0], choices.length ? word : undefined)}
              >
                Cast {spell.name}
              </button>
            </>
          )}
          {spell.kind === 'ruling' && (
            <>
              <small>
                Describe the effect for Aldric to rule on. This spends your Magic action when
                resolved. It cannot move pieces or change the map.
              </small>
              <input
                aria-label={spell.name + ' effect'}
                maxLength={120}
                placeholder="What do you want to do?"
                value={description}
                onInput={(e) => setDescription(e.currentTarget.value)}
              />
              <button
                type="button"
                class="chip"
                disabled={!description.trim()}
                onClick={() => cast(undefined, description.trim())}
              >
                Cast {spell.name}
              </button>
            </>
          )}
          {spell.kind !== 'ruling' &&
            !spell.destinations &&
            !spell.areas &&
            combat.rows.value.map((row, i) => {
              if (
                (spell.id === 'mirror-image' && row.creatureId !== turn.creatureId) ||
                row.side !== spellSide(spell) ||
                row.status === 'fled' ||
                (spellSide(spell) !== 'party' && row.status !== 'fighting')
              )
                return null;
              const far = spell.targets
                ? !spell.targets.includes(row.creatureId)
                : row.feet !== undefined && row.feet > spell.rangeFeet;
              if (spell.id === 'spare-the-dying' && far) return null;
              const aid = aidHint(combat.tableView.value, spell, row.creatureId, level);
              const label =
                row.name +
                ' · ' +
                (i + 1) +
                (row.feet !== undefined ? ' · ' + row.feet + ' ft' : '') +
                (far
                  ? ''
                  : (aid?.label ??
                    healingHint(combat.tableView.value, spell, row.creatureId) ??
                    spellTargetHint(
                      encounter,
                      spell,
                      level,
                      row,
                      split && rule?.rays ? picks : [],
                    )));
              const viaAvailable = spell.familiarTargets?.includes(row.creatureId);
              if (viaAvailable && !multi) {
                const routes = spell.directTargets?.includes(row.creatureId)
                  ? [false, true]
                  : [true];
                return (spell.cures?.[row.creatureId] ?? [undefined]).flatMap((condition) =>
                  routes.map((via) => (
                    <button
                      type="button"
                      key={row.creatureId + condition + via}
                      class="chip chip--target"
                      onClick={() =>
                        cast(
                          row.creatureId,
                          condition ?? (choices.length ? word : undefined),
                          undefined,
                          via,
                        )
                      }
                    >
                      {condition ? 'End ' + condition + ' · ' : ''}
                      {label}
                      {via ? ' · Via familiar · Reaction' : ' · Direct'}
                    </button>
                  )),
                );
              }
              if (spell.cures)
                return spell.cures[row.creatureId]?.map((condition) => (
                  <button
                    type="button"
                    key={row.creatureId + condition}
                    class="chip chip--target"
                    onClick={() => cast(row.creatureId, condition)}
                  >
                    End {condition} · {label}
                  </button>
                ));
              const familiarOnly = viaAvailable && !spell.directTargets?.includes(row.creatureId);
              const direct = (
                <button
                  type="button"
                  key={row.creatureId}
                  class="chip chip--target"
                  title={aid?.problem}
                  disabled={
                    far ||
                    !!aid?.problem ||
                    (multi && (picks.length >= max || (!split && picks.includes(row.creatureId))))
                  }
                  aria-label={(multi ? 'Select ' : 'Cast ') + spell.name + ' on ' + label}
                  onClick={() => {
                    if (multi) setPicks([...picks, row.creatureId]);
                    else cast(row.creatureId, choices.length ? word : undefined);
                  }}
                >
                  {label}
                  {far ? ' · Out of range or blocked' : ''}
                </button>
              );
              if (!viaAvailable) return direct;
              return [
                ...(familiarOnly ? [] : [direct]),
                <button
                  type="button"
                  key={'via-' + row.creatureId}
                  class="chip chip--target"
                  disabled={picks.length > 0}
                  onClick={() => cast(row.creatureId, undefined, undefined, true)}
                >
                  Cast {spell.name} on {label} · Via familiar only · Reaction
                </button>,
              ];
            })}
        </div>
      )}
    </div>
  );
}

/** Only attacks the session actually offers are actionable here. No local
 * rolls, slot spending or guesses based on names on the character sheet. */
function AttackBook({ combat, close }: { combat: CombatModel; close: () => void }) {
  const encounter = combat.encounter.value;
  if (!encounter) return null;
  if (!combat.yourTurn.value) return <p>{combat.status.value}</p>;
  if (
    encounter.turn?.actionUsed &&
    encounter.turn.extraAttacks &&
    !encounter.attacks.some((a) => a.extraAttack || a.offhand)
  )
    return (
      <p>
        Extra Attack ready. Use an unarmed strike. Loading prevents another shot with that weapon.
      </p>
    );
  if (encounter.turn?.actionUsed && !encounter.attacks.some((a) => a.extraAttack || a.offhand))
    return <p>Action spent.</p>;
  const attacker = attackerHint(encounter);
  return (
    <section aria-label="Weapon attacks">
      <h3>Weapon attacks</h3>
      <p>Choose a target under a weapon to roll its attack.</p>
      {encounter.attacks
        .filter((w) => !encounter.turn?.actionUsed || w.extraAttack || w.offhand)
        .map((weapon) => (
          <div class="combat__weapon" key={weapon.attackId}>
            <strong>
              {weapon.name} {signed(weapon.attackBonus)}
              {weapon.ammunition && ' · Ammo ' + weapon.ammunition.left}
            </strong>
            <WeaponChoices combat={combat} weapon={weapon} book />
            {masteryHint(weapon) && (
              <label class="play__small">
                <input
                  type="checkbox"
                  aria-label={'Use ' + masteryName(weapon) + ' with ' + weapon.name}
                  checked={combat.masteryId.value === weapon.attackId}
                  onChange={(e) =>
                    combat.chooseMastery(e.currentTarget.checked ? weapon.attackId : undefined)
                  }
                />{' '}
                {masteryHint(weapon)}
              </label>
            )}
            <small>
              {weapon.offhand && (weapon.nick ? 'Nick · ' : 'Bonus attack · ')}
              {combat.gripId.value === weapon.attackId
                ? weapon.twoHandedDamage
                : weapon.damage} ·{' '}
              {weapon.type === 'melee'
                ? 'Reach ' + (weapon.reachFeet ?? 5) + ' ft'
                : 'Range ' + weapon.range?.normal + '/' + weapon.range?.long + ' ft'}
            </small>
            <div class="play__chips">
              {combat.rows.value.map((row, i) => {
                if (row.side !== 'foes' || row.status !== 'fighting') return null;
                const restriction = weaponRestriction(weapon, row.feet, row.creatureId);
                const problem = restriction?.problem;
                const hint = restriction
                  ? ' · ' + restriction.problemLabel
                  : sneakText(weapon, row, combat.cunning.value) +
                    attackTargetHint(weapon, row) +
                    attacker;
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
                    aria-label={weapon.name + ' attack against ' + label + hint}
                    onClick={() => {
                      combat.chooseAttack(weapon.attackId);
                      combat.attack(row.creatureId, weapon.attackId);
                      close();
                    }}
                  >
                    {label}
                    {hint}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
    </section>
  );
}
