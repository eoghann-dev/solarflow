import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './app/App.jsx'
import './styles/index.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('SolarFlow could not find the root element.')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
