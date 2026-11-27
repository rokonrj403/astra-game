import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AlertTriangle, Sparkles, type LucideIcon } from 'lucide-react'
import type { GameState } from '../engine/types'
import { art } from '../scene/motion'
import { CREW, LOW, type CrewId, type Mood } from './look'
import { METERS } from './meters'
import { readCaption } from './onboarding'
import './onboard.css'

/**
 * The crew card: tap a crew face anywhere in the game and a small card shows who that is and what they look after.
 * Face, name, the job with the SAME icon as the bar that job fills, and that bar's fill right now. Two words; ORBI reads them aloud.
 * So a child learns "when Leo looks worried, the air is low".
 */

/** The bar each crew member's job fills. Radio has no bar of its own: it sends science home, so Mei's card shows the science goal. */
export type CrewMeter = 'air' | 'power' | 'food' | 'science'

const bar = (key: 'air' | 'power' | 'food') => {
  const m = METERS.find((x) => x.key === key)!
  return { meter: key, Icon: m.Icon, color: m.color }
}
/** Same pairs as CREW in look.ts (Safia Plants, Kofi Power, Leo Air, Mei Radio), with the icon and colour the Base bars use. */
export const CREW_METER: Record<CrewId, { meter: CrewMeter; Icon: LucideIcon; color: string }> = {
  safia: bar('food'),
  kofi: bar('power'),
  leo: bar('air'),
  mei: { meter: 'science', Icon: Sparkles, color: 'var(--sun)' },
}

/** What the card needs from a running game. */
export interface CrewBars {
  air: number
  power: number
  food: number
  /** Cadet missions have no food bar. */
  hasFood: boolean
  science: number
  goal: number
}

export function barsFromGame(g: GameState): CrewBars {
  return { air: g.air, power: g.power, food: g.food, hasFood: g.hasFood, science: g.science, goal: g.goal }
}

export interface CrewCardModel {
  id: CrewId
  name: string
  job: string
  Icon: LucideIcon
  color: string
  /** How many of the bar's ten segments are lit, or null when that bar is not in play. */
  segments: number | null
  low: boolean
  /** The whole card as one sentence, for screen readers. */
  label: string
}

const clamp10 = (n: number) => Math.max(0, Math.min(10, n))

/** Everything the card shows. The fill is counted exactly as the Base bars count it. */
export function crewCardModel(id: CrewId, bars: CrewBars | null): CrewCardModel {
  const who = CREW.find((c) => c.id === id)!
  const { meter, Icon, color } = CREW_METER[id]
  const base = { id, name: who.name, job: who.job, Icon, color }
  const none: CrewCardModel = { ...base, segments: null, low: false, label: `${who.name}, ${who.job}` }
  if (!bars) return none
  if (meter === 'science') {
    const segments = bars.goal > 0 ? clamp10(Math.floor((10 * bars.science) / bars.goal)) : 0
    return { ...base, segments, low: false, label: `${who.name}, ${who.job}, science ${bars.science} of ${bars.goal}` }
  }
  if (meter === 'food' && !bars.hasFood) return none
  const v = bars[meter]
  const low = v < LOW[meter]
  return { ...base, segments: clamp10(Math.round(v / 10)), low, label: `${who.name}, ${who.job}, ${low ? 'low, ' : ''}${Math.round(v)} percent` }
}

/** What ORBI says: the name and the job. */
export function crewLine(id: CrewId): string {
  const who = CREW.find((c) => c.id === id)!
  return `${who.name}. ${who.job}.`
}

const CARD_W = 172
const CARD_H = 68
const EDGE = 8

/** Where the card goes: just above the face it came from (below, if there is no room), kept on the screen. Without a place: top middle. */
function cardPlace(at: DOMRect | null | undefined): CSSProperties | undefined {
  if (!at || (at.width === 0 && at.height === 0)) return undefined
  const vw = typeof window === 'undefined' ? 360 : window.innerWidth || 360
  const left = Math.max(EDGE, Math.min(vw - CARD_W - EDGE, at.left + at.width / 2 - CARD_W / 2))
  const above = at.top - CARD_H - EDGE
  const top = above >= EDGE ? above : at.bottom + EDGE
  return { left, top, transform: 'none' }
}

export interface CrewCardProps {
  id: CrewId
  /** The face as it looked when it was tapped (default happy). */
  mood?: Mood
  /** The game's bars, or null when no mission is running (the card then has no fill). */
  bars: CrewBars | null
  /** The tapped face's box on screen: the card sits next to it. */
  at?: DOMRect | null
}

/** The card itself. It never takes a tap (pointer-events: none), so nothing under it is blocked. */
export function CrewCard({ id, mood = 'happy', bars, at }: CrewCardProps) {
  const m = crewCardModel(id, bars)
  const { Icon } = m
  return (
    <div className={`crewcard${m.low ? ' low' : ''}`} role="status" data-crew-card={id} style={cardPlace(at)}>
      <span className="sr">{m.label}</span>
      <img className="cc-face" src={art(`crew/${id}-${mood}.webp`)} width={48} height={48} alt="" />
      <span className="cc-body" aria-hidden="true">
        <b className="cc-name">{m.name}</b>
        <span className="cc-job">
          <Icon size={18} color={m.color} aria-hidden="true" />
          {m.job}
        </span>
        {m.segments !== null && (
          <span className="cc-bar">
            <span className="cc-segs" style={{ ['--c' as string]: m.color }}>
              {Array.from({ length: 10 }, (_, i) => (
                <i key={i} className={i < (m.segments ?? 0) ? 'on' : undefined} />
              ))}
            </span>
            {m.low && <AlertTriangle className="cc-warn" size={16} aria-hidden="true" />}
          </span>
        )}
      </span>
    </div>
  )
}

/* ---------- Finding the face under a tap ---------- */

const IDS = CREW.map((c) => c.id) as CrewId[]
const MOODS: Mood[] = ['happy', 'worried', 'surprised']
const FACE_URL = /crew\/(safia|kofi|leo|mei)-(happy|worried|surprised)\./
const FACES = '[data-crew], img[src*="crew/"], image[href*="crew/"]'
/** Things that keep their own tap even when a face is under them. */
const KEEPS_TAP = 'button, a, input, select, textarea, summary, label, .sc-bubble, [role="dialog"]'
/** The smallest box a finger can be asked to hit. */
const FINGER = 44

export interface CrewHit {
  id: CrewId
  mood: Mood
  rect: DOMRect | null
}

function faceOf(el: Element): { id: CrewId; mood: Mood } | null {
  const marked = el.getAttribute('data-crew')
  if (marked !== null) {
    if (!(IDS as string[]).includes(marked)) return null
    const mood = el.getAttribute('data-mood')
    return { id: marked as CrewId, mood: (MOODS as string[]).includes(mood ?? '') ? (mood as Mood) : 'happy' }
  }
  const url = el.getAttribute('src') ?? el.getAttribute('href') ?? ''
  const m = FACE_URL.exec(url)
  return m ? { id: m[1] as CrewId, mood: m[2] as Mood } : null
}

function boxOf(el: Element): DOMRect | null {
  try {
    return el.getBoundingClientRect()
  } catch {
    return null
  }
}

/**
 * The crew face under a tap, or null. Faces are known by a `data-crew` mark (the scene's crew) or by their picture.
 * The scene's crew let taps through to the buildings, so they are also found by where they are on screen.
 */
export function crewAt(target: EventTarget | null, x: number, y: number): CrewHit | null {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return null
  const direct = target.closest(FACES)
  if (direct) {
    const face = faceOf(direct)
    if (face) return { ...face, rect: boxOf(direct) }
  }
  if (target.closest(KEEPS_TAP)) return null
  let hit: CrewHit | null = null
  for (const el of document.querySelectorAll(FACES)) {
    if (el.closest('[hidden]')) continue
    const face = faceOf(el)
    const r = boxOf(el)
    if (!face || !r || r.width <= 0 || r.height <= 0) continue
    const padX = Math.max(0, (FINGER - r.width) / 2)
    const padY = Math.max(0, (FINGER - r.height) / 2)
    if (x >= r.left - padX && x <= r.right + padX && y >= r.top - padY && y <= r.bottom + padY) hit = { ...face, rect: r } // the last one drawn is on top
  }
  return hit
}

/* ---------- The host: one card for the whole app ---------- */

/** How long a card stays up by itself. */
export const CARD_MS = 4_000
/** A tap may wander this far between finger down and finger up. More than that is a drag (a power block being carried). */
const TAP_SLOP = 12

/**
 * Put this once at the top of the app. It listens for taps on crew faces everywhere and shows the card.
 * The tap is not swallowed: a building under a face in the scene still gets it. `bars` is the running game's bars, or null.
 */
export function CrewCardHost({ bars }: { bars: CrewBars | null }) {
  const [open, setOpen] = useState<CrewHit | null>(null)
  const down = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      down.current = { x: e.clientX, y: e.clientY }
    }
    const onClick = (e: MouseEvent) => {
      const from = down.current
      down.current = null
      const dragged = from !== null && (Math.abs(e.clientX - from.x) > TAP_SLOP || Math.abs(e.clientY - from.y) > TAP_SLOP)
      const hit = dragged ? null : crewAt(e.target, e.clientX, e.clientY)
      setOpen(hit)
      if (hit) readCaption(crewLine(hit.id))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(null), CARD_MS)
    return () => clearTimeout(t)
  }, [open])

  return open ? <CrewCard id={open.id} mood={open.mood} bars={bars} at={open.rect} /> : null
}
