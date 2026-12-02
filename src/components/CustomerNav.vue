<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { authState, logout } from '../store/auth'
import { myNotifications, readNotification } from '../services/turnia'
const router = useRouter()
const notifications = ref([]), error = ref(''), open = ref(false), toast = ref(''), browserStatus = ref('')
const active = computed(() => Boolean(authState.user && authState.mode === 'client' && !authState.recovery))
const unread = computed(() => notifications.value.filter((n) => !n.leida_at).length)
let timer, version = 0, seen = new Set(), first = true
async function refresh() {
  if (!active.value) return
  const seq = ++version, user = authState.user.id
  try {
    const rows = await myNotifications()
    if (seq !== version || authState.user?.id !== user) return
    const fresh = rows.filter((n) => !seen.has(n.id) && !n.leida_at)
    rows.forEach((n) => seen.add(n.id))
    notifications.value = rows; error.value = ''
    if (fresh.length) toast.value = fresh[0].mensaje
    if (!first && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      fresh.slice(0,3).forEach((n) => { try { new Notification('Turnia', { body: n.mensaje, tag: n.id }) } catch {} })
    }
    first = false
  } catch (e) { if (seq === version) error.value = e.message }
}
watch(() => [active.value, authState.user?.id], () => {
  clearInterval(timer); version++; notifications.value = []; seen = new Set(); first = true; toast.value = ''; error.value = ''
  if (active.value) { refresh(); timer = setInterval(refresh, 15000) }
}, { immediate: true })
window.addEventListener('focus', refresh)
onUnmounted(() => { version++; clearInterval(timer); window.removeEventListener('focus', refresh) })
async function mark(n) {
  try { if (await readNotification(n.id)) n.leida_at = new Date().toISOString() }
  catch (e) { error.value = e.message }
}
async function enableBrowser() {
  if (typeof Notification === 'undefined' || !window.isSecureContext) { browserStatus.value = 'Este navegador no permite avisos del sistema. Los avisos siguen disponibles aquí.'; return }
  try { browserStatus.value = await Notification.requestPermission() === 'granted' ? 'Avisos activados mientras la web esté abierta.' : 'Permiso no concedido. Podés seguir viendo los avisos aquí.' }
  catch { browserStatus.value = 'Usá las notificaciones dentro de la web en este dispositivo.' }
}
async function leave() { try { await logout(); router.push({ name: 'client-login' }) } catch (e) { error.value = e.message } }
</script>
<template>
  <aside v-if="active" class="customer-nav">
    <nav aria-label="Cuenta de cliente"><router-link :to="{ name: 'my-appointments' }">Mis turnos</router-link><router-link :to="{ name: 'select-service' }">Reservar</router-link><button type="button" :aria-expanded="open" @click="open = !open">Notificaciones ({{ unread }})</button><button type="button" @click="leave">Salir</button></nav>
    <div v-if="toast" class="customer-toast" role="status">{{ toast }} <button @click="toast = ''; open = true">Ver avisos</button></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <section v-if="open" aria-label="Notificaciones" class="notifications-panel"><h2>Notificaciones</h2><button type="button" @click="enableBrowser">Activar avisos del navegador</button><p>{{ browserStatus }}</p><p v-if="!notifications.length">No tenés avisos todavía.</p><ul><li v-for="n in notifications" :key="n.id"><strong>{{ n.mensaje }}</strong><p>{{ new Date(n.creada_at).toLocaleString('es-AR') }}</p><button v-if="!n.leida_at" @click="mark(n)">Marcar como leída</button><span v-else>Leída</span></li></ul></section>
  </aside>
</template>
