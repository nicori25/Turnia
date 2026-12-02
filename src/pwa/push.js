import { subscribePush, unsubscribePush } from '../services/turnia.js'
import { isIos, standalone } from './install.js'
export function publicKeyBytes(key) {
  let raw
  try { raw = atob(key.replace(/-/g,'+').replace(/_/g,'/') + '='.repeat((4-key.length%4)%4)) }
  catch { throw new Error('La clave pública de notificaciones no es válida.') }
  if (raw.length !== 65 || raw.charCodeAt(0) !== 4) throw new Error('La clave pública de notificaciones no es válida.')
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
export async function enablePush(owner, isCurrent = () => true, config) {
  const check = () => { if (!isCurrent()) throw new Error('La cuenta cambió. Volvé a activar los avisos desde tu cuenta.') }
  check()
  if (isIos() && !standalone()) throw new Error('En iPhone, agregá Turnia a inicio desde Safari y abrila desde su icono antes de activar los avisos.')
  if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('Este navegador no permite avisos push. Probá instalar Turnia desde Chrome, Edge o Safari actualizado.')
  if (!config?.enabled || !config.publicKey) throw new Error('Los avisos del celular todavía no están activados en el servidor. Tus notificaciones siguen disponibles dentro de Turnia.')
  check()
  const key = publicKeyBytes(config.publicKey)
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('No se concedió el permiso. Podés habilitarlo desde la configuración del navegador o del celular.')
  check()
  let timer
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Actualizá Turnia para terminar de preparar las notificaciones.')),15000) }),
  ]).finally(() => clearTimeout(timer))
  check()
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && (!subscription.options?.applicationServerKey || !equalKeys(new Uint8Array(subscription.options.applicationServerKey), key))) { await subscription.unsubscribe(); subscription = null }
  subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  try { check(); await subscribePush(subscription.toJSON(),owner,config.publicKey); check() }
  catch (e) {
    // Una suscripción de otra cuenta nunca se reasigna: se rota el endpoint.
    if (!e.message.includes('Renová la suscripción')) { await subscription.unsubscribe(); throw e }
    await subscription.unsubscribe()
    check()
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    try { check(); await subscribePush(subscription.toJSON(),owner,config.publicKey); check() } catch (error) { await subscription.unsubscribe(); throw error }
  }
  return 'Notificaciones activadas en este dispositivo, incluso con Turnia cerrada. La entrega depende de los permisos y la conexión del celular.'
}
function equalKeys(a,b) { return a.length === b.length && a.every((x,i) => x === b[i]) }
export async function disablePush() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  let registration
  try { registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL) } catch { return }
  const subscription = await registration?.pushManager?.getSubscription()
  if (!subscription) return
  let serverDisabled = false, browserDisabled = false
  try { await unsubscribePush(subscription.endpoint); serverDisabled = true } catch {}
  try { browserDisabled = await subscription.unsubscribe() } catch {}
  if (!serverDisabled && !browserDisabled) throw new Error('No pudimos desactivar los avisos de esta cuenta. Revisá tu conexión antes de salir o cambiar de usuario.')
  try { for (const n of await registration.getNotifications()) n.close() } catch {}
}
