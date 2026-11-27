import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSoundEnabled } from '../audio'
import {
  _resetGestureForTests,
  assistTarget,
  CAPTIONS,
  createIdleTimer,
  createOnboarding,
  DAY1_STEPS,
  day1Step,
  day2NewThing,
  IDLE_MS,
  IDLE_MS_DAY2,
  idleMs,
  idleTarget,
  introShowing,
  LEGACY_TOUR_KEY,
  loadOnboard,
  noteGesture,
  readCaption,
  reduceOnboard,
  WELCOME_KEY,
  type AssistFacts,
  type Day1Facts,
  type KeyValue,
  type OnboardPhase,
} from './onboarding'

const mem = (seed: Record<string, string> = {}): KeyValue & { data: Record<string, string> } => {
  const data = { ...seed }
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) }
}
const boom: KeyValue = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
}
const saved = (phase: OnboardPhase) => mem({ [WELCOME_KEY]: JSON.stringify({ v: 1, phase }) })

describe('the phases: intro, then day 1, then day 2, then done', () => {
  it('a new player starts on the intro', () => {
    expect(createOnboarding(mem()).getState()).toEqual({ phase: 'intro', replay: false })
  })

  it('moves intro to day1 to day2 to done, one step at a time', () => {
    const s = createOnboarding(mem())
    s.introDone()
    expect(s.getState().phase).toBe('day1')
    s.dayDone()
    expect(s.getState().phase).toBe('day2')
    s.dayDone()
    expect(s.getState().phase).toBe('done')
    s.dayDone()
    expect(s.getState().phase).toBe('done')
  })

  it('ignores events that do not fit the phase', () => {
    const s = createOnboarding(mem())
    s.dayDone() // the intro has not played yet
    expect(s.getState().phase).toBe('intro')
    s.introDone()
    s.introDone() // already past the intro
    expect(s.getState().phase).toBe('day1')
  })

  it('reduceOnboard is pure: it does not change its input', () => {
    const s = { phase: 'intro', replay: false } as const
    const copy = { ...s }
    expect(reduceOnboard(s, 'introDone')).toEqual({ phase: 'day1', replay: false })
    expect(s).toEqual(copy)
  })
})

describe('it shows once', () => {
  it('remembers the phase in astra-welcome-v1 and comes back to it', () => {
    const store = mem()
    const a = createOnboarding(store)
    a.introDone()
    expect(JSON.parse(store.data[WELCOME_KEY]!)).toEqual({ v: 1, phase: 'day1' })
    expect(createOnboarding(store).getState().phase).toBe('day1')
    a.dayDone()
    expect(createOnboarding(store).getState().phase).toBe('day2')
    a.dayDone()
    expect(createOnboarding(store).getState().phase).toBe('done')
    expect(createOnboarding(store).getState().phase).toBe('done') // and stays done
  })

  it('a bad or unknown saved value falls back to a new player', () => {
    expect(loadOnboard(mem({ [WELCOME_KEY]: '{oops' }))).toBe('intro')
    expect(loadOnboard(mem({ [WELCOME_KEY]: '{"v":1,"phase":"party"}' }))).toBe('intro')
    expect(loadOnboard(mem({ [WELCOME_KEY]: 'null' }))).toBe('intro')
  })

  it('works, in memory, when storage is blocked or missing', () => {
    for (const store of [boom, null]) {
      const s = createOnboarding(store)
      expect(s.getState().phase).toBe('intro')
      s.introDone()
      expect(s.getState().phase).toBe('day1')
      s.skip()
      expect(s.getState().phase).toBe('done')
    }
  })

  it('tells listeners about each change, and only real changes', () => {
    const s = createOnboarding(mem())
    const seen = vi.fn()
    const off = s.subscribe(seen)
    s.introDone()
    s.introDone() // no change
    expect(seen).toHaveBeenCalledTimes(1)
    off()
    s.skip()
    expect(seen).toHaveBeenCalledTimes(1)
  })
})

describe('skip', () => {
  it.each(['intro', 'day1', 'day2'] as const)('from %s goes straight to done, and is remembered', (from) => {
    const store = from === 'intro' ? mem() : saved(from)
    const s = createOnboarding(store)
    expect(s.getState().phase).toBe(from)
    s.skip()
    expect(s.getState()).toEqual({ phase: 'done', replay: false })
    expect(createOnboarding(store).getState().phase).toBe('done')
  })

  it('from a replay also ends in done', () => {
    const store = saved('day2')
    const s = createOnboarding(store)
    s.replayIntro()
    s.skip()
    expect(s.getState()).toEqual({ phase: 'done', replay: false })
    expect(createOnboarding(store).getState().phase).toBe('done')
  })

  it('when already done there is nothing to do', () => {
    const s = createOnboarding(saved('done'))
    const before = s.getState()
    s.skip()
    expect(s.getState()).toBe(before)
  })
})

describe('replayIntro (the big ORBI on the Start screen)', () => {
  it('plays the intro again, then goes back to where the player was', () => {
    for (const phase of ['day1', 'day2', 'done'] as const) {
      const s = createOnboarding(saved(phase))
      s.replayIntro()
      expect(s.getState()).toEqual({ phase, replay: true })
      expect(introShowing(s.getState(), false)).toBe(true)
      s.introDone()
      expect(s.getState()).toEqual({ phase, replay: false })
    }
  })

  it('does not rewrite what is saved, so a reload mid-replay is still done', () => {
    const store = saved('done')
    const s = createOnboarding(store)
    s.replayIntro()
    expect(createOnboarding(store).getState()).toEqual({ phase: 'done', replay: false })
  })

  it('for a player who has not seen the intro yet, it is the first showing: day 1 follows', () => {
    const store = mem()
    const s = createOnboarding(store)
    s.replayIntro()
    expect(s.getState()).toEqual({ phase: 'intro', replay: true })
    s.introDone()
    expect(s.getState()).toEqual({ phase: 'day1', replay: false })
    expect(createOnboarding(store).getState().phase).toBe('day1')
  })

  it('asking twice changes nothing, and day events are ignored while it plays', () => {
    const s = createOnboarding(saved('day1'))
    s.replayIntro()
    const during = s.getState()
    s.replayIntro()
    s.dayDone()
    expect(s.getState()).toBe(during)
  })
})

describe('when the intro is on screen', () => {
  it('the first time: only once a game has begun', () => {
    expect(introShowing({ phase: 'intro', replay: false }, false)).toBe(false)
    expect(introShowing({ phase: 'intro', replay: false }, true)).toBe(true)
  })
  it('later: only on a replay', () => {
    expect(introShowing({ phase: 'done', replay: false }, true)).toBe(false)
    expect(introShowing({ phase: 'day1', replay: false }, true)).toBe(false)
    expect(introShowing({ phase: 'done', replay: true }, false)).toBe(true)
  })
})

describe('migration from the old paw tour', () => {
  it('a player with astra-tour-v1 is done, and that is saved to the new key', () => {
    const store = mem({ [LEGACY_TOUR_KEY]: 'true' })
    expect(createOnboarding(store).getState().phase).toBe('done')
    expect(JSON.parse(store.data[WELCOME_KEY]!)).toEqual({ v: 1, phase: 'done' })
  })

  it('any value on the old key counts', () => {
    expect(loadOnboard(mem({ [LEGACY_TOUR_KEY]: '1' }))).toBe('done')
  })

  it('the new key wins when both are there', () => {
    expect(loadOnboard(mem({ [LEGACY_TOUR_KEY]: 'true', [WELCOME_KEY]: '{"v":1,"phase":"day2"}' }))).toBe('day2')
  })
})

describe('Day 1, full assist: one step at a time, each waits for the real action', () => {
  const f = (o: Partial<Day1Facts> = {}): Day1Facts => ({ flare: true, sunOpened: false, shieldGiven: false, guessOpen: true, walked: false, left: 6, ...o })

  it('the steps are Sun, dome, guess, short moonwalk, Next', () => {
    expect(DAY1_STEPS).toEqual(['sun', 'dome', 'guess', 'walk', 'next'])
    let facts = f()
    const seen: string[] = [day1Step(facts)]
    for (const change of [{ sunOpened: true }, { shieldGiven: true, left: 5 }, { guessOpen: false }, { walked: true, left: 4 }]) {
      facts = { ...facts, ...change }
      seen.push(day1Step(facts))
    }
    expect(seen).toEqual(['sun', 'dome', 'guess', 'walk', 'next'])
  })

  it('stays on a step until that action happens, whatever else is done', () => {
    expect(day1Step(f({ shieldGiven: true, guessOpen: false, walked: true }))).toBe('sun')
    expect(day1Step(f({ sunOpened: true, guessOpen: false, walked: true }))).toBe('dome')
    expect(day1Step(f({ sunOpened: true, shieldGiven: true, walked: true }))).toBe('guess')
    expect(day1Step(f({ sunOpened: true, shieldGiven: true, guessOpen: false }))).toBe('walk')
  })

  it('skips the Sun and the guess when no flare is on the Sun', () => {
    expect(day1Step(f({ flare: false, guessOpen: false }))).toBe('dome')
    expect(day1Step(f({ flare: false, guessOpen: false, shieldGiven: true }))).toBe('walk')
  })

  it('does not ask for a block when none is left', () => {
    expect(day1Step(f({ sunOpened: true, guessOpen: false, left: 0 }))).toBe('next')
    expect(day1Step(f({ sunOpened: true, shieldGiven: true, guessOpen: false, left: 0 }))).toBe('next')
  })

  it('every step has a caption of 3 words or fewer', () => {
    for (const step of DAY1_STEPS) {
      const words = CAPTIONS[step].trim().split(/\s+/)
      expect(words.length, CAPTIONS[step]).toBeGreaterThan(0)
      expect(words.length, CAPTIONS[step]).toBeLessThanOrEqual(3)
    }
  })
})

describe('Day 2, light assist: the paw only for new things', () => {
  const base = { cardOpen: false, walked: true, left: 6, sticker: false }
  it('the first surprise card, until it is answered', () => {
    expect(day2NewThing('play', { ...base, cardOpen: true })).toBe('card')
    expect(day2NewThing('play', { ...base, cardOpen: true, walked: false })).toBe('card') // the card comes first
    expect(day2NewThing('play', base)).toBeNull()
  })
  it('the first moonwalk, only if it has never been chosen and a block is free', () => {
    expect(day2NewThing('play', { ...base, walked: false })).toBe('walk')
    expect(day2NewThing('play', { ...base, walked: false, left: 0 })).toBeNull()
    expect(day2NewThing('play', { ...base, walked: true })).toBeNull()
  })
  it('the Journal sticker, on the summary after a reveal', () => {
    expect(day2NewThing('summary', { ...base, sticker: true })).toBe('journal')
    expect(day2NewThing('summary', base)).toBeNull()
    expect(day2NewThing('play', { ...base, sticker: true })).toBeNull()
    expect(day2NewThing('lapse', { ...base, sticker: true, cardOpen: true })).toBeNull()
  })
})

describe('after a quiet spell: the next sensible thing', () => {
  const base = { flare: false, sunOpened: false, guessOpen: false, left: 6, air: 0, shield: 0 }
  it('an unread flare first, then the guess, then blocks, then Next', () => {
    expect(idleTarget({ ...base, flare: true })).toBe('sun')
    expect(idleTarget({ ...base, flare: true, sunOpened: true, guessOpen: true })).toBe('guess')
    expect(idleTarget({ ...base })).toBe('dome')
    expect(idleTarget({ ...base, shield: 2 })).toBe('habitat')
    expect(idleTarget({ ...base, shield: 2, air: 1 })).toBe('next')
    expect(idleTarget({ ...base, left: 0 })).toBe('next')
  })

  it('waits 8 s on Day 2 and 12 s from Day 3; Day 1 and the intro have no wait', () => {
    expect(IDLE_MS_DAY2).toBe(8_000)
    expect(IDLE_MS).toBe(12_000)
    expect(idleMs('day2')).toBe(8_000)
    expect(idleMs('done')).toBe(12_000)
    expect(idleMs('day1')).toBeNull()
    expect(idleMs('intro')).toBeNull()
  })
})

describe('where the paw is, all rules together', () => {
  const f = (o: Partial<AssistFacts> = {}): AssistFacts => ({
    phase: 'day1',
    view: 'play',
    flare: true,
    sunOpened: false,
    guessOpen: true,
    shieldGiven: false,
    walked: false,
    left: 6,
    air: 0,
    shield: 0,
    cardOpen: false,
    sticker: false,
    idle: false,
    ...o,
  })

  it('no paw while the intro plays or the day runs by', () => {
    expect(assistTarget(f({ phase: 'intro' }))).toBeNull()
    for (const phase of ['day1', 'day2', 'done'] as const) expect(assistTarget(f({ phase, view: 'lapse', idle: true, cardOpen: true }))).toBeNull()
  })

  it('Day 1: always a paw, on the step, and on Next in the summary', () => {
    expect(assistTarget(f())).toBe('sun')
    expect(assistTarget(f({ sunOpened: true }))).toBe('dome')
    expect(assistTarget(f({ sunOpened: true, shieldGiven: true, guessOpen: false, walked: true }))).toBe('next')
    expect(assistTarget(f({ view: 'summary' }))).toBe('next')
  })

  it('Day 2: new things at once, anything else only after the quiet spell', () => {
    const d2 = (o: Partial<AssistFacts> = {}) => f({ phase: 'day2', flare: false, guessOpen: false, walked: true, ...o })
    expect(assistTarget(d2())).toBeNull()
    expect(assistTarget(d2({ cardOpen: true }))).toBe('card')
    expect(assistTarget(d2({ walked: false }))).toBe('walk')
    expect(assistTarget(d2({ idle: true }))).toBe('dome')
    expect(assistTarget(d2({ idle: true, cardOpen: true }))).toBe('card')
    expect(assistTarget(d2({ view: 'summary', sticker: true }))).toBe('journal')
    expect(assistTarget(d2({ view: 'summary', idle: true }))).toBeNull()
  })

  it('from Day 3: only after the quiet spell, never for new things', () => {
    const d3 = (o: Partial<AssistFacts> = {}) => f({ phase: 'done', flare: false, guessOpen: false, ...o })
    expect(assistTarget(d3({ cardOpen: true, walked: false }))).toBeNull()
    expect(assistTarget(d3({ view: 'summary', sticker: true }))).toBeNull()
    expect(assistTarget(d3({ idle: true }))).toBe('dome')
    expect(assistTarget(d3({ idle: true, flare: true }))).toBe('sun')
  })
})

describe('the idle timer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('fires once after 12 s of nothing', () => {
    const idle = vi.fn()
    const t = createIdleTimer(idle)
    t.poke()
    vi.advanceTimersByTime(IDLE_MS - 1)
    expect(idle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(idle).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(IDLE_MS * 3)
    expect(idle).toHaveBeenCalledTimes(1)
  })

  it('on Day 2 it fires after 8 s', () => {
    const idle = vi.fn()
    const t = createIdleTimer(idle, IDLE_MS_DAY2)
    t.poke()
    vi.advanceTimersByTime(7_999)
    expect(idle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(idle).toHaveBeenCalledTimes(1)
  })

  it('every tap starts the wait over', () => {
    const idle = vi.fn()
    const t = createIdleTimer(idle)
    t.poke()
    vi.advanceTimersByTime(10_000)
    t.poke()
    vi.advanceTimersByTime(10_000)
    expect(idle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2_000)
    expect(idle).toHaveBeenCalledTimes(1)
    t.poke() // after it showed, a tap and 12 s more brings it back
    vi.advanceTimersByTime(IDLE_MS)
    expect(idle).toHaveBeenCalledTimes(2)
  })

  it('stop cancels it', () => {
    const idle = vi.fn()
    const t = createIdleTimer(idle)
    t.poke()
    t.stop()
    vi.advanceTimersByTime(IDLE_MS * 2)
    expect(idle).not.toHaveBeenCalled()
  })
})

describe('read-aloud for short captions', () => {
  const spoken: string[] = []
  beforeEach(() => {
    spoken.length = 0
    _resetGestureForTests()
    setSoundEnabled(true)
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
    vi.unstubAllGlobals()
    setSoundEnabled(true)
  })

  it('stays silent until the child has touched the screen', () => {
    expect(readCaption('Tap the Sun')).toBe(false)
    noteGesture()
    expect(readCaption('Tap the Sun')).toBe(true)
    expect(spoken).toEqual(['Tap the Sun'])
  })

  it('a real tap on the page counts as a gesture', () => {
    document.dispatchEvent(new Event('pointerdown'))
    expect(readCaption('Hello')).toBe(true)
  })

  it('reads three words or fewer, and nothing longer', () => {
    noteGesture()
    expect(readCaption('One two three')).toBe(true)
    expect(readCaption('One two three four')).toBe(false)
    expect(readCaption('   ')).toBe(false)
    expect(spoken).toEqual(['One two three'])
  })

  it('respects mute', () => {
    noteGesture()
    setSoundEnabled(false)
    expect(readCaption('Hi ORBI')).toBe(false)
    setSoundEnabled(true)
    expect(readCaption('Hi ORBI')).toBe(true)
  })

  it('fails silently when speech is missing or throws', () => {
    noteGesture()
    // @ts-expect-error remove the fake
    delete window.speechSynthesis
    expect(readCaption('Hi ORBI')).toBe(false)
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel: () => undefined,
        speak: () => {
          throw new Error('no voice')
        },
      },
      configurable: true,
    })
    expect(() => readCaption('Hi ORBI')).not.toThrow()
    expect(readCaption('Hi ORBI')).toBe(false)
  })
})
