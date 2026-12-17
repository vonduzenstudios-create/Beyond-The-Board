export type Area = 'town' | 'inn' | 'basement';
type Cue = Area | 'combat';

export function areaFor(id: string): Area | null {
  switch (id) {
    case 'town':
    case 'village':
    case 'riverside':
      return 'town';
    case 'inn':
    case 'copper-hen':
    case 'the-copper-hen':
      return 'inn';
    case 'old-crypt':
    case 'basement':
    case 'cellar':
    case 'cask-cellar':
    case 'receiving-hall':
    case 'counting-room':
    case 'workshop':
    case 'strongroom':
      return 'basement';
    default:
      return null;
  }
}

/** One local mix per page. Only the selected track is retained after a transition. */
export function installMusic(host: HTMLElement, url: (cue: Cue) => string) {
  const panel = document.createElement('details');
  panel.style.cssText =
    'position:absolute;bottom:12px;left:50%;transform:translateX(-50%);z-index:30;' +
    'background:#171c19ed;color:#f2dfb9;border:1px solid #977848;border-radius:9px;' +
    'padding:6px 12px;font:14px system-ui;pointer-events:auto';
  panel.innerHTML =
    '<summary style="cursor:pointer">♫ Music</summary>' +
    '<div style="display:flex;align-items:center;gap:10px;padding:10px 0 4px">' +
    '<button type="button">Mute</button><input type="range" aria-label="Music volume" ' +
    'min="0" max="100" style="accent-color:#d4ad65;width:110px"><output></output></div>';
  host.append(panel);
  const label = panel.querySelector('summary')!;
  const mute = panel.querySelector('button')!;
  const volume = panel.querySelector('input')!;
  const level = panel.querySelector('output')!;
  const key = 'btb.music.v1';
  let muted = false;
  volume.value = '35';
  try {
    const saved = localStorage.getItem(key)?.split('/');
    if (saved && saved[0] && Number.isFinite(Number(saved[0]))) {
      volume.value = saved[0];
      muted = saved[1] === 'off';
    }
  } catch {
    // Storage may be disabled for a local playtest.
  }

  let context: AudioContext | undefined;
  let master: GainNode | undefined;
  let duck: GainNode | undefined;
  const speakers = new Set<string | HTMLMediaElement>();
  let release: number | undefined;
  let reduced = false;

  function attenuate(active: boolean) {
    reduced = active;
    panel.dataset.ducked = String(active);
    duck?.gain.setTargetAtTime(active ? 10 ** -0.5 : 1, duck.context.currentTime, active ? 0.025 : 0.22);
    mix();
  }

  // Separate sources can overlap. Bridge gaps between phrases without raising the music.
  function setSpeaking(active: boolean, id: string | HTMLMediaElement = 'director') {
    if (speakers.has(id) === active) return;
    if (active) {
      speakers.add(id);
      window.clearTimeout(release);
      if (!reduced) attenuate(true);
    } else {
      speakers.delete(id);
      if (!speakers.size) release = window.setTimeout(() => attenuate(false), 300);
    }
  }

  function followVoice(audio: HTMLMediaElement) {
    const start = () => setSpeaking(!audio.paused && !audio.muted && audio.volume > 0 && audio.readyState >= 3, audio);
    const stop = () => setSpeaking(false, audio);
    const ends = ['pause', 'ended', 'error', 'waiting', 'emptied', 'abort', 'seeking'];
    audio.addEventListener('playing', start);
    audio.addEventListener('volumechange', start);
    for (const event of ends) audio.addEventListener(event, stop);
    start();
    return () => {
      audio.removeEventListener('playing', start);
      audio.removeEventListener('volumechange', start);
      for (const event of ends) audio.removeEventListener(event, stop);
      stop();
    };
  }
  const synth = window.speechSynthesis;
  function checkSpeech() {
    setSpeaking(Boolean(synth?.speaking && !synth.paused), 'browser');
  }
  const monitor = synth ? window.setInterval(checkSpeech, 50) : undefined;
  let current: { cue: Cue; source: AudioBufferSourceNode; gain: GainNode } | undefined;
  let pending: AbortController | undefined;
  let wanted: Cue | null = null;
  let area: Area | null = null;
  let combat = false;
  let failed = false;
  const positions = new Map<Cue, number>();
  let started = 0;

  function mix() {
    mute.textContent = muted ? 'Unmute' : 'Mute';
    level.value = volume.value + '%';
    const gain = muted || document.hidden ? 0 : volume.valueAsNumber / 100;
    master?.gain.setTargetAtTime(gain, master.context.currentTime, 0.025);
    const title = wanted ? wanted[0]!.toUpperCase() + wanted.slice(1) : 'Music';
    label.textContent = '♫ ' + (failed ? 'Retry music' : muted || !gain ? 'Muted' : title);
    if (reduced && gain && !failed) label.textContent += ' · −10 dB';
  }

  function fadeOut(ctx: AudioContext, seconds: number) {
    if (!current) return;
    const { source, gain, cue } = current;
    const now = ctx.currentTime;
    if (cue !== 'combat') positions.set(cue, now - started);
    const value = gain.gain.value;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(value, now);
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    source.stop(now + seconds);
    current = undefined;
  }

  async function transition(reload = false) {
    pending?.abort();
    pending = undefined;
    failed = false;
    mix();
    const ctx = context;
    const cue = wanted;
    if (!ctx || !master || (!reload && cue === current?.cue)) return;
    if (!cue) return fadeOut(ctx, 1);
    const request = new AbortController();
    pending = request;
    try {
      const response = await fetch(url(cue), { signal: request.signal });
      if (!response.ok) throw new Error(String(response.status));
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (request.signal.aborted) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      source.connect(gain).connect(master);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      const duration = cue === 'combat' ? 0.55 : 1.8;
      fadeOut(ctx, duration);
      const now = ctx.currentTime;
      const offset = (positions.get(cue) ?? 0) % buffer.duration;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + duration);
      source.start(now, offset);
      started = now - offset;
      current = { cue, source, gain };
    } catch (error) {
      if (request.signal.aborted) return;
      fadeOut(ctx, 1);
      failed = true;
      mix();
      console.warn('[music]', cue, error);
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function unlock() {
    if (muted || !volume.valueAsNumber || !window.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = 0;
      duck = context.createGain();
      duck.gain.value = reduced ? 10 ** -0.5 : 1;
      master.connect(duck).connect(context.destination);
      void transition();
    } else if (failed && !pending) {
      void transition();
    }
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
  }

  function save() {
    mix();
    unlock();
    try {
      localStorage.setItem(key, volume.value + (muted ? '/off' : '/on'));
    } catch {
      // Keep session settings.
    }
  }
  mute.onclick = () => {
    muted = !muted;
    save();
  };
  volume.oninput = () => {
    muted = false;
    save();
  };
  panel.onkeydown = (event) => event.stopPropagation();
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', mix);
  mix();

  function update() {
    const next = combat ? 'combat' : area;
    if (next === wanted) return;
    wanted = next;
    void transition();
  }
  return {
    unlock,
    setSpeaking,
    followVoice,
    reloadCombat() {
      if (combat) void transition(true);
    },
    setArea(next: Area | null) {
      area = next;
      update();
    },
    setCombat(active: boolean) {
      combat = active;
      update();
    },
    dispose() {
      window.clearInterval(monitor);
      window.clearTimeout(release);
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      document.removeEventListener('visibilitychange', mix);
      pending?.abort();
      current?.source.stop();
      void context?.close();
      panel.remove();
    },
  };
}
