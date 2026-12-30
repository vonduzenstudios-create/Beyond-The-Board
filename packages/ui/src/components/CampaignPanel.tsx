import { useEffect, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_ROLL_TIMEOUT_SECONDS,
  DIFFICULTY_DC_SHIFT,
  type CampaignSettings,
} from '@btb/rules';
import { campaignChanges, campaignDraft, type CampaignEditor } from '../view-models/campaign';

const difficultyNames: Record<CampaignSettings['difficulty'], string> = {
  story: 'Story',
  normal: 'Normal',
  hard: 'Hard',
  brutal: 'Brutal',
};
const visibilityNames: Record<CampaignSettings['dcVisibility'], string> = {
  'always-visible': 'Always show',
  'always-hidden': 'Always hide',
  'gm-discretion': 'Let Aldric decide',
};

export function CampaignPanel({ editor, back }: { editor: CampaignEditor; back: () => void }) {
  const { defaults, overrides, locked } = editor;
  const [draft, setDraft] = useState(() => campaignDraft(overrides));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const next = campaignChanges(overrides, draft);
  const timeout = defaults.rollTimeoutSeconds;
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="campaign-title">
      <form
        class="gm-select campaign"
        onSubmit={(event) => {
          event.preventDefault();
          if (editor.apply(draft)) back();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            back();
          }
        }}
      >
        <header class="gm-select__header">
          <h1 id="campaign-title" ref={heading} tabIndex={-1}>
            Campaign settings
          </h1>
          <p>
            These choices apply to the whole table. Leave them at Aldric’s defaults or change the
            checks and rolls that follow.
          </p>
        </header>
        <div class="campaign__body">
          {locked && <p role="status">{locked}</p>}
          <fieldset disabled={!!locked}>
            <label>
              Check difficulty
              <select
                value={draft.difficulty}
                onChange={(e) => setDraft({ ...draft, difficulty: e.currentTarget.value })}
              >
                <option value="">Default · {difficultyNames[defaults.difficulty]}</option>
                {Object.entries(difficultyNames).map(([id, name]) => {
                  const shift = DIFFICULTY_DC_SHIFT[id as CampaignSettings['difficulty']];
                  return (
                    <option key={id} value={id}>
                      {name} · {shift === 0 ? 'No change' : (shift > 0 ? '+' : '') + shift + ' DC'}
                    </option>
                  );
                })}
              </select>
            </label>
            <p>Changes the target number, or Difficulty Class (DC), for authored checks.</p>
            <label>
              Difficulty Class visibility
              <select
                value={draft.dcVisibility}
                onChange={(e) => setDraft({ ...draft, dcVisibility: e.currentTarget.value })}
              >
                <option value="">Default · {visibilityNames[defaults.dcVisibility]}</option>
                {Object.entries(visibilityNames).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Automatic roll timer
              <select
                value={
                  draft.seconds === null ? 'default' : draft.seconds === 'off' ? 'off' : 'custom'
                }
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setDraft({
                    ...draft,
                    seconds:
                      value === 'default'
                        ? null
                        : value === 'off'
                          ? 'off'
                          : String(timeout || DEFAULT_ROLL_TIMEOUT_SECONDS),
                  });
                }}
              >
                <option value="default">Default · {timeout ? timeout + ' seconds' : 'Off'}</option>
                <option value="off">Off</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            {draft.seconds !== null && draft.seconds !== 'off' && (
              <label>
                Seconds before rolling
                <input
                  type="number"
                  min="1"
                  max="900"
                  step="1"
                  required
                  value={draft.seconds}
                  aria-invalid={!next}
                  onInput={(e) => setDraft({ ...draft, seconds: e.currentTarget.value })}
                />
              </label>
            )}
            <p>
              {draft.seconds === 'off' || (draft.seconds === null && !timeout)
                ? 'The overall time limit for a ruling still applies.'
                : 'When the timer expires, the session rolls for the player.'}
            </p>
            {!next && <p role="alert">Enter a whole number from 1 to 900, or choose Off.</p>}
            <button
              type="button"
              class="button button--small button--ghost"
              onClick={() => setDraft(campaignDraft({}))}
            >
              Restore these defaults
            </button>
          </fieldset>
        </div>
        <footer class="gm-select__footer">
          <button type="button" class="button button--ghost" onClick={back}>
            Cancel
          </button>
          <button type="submit" class="button" disabled={!!locked || !next?.changed}>
            Apply settings
          </button>
        </footer>
      </form>
    </div>
  );
}
