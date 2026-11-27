import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { setSoundEnabled } from '../audio'
import { newGame } from '../engine/game'
import { CALM_MODEL, MoonBaseScene } from '../scene'
import { barsFromGame, CARD_MS, CREW_METER, CrewCard, CrewCardHost, crewAt, crewCardModel, crewLine, type CrewBars } from './crewcard'
import { CREW, LOW, type CrewId } from './look'
import { METERS } from './meters'
import { _resetGestureForTests } from './onboarding'

const BARS: CrewBars = { air: 62, power: 48, food: 20, hasFood: true, science: 3, goal: 12 }
const IDS: CrewId[] = ['safia', 'kofi', 'leo', 'mei']
const card = () => document.querySelector<HTMLElement>('[data-crew-card]')
/** The words a child can see on the card (the screen-reader sentence is not shown). */
const seenWords = (el: HTMLElement) => {
  const words: string[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('.sr')) continue
    words.push(...(node.textContent ?? '').trim().split(/\s+/).filter(Boolean))
  }
  return words
}
/** Give an element a place on the screen (jsdom has no layout). */
const place = (el: Element, left: number, top: number, width: number, height: number) => {
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
}
const tapAt = (el: Element, x: number, y: number) => {
  fireEvent.pointerDown(el, { clientX: x, clientY: y })
  fireEvent.click(el, { clientX: x, clientY: y })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('who does what', () => {
  it('pairs each crew member with the bar their job fills, as in look.ts', () => {
    expect(CREW.map((c) => [c.name, c.job, CREW_METER[c.id].meter])).toEqual([
      ['Safia', 'Plants', 'food'],
      ['Kofi', 'Power', 'power'],
      ['Leo', 'Air', 'air'],
      ['Mei', 'Radio', 'science'],
    ])
  })

  it('uses the same icon and colour as that bar', () => {
    for (const id of ['safia', 'kofi', 'leo'] as const) {
      const bar = METERS.find((m) => m.key === CREW_METER[id].meter)!
      expect(CREW_METER[id].Icon).toBe(bar.Icon)
      expect(CREW_METER[id].color).toBe(bar.color)
    }
  })
})

describe('what a crew card shows', () => {
  it('the fill is the bar as the base bars draw it: ten segments', () => {
    expect(crewCardModel('leo', BARS)).toMatchObject({ name: 'Leo', job: 'Air', segments: 6, low: false })
    expect(crewCardModel('kofi', BARS)).toMatchObject({ name: 'Kofi', job: 'Power', segments: 5, low: false })
    expect(crewCardModel('safia', BARS)).toMatchObject({ name: 'Safia', job: 'Plants', segments: 2, low: true })
    expect(crewCardModel('mei', BARS)).toMatchObject({ name: 'Mei', job: 'Radio', segments: 2, low: false }) // 3 of 12 science
  })

  it('a bar under its low mark is flagged low, the same marks as the crew faces use', () => {
    expect(crewCardModel('leo', { ...BARS, air: LOW.air - 1 }).low).toBe(true)
    expect(crewCardModel('leo', { ...BARS, air: LOW.air }).low).toBe(false)
    expect(crewCardModel('kofi', { ...BARS, power: LOW.power - 1 }).low).toBe(true)
  })

  it('says it all in one sentence for screen readers', () => {
    expect(crewCardModel('leo', BARS).label).toBe('Leo, Air, 62 percent')
    expect(crewCardModel('safia', BARS).label).toBe('Safia, Plants, low, 20 percent')
    expect(crewCardModel('mei', BARS).label).toBe('Mei, Radio, science 3 of 12')
  })

  it('has no bar when that bar is not in play: no game, or a mission without the food bar', () => {
    expect(crewCardModel('leo', null)).toMatchObject({ segments: null, low: false, label: 'Leo, Air' })
    expect(crewCardModel('safia', { ...BARS, hasFood: false })).toMatchObject({ segments: null, low: false, label: 'Safia, Plants' })
  })

  it('reads the bars from the real game', () => {
    const g = { ...newGame({ mode: 'commander', siteId: 'region-3', seed: 2 }), air: 71, power: 55, food: 44, science: 2 }
    expect(barsFromGame(g)).toEqual({ air: 71, power: 55, food: 44, hasFood: true, science: 2, goal: g.goal })
    expect(barsFromGame(newGame({ mode: 'cadet', siteId: 'region-3', seed: 2 })).hasFood).toBe(false)
  })

  it.each(IDS)('%s: the face, the name, the job icon, the fill, and 3 words or fewer', (id) => {
    render(<CrewCard id={id} bars={BARS} />)
    const el = card()!
    expect(el.getAttribute('data-crew-card')).toBe(id)
    expect(el.querySelector('img')!.getAttribute('src')).toContain(`crew/${id}-happy.webp`)
    const who = CREW.find((c) => c.id === id)!
    expect(seenWords(el)).toEqual([who.name, who.job])
    expect(seenWords(el).length).toBeLessThanOrEqual(3)
    expect(el.querySelector('.cc-job svg')).not.toBeNull()
    expect(el.querySelectorAll('.cc-segs i').length).toBe(10)
    expect(el.querySelectorAll('.cc-segs i.on').length).toBe(crewCardModel(id, BARS).segments)
    expect(screen.getByRole('status').textContent).toContain(crewCardModel(id, BARS).label)
  })

  it('shows the face in the mood it was tapped in, and a warning shape when the bar is low', () => {
    render(<CrewCard id="safia" mood="worried" bars={BARS} />)
    expect(card()!.querySelector('img')!.getAttribute('src')).toContain('crew/safia-worried.webp')
    expect(card()!.classList.contains('low')).toBe(true)
    expect(card()!.querySelector('.cc-warn')).not.toBeNull()
    cleanup()
    render(<CrewCard id="leo" bars={BARS} />)
    expect(card()!.classList.contains('low')).toBe(false)
    expect(card()!.querySelector('.cc-warn')).toBeNull()
  })

  it('never takes a tap, so nothing under it is blocked', () => {
    render(<CrewCard id="leo" bars={BARS} />)
    expect(card()!.querySelector('button, a, [tabindex]')).toBeNull()
  })

  it('ORBI says the name and the job, in 3 words or fewer', () => {
    expect(crewLine('leo')).toBe('Leo. Air.')
    for (const id of IDS) expect(crewLine(id).split(/\s+/).length).toBeLessThanOrEqual(3)
  })
})

describe('finding the crew face under a tap', () => {
  it('knows a face by its data-crew mark or by its picture', () => {
    render(
      <div>
        <span data-crew="kofi" data-mood="worried" data-testid="a">
          <b data-testid="inner">x</b>
        </span>
        <img data-testid="b" src="/base/art/crew/mei-surprised.webp" alt="" />
        <img data-testid="c" src="/base/art/orbi/orbi-open.webp" alt="" />
        <span data-crew="nobody" data-testid="d" />
      </div>,
    )
    expect(crewAt(screen.getByTestId('inner'), 0, 0)).toMatchObject({ id: 'kofi', mood: 'worried' })
    expect(crewAt(screen.getByTestId('b'), 0, 0)).toMatchObject({ id: 'mei', mood: 'surprised' })
    expect(crewAt(screen.getByTestId('c'), 0, 0)).toBeNull()
    expect(crewAt(screen.getByTestId('d'), 0, 0)).toBeNull()
    expect(crewAt(null, 0, 0)).toBeNull()
  })

  it('finds a face that taps pass through (the scene), by where it is on screen', () => {
    render(
      <div>
        <div data-testid="ground">ground</div>
        <span data-crew="leo" data-mood="happy" style={{ pointerEvents: 'none' }} />
      </div>,
    )
    place(document.querySelector('[data-crew="leo"]')!, 160, 200, 34, 34)
    expect(crewAt(screen.getByTestId('ground'), 177, 217)).toMatchObject({ id: 'leo', mood: 'happy' })
    expect(crewAt(screen.getByTestId('ground'), 300, 217)).toBeNull()
  })

  it('a small face still has a finger-sized target (44 px)', () => {
    render(<span data-crew="leo" />)
    place(document.querySelector('[data-crew="leo"]')!, 160, 200, 30, 30)
    expect(crewAt(document.body, 156, 196)).toMatchObject({ id: 'leo' }) // 4 px outside the picture, inside 44 px
    expect(crewAt(document.body, 150, 196)).toBeNull()
  })

  it('a button, a bubble or a dialog on top of a face keeps its tap', () => {
    render(
      <div>
        <span data-crew="leo" />
        <button data-testid="btn">Go</button>
        <div className="sc-bubble" data-testid="bubble" />
        <div role="dialog" data-testid="dialog" />
      </div>,
    )
    place(document.querySelector('[data-crew="leo"]')!, 160, 200, 34, 34)
    for (const id of ['btn', 'bubble', 'dialog']) expect(crewAt(screen.getByTestId(id), 177, 217)).toBeNull()
  })

  it('ignores a face that is hidden', () => {
    render(
      <div hidden>
        <span data-crew="leo" />
      </div>,
    )
    place(document.querySelector('[data-crew="leo"]')!, 160, 200, 34, 34)
    expect(crewAt(document.body, 177, 217)).toBeNull()
  })
})

describe('tap a crew face, anywhere', () => {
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

  const page = () =>
    render(
      <div>
        <CrewCardHost bars={BARS} />
        <span data-crew="leo" data-mood="happy" data-testid="leo" />
        <span data-crew="kofi" data-mood="worried" data-testid="kofi" />
        <p data-testid="else">somewhere else</p>
      </div>,
    )

  it('opens that crew member’s card, and ORBI reads the name and the job', () => {
    page()
    expect(card()).toBeNull()
    tapAt(screen.getByTestId('leo'), 5, 5)
    expect(card()!.getAttribute('data-crew-card')).toBe('leo')
    expect(spoken).toEqual(['Leo. Air.'])
  })

  it('another face swaps the card; a tap anywhere else, or Escape, closes it', () => {
    page()
    tapAt(screen.getByTestId('leo'), 5, 5)
    tapAt(screen.getByTestId('kofi'), 5, 5)
    expect(card()!.getAttribute('data-crew-card')).toBe('kofi')
    expect(card()!.querySelector('img')!.getAttribute('src')).toContain('kofi-worried')
    expect(document.querySelectorAll('[data-crew-card]').length).toBe(1)
    tapAt(screen.getByTestId('else'), 5, 5)
    expect(card()).toBeNull()
    tapAt(screen.getByTestId('leo'), 5, 5)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(card()).toBeNull()
  })

  it('goes away by itself after a few seconds', () => {
    vi.useFakeTimers()
    page()
    tapAt(screen.getByTestId('leo'), 5, 5)
    act(() => void vi.advanceTimersByTime(CARD_MS - 1))
    expect(card()).not.toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(card()).toBeNull()
  })

  it('is silent when sound is off, and still shows the card', () => {
    setSoundEnabled(false)
    page()
    tapAt(screen.getByTestId('leo'), 5, 5)
    expect(card()).not.toBeNull()
    expect(spoken).toEqual([])
  })

  it('a drag that ends on a face is not a tap', () => {
    page()
    fireEvent.pointerDown(screen.getByTestId('else'), { clientX: 200, clientY: 600 })
    fireEvent.click(screen.getByTestId('leo'), { clientX: 5, clientY: 5 })
    expect(card()).toBeNull()
  })

  it('works on the faces in the Moon base scene, and the building under the face still gets the tap', () => {
    const picked = vi.fn()
    render(
      <div onClick={picked}>
        <CrewCardHost bars={BARS} />
        <MoonBaseScene model={{ ...CALM_MODEL, moods: { ...CALM_MODEL.moods, kofi: 'worried' } }} calm />
      </div>,
    )
    const kofi = document.querySelector('.sc-crew[data-crew="kofi"]')!
    place(kofi, 70, 221, 34, 34)
    tapAt(document.querySelector('[data-building="shield"]')!, 87, 238)
    expect(card()!.getAttribute('data-crew-card')).toBe('kofi')
    expect(card()!.querySelector('img')!.getAttribute('src')).toContain('kofi-worried')
    expect(picked).toHaveBeenCalledTimes(1) // the tap was not swallowed
  })
})
