import { authState } from './auth.js'
import { reactive, watch } from 'vue'
import { clearAvailability, isSlotAvailable, refreshAvailability } from './turnos.js'
import { listBusinesses, listServices, requestCustomerBooking } from '../services/turnia.js'
export { timeSlots } from './turnos.js'

export const services = reactive([])
export const businesses = reactive([])
export const catalog = reactive({ loading: false, error: '', loaded: false })
export const VIP_SURCHARGE = 1500
export const booking = reactive({ barberId: null, serviceId: null, date: '', time: null,
  turnoId: null, requestId: null, receipt: null, vip: false })
let catalogRequest = 0
let bookingVersion = 0
export function resetBooking() {
  bookingVersion++
  Object.assign(booking, { barberId: null, serviceId: null, date: '', time: null,
    turnoId: null, requestId: null, receipt: null, vip: false })
  services.splice(0)
  clearAvailability()
}
export async function loadBusinesses() {
  catalog.loading = true; catalog.error = ''; catalog.loaded = false
  try {
    const rows = await listBusinesses()
    businesses.splice(0, businesses.length, ...rows)
    catalog.loaded = true
    if (rows.length === 1) await selectBusiness(rows[0].id)
    else if (booking.barberId && !rows.some((b) => b.id === booking.barberId)) await selectBusiness(null)
  } catch (e) { catalog.error = e.message }
  finally { catalog.loading = false }
}
export async function selectBusiness(id) {
  const request = ++catalogRequest
  booking.barberId = id || null; booking.serviceId = null; booking.time = null
  clearAvailability(); services.splice(0)
  if (!id) return
  catalog.loading = true; catalog.error = ''
  try {
    const rows = await listServices(id)
    if (request !== catalogRequest) return
    services.splice(0, services.length, ...rows.map((s) => ({ id: s.id, name: s.nombre, duration: `${s.duracion_min} min`, price: Number(s.precio) })))
    if (booking.date) await refreshAvailability(id, booking.date, booking.serviceId)
  } catch (e) { if (request === catalogRequest) catalog.error = e.message }
  finally { if (request === catalogRequest) catalog.loading = false }
}
export function selectedService() { return services.find((s) => s.id === booking.serviceId) || null }
export function totalPrice() { const s = selectedService(); return s ? s.price + (booking.vip ? VIP_SURCHARGE : 0) : 0 }
export function validPhone(value) { return /^[+()\d .-]+$/.test(value) && value.replace(/\D/g, '').length >= 6 && value.replace(/\D/g, '').length <= 20 && value.length <= 30 }
let submitting = false
let requestFingerprint = null
export async function submitBooking(now = new Date()) {
  if (!authState.user || authState.mode !== 'client' || authState.recovery) throw new Error('Ingresá con tu cuenta de cliente para reservar.')
  if (authState.customer?.usuario_id !== authState.user.id || !authState.customer?.nombre || !authState.customer?.email) throw new Error('No pudimos cargar los datos de tu cuenta. Volvé a iniciar sesión.')
  if (booking.receipt) return booking.receipt
  if (submitting) throw new Error('La solicitud ya se está enviando.')
  const service = selectedService()
  if (!service || !booking.barberId || !isSlotAvailable(booking.date, booking.time, now)) throw new Error('La fecha o el horario ya no están disponibles.')
  const fingerprint = JSON.stringify([authState.user.id, booking.barberId, service.id, booking.date, booking.time, booking.vip])
  if (!booking.requestId || requestFingerprint !== fingerprint) booking.requestId = crypto.randomUUID()
  requestFingerprint = fingerprint
  submitting = true
  const version = bookingVersion, owner = authState.user?.id ?? null
  try {
    const result = await requestCustomerBooking({ p_profesional_id: booking.barberId, p_servicio_id: service.id, p_fecha: booking.date, p_hora: booking.time,
      p_vip: booking.vip, p_solicitud_id: booking.requestId })
    if (version !== bookingVersion || (authState.user?.id ?? null) !== owner) throw new Error('La sesión cambió. Revisá tus turnos antes de volver a solicitarlo.')
    booking.turnoId = result.id; booking.receipt = result
    return result
  } catch (e) {
    await refreshAvailability(booking.barberId, booking.date, booking.serviceId)
    throw e
  } finally { submitting = false }
}

watch(() => authState.user?.id, (user, previous) => {
  if (previous && user !== previous) resetBooking()
})
