import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { AdeApi } from '@brewmate/contracts/types'
import { App } from './App'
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
