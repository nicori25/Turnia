import { reactive } from 'vue'
export const installState = reactive({ ready: false, available: false, installed: false, updateReady: false, error: '' })
let prompt, registration, initialized = false
export function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) }
export function standalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true }
export function registerPwa() {
  if (initialized) return
  initialized = true
  installState.installed = standalone()
  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); prompt = event; installState.available = true })
  window.addEventListener('appinstalled', () => { prompt = null; installState.installed = true; installState.available = false })
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' }).then((value) => {
    registration = value; installState.ready = true; installState.updateReady = Boolean(value.waiting)
    value.addEventListener('updatefound', () => {
      const worker = value.installing
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) installState.updateReady = true })
    })
  }).catch(() => { installState.error = 'No pudimos preparar la instalación. Revisá tu conexión y actualizá la página.' })
}
export async function installApp() {
  if (!prompt) return false
  const event = prompt
  await event.prompt()
  const result = await event.userChoice
  prompt = null; installState.available = false
  return result.outcome === 'accepted'
}
export function updateApp() {
  if (!registration?.waiting) return
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  registration.waiting.postMessage({ type: 'SKIP_WAITING' })
}
