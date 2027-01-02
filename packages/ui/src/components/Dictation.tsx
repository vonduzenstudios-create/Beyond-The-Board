import { effect } from '@preact/signals-core';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { UiState } from '../view-models/ui-state';
import type { PlayModel } from '../view-models/play';

interface Recognizer {
  lang: string;
  start(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}
type SpeechBrowser = Window & {
  SpeechRecognition?: new () => Recognizer;
  webkitSpeechRecognition?: new () => Recognizer;
};

/** Track the entry the player started dictating into. An unrelated view
 * refresh may arrive while the browser is listening. */
function watchEntry(ui: UiState, play: PlayModel, cancel: () => void) {
  const before = ui.view.peek();
  const actor = play.actorId.peek();
  const draft = play.draft.peek();
  const prompt = play.clarification.peek();
  const targets = play.chosenTargets.peek();
  return effect(() => {
    const view = ui.view.value;
    const question = play.clarification.value;
    if (
      !before ||
      !view ||
      view.pausedByHost ||
      play.rollPrompt.value ||
      play.actorId.value !== actor ||
      play.draft.value !== draft ||
      play.chosenTargets.value !== targets ||
      view.location.id !== before.location.id ||
      view.encounter?.encounterId !== before.encounter?.encounterId ||
      view.encounter?.turn?.turnId !== before.encounter?.turn?.turnId ||
      question?.adjudicationId !== prompt?.adjudicationId ||
      question?.question !== prompt?.question ||
      (!question && play.blocked.value !== null)
    )
      cancel();
  });
}

const unavailable = 'Dictation unavailable. Use Windows + H or type.';

/** Keep recognition user-initiated. Speech uses the same editable draft and target as typing. */
export function Dictation({
  play,
  ui,
  disabled,
  quiet,
}: {
  play: PlayModel;
  ui: UiState;
  disabled: boolean;
  quiet?: (() => void) | undefined;
}) {
  const [status, setStatus] = useState('');
  const [listening, setListening] = useState(false);
  const active = useRef<(() => void) | null>(null);
  const browser = typeof window === 'undefined' ? undefined : (window as SpeechBrowser);
  const Recognition = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  const actor = play.actorId.value;
  const question = play.clarification.value?.adjudicationId;
  useLayoutEffect(() => {
    setStatus('');
    return () => active.current?.();
  }, [play, ui, actor, question, disabled]);
  function toggle() {
    if (active.current) {
      active.current();
      return;
    }
    const field = document.getElementById('play-text');
    field?.focus();
    if (!Recognition) {
      setStatus('Use device dictation here (Windows + H), or type.');
      return;
    }
    let session: Recognizer;
    try {
      session = new Recognition();
      session.lang = navigator.language || 'en-US';
    } catch {
      setStatus(unavailable);
      return;
    }

    let unwatch: (() => void) | undefined;
    // Retire this request before aborting or touching the draft. Some
    // browsers deliver final callbacks even after cancellation.
    function finish(message: string, abort = true) {
      if (active.current !== cancel) return false;
      active.current = null;
      unwatch?.();
      unwatch = undefined;
      setListening(false);
      setStatus(message);
      if (abort) {
        try {
          session.abort();
        } catch {
          // A browser may already have stopped this request.
        }
      }
      return true;
    }
    function cancel() {
      finish('');
    }
    session.onresult = (event) => {
      if (active.current !== cancel) return;
      const text = event.results[0]?.[0]?.transcript.trim();
      if (!text) return;
      const next = [play.draft.peek().trimEnd(), text].filter(Boolean).join(' ');
      if (next.length > 500) finish('That would exceed 500 characters. Try a shorter line.');
      else if (finish('Check the words, then press Enter.')) play.draft.value = next;
      field?.focus();
    };
    session.onerror = (event) => {
      finish(
        event.error === 'not-allowed'
          ? 'Microphone blocked. Allow it in your browser, or use Windows + H.'
          : 'No speech captured. Try Windows + H or type here.',
      );
    };
    session.onend = () => {
      finish('No speech captured. Try Windows + H or type here.', false);
    };
    active.current = cancel;
    unwatch = watchEntry(ui, play, cancel);
    if (active.current !== cancel) {
      unwatch();
      return;
    }
    setListening(true);
    setStatus('');
    try {
      quiet?.();
      if (active.current === cancel) session.start();
    } catch {
      finish(unavailable);
    }
  }
  return (
    <div class="dictation">
      <button
        type="button"
        class="chip"
        aria-pressed={listening}
        onClick={toggle}
        disabled={disabled}
      >
        {listening ? 'Stop listening' : 'Dictate'}
      </button>
      <span class="play__hint" role="status">
        {listening
          ? 'Listening…'
          : status ||
            (Recognition
              ? 'Your browser may send audio to its speech service.'
              : 'Use device voice typing.')}
      </span>
    </div>
  );
}
