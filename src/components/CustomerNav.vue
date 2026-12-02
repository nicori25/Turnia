<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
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
let timer, toastTimer, version = 0, seen = new Set(), initialized = false
const panel = ref(null), trigger = ref(null)
function hideToast() { clearTimeout(toastTimer); toast.value = '' }
function pauseToast() { clearTimeout(toastTimer) }
function resumeToast() { clearTimeout(toastTimer); if (toast.value) toastTimer = setTimeout(hideToast,6000) }
function showToast(message) { toast.value = message; resumeToast() }
async function openPanel() {
  hideToast(); open.value = true; await nextTick()
  if (open.value && active.value && panel.value && !panel.value.open) panel.value.showModal()
}
function closePanel() {
  const wasOpen = open.value; open.value = false
  if (panel.value?.open) panel.value.close()
  if (wasOpen) nextTick(() => trigger.value?.focus({ preventScroll:true }))
}
function backdrop(event) {
  if (event.target !== panel.value) return
  const r = panel.value.getBoundingClientRect()
  if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) closePanel()
}
watch(open, (value) => document.documentElement.classList.toggle('notifications-open',value))
watch(() => router.currentRoute.value.fullPath, () => { closePanel(); hideToast() })
async function refresh() {
  if (!active.value) return
  const seq = ++version, user = authState.user.id
  try {
    const rows = await myNotifications()
    if (seq !== version || authState.user?.id !== user) return
    const fresh = rows.filter((n) => !seen.has(n.id) && !n.leida_at)
    rows.forEach((n) => seen.add(n.id))
    notifications.value = rows; error.value = ''
    if (initialized && fresh.length && !open.value && document.visibilityState === 'visible') showToast(fresh[0].mensaje)
    initialized = true
  } catch (e) { if (seq === version) error.value = e.message }
}
watch([() => active.value, () => authState.user?.id], () => {
  clearInterval(timer); hideToast(); closePanel(); initialized = false; version++; notifications.value = []; seen = new Set(); browserStatus.value = ''; pushSettings.value = null; settingsRequest++; toast.value = ''; error.value = ''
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
watch([() => open.value, () => active.value, () => authState.user?.id], () => {
  if (open.value && active.value) loadPushSettings()
  else { settingsRequest++; configBusy.value = false; pushSettings.value = null }
})

window.addEventListener('focus', refresh)
onUnmounted(() => { version++; settingsRequest++; hideToast(); document.documentElement.classList.remove('notifications-open'); clearInterval(timer); window.removeEventListener('focus', refresh) })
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
async function leave() { try { await logout(); router.push({ name: 'client-login' }) } catch (e) { showToast(e.message) } }
</script>
<template>
  <header v-if="active" class="customer-nav">
    <div class="customer-nav__shell">
      <router-link class="customer-brand" :to="{ name: 'home' }"><span class="customer-brand__mark">t.</span><span>Turnia<small>Tu cuenta</small></span></router-link>
      <nav aria-label="Cuenta de cliente">
        <router-link class="nav-item" :to="{ name: 'my-appointments' }"><AppIcon name="calendar" /><span>Mis turnos</span></router-link>
        <router-link class="nav-item" :to="{ name: 'select-service' }"><AppIcon name="plus" /><span>Reservar</span></router-link>
        <button ref="trigger" class="nav-item" type="button" :aria-label="`Notificaciones (${unread})`" :aria-expanded="open" aria-controls="notifications-center" @click="openPanel"><span class="nav-icon"><AppIcon name="bell" /><span v-if="unread" class="unread-badge">{{ unread > 99 ? '99+' : unread }}</span></span><span>Notificaciones</span></button>
      </nav>
      <button class="nav-item nav-exit" type="button" @click="leave"><AppIcon name="logout" /><span>Salir</span></button>
    </div>
    <dialog id="notifications-center" ref="panel" class="notifications-panel" aria-labelledby="notifications-title" @cancel.prevent="closePanel" @close="closePanel" @click="backdrop">
      <div class="notifications-header"><div><h2 id="notifications-title">Notificaciones</h2><p>{{ unread ? `${unread} sin leer` : 'Estás al día' }}</p></div><button type="button" class="icon-button" aria-label="Cerrar notificaciones" @click="closePanel"><AppIcon name="close" /></button></div>
      <div class="notifications-content">
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <details class="notification-settings"><summary>Notificaciones en este dispositivo</summary><div><p>Activá el permiso para recibir los cambios de tus turnos en el celular.</p><button class="btn btn--teal" type="button" :disabled="pushBusy || configBusy || !pushSettings?.enabled" @click="enableBrowser">Activar notificaciones en el celular</button><button class="btn btn--ghost" type="button" :disabled="pushBusy" @click="disableBrowser">Desactivar avisos de este dispositivo</button><p v-if="configBusy" role="status">Comprobando avisos del dispositivo…</p><p v-if="browserStatus" role="status">{{ browserStatus }}</p></div></details>
        <div v-if="!notifications.length && !error" class="notifications-empty"><AppIcon name="bell" /><p>No tenés avisos todavía.</p><small>Los cambios de tus turnos aparecerán aquí.</small></div>
        <ul class="notifications-list"><li v-for="n in notifications" :key="n.id" :class="{ 'is-unread': !n.leida_at }"><p>{{ n.mensaje }}</p><div class="notification-meta"><time :datetime="n.creada_at">{{ new Date(n.creada_at).toLocaleString('es-AR', { dateStyle:'short',timeStyle:'short' }) }}</time><button v-if="!n.leida_at" class="notification-read" type="button" @click="mark(n)">Marcar como leída</button><span v-else>Leída</span></div></li></ul>
      </div>
    </dialog>
    <Transition name="toast"><div v-if="toast" class="customer-toast" role="status" @mouseenter="pauseToast" @mouseleave="resumeToast" @focusin="pauseToast" @focusout="resumeToast"><AppIcon name="bell" /><div><strong>Novedades de tu turno</strong><p>{{ toast }}</p><button class="toast-link" type="button" @click="openPanel">Ver avisos <AppIcon name="arrow" /></button></div><button class="icon-button" type="button" aria-label="Cerrar aviso" @click="hideToast"><AppIcon name="close" /></button></div></Transition>
  </header>
</template>
