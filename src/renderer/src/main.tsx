import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { AdeApi } from '../../shared/types'
import { App } from './App'
import './components/ui/ui.css'
import './styles.css'

declare global {
  interface Window {
    ade: AdeApi
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
