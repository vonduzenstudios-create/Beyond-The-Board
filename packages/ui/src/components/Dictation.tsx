import { useEffect, useRef, useState } from 'preact/hooks';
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

/** Keep recognition user-initiated. Speech uses the same editable draft and target as typing. */
export function Dictation({
  play,
  disabled,
  quiet,
}: {
  play: PlayModel;
  disabled: boolean;
  quiet?: (() => void) | undefined;
}) {
  const [status, setStatus] = useState('');
  const [listening, setListening] = useState(false);
  const active = useRef<Recognizer | null>(null);
  const browser = typeof window === 'undefined' ? undefined : (window as SpeechBrowser);
  const Recognition = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  const actor = play.actorId.value;
  const question = play.clarification.value?.adjudicationId;
  useEffect(() => {
    setStatus('');
    setListening(false);
    return () => {
      const session = active.current;
      active.current = null;
      session?.abort();
    };
  }, [play, actor, question, disabled]);
  function toggle() {
    const field = document.getElementById('play-text');
    if (active.current) {
      const old = active.current;
      active.current = null;
      old.abort();
      setListening(false);
      return;
    }
    field?.focus();
    if (!Recognition) {
      setStatus('Use device dictation here (Windows + H), or type.');
      return;
    }
    quiet?.();
    const session = new Recognition();
    session.lang = navigator.language || 'en-US';
    const current = () => active.current === session;
    session.onresult = (event) => {
      if (!current()) return;
      const text = event.results[0]?.[0]?.transcript.trim();
      if (!text) return;
      const next = [play.draft.value.trimEnd(), text].filter(Boolean).join(' ');
      if (next.length > 500) setStatus('That would exceed 500 characters. Try a shorter line.');
      else {
        play.draft.value = next;
        setStatus('Check the words, then press Enter.');
      }
      field?.focus();
    };
    session.onerror = (event) => {
      if (!current()) return;
      setStatus(
        event.error === 'not-allowed'
          ? 'Microphone blocked. Allow it in your browser, or use Windows + H.'
          : 'No speech captured. Try Windows + H or type here.',
      );
    };
    session.onend = () => {
      if (!current()) return;
      active.current = null;
      setListening(false);
    };
    active.current = session;
    setListening(true);
    setStatus('');
    try {
      session.start();
    } catch {
      session.onend();
      setStatus('Dictation unavailable. Use Windows + H or type.');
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
