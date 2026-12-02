<script setup>
import AppIcon from '../../components/AppIcon.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadAgenda, turnos } from '../../store/turnos'
import { authState, logout } from '../../store/auth'
import { businessDate, formatDate, isValidDate } from '../../utils/dates'
import { useClock } from '../../composables/useClock'
import { deleteAppointment } from '../../services/turnia'

const router = useRouter()
const route = useRoute()
const date = ref(isValidDate(route.query.date) ? route.query.date : businessDate())
const loading = ref(false)
const error = ref('')
const deleting = ref(null)
const now = useClock()
const dailyTurnos = computed(() => turnos.filter((t) => t.date === date.value))
const businessName = computed(() => authState.user?.user_metadata?.business_name || 'Mi barbería')
async function refresh() {
  if (!isValidDate(date.value)) return
  loading.value = true; error.value = ''
  try { await loadAgenda(date.value) } catch (e) { error.value = e.message }
  finally { loading.value = false }
}
watch([date, now], (_values, _old, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  if (!isValidDate(date.value)) return
  loading.value = true; error.value = ''
  loadAgenda(date.value).catch((e) => { if (active) error.value = e.message })
    .finally(() => { if (active) loading.value = false })
}, { immediate: true })
function statusLabel(status) {
  return { confirmado: 'Confirmado', pendiente: 'Pendiente', cancelado: 'Cancelado' }[status] || status
}
async function salir() {
  try { await logout(); router.push({ name: 'home' }) } catch (e) { error.value = e.message }
}

async function remove(turno) {
  if (deleting.value) return
  if (!window.confirm(`¿Eliminar definitivamente el turno del ${formatDate(turno.date)} a las ${turno.time}? No se puede deshacer.`)) return
  deleting.value = turno.id; error.value = ''
  try {
    await deleteAppointment(turno.id)
    await refresh()
  } catch (e) { error.value = e.message }
  finally { deleting.value = null }
}
</script>

<template>
  <div class="admin-theme panel">
    <header class="panel__header">
      <div>
        <p class="panel__eyebrow">{{ businessName }}</p>
        <h1 class="panel__title">Agenda de turnos</h1>
      </div>
      <div class="panel__header-actions"><router-link class="btn btn--teal" :to="{ name: 'admin-turno-nuevo', query: { date } }"><AppIcon name="plus" />Nuevo turno</router-link><button class="btn btn--ghost panel__logout" type="button" @click="salir"><AppIcon name="logout" />Salir</button></div>
    </header>
    <p class="panel__help">Administrá las reservas y los cambios de tus clientes.</p>
    <div class="panel__toolbar"><div class="field"><label for="agenda-date">Fecha de la agenda</label><input id="agenda-date" v-model="date" type="date" /></div><div><p class="panel__date">{{ formatDate(date) }}</p><p class="panel__count">{{ dailyTurnos.length }} {{ dailyTurnos.length === 1 ? 'turno' : 'turnos' }} en la agenda</p></div></div>
    <p v-if="loading" role="status">Cargando agenda…</p>
    <div v-if="error" class="form-error" role="alert">{{ error }} <button type="button" @click="refresh">Reintentar</button></div>
    <p v-if="!loading && !error && !dailyTurnos.length" role="status">No hay turnos para esta fecha.</p>
    <ul class="turno-list">
      <li v-for="turno in dailyTurnos" :key="turno.id" class="turno-item">
        <button
          class="turno-row"
          type="button"
          @click="router.push({ name: 'admin-turno-detalle', params: { id: turno.id } })"
        >
          <span class="turno-row__time">{{ turno.time }}</span>
          <span class="turno-row__info">
            <strong>{{ turno.client }}</strong>
            <small>{{ turno.service }} <span v-if="turno.vip" class="turno-row__vip">VIP</span></small>
          </span>
          <span class="turno-row__status status-badge" :data-status="turno.status">
            {{ statusLabel(turno.status) }}
          </span>
        </button>
        <div class="turno-actions" role="group" :aria-label="`Acciones del turno de las ${turno.time}`">
          <router-link :to="{ name: 'admin-turno-detalle', params: { id: turno.id } }">Ver</router-link>
          <router-link :to="{ name: 'admin-turno-editar', params: { id: turno.id } }">Modificar</router-link>
          <button type="button" :disabled="Boolean(deleting)" @click="remove(turno)">
            {{ deleting === turno.id ? 'Eliminando…' : 'Eliminar' }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.panel {
  min-height: 0;
  width: 100%;
  max-width: var(--content-width);
  margin: 0 auto;
  padding: var(--page-padding) var(--page-gutter) 48px;
}

.panel__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 24px;
}

.panel__eyebrow {
  font-size: 13px;
  color: var(--color-teal);
  margin-bottom: 4px;
}

.panel__title {
  font-size: 28px;
}

.panel__date {
  margin-bottom: 4px;
}

.panel__new {
  margin-bottom: 24px;
  text-decoration: none;
}

.panel__help { margin-bottom: 24px; font-size: 13px; }
.turno-item {
  border: 1px solid var(--color-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--color-bg-elevated);
}
.turno-actions { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 12px 12px; }
.turno-actions a, .turno-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg);
  color: var(--color-text);
  text-decoration: none;
  font: inherit;
  font-size: 13px;
}
.turno-actions button { color: var(--color-danger); }
.turno-actions button:disabled { opacity: 0.5; cursor: wait; }

.panel__logout {
  width: auto;
  padding: 10px 18px;
}

.turno-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.turno-row {
  width: 100%;
  display: grid;
  grid-template-columns: 56px minmax(0,1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: var(--color-bg-elevated);
  border: 0;
  border-radius: 8px;
  color: var(--color-text);
  text-align: left;
}

.turno-row__time {
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 700;
  color: var(--color-teal);
}

.turno-row__info {
  display: flex;
  flex-direction: column;
}

.turno-row__info small {
  color: var(--color-text-muted);
}

.turno-row__vip {
  font-size: 11px;
  font-weight: 700;
  color: var(--color-teal);
  border: 1px solid var(--color-teal);
  border-radius: 999px;
  padding: 2px 8px;
}

.turno-row__status {
  font-size: 12px;
  color: var(--color-text-muted);
}

.turno-row__status[data-status='confirmado'] {
  color: var(--color-teal);
}

.turno-row__status[data-status='cancelado'] {
  color: var(--color-danger);
}
.panel__header-actions { display: flex; gap: 10px; align-items: center; }
.panel__header-actions .btn { width: auto; white-space: nowrap; }
.panel__toolbar { display: flex; flex-wrap: wrap; gap: 20px; align-items: center; padding: 20px; margin: 20px 0 24px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-bg-elevated); }
.panel__toolbar .field { max-width: 260px; flex: 1 1 180px; margin: 0; }
.panel__count { font-size: 13px; }
.turno-item + .turno-item { margin-top: 2px; }
.turno-actions { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 10px; }
.turno-actions a:hover { border-color: var(--color-teal); background: var(--color-teal-dim); }
.turno-actions button:hover { border-color: var(--color-danger); }
.turno-row__vip { display: inline-block; margin-left: 4px; }
@media (max-width: 600px) {
  .panel__header { flex-direction: column; gap: 20px; }
  .panel__header-actions { width: 100%; }
  .panel__header-actions .btn:first-child { flex: 1; }
  .panel__toolbar { gap: 14px; padding: 16px; }
  .panel__toolbar .field { max-width: none; }
  .turno-row { gap: 10px; padding: 16px 12px; grid-template-columns: 44px minmax(0,1fr) auto; }
  .turno-row__status { max-width: 104px; }
}
</style>
