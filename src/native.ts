import { useState, useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@tauri-apps/api/core'

export const win = isTauri() && navigator.platform.startsWith('Win') ? getCurrentWindow() : null

export function useNativeFrame() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (win)
      void win
        .setDecorations(false)
        .then(() => setActive(true))
        .catch(() => setActive(false))
  }, [])
  return active
}
