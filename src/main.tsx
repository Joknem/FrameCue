import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './workspace.css'
import './gallery.css'
import './studio.css'
import mark from './assets/mark.svg?inline'
import { isTauri } from '@tauri-apps/api/core'

if (isTauri() && navigator.platform.startsWith('Mac')) document.documentElement.classList.add('mac')
const icon = document.createElement('link')
icon.rel = 'icon'
icon.href = mark
document.head.appendChild(icon)

createRoot(document.getElementById('root')!).render(<App />)
