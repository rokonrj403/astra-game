import '@fontsource/nunito/latin-400.css'
import '@fontsource/nunito/latin-700.css'
import '@fontsource/nunito/latin-800.css'
import './styles.css'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { newGame, step } from '../engine/game'
import { makeRng } from '../engine/rng'
import type { GameState } from '../engine/types'
import { barsFromGame, CrewCardHost } from './crewcard'
import { Living } from './living'

const q = new URLSearchParams(location.search)
const mode = q.get('mode') === 'commander' ? 'commander' : 'cadet'
const base: GameState = { ...newGame({ mode, siteId: 'region-3', seed: 2 }), storms: [], flares: [], flareSeen: [], flareResolved: [], guesses: [] }
const games: Record<string, GameState> = {
  watched: { ...base, flares: [{ flareId: 'flr-44029', day: 0, stormIndex: 0 }], storms: [{ stormId: 'storm-6', arrivalDay: 3, size: 'small', profile: [1] }], flareSeen: [true], flareResolved: [false], guesses: [null] },
  reveal: { ...base, flares: [{ flareId: 'flr-44029', day: -2, stormIndex: null }], flareSeen: [true], flareResolved: [false], guesses: [null] },
  calm: base,
}
localStorage.setItem('astra-welcome-v1', JSON.stringify({ v: 1, phase: q.get('phase') ?? 'day1' }))

function Demo() {
  const [g, setG] = useState(games[q.get('game') ?? 'watched']!)
  return (
    <>
      <CrewCardHost bars={barsFromGame(g)} />
      <Living
        game={g}
        sun={null}
        onStep={(c) => {
          const n = step(g, c, makeRng(g.seed * 31 + g.day))
          setG(n)
          return n
        }}
        onOver={() => undefined}
        onData={() => undefined}
        onSun={() => undefined}
      />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Demo />)
