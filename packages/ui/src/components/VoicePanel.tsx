import type { VoiceModel } from '../view-models/voice';

/**
 * Compact voice controls (interim playtesting aid): on/off, skip, replay, and a drawer for the
 * voice, speed, pitch and volume. Without usable local voices it says so and play stays text.
 */
export function VoicePanel({ voice }: { readonly voice: VoiceModel }) {
  const availability = voice.availability.value;
  if (availability === 'checking') return null;
  if (availability !== 'ready' && availability !== 'recorded') {
    return (
      <aside class="voice voice--off" aria-label="Voice">
        <span class="voice__note">
          {availability === 'unsupported'
            ? 'Spoken narration is not supported in this browser. Text only.'
            : 'No voices are installed on this device for spoken narration. Text only.'}
        </span>
      </aside>
    );
  }
  const settings = voice.settings.value;
  const speaking = voice.speaking.value;
  return (
    <aside class="voice" aria-label="Voice">
      <div class="voice__bar">
        <button
          type="button"
          class="button button--small button--ghost"
          aria-pressed={settings.enabled}
          onClick={() => voice.update({ enabled: !settings.enabled })}
        >
          Voice: {settings.enabled ? 'On' : 'Off'}
        </button>
        {settings.enabled && (
          <>
            <button
              type="button"
              class="button button--small button--ghost"
              disabled={speaking === null}
              onClick={() => voice.skip()}
            >
              Skip
            </button>
            <button
              type="button"
              class="button button--small button--ghost"
              disabled={!voice.canReplay.value}
              onClick={() => voice.replay()}
            >
              Replay
            </button>
          </>
        )}
        {settings.enabled && speaking !== null && (
          <span class="voice__speaking" role="status">
            {speaking}
          </span>
        )}
      </div>
      <details class="voice__drawer">
        <summary>Voice settings</summary>
        <label class="voice__field">
          <span>Read additional GM narration</span>
          <input
            type="checkbox"
            checked={!!settings.extraNarration}
            onChange={(event) => voice.update({ extraNarration: event.currentTarget.checked })}
          />
        </label>
        {availability === 'recorded' && (
          <p class="voice__note">
            Recorded lines only. Install a device voice for other narration.
          </p>
        )}
        {availability === 'ready' &&
          voice.speakers.value.map((speaker) => (
            <label key={speaker.key} class="voice__field">
              <span>{speaker.label}</span>
              <select
                value={settings.voices[speaker.key] ?? ''}
                onChange={(event) => voice.setVoice(speaker.key, event.currentTarget.value || null)}
              >
                <option value="">
                  {speaker.current ? `Automatic (${speaker.current})` : 'Automatic'}
                </option>
                {voice.voices.value.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        <Slider
          label="Speed"
          min={0.5}
          max={1.5}
          step={0.05}
          value={settings.rate}
          onInput={(rate) => voice.update({ rate })}
        />
        <Slider
          label="Pitch"
          min={0.6}
          max={1.4}
          step={0.05}
          value={settings.pitch}
          onInput={(pitch) => voice.update({ pitch })}
        />
        <Slider
          label="Volume"
          min={0}
          max={1}
          step={0.05}
          value={settings.volume}
          onInput={(volume) => voice.update({ volume })}
        />
        <div class="voice__actions">
          <button type="button" class="button button--small" onClick={() => voice.preview()}>
            Preview
          </button>
          <button
            type="button"
            class="button button--small button--ghost"
            onClick={() => voice.reset()}
          >
            Reset
          </button>
        </div>
        <label class="voice__check">
          <input
            type="checkbox"
            checked={settings.localOnly}
            onChange={(event) => voice.update({ localOnly: event.currentTarget.checked })}
          />
          <span>Only voices stored on this device</span>
        </label>
        <p class="voice__note">
          The best voices (marked Natural, Neural or Online) are often served over the network by
          your browser. Each Game Master and character keeps their own pitch and pace; speed and
          pitch here scale all of them.
        </p>
      </details>
    </aside>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  onInput,
}: {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly onInput: (value: number) => void;
}) {
  return (
    <label class="voice__field">
      <span>
        {label} <output>{value.toFixed(2)}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onInput={(event) => onInput(Number(event.currentTarget.value))}
      />
    </label>
  );
}
