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
  const [showHelp, setShowHelp] = useState(false)
  const [serviceWorkerState, setServiceWorkerState] = useState(() =>
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? 'unknown'
      : 'unsupported',
  )

  const ios = isIosDevice()
  const hasNativePrompt = Boolean(installEvent)

  useEffect(() => subscribeToInstallPrompt(setInstallEvent), [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      return undefined
    }

    let active = true

    function updateServiceWorkerState(registration) {
      if (active) {
        setServiceWorkerState(registration?.active ? 'active' : 'inactive')
      }
    }

    navigator.serviceWorker
      .getRegistration()
      .then(updateServiceWorkerState)
      .catch(() => {
        if (active) {
          setServiceWorkerState('inactive')
        }
      })

    navigator.serviceWorker.ready.then(updateServiceWorkerState).catch(() => {})

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    function handleInstalled() {
      setInstalled(true)
      setShowHelp(false)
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
    if (!showHelp) {
      return undefined
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowHelp(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showHelp])

  if (installed) {
    return null
  }

  async function handleInstall() {
    if (!installEvent) {
      setShowHelp((open) => !open)
      return
    }

    setInstalling(true)

    try {
      const choice = await promptInstall()

      if (choice?.outcome === 'accepted') {
        setInstalled(true)
        setShowHelp(false)
      } else if (choice === null) {
        // The native prompt was unavailable or rejected by the browser. Offer
        // the manual route instead of leaving the click with no feedback.
        setShowHelp(true)
      }
    } finally {
      setInstalling(false)
    }
  }

  const serviceWorkerNote =
    serviceWorkerState === 'inactive'
      ? 'The install option needs the deployed HTTPS site. The local development server does not register the service worker.'
      : serviceWorkerState === 'unsupported'
        ? 'This browser does not support app installation. Use Chrome or Edge on desktop, or Safari on iPhone or iPad.'
        : null

  return (
    <div className="install-prompt">
      <button
        aria-expanded={hasNativePrompt ? undefined : showHelp}
        aria-haspopup={hasNativePrompt ? undefined : 'dialog'}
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

      {showHelp ? (
        <div
          aria-label={ios ? 'Install SolarFlow on iPhone or iPad' : 'Install SolarFlow'}
          className="install-help"
          role="dialog"
        >
          <div className="install-help-header">
            <strong>Install SolarFlow</strong>
            <button
              aria-label="Close install instructions"
              className="install-help-close"
              onClick={() => setShowHelp(false)}
              type="button"
            >
              ×
            </button>
          </div>

          {ios ? (
            <ol>
              <li>Open this page in Safari.</li>
              <li>Tap the Share button.</li>
              <li>
                Choose <strong>Add to Home Screen</strong>.
              </li>
            </ol>
          ) : (
            <>
              <ol>
                <li>
                  <strong>Chrome or Edge:</strong> use the install icon in the
                  address bar, or open the browser menu and choose{' '}
                  <strong>Install SolarFlow</strong>.
                </li>
                <li>
                  <strong>Android:</strong> open the browser menu and choose{' '}
                  <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>
                  <strong>iPhone or iPad:</strong> open the site in Safari, tap
                  Share, then <strong>Add to Home Screen</strong>.
                </li>
              </ol>
              <p className="install-help-note">
                Firefox desktop does not support installing web apps.
              </p>
              {serviceWorkerNote ? (
                <p className="install-help-note">{serviceWorkerNote}</p>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
