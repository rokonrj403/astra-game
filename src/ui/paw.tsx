import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactNode, type Ref } from 'react'
import { PawPrint } from 'lucide-react'
import type { Mode } from '../engine/types'
import { browserStore } from '../live/store'
import { sunPos, zoneCenter, type Target } from '../scene'
import { prefersReducedMotion } from './motion'
import { createIdleTimer, createOnboarding, readCaption, type Onboarding, type OnboardState, type PawTarget } from './onboarding'
import './onboard.css'

/**
 * ORBI's paw: a pulsing paw that points at the next thing to do. It never takes a tap (pointer-events: none),
 * so the thing under it can still be tapped or dragged to. `x` and `y` are a spot on the 360 x 440 scene, as a share of its width and height.
 * With Calm (or the phone's reduce-motion setting) it is a still paw: no pulse.
 */
export function Paw({ x, y, left, top, className = '', style, ref }: { x?: number; y?: number; left?: string; top?: string; className?: string; style?: CSSProperties; ref?: Ref<HTMLSpanElement> }) {
  const at = left !== undefined && top !== undefined ? { left, top } : x === undefined || y === undefined ? undefined : { left: `${(x / 360) * 100}%`, top: `${(y / 440) * 100}%` }
  const still = prefersReducedMotion()
  return (
    <span ref={ref} className={`paw ${still ? 'still ' : ''}${className}`} style={at || style ? { ...at, ...style } : undefined} aria-hidden="true" data-paw="yes" data-still={still ? 'yes' : undefined}>
      <PawPrint size={30} color="#0f1a33" fill="#0f1a33" />
    </span>
  )
}

const px = (x: number) => `${(x / 360) * 100}%`
const py = (y: number) => `${(y / 440) * 100}%`
const vars = (v: Record<string, string>) => v as CSSProperties

/**
 * The words by the paw (3 or fewer). Shown, and announced to screen readers; ORBI reads them aloud (see useCaption).
 * `alt` is a second spot, used while +/- buttons are open in the ground band (CSS does it, see onboard.css).
 */
function Caption({ text, x, y, alt, className = '' }: { text: string; x?: number; y?: number; alt?: { x: number; y: number }; className?: string }) {
  const at = x === undefined || y === undefined ? undefined : { '--cx': px(x), '--cy': py(y), ...(alt ? { '--ax': px(alt.x), '--ay': py(alt.y) } : {}) }
  return (
    <span className={`pawcap ${alt ? 'alt ' : ''}${className}`} role="status" data-pawcap="yes" style={at && vars(at)}>
      {text}
    </span>
  )
}

/** The paw on a building. When that building's +/- buttons are open the paw moves onto the + (CSS does it, see onboard.css). */
function BuildingPaw({ target, name, x, y, stepperY, caption, cx, cy, alt }: { target: Target; name: string; x: number; y: number; stepperY?: number; caption?: string; cx: number; cy: number; alt?: { x: number; y: number } }) {
  const plusX = Math.max(50, Math.min(310, zoneCenter(target).x)) + 26
  const plusY = stepperY ?? (target === 'shield' ? 332 : 330)
  return (
    <>
      <Paw className={`at at-${name}`} style={vars({ '--px': px(x), '--py': py(y), '--sx': px(plusX), '--sy': py(plusY) })} />
      {caption && <Caption text={caption} x={cx} y={cy} alt={alt} className={`at-${name}`} />}
    </>
  )
}

/** The paw on something that is not part of the scene picture (a bubble's button, the reveal card): it is measured on screen. */
function PawOn({ selector, name, fx, fy }: { selector: string; name: string; fx: number; fy: number }) {
  const me = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const paw = me.current
      const host = paw ? ((paw.offsetParent as Element | null) ?? paw.parentElement) : null
      const el = [...document.querySelectorAll(selector)].find((e) => !e.closest('[hidden]'))
      if (!host || !el) return
      const h = host.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const next = { left: Math.round(r.left - h.left + r.width * fx), top: Math.round(r.top - h.top + r.height * fy) }
      setAt((old) => (old && old.left === next.left && old.top === next.top ? old : next))
    }
    place()
    // The bubble and the summary pop in and settle: look again once they have.
    const timers = [setTimeout(place, 120), setTimeout(place, 600)]
    window.addEventListener('resize', place)
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('resize', place)
    }
  }, [selector, fx, fy])
  return <Paw ref={me} className={`on on-${name}`} left={`${at?.left ?? 0}px`} top={`${at?.top ?? 0}px`} />
}

/** Beside ORBI, under the +/- buttons: where a building's words go while those buttons are open. */
const BY_ORBI = { x: 134, y: 370 }

export interface PawAtProps {
  target: PawTarget
  day: number
  totalDays: number
  /** Day 1: the words for this step (3 or fewer). Left out, the paw has no words. */
  caption?: string
  /** Where the scene's +/- buttons sit (the same value the scene gets), so the paw can move onto the +. */
  stepperY?: number
}

/**
 * The paw at one of the places it can point.
 * sun, dome, habitat, walk, guess: inside the scene (render it as a child of MoonBaseScene).
 * card: on the crew bubble's first choice (also a child of the scene). journal and next: inside a `.pawhost` box around the summary sheet,
 * or next to the Next button in `.sticky-cta`.
 */
export function PawAt({ target, day, totalDays, caption, stepperY }: PawAtProps) {
  switch (target) {
    case 'sun': {
      const s = sunPos(day, totalDays)
      return (
        <>
          <Paw x={s.x + 14} y={s.y + 18} className="at-sun" />
          {caption && <Caption text={caption} x={s.x} y={s.y >= 90 ? s.y - 48 : s.y + 62} className="at-sun" />}
        </>
      )
    }
    case 'dome':
      return <BuildingPaw target="shield" name="dome" x={zoneCenter('shield').x} y={172} stepperY={stepperY} caption={caption} cx={zoneCenter('shield').x} cy={122} />
    case 'habitat':
      return <BuildingPaw target="air" name="habitat" x={zoneCenter('air').x} y={zoneCenter('air').y} stepperY={stepperY} caption={caption} cx={zoneCenter('air').x} cy={zoneCenter('air').y + 40} alt={BY_ORBI} />
    case 'walk':
      return <BuildingPaw target="walk" name="walk" x={zoneCenter('walk').x} y={zoneCenter('walk').y} stepperY={stepperY} caption={caption} cx={zoneCenter('walk').x} cy={zoneCenter('walk').y + 40} alt={BY_ORBI} />
    case 'guess':
      return (
        <>
          <Paw x={150} y={385} className="at-guess" />
          {caption && <Caption text={caption} x={72} y={336} className="at-guess" />}
        </>
      )
    case 'card':
      return <PawOn selector=".crew-bubble .optbtn" name="card" fx={0.94} fy={0.86} />
    case 'journal':
      return <PawOn selector=".daysummary .reveal2" name="journal" fx={0.5} fy={0.92} />
    case 'next':
      return (
        <>
          <Paw className="next" />
          {caption && <Caption text={caption} className="next" />}
        </>
      )
  }
}

/** ORBI reads the paw's words aloud each time they change (sound on, after the first touch; see readCaption). */
export function useCaption(caption: string | null | undefined): void {
  useEffect(() => {
    if (caption) readCaption(caption)
  }, [caption])
}

/* ---------- The onboarding store in React ---------- */

const OnboardingContext = createContext<Onboarding | null>(null)

/** Share one onboarding store with the whole app (make it with useCreateOnboarding). */
export function OnboardingProvider({ value, children }: { value: Onboarding; children: ReactNode }) {
  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>
}

/** A store made once per mount, from this device's saved progress. */
export function useCreateOnboarding(): Onboarding {
  const [ob] = useState(() => createOnboarding(browserStore()))
  return ob
}

export interface OnboardingApi extends OnboardState {
  /** The intro played to its end. */
  introDone(): void
  /** A day's summary was closed: Day 1 -> Day 2 -> done. */
  dayDone(): void
  /** Skip from anywhere: straight to done. */
  skip(): void
  /** Play the intro again. Call this from the big ORBI on the Start screen. */
  replayIntro(): void
}

/** The current phase plus the events. Without a provider it makes its own store, so a lone screen still works. */
export function useOnboarding(): OnboardingApi {
  const ctx = useContext(OnboardingContext)
  const [own] = useState(() => (ctx ? null : createOnboarding(browserStore())))
  const ob = ctx ?? own!
  const state = useSyncExternalStore(ob.subscribe, ob.getState)
  return { ...state, introDone: ob.introDone, dayDone: ob.dayDone, skip: ob.skip, replayIntro: ob.replayIntro }
}

/* ---------- The intro, to be dropped in ---------- */

/** What the animated intro scenes take. Finishing and skipping are different calls: Skip always ends the whole onboarding. */
export interface WelcomeIntroProps {
  /** The mission being started (the intro tells its story). A replay from the Start screen has no mission yet: Cadet. */
  mode?: Mode
  /** The intro played to the end. */
  onDone: () => void
  /** The child skipped it (at any point): straight to done, no Day 1 or Day 2 assist. */
  onSkip: () => void
}
export type WelcomeIntroComponent = ComponentType<WelcomeIntroProps>

/** Placeholder until the real intro lands: it shows nothing and finishes at once, so the game goes straight to Day 1. */
export function WelcomeIntroStub({ onDone }: WelcomeIntroProps) {
  const done = useRef(onDone)
  done.current = onDone
  useLayoutEffect(() => done.current(), [])
  return null
}

/* ---------- The paw after a quiet spell ---------- */

const TAPS = ['pointerdown', 'keydown', 'click'] as const

/**
 * True after `ms` with no tap or key anywhere, until the next one. `ms` null switches it off.
 * `resetKey` starts the wait over when the screen moves on (a new day, say).
 */
export function useIdle(ms: number | null, resetKey: unknown = null): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    setIdle(false)
    if (ms === null) return
    const timer = createIdleTimer(() => setIdle(true), ms)
    const tap = () => {
      setIdle(false)
      timer.poke()
    }
    timer.poke()
    for (const type of TAPS) document.addEventListener(type, tap, true)
    return () => {
      timer.stop()
      for (const type of TAPS) document.removeEventListener(type, tap, true)
    }
  }, [ms, resetKey])
  return ms !== null && idle
}
