/**
 * ASTRA's onboarding, as a pure state machine: intro -> day1 -> day2 -> done. It shows once.
 *   intro  the animated welcome (WelcomeIntro) plays
 *   day1   full assist: the paw guides every step and waits for the child's real action
 *   day2   light assist: the paw only for new things, and after 8 s with no tap
 *   done   the paw only after 12 s with no tap
 * Nothing here draws anything: paw.tsx turns it into the paw, and WelcomeIntro plays the intro scenes.
 */
import { soundEnabled } from '../audio'
import type { KeyValue } from '../live/store'
import { canSpeak, speak } from './speech'

export type { KeyValue }

export type OnboardPhase = 'intro' | 'day1' | 'day2' | 'done'
export const WELCOME_KEY = 'astra-welcome-v1'
/** The old paw tour wrote this. A player who has it already knows the game: they are done. */
export const LEGACY_TOUR_KEY = 'astra-tour-v1'

export interface OnboardState {
  /** How far the player has come. This is what is saved. */
  phase: OnboardPhase
  /** The intro is playing again because the player asked (the big ORBI on Start). The phase is not touched. */
  replay: boolean
}
export type OnboardEvent = 'introDone' | 'dayDone' | 'skip' | 'replay'

const AFTER_DAY: Partial<Record<OnboardPhase, OnboardPhase>> = { day1: 'day2', day2: 'done' }

/** The whole machine. Pure: same state and event in, same state out. An event that does not fit returns the same object. */
export function reduceOnboard(s: OnboardState, e: OnboardEvent): OnboardState {
  switch (e) {
    case 'skip':
      return s.phase === 'done' && !s.replay ? s : { phase: 'done', replay: false }
    case 'introDone':
      // The first showing leads to Day 1. A replay hands back to wherever the player was.
      if (s.phase === 'intro') return { phase: 'day1', replay: false }
      return s.replay ? { phase: s.phase, replay: false } : s
    case 'dayDone': {
      const next = AFTER_DAY[s.phase]
      return s.replay || !next ? s : { phase: next, replay: false }
    }
    case 'replay':
      return s.replay ? s : { phase: s.phase, replay: true }
  }
}

/**
 * Is the intro on screen? The first time it plays when a game begins (it tells the story of this mission);
 * after that only when the player asks for it again.
 */
export function introShowing(s: OnboardState, gameBegun: boolean): boolean {
  return s.replay || (s.phase === 'intro' && gameBegun)
}

const PHASES: readonly OnboardPhase[] = ['intro', 'day1', 'day2', 'done']

function safeGet(store: KeyValue | null, key: string): string | null {
  try {
    return store ? store.getItem(key) : null
  } catch {
    return null
  }
}
function safeSet(store: KeyValue | null, key: string, value: string): void {
  try {
    store?.setItem(key, value)
  } catch {
    /* storage blocked or full: onboarding still works for this visit */
  }
}

function savePhase(store: KeyValue | null, phase: OnboardPhase): void {
  safeSet(store, WELCOME_KEY, JSON.stringify({ v: 1, phase }))
}

/** The saved phase. New key first; else an old paw-tour mark means done (and is copied to the new key); else a new player. */
export function loadOnboard(store: KeyValue | null): OnboardPhase {
  const raw = safeGet(store, WELCOME_KEY)
  if (raw) {
    try {
      const p = (JSON.parse(raw) as { phase?: unknown } | null)?.phase
      if (typeof p === 'string' && (PHASES as readonly string[]).includes(p)) return p as OnboardPhase
    } catch {
      /* unreadable: treat like a new player */
    }
  }
  if (safeGet(store, LEGACY_TOUR_KEY) !== null) {
    savePhase(store, 'done')
    return 'done'
  }
  return 'intro'
}

export interface Onboarding {
  getState(): OnboardState
  subscribe(listener: () => void): () => void
  /** The intro played to its end. */
  introDone(): void
  /** A day is over (its summary was closed): Day 1 -> Day 2 -> done. */
  dayDone(): void
  /** Skip from anywhere: straight to done, and remembered. */
  skip(): void
  /** Play the intro again (the big ORBI on the Start screen). What is saved does not change. */
  replayIntro(): void
}

export function createOnboarding(store: KeyValue | null): Onboarding {
  let state: OnboardState = { phase: loadOnboard(store), replay: false }
  const listeners = new Set<() => void>()
  const send = (e: OnboardEvent) => {
    const next = reduceOnboard(state, e)
    if (next === state) return
    const moved = next.phase !== state.phase
    state = next
    if (moved) savePhase(store, next.phase)
    listeners.forEach((l) => l())
  }
  return {
    getState: () => state,
    subscribe: (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    introDone: () => send('introDone'),
    dayDone: () => send('dayDone'),
    skip: () => send('skip'),
    replayIntro: () => send('replay'),
  }
}

/* ---------- Where the paw points ---------- */

/** The places the paw can point at. */
export type PawTarget = 'sun' | 'dome' | 'habitat' | 'guess' | 'walk' | 'card' | 'journal' | 'next'
/** What is on screen: the day being played, the time-lapse, or the day's summary. */
export type AssistView = 'play' | 'lapse' | 'summary'

/** The five Day 1 steps, in order. Each waits for the child's real action. */
export const DAY1_STEPS = ['sun', 'dome', 'guess', 'walk', 'next'] as const
export type Day1Step = (typeof DAY1_STEPS)[number]

/** The words under the paw on Day 1 (3 or fewer), also read aloud by ORBI. */
export const CAPTIONS: Record<Day1Step, string> = {
  sun: 'Tap the Sun',
  dome: 'Power the dome',
  guess: 'Rays or calm?',
  walk: 'Short moonwalk',
  next: 'Next day',
}

export interface Day1Facts {
  /** A flare is on the Sun today (so there are clues to open and a guess to make). */
  flare: boolean
  /** The child has tapped the Sun (the clues opened). */
  sunOpened: boolean
  /** A power block has been given to the dome. */
  shieldGiven: boolean
  /** ORBI is asking the rays guess and it has not been answered. */
  guessOpen: boolean
  /** A block has been sent on a moonwalk. */
  walked: boolean
  /** Power blocks still free today. */
  left: number
}

/** 1 the Sun (clues open), 2 a block onto the dome, 3 the rays guess, 4 a short moonwalk, 5 Next. A step with nothing to do today is passed over. */
export function day1Step(f: Day1Facts): Day1Step {
  if (f.flare && !f.sunOpened) return 'sun'
  if (!f.shieldGiven && f.left > 0) return 'dome'
  if (f.guessOpen) return 'guess'
  if (!f.walked && f.left > 0) return 'walk'
  return 'next'
}

export interface NewFacts {
  /** A surprise card is on screen and has not been answered. */
  cardOpen: boolean
  /** A moonwalk has been chosen at some point in this mission. */
  walked: boolean
  left: number
  /** The summary shows a reveal (what the Sun really did): a sticker just went into the Flare Journal. */
  sticker: boolean
}

/** Day 2: the things the child has not met yet. The first surprise card, the first moonwalk, the Journal sticker after a reveal. */
export function day2NewThing(view: AssistView, f: NewFacts): PawTarget | null {
  if (view === 'summary') return f.sticker ? 'journal' : null
  if (view !== 'play') return null
  if (f.cardOpen) return 'card'
  if (!f.walked && f.left > 0) return 'walk'
  return null
}

export interface IdleFacts {
  flare: boolean
  sunOpened: boolean
  guessOpen: boolean
  left: number
  /** Blocks on the habitat (Air) and on the dome (Shield) today. */
  air: number
  shield: number
}

/** After a quiet spell: the next sensible thing to do. */
export function idleTarget(f: IdleFacts): PawTarget {
  if (f.flare && !f.sunOpened) return 'sun'
  if (f.guessOpen) return 'guess'
  if (f.left > 0 && f.shield === 0) return 'dome'
  if (f.left > 0 && f.air === 0) return 'habitat'
  return 'next'
}

/** From Day 3 the paw waits 12 s with no tap; on Day 2 it waits 8 s. */
export const IDLE_MS = 12_000
export const IDLE_MS_DAY2 = 8_000

/** How long nothing may be tapped before the paw shows, or null when this phase has no such wait (Day 1 always shows it). */
export function idleMs(phase: OnboardPhase): number | null {
  return phase === 'day2' ? IDLE_MS_DAY2 : phase === 'done' ? IDLE_MS : null
}

export interface AssistFacts extends Day1Facts, NewFacts, IdleFacts {
  phase: OnboardPhase
  view: AssistView
  /** Nothing has been tapped for idleMs(phase). */
  idle: boolean
}

/** Where the paw is right now, or null for no paw. Every rule in one place. */
export function assistTarget(f: AssistFacts): PawTarget | null {
  if (f.view === 'lapse') return null
  switch (f.phase) {
    case 'intro':
      return null
    case 'day1':
      return f.view === 'summary' ? 'next' : day1Step(f)
    case 'day2':
      return day2NewThing(f.view, f) ?? (f.view === 'play' && f.idle ? idleTarget(f) : null)
    case 'done':
      return f.view === 'play' && f.idle ? idleTarget(f) : null
  }
}

/** Calls onIdle once, `ms` after the last poke. Poke on every tap; stop when the screen goes away. */
export function createIdleTimer(onIdle: () => void, ms: number = IDLE_MS): { poke(): void; stop(): void } {
  let t: ReturnType<typeof setTimeout> | null = null
  const stop = () => {
    if (t !== null) clearTimeout(t)
    t = null
  }
  return {
    poke: () => {
      stop()
      t = setTimeout(() => {
        t = null
        onIdle()
      }, ms)
    },
    stop,
  }
}

/* ---------- Read-aloud for short captions ---------- */

let touched = false
/** Record that the child has touched the screen (browsers only let a page talk after that). */
export function noteGesture(): void {
  touched = true
}
export function _resetGestureForTests(): void {
  touched = false
}
if (typeof document !== 'undefined') {
  for (const type of ['pointerdown', 'touchstart', 'keydown', 'click']) document.addEventListener(type, noteGesture, { capture: true, passive: true })
}

const MAX_CAPTION_WORDS = 3

/**
 * ORBI reads a very short caption (3 words or fewer) with the device's own voice, through the same path as tap-ORBI-to-hear.
 * Silent when sound is off, before the first touch, for anything longer, or when the device cannot speak. Never throws.
 * Returns whether it spoke.
 */
export function readCaption(text: string): boolean {
  try {
    const words = text.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0 || words.length > MAX_CAPTION_WORDS) return false
    if (!soundEnabled() || !touched || !canSpeak()) return false
    speak(words.join(' '))
    return true
  } catch {
    return false
  }
}
