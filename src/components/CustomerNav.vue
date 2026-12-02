<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { authState, logout } from '../store/auth'
import { enablePush, disablePush } from '../pwa/push'
import { myNotifications, readNotification, pushConfig } from '../services/turnia'
const router = useRouter()
const notifications = ref([]), error = ref(''), open = ref(false), toast = ref(''), browserStatus = ref('')
const active = computed(() => Boolean(authState.user && authState.mode === 'client' && !authState.recovery))
const unread = computed(() => notifications.value.filter((n) => !n.leida_at).length)
const pushBusy = ref(false), configBusy = ref(false), pushSettings = ref(null)
let settingsRequest = 0
let timer, version = 0, seen = new Set()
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
  } catch (e) { if (seq === version) error.value = e.message }
}
watch(() => [active.value, authState.user?.id], () => {
  clearInterval(timer); version++; notifications.value = []; seen = new Set(); browserStatus.value = ''; pushSettings.value = null; settingsRequest++; toast.value = ''; error.value = ''
  if (active.value) { refresh(); timer = setInterval(refresh, 15000) }
}, { immediate: true })

async function loadPushSettings() {
  const seq = ++settingsRequest, owner = authState.user?.id
  configBusy.value = true; pushSettings.value = null; browserStatus.value = ''
  try {
    const settings = await pushConfig()
    if (seq !== settingsRequest || authState.user?.id !== owner) return
    pushSettings.value = settings
    if (!settings?.enabled) browserStatus.value = 'Los avisos del celular todavía no están activados en el servidor. Tus notificaciones siguen disponibles dentro de Turnia.'
  } catch (e) { if (seq === settingsRequest) browserStatus.value = e.message }
  finally { if (seq === settingsRequest) configBusy.value = false }
}
watch(() => [open.value,active.value,authState.user?.id], () => {
  if (open.value && active.value) loadPushSettings()
  else { settingsRequest++; configBusy.value = false; pushSettings.value = null }
})

window.addEventListener('focus', refresh)
onUnmounted(() => { version++; settingsRequest++; clearInterval(timer); window.removeEventListener('focus', refresh) })
async function mark(n) {
  try { if (await readNotification(n.id)) n.leida_at = new Date().toISOString() }
  catch (e) { error.value = e.message }
}
async function enableBrowser() {
  if (pushBusy.value || configBusy.value || !pushSettings.value?.enabled) return
  const owner = authState.user?.id
  pushBusy.value = true
  try { const result = await enablePush(owner, () => authState.user?.id === owner && authState.mode === 'client', pushSettings.value); if (authState.user?.id === owner) browserStatus.value = result }
  catch (e) { if (authState.user?.id === owner) browserStatus.value = e.message }
  finally { pushBusy.value = false }
}
async function disableBrowser() {
  if (pushBusy.value) return
  pushBusy.value = true
  try { await disablePush(); browserStatus.value = 'Avisos desactivados en este dispositivo. Podés seguir consultándolos en Turnia.' }
  catch (e) { browserStatus.value = e.message }
  finally { pushBusy.value = false }
}
async function leave() { try { await logout(); router.push({ name: 'client-login' }) } catch (e) { error.value = e.message } }
</script>
<template>
  <aside v-if="active" class="customer-nav">
    <nav aria-label="Cuenta de cliente"><router-link :to="{ name: 'my-appointments' }">Mis turnos</router-link><router-link :to="{ name: 'select-service' }">Reservar</router-link><button type="button" :aria-expanded="open" @click="open = !open">Notificaciones ({{ unread }})</button><button type="button" @click="leave">Salir</button></nav>
    <div v-if="toast" class="customer-toast" role="status">{{ toast }} <button @click="toast = ''; open = true">Ver avisos</button></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <section v-if="open" aria-label="Notificaciones" class="notifications-panel"><h2>Notificaciones</h2><p>Recibí los cambios del barbero en este celular, incluso con la app cerrada, después de activar el permiso.</p><button type="button" :disabled="pushBusy || configBusy || !pushSettings?.enabled" @click="enableBrowser">Activar notificaciones en el celular</button><button type="button" :disabled="pushBusy" @click="disableBrowser">Desactivar avisos de este dispositivo</button><p v-if="configBusy" role="status">Comprobando avisos del dispositivo…</p><p role="status">{{ browserStatus }}</p><p v-if="!notifications.length">No tenés avisos todavía.</p><ul><li v-for="n in notifications" :key="n.id"><strong>{{ n.mensaje }}</strong><p>{{ new Date(n.creada_at).toLocaleString('es-AR') }}</p><button v-if="!n.leida_at" @click="mark(n)">Marcar como leída</button><span v-else>Leída</span></li></ul></section>
  </aside>
</template>
