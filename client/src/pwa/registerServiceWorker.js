/* Registers the service worker in production builds.
 *
 * Development is intentionally excluded: Vite's dev server uses unbundled
 * module URLs, and a cache-first asset strategy would make hot reload and
 * debugging confusing. Use `npm run build && npm run preview` to exercise the
 * service worker locally.
 */

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch((error) => {
        // A failed registration must not stop the app from working.
        console.warn('SolarFlow service worker registration failed.', error)
      })
  })
}
