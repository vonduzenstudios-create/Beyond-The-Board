import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import { CampaignPanel } from './CampaignPanel';
import { TERMS } from '@btb/core';
import type { GmSelectionModel } from '../view-models/gm-selection';
import { Meter } from './Meter';
import { Portrait } from './Portrait';

/** Choosing a GM, like choosing which friend runs tonight's game (PROJECT_VISION.md §7). */
export function GmSelectionScreen({ model }: { readonly model: GmSelectionModel }) {
  const editor = model.campaign.value;
  const [editing, setEditing] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (returning.current || (editing !== null && editing !== editor?.key)) {
      returning.current = false;
      setEditing(null);
      button.current?.focus();
    }
  }, [editing, editor?.key]);
  if (editor && editing === editor.key)
    return (
      <CampaignPanel
        editor={editor}
        back={() => {
          returning.current = true;
          setEditing(null);
        }}
      />
    );
  const focused = model.focused.value;
  const current = model.currentId.value;
  const scenarioId = model.scenarioId.value;
  const scenario = model.scenarios.find((s) => s.id === scenarioId);
  const ruling = focused?.exampleRulings.find((r) => r.scenarioId === scenarioId);

  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="gm-select-title">
      <div class="gm-select">
        <header class="gm-select__header">
          <h1 id="gm-select-title">Choose your {TERMS.gameMaster}</h1>
          <p>
            {model.onlyProfile
              ? 'Aldric is hosting this playtest.'
              : `Each ${TERMS.gameMaster} runs the same adventure in their own way. You can change between sessions.`}
          </p>
        </header>
        <div class="gm-select__body">
          <ul class="gm-list" role="listbox" aria-label={TERMS.gameMasters}>
            {model.profiles.map((profile) => (
              <li key={profile.id}>
                <button
                  type="button"
                  role="option"
                  disabled={!!model.onlyProfile && model.onlyProfile !== profile.id}
                  aria-selected={profile.id === focused?.id}
                  class={`gm-card ${profile.id === focused?.id ? 'gm-card--focused' : ''}`}
                  onClick={() => model.focus(profile.id)}
                >
                  <Portrait profile={profile} size={48} />
                  <span class="gm-card__text">
                    <strong>
                      {profile.name} <span class="gm-card__title">{profile.title}</span>
                    </strong>
                    {(!model.onlyProfile || model.onlyProfile === profile.id) && (
                      <span class="gm-card__summary">{profile.summary}</span>
                    )}
                    {model.onlyProfile && model.onlyProfile !== profile.id ? (
                      <span class="badge">Locked</span>
                    ) : (
                      profile.isDefault && <span class="badge">Recommended</span>
                    )}
                    {profile.id === current && <span class="badge badge--current">Current</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {focused && (
            <section class="gm-detail" aria-live="polite">
              <div class="gm-detail__heading">
                <Portrait profile={focused} size={88} />
                <div>
                  <h2>
                    {focused.name}, {focused.title}
                  </h2>
                  <p class="gm-detail__style">{focused.narrativeStyle}</p>
                </div>
              </div>
              <p>{focused.personality}</p>
              <p>
                <strong>Best for:</strong> {focused.recommendedFor}
              </p>
              <div class="gm-detail__meters">
                <Meter label="Rules strictness" value={focused.traits.rulesStrictness} />
                <Meter label={TERMS.ruleOfCool} value={focused.traits.ruleOfCool} />
                <Meter label="Humor" value={focused.traits.humor} />
              </div>
              <p class="gm-detail__voice">
                <strong>Voice:</strong> {focused.voice.description}{' '}
                {!model.onlyProfile && <em>(voice preview arrives with narration)</em>}
              </p>
              <blockquote class="gm-detail__quote">“{focused.exampleDialogue[0]}”</blockquote>
              <div class="gm-compare">
                <label>
                  Compare rulings:{' '}
                  <select
                    value={scenarioId}
                    onChange={(event) => {
                      model.scenarioId.value = event.currentTarget.value;
                    }}
                  >
                    {model.scenarios.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
                {scenario && <p class="gm-compare__situation">{scenario.situation}</p>}
                {ruling && (
                  <p class="gm-compare__ruling">
                    <strong>{focused.name}:</strong> {ruling.ruling}
                  </p>
                )}
              </div>
            </section>
          )}
        </div>
        <footer class="gm-select__footer">
          {editor && (
            <button
              ref={button}
              type="button"
              class="button button--ghost campaign-open"
              onClick={() => setEditing(editor.key)}
            >
              Campaign settings
            </button>
          )}
          {current && (
            <button type="button" class="button button--ghost" onClick={() => model.close()}>
              Keep current
            </button>
          )}
          {model.canChoose.value ? (
            <button
              type="button"
              class="button"
              disabled={!focused}
              onClick={() => model.confirm()}
            >
              {focused?.id === current
                ? `Continue with ${focused.name}`
                : `Play with ${focused?.name ?? '…'}`}
            </button>
          ) : (
            <span class="gm-select__waiting">Waiting for the host to choose…</span>
          )}
        </footer>
      </div>
    </div>
  );
}
