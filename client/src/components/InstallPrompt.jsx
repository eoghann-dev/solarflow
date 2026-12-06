import { useEffect, useState } from 'react'

import {
  promptInstall,
  subscribeToInstallPrompt,
} from '../pwa/installPrompt.js'

function isStandaloneDisplay() {
  if (typeof window === 'undefined') {
    return false
  }

  const displayModes = ['standalone', 'fullscreen', 'minimal-ui']
  const matchesDisplayMode =
    typeof window.matchMedia === 'function' &&
    displayModes.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches)

  return matchesDisplayMode || window.navigator?.standalone === true
}

function isIosDevice() {
  if (typeof navigator === 'undefined') {
    return false
  }

  const userAgent = navigator.userAgent || ''
  const isIpadOsDesktopMode =
    navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1

  return /iphone|ipad|ipod/i.test(userAgent) || isIpadOsDesktopMode
}

function InstallIcon() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="16"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  )
}

export default function InstallPrompt() {
  const [installEvent, setInstallEvent] = useState(null)
  const [installed, setInstalled] = useState(isStandaloneDisplay)
  const [installing, setInstalling] = useState(false)
  const [showIosHelp, setShowIosHelp] = useState(false)

  const ios = isIosDevice()

  useEffect(() => subscribeToInstallPrompt(setInstallEvent), [])

  useEffect(() => {
    function handleInstalled() {
      setInstalled(true)
      setShowIosHelp(false)
    }

    function handleDisplayModeChange() {
      setInstalled(isStandaloneDisplay())
    }

    const displayModeQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null

    window.addEventListener('appinstalled', handleInstalled)
    displayModeQuery?.addEventListener?.('change', handleDisplayModeChange)

    return () => {
      window.removeEventListener('appinstalled', handleInstalled)
      displayModeQuery?.removeEventListener?.('change', handleDisplayModeChange)
    }
  }, [])

  useEffect(() => {
    if (!showIosHelp) {
      return undefined
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowIosHelp(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showIosHelp])

  if (installed || (!installEvent && !ios)) {
    return null
  }

  async function handleInstall() {
    if (!installEvent) {
      setShowIosHelp((open) => !open)
      return
    }

    setInstalling(true)

    try {
      const choice = await promptInstall()

      if (choice?.outcome === 'accepted') {
        setInstalled(true)
      }
    } finally {
      setInstalling(false)
    }
  }

  return (
    <div className="install-prompt">
      <button
        aria-expanded={ios ? showIosHelp : undefined}
        aria-haspopup={ios ? 'dialog' : undefined}
        aria-label="Install SolarFlow"
        className="install-button"
        disabled={installing}
        onClick={handleInstall}
        title="Install SolarFlow"
        type="button"
      >
        <InstallIcon />
        <span className="install-button-label">
          {installing ? 'Installing…' : 'Install'}
        </span>
      </button>

      {showIosHelp ? (
        <div
          aria-label="Install SolarFlow on iPhone or iPad"
          className="install-help"
          role="dialog"
        >
          <div className="install-help-header">
            <strong>Install SolarFlow</strong>
            <button
              aria-label="Close install instructions"
              className="install-help-close"
              onClick={() => setShowIosHelp(false)}
              type="button"
            >
              ×
            </button>
          </div>
          <ol>
            <li>Open this page in Safari.</li>
            <li>Tap the Share button.</li>
            <li>
              Choose <strong>Add to Home Screen</strong>.
            </li>
          </ol>
        </div>
      ) : null}
    </div>
  )
}
