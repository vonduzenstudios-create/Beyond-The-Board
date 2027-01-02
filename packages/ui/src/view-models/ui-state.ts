import type { AdventureChoice, PlayerView, ServerInfo } from '@btb/protocol';
import { signal, type Signal } from '@preact/signals-core';

/**
 * Presentation state shared by every interface (desktop DOM today, VR panels later). Plain
 * signals with no DOM or three.js types, so any presenter can read them.
 */
export interface PerfStats {
  /** Effective desktop cap on the most recent draw. Zero follows the display. */
  readonly drawLimit: 0 | 15 | 30 | 60;
  readonly bufferWidth: number;
  readonly bufferHeight: number;
  readonly sceneObjects: number;
  readonly modelFiles: { readonly count: number; readonly bytes: number } | undefined;
  readonly fps: number;
  readonly frameMs: number;
  readonly worstFrameMs: number;
  readonly cpuMs: number;
  /** One completed desktop draw, independently of the CPU averaging window. */
  readonly gpuMs: number | 'pending' | 'unavailable';
  readonly diceWork: { readonly bodies: number; readonly peak: number; readonly ms: number } | null;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
}

export interface XrInputSummary {
  readonly handedness: string;
  readonly profiles: readonly string[];
  readonly isHand: boolean;
}

export interface Notice {
  readonly id: number;
  readonly tone: 'info' | 'warning';
  readonly text: string;
}

export type XrStatus = 'checking' | 'unsupported' | 'insecure-context' | 'supported' | 'active';

/** A caption: who speaks and what they say, as paragraphs. */
export interface Subtitle {
  readonly speaker: string;
  readonly text: string;
}

interface WalkFacing {
  readonly actor: string;
  readonly heading: string;
  /** Local compass snap for the current projection only. */
  readonly face?: (view: PlayerView, actor: string, heading: string) => void;
}

export interface UiState {
  readonly view: Signal<PlayerView | undefined>;
  readonly connection: Signal<'connecting' | 'connected' | 'error'>;
  /** The game server's GM model and spend, when playing on a server (ADR 0021). */
  readonly server: Signal<ServerInfo | undefined>;
  /** Adventures a new game can start with: the server's list, or the bundled public ones (R7). */
  readonly adventures: Signal<readonly AdventureChoice[]>;
  readonly gridVisible: Signal<boolean>;
  readonly perfVisible: Signal<boolean>;
  readonly perf: Signal<PerfStats | undefined>;
  readonly xrStatus: Signal<XrStatus>;
  readonly xrInputs: Signal<readonly XrInputSummary[]>;
  readonly inspectedCreatureId: Signal<string | null>;
  readonly selectedCreatureId: Signal<string | null>;
  readonly tooltip: Signal<{
    readonly text: string;
    readonly x: number;
    readonly y: number;
  } | null>;
  readonly notices: Signal<readonly Notice[]>;
  readonly helpOpen: Signal<boolean>;
  readonly snapTurn: Signal<boolean>;
  readonly dragLookOnly: Signal<boolean>;
  /** Current first-person compass for the hero's own senses. Never serialized. */
  readonly walkFacing: Signal<WalkFacing | undefined>;
  readonly walkFov: Signal<60 | 71 | 85>;
  readonly characterEyeLevel: Signal<boolean>;
  readonly lookPercent: Signal<50 | 75 | 100 | 125 | 150>;
  readonly invertLook: Signal<boolean>;
  readonly watchRolls: Signal<boolean>;
  /** Desktop rendering only. Zero follows the display. */
  readonly frameLimit: Signal<0 | 30 | 60>;
  readonly limitBackground: Signal<boolean>;
  readonly readingPercent: Signal<100 | 125 | 150>;
  /** Lower, authored or higher table relative to the seated desktop player. */
  readonly tableHeight: Signal<-1 | 0 | 1>;
  readonly renderPercent: Signal<50 | 75 | 100>;
  /** Personal camera travel speed. Never changes a character's Speed. */
  readonly walkPercent: Signal<50 | 75 | 100>;
  /**
   * Walking in to the table (slice #95): the choices and the play panel wait until you are
   * seated.
   */
  readonly arriving: Signal<boolean>;
  /** A caption for what the table or the GM is saying outside the chronicle, or none. */
  readonly subtitle: Signal<Subtitle | null>;
  notify(text: string, tone?: Notice['tone']): void;
  dismiss(id: number): void;
}

const NOTICE_LIMIT = 4;

export function createUiState(): UiState {
  let nextNotice = 1;
  const notices = signal<readonly Notice[]>([]);
  return {
    view: signal(undefined),
    connection: signal('connecting'),
    server: signal(undefined),
    adventures: signal([]),
    gridVisible: signal(false),
    perfVisible: signal(false),
    perf: signal(undefined),
    xrStatus: signal('checking'),
    xrInputs: signal([]),
    inspectedCreatureId: signal(null),
    selectedCreatureId: signal(null),
    tooltip: signal(null),
    notices,
    helpOpen: signal(false),
    snapTurn: signal(false),
    dragLookOnly: signal(false),
    walkFacing: signal<WalkFacing | undefined>(undefined),
    walkFov: signal<60 | 71 | 85>(71),
    characterEyeLevel: signal(false),
    lookPercent: signal<50 | 75 | 100 | 125 | 150>(100),
    invertLook: signal(false),
    watchRolls: signal(false),
    renderPercent: signal<50 | 75 | 100>(100),
    frameLimit: signal<0 | 30 | 60>(0),
    limitBackground: signal(false),
    readingPercent: signal<100 | 125 | 150>(100),
    tableHeight: signal<-1 | 0 | 1>(0),
    walkPercent: signal<50 | 75 | 100>(100),
    arriving: signal(false),
    subtitle: signal(null),
    notify(text, tone = 'info') {
      notices.value = [...notices.value, { id: nextNotice++, tone, text }].slice(-NOTICE_LIMIT);
    },
    dismiss(id) {
      notices.value = notices.value.filter((notice) => notice.id !== id);
    },
  };
}
