import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './features/research/research.css'
import './features/research/features.css'
import './features/research/workspace.css'
import './features/research/conversation.css'
import './features/research/compact.css'
import App from './App.tsx'
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
