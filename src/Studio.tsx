import CueTray from './CueTray'
import StylePane from './StylePane'
import MatchPane from './MatchPane'
import type { Shared } from './Trial'
import './looks.css'

export type Mode = 'cue' | 'match' | 'style'
export default function Studio({
  mode,
  show,
  dock,
  seed,
  ...props
}: Shared & { mode: Mode; show: (v: Mode) => void; dock: HTMLDivElement | null; seed?: string }) {
  if (mode === 'style')
    return <StylePane {...props} dock={dock} seed={seed} match={() => show('match')} />
  if (mode === 'match') return <MatchPane {...props} back={() => show('style')} />
  return <CueTray {...props} match={() => show('match')} />
}
