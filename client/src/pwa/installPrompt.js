/* Captures the browser's install prompt as early as possible.
 *
 * `beforeinstallprompt` can fire before React has mounted, so the event is
 * stored here and exposed to components through a small subscription API.
 */

const listeners = new Set()
let deferredPrompt = null

function notify() {
  listeners.forEach((listener) => listener(deferredPrompt))
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Keep the browser's mini-infobar out of the way so the app can offer its
    // own install action while the prompt is still available.
    event.preventDefault()
    deferredPrompt = event
    notify()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
  })
}

export function subscribeToInstallPrompt(listener) {
  listeners.add(listener)
  listener(deferredPrompt)

  return () => {
    listeners.delete(listener)
  }
}

export function hasInstallPrompt() {
  return deferredPrompt !== null
}

export async function promptInstall() {
  if (!deferredPrompt) {
    return null
  }

  const promptEvent = deferredPrompt
  deferredPrompt = null
  notify()

  try {
    await promptEvent.prompt()

    if (promptEvent.userChoice) {
      return await promptEvent.userChoice
    }
  } catch {
    // The prompt can be rejected if the browser has already shown it or if
    // installability changed. The install button simply disappears.
  }

  return null
}
