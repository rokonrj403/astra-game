import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { setSoundEnabled } from '../audio'
import { newGame, step } from '../engine/game'
import { makeRng } from '../engine/rng'
import type { GameState, Mode } from '../engine/types'
import { App } from './App'
import { Living } from './living'
import { prefersReducedMotion, setCalm } from './motion'
import { _resetGestureForTests, CAPTIONS, IDLE_MS, IDLE_MS_DAY2, LEGACY_TOUR_KEY, WELCOME_KEY, type OnboardPhase } from './onboarding'
import type { WelcomeIntroProps } from './paw'

beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
  localStorage.clear()
  setCalm(false)
  setSoundEnabled(true)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setCalm(false)
})

const calmGame = (day = 1): GameState => ({ ...newGame({ mode: 'cadet', siteId: 'region-3', seed: 2 }), day, storms: [], flares: [], flareSeen: [], flareResolved: [], guesses: [] })
/** A flare is on the Sun and ORBI asks for a guess. */
const watched = (): GameState => ({
  ...calmGame(),
  flares: [{ flareId: 'flr-44029', day: 0, stormIndex: 0 }],
  storms: [{ stormId: 'storm-6', arrivalDay: 3, size: 'small', profile: [1] }],
  flareSeen: [true],
  flareResolved: [false],
  guesses: [null],
})
/** A flare whose 3-day watch ends today with no storm: tonight's summary shows the reveal. */
const revealToday = (): GameState => ({ ...calmGame(), flares: [{ flareId: 'flr-44029', day: -2, stormIndex: null }], flareSeen: [true], flareResolved: [false], guesses: [null] })

/** Start as a player who is at this point of the onboarding. */
const at = (phase: OnboardPhase) => localStorage.setItem(WELCOME_KEY, JSON.stringify({ v: 1, phase }))
const savedPhase = () => (JSON.parse(localStorage.getItem(WELCOME_KEY) ?? 'null') as { phase?: string } | null)?.phase

/** The living screen with a real game behind it, so days can be played. */
function Game({ start }: { start: GameState }) {
  const [g, setG] = useState(start)
  return (
    <Living
      game={g}
      sun={null}
      onStep={(c) => {
        const next = step(g, c, makeRng(g.seed * 31 + g.day))
        setG(next)
        return next
      }}
      onOver={() => undefined}
      onData={() => undefined}
      onSun={() => undefined}
    />
  )
}
const live = (g: GameState) => render(<Game start={g} />)

const paws = () => document.querySelectorAll('[data-paw]')
const pawIs = (cls: string) => paws().length === 1 && paws()[0]!.classList.contains(cls)
const caption = () => document.querySelector('[data-pawcap]')?.textContent ?? null
const giveTo = (label: string, id: string) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + label + ', [0-9]+ blocks?$') }))
  fireEvent.click(screen.getByRole('button', { name: 'More blocks, ' + id }))
}
const tapSun = () => fireEvent.click(screen.getByRole('button', { name: 'Sun, flare clues' }))
const summary = () => waitFor(() => expect(document.querySelector('.daysummary')).not.toBeNull(), { timeout: 4000 })

describe('Day 1, full assist: the paw guides each step and waits for the real action', () => {
  beforeEach(() => at('day1'))

  it('goes Sun, dome, guess, short moonwalk, Next, with 3 words or fewer at every step', () => {
    live(watched())
    expect(pawIs('at-sun')).toBe(true)
    expect(caption()).toBe('Tap the Sun')
    tapSun()
    expect(pawIs('at-dome')).toBe(true)
    expect(caption()).toBe('Power the dome')
    giveTo('Shield', 'shield')
    expect(pawIs('at-guess')).toBe(true)
    expect(caption()).toBe('Rays or calm?')
    fireEvent.click(screen.getByRole('button', { name: 'Calm Sun' }))
    expect(pawIs('at-walk')).toBe(true)
    expect(caption()).toBe('Short moonwalk')
    giveTo('Airlock', 'walk')
    expect(pawIs('next')).toBe(true)
    expect(caption()).toBe('Next day')
    for (const words of Object.values(CAPTIONS)) expect(words.split(/\s+/).length).toBeLessThanOrEqual(3)
  })

  it('a step is not passed by doing something else first', () => {
    live(watched())
    giveTo('Air', 'air')
    giveTo('Shield', 'shield')
    fireEvent.click(screen.getByRole('button', { name: 'Calm Sun' }))
    expect(pawIs('at-sun')).toBe(true) // still waiting for the Sun
    tapSun()
    expect(pawIs('at-walk')).toBe(true) // the dome and the guess were already done
  })

  it('a step stays done when the block is taken back', () => {
    live(calmGame())
    giveTo('Shield', 'shield')
    expect(pawIs('at-walk')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Fewer blocks, shield' }))
    expect(pawIs('at-walk')).toBe(true)
  })

  it('with no flare on the Sun it is dome, moonwalk, Next', () => {
    live(calmGame())
    expect(pawIs('at-dome')).toBe(true)
    giveTo('Shield', 'shield')
    expect(pawIs('at-walk')).toBe(true)
    giveTo('Airlock', 'walk')
    expect(pawIs('next')).toBe(true)
  })

  it('shows nothing else new: the surprise card waits for Day 2', () => {
    live(calmGame())
    expect(screen.queryByRole('group', { name: /says$/ })).toBeNull()
  })

  it('the paw itself has no words and never takes a tap; the words sit beside it', () => {
    live(calmGame())
    expect(paws()[0]!.textContent).toBe('')
    expect(paws()[0]!.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('[data-pawcap]')!.getAttribute('role')).toBe('status')
  })

  it('in the summary the paw is on Next, without words; closing it starts Day 2', async () => {
    live(calmGame())
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await summary()
    expect(pawIs('next')).toBe(true)
    expect(caption()).toBeNull()
    expect(savedPhase()).toBe('day1')
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(savedPhase()).toBe('day2')
    expect(screen.getByLabelText(/^Day 2 of/)).toBeTruthy()
  })

  it('can be skipped, and that is remembered', () => {
    live(calmGame())
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))
    expect(paws().length).toBe(0)
    expect(caption()).toBeNull()
    expect(savedPhase()).toBe('done')
    expect(screen.queryByRole('button', { name: 'Skip tour' })).toBeNull()
    cleanup()
    live(calmGame())
    expect(paws().length).toBe(0)
  })
})

describe('ORBI reads each step aloud', () => {
  const spoken: string[] = []
  beforeEach(() => {
    at('day1')
    spoken.length = 0
    _resetGestureForTests()
    class Utterance {
      lang = ''
      rate = 1
      constructor(public text: string) {}
    }
    Object.defineProperty(window, 'speechSynthesis', { value: { cancel: () => undefined, speak: (u: { text: string }) => void spoken.push(u.text) }, configurable: true })
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
  })
  afterEach(() => {
    // @ts-expect-error remove the fake
    delete window.speechSynthesis
  })

  it('once per step, after the first touch', () => {
    live(calmGame())
    expect(spoken).toEqual([]) // nothing has been touched yet
    giveTo('Shield', 'shield')
    expect(spoken).toEqual(['Short moonwalk'])
    giveTo('Airlock', 'walk')
    expect(spoken).toEqual(['Short moonwalk', 'Next day'])
  })

  it('reads the first step too when the child has already tapped (they tapped to get here)', () => {
    fireEvent.pointerDown(document.body)
    live(calmGame())
    expect(spoken).toEqual(['Power the dome'])
  })

  it('says nothing when sound is off', () => {
    setSoundEnabled(false)
    live(calmGame())
    giveTo('Shield', 'shield')
    expect(spoken).toEqual([])
  })
})

describe('Day 2, light assist: the paw only for new things, and after 8 s', () => {
  beforeEach(() => at('day2'))

  it('points at the first surprise card until a choice is made, then at the first moonwalk, then goes', () => {
    live(calmGame())
    expect(screen.getByRole('group', { name: /says$/ })).toBeTruthy()
    expect(pawIs('on-card')).toBe(true)
    expect(caption()).toBeNull() // no words on Day 2
    fireEvent.click(document.querySelector('.optbtn')!)
    expect(pawIs('at-walk')).toBe(true)
    giveTo('Airlock', 'walk')
    expect(paws().length).toBe(0)
  })

  it('does not point at the moonwalk when one was already made on Day 1', async () => {
    at('day1')
    live(calmGame())
    giveTo('Airlock', 'walk')
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await summary()
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(savedPhase()).toBe('day2')
    fireEvent.click(document.querySelector('.optbtn')!)
    expect(paws().length).toBe(0)
  })

  it('points at the Journal sticker on the summary after a reveal; closing the day ends the assist', async () => {
    live(revealToday())
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await summary()
    expect(document.querySelector('.reveal2')).not.toBeNull()
    expect(pawIs('on-journal')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(savedPhase()).toBe('done')
  })

  it('a summary with no reveal has no paw', async () => {
    live(calmGame())
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await summary()
    expect(paws().length).toBe(0)
  })

  it('after 8 s with no tap the paw shows the next thing; a tap sends it away; 8 s later it is back', () => {
    vi.useFakeTimers()
    live(calmGame())
    fireEvent.click(document.querySelector('.optbtn')!)
    giveTo('Airlock', 'walk')
    expect(paws().length).toBe(0)
    act(() => void vi.advanceTimersByTime(IDLE_MS_DAY2 - 1))
    expect(paws().length).toBe(0)
    act(() => void vi.advanceTimersByTime(1))
    expect(pawIs('at-dome')).toBe(true) // no shield yet
    fireEvent.pointerDown(document.body)
    expect(paws().length).toBe(0)
    act(() => void vi.advanceTimersByTime(IDLE_MS_DAY2))
    expect(pawIs('at-dome')).toBe(true)
  })

  it('shows the Skip button only while a paw is showing', () => {
    live(calmGame())
    expect(screen.getByRole('button', { name: 'Skip tour' })).toBeTruthy()
    fireEvent.click(document.querySelector('.optbtn')!)
    giveTo('Airlock', 'walk')
    expect(screen.queryByRole('button', { name: 'Skip tour' })).toBeNull()
  })
})

describe('from Day 3: the paw only after 12 s with no tap', () => {
  beforeEach(() => at('done'))

  it('nothing at first, whatever is new on screen', () => {
    live(calmGame(3))
    expect(screen.getByRole('group', { name: /says$/ })).toBeTruthy() // a card is up, and no walk was ever made
    expect(paws().length).toBe(0)
    expect(screen.queryByRole('button', { name: 'Skip tour' })).toBeNull()
  })

  it('shows after 12 s, not after 8', () => {
    vi.useFakeTimers()
    live(calmGame(3))
    act(() => void vi.advanceTimersByTime(IDLE_MS_DAY2))
    expect(paws().length).toBe(0)
    act(() => void vi.advanceTimersByTime(IDLE_MS - IDLE_MS_DAY2))
    expect(pawIs('at-dome')).toBe(true)
    expect(caption()).toBeNull()
  })

  it('every tap or key starts the 12 s over', () => {
    vi.useFakeTimers()
    live(calmGame(3))
    act(() => void vi.advanceTimersByTime(IDLE_MS - 1000))
    fireEvent.keyDown(document.body, { key: 'Tab' })
    act(() => void vi.advanceTimersByTime(IDLE_MS - 1))
    expect(paws().length).toBe(0)
    act(() => void vi.advanceTimersByTime(1))
    expect(paws().length).toBe(1)
  })

  it('points at an unread flare first', () => {
    vi.useFakeTimers()
    live({ ...watched(), day: 2 })
    act(() => void vi.advanceTimersByTime(IDLE_MS))
    expect(pawIs('at-sun')).toBe(true)
  })

  it('a player who finished the old paw tour is done: no paw on a new Day 1', () => {
    localStorage.clear()
    localStorage.setItem(LEGACY_TOUR_KEY, 'true')
    live(calmGame())
    expect(paws().length).toBe(0)
    expect(savedPhase()).toBe('done')
  })
})

describe('Calm and reduce-motion: a still paw', () => {
  it('the paw does not pulse when Calm is on', () => {
    at('day1')
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
    live(calmGame())
    expect(paws()[0]!.classList.contains('still')).toBe(false)
    cleanup()
    setCalm(true)
    live(calmGame())
    expect(paws()[0]!.classList.contains('still')).toBe(true)
    expect(paws()[0]!.getAttribute('data-still')).toBe('yes')
    window.matchMedia = original
  })

  it('nor when the phone asks for less motion', () => {
    at('day1')
    live(calmGame()) // the test setup answers "reduce" to every motion question
    expect(paws()[0]!.classList.contains('still')).toBe(true)
  })
})

describe('the welcome intro and the app', () => {
  const play = (mode: 'Cadet' | 'Commander' = 'Cadet') => {
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    fireEvent.click(screen.getByRole('button', { name: /Malapert Massif/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(mode) }))
  }
  const seen: (Mode | undefined)[] = []
  function Intro({ mode, onDone, onSkip }: WelcomeIntroProps) {
    seen.push(mode)
    return (
      <div data-testid="intro">
        <button onClick={onDone}>intro done</button>
        <button onClick={onSkip}>intro skip</button>
      </div>
    )
  }
  beforeEach(() => void (seen.length = 0))

  it('a new player gets the intro once, when the first mission begins, then Day 1 with the paw', () => {
    render(<App Intro={Intro} />)
    expect(screen.queryByTestId('intro')).toBeNull() // not on the Start screen
    play('Commander')
    expect(screen.getByTestId('intro')).toBeTruthy()
    expect(seen.at(-1)).toBe('commander')
    expect(paws().length).toBe(0) // Day 1 waits under the intro
    fireEvent.click(screen.getByRole('button', { name: 'intro done' }))
    expect(screen.queryByTestId('intro')).toBeNull()
    expect(savedPhase()).toBe('day1')
    expect(paws().length).toBe(1)
    expect(caption()).not.toBeNull()
  })

  it('skipping the intro ends the whole onboarding', () => {
    render(<App Intro={Intro} />)
    play()
    fireEvent.click(screen.getByRole('button', { name: 'intro skip' }))
    expect(screen.queryByTestId('intro')).toBeNull()
    expect(savedPhase()).toBe('done')
    expect(paws().length).toBe(0)
  })

  it('it does not show a second time', () => {
    at('day2')
    render(<App Intro={Intro} />)
    play()
    expect(screen.queryByTestId('intro')).toBeNull()
  })

  it('until the real intro lands, the stand-in finishes at once', () => {
    render(<App />)
    play()
    expect(savedPhase()).toBe('day1')
    expect(paws().length).toBe(1)
  })

  it('a tap on a crew face in the game opens that crew member’s card with the real bar', () => {
    at('done')
    render(<App />)
    play()
    const leo = document.querySelector('.sc-crew[data-crew="leo"]')!
    fireEvent.pointerDown(leo, { clientX: 5, clientY: 5 })
    fireEvent.click(leo, { clientX: 5, clientY: 5 })
    const card = document.querySelector('[data-crew-card="leo"]')!
    expect(card.textContent).toContain('Leo')
    expect(card.textContent).toContain('Air')
    expect(card.querySelectorAll('.cc-segs i').length).toBe(10)
    expect(card.closest('main')).toBeNull() // it floats over the screen, it is not part of it
  })
})

describe('the place screen', () => {
  it('pulses a paw on one pin until a place is tapped, then shows its bars, and points with a paw before that', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(paws().length).toBe(1)
    expect(document.querySelector('.bars2')).toBeNull()
    expect(screen.getByRole('img', { name: 'Tap a place on the map' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Malapert Massif/ }))
    expect(paws().length).toBe(0)
    expect(document.querySelector('.bars2')).not.toBeNull()
    expect(screen.getByRole('img', { name: /Sunlight: 85 percent/ })).toBeTruthy()
  })
})

describe('tap ORBI to hear', () => {
  const mockSpeech = () => {
    const spoken: { text: string; rate: number }[] = []
    const synth = { cancel: () => undefined, speak: (u: { text: string; rate: number }) => void spoken.push({ text: u.text, rate: u.rate }) }
    class Utterance {
      lang = ''
      rate = 1
      constructor(public text: string) {}
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true })
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
    return spoken
  }
  const unmock = () => {
    // @ts-expect-error remove the fake
    delete window.speechSynthesis
    // @ts-expect-error remove the fake
    delete window.SpeechSynthesisUtterance
  }

  it('reads the line aloud at a gentle speed, with no new audio files', () => {
    at('done')
    const spoken = mockSpeech()
    live(calmGame())
    fireEvent.click(screen.getByRole('button', { name: 'Hear ORBI' }))
    expect(spoken.at(-1)!.text).toMatch(/You have 6 blocks/)
    expect(spoken.at(-1)!.text).toContain('most flares bring no rays')
    expect(spoken.at(-1)!.rate).toBeCloseTo(0.9, 2)
    unmock()
  })

  it('is silent and hidden when the device cannot speak', () => {
    live(calmGame())
    expect(screen.queryByRole('button', { name: 'Hear ORBI' })).toBeNull()
  })
})

describe('the Calm setting', () => {
  it('is Off by default, turns on from Settings, and is remembered', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const sw = screen.getByRole('switch', { name: 'Calm' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    expect(document.documentElement.classList.contains('calm')).toBe(false)
    fireEvent.click(sw)
    expect(sw.getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem('astra-prefs-v1')).toContain('"calm":true')
    expect(document.documentElement.classList.contains('calm')).toBe(true)
  })

  it('setCalm alone makes the app calm, even where the phone setting is off', () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
    expect(prefersReducedMotion()).toBe(false)
    setCalm(true)
    expect(prefersReducedMotion()).toBe(true)
    window.matchMedia = original
  })
})
