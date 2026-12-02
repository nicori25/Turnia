<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { authState } from '../../store/auth'
import { changeMyAppointment, customerSlots, myAppointments } from '../../services/turnia'
import { businessDate, formatDate, isFutureSlot, isBookableDate } from '../../utils/dates'
import { useClock } from '../../composables/useClock'
import InstallApp from '../../components/InstallApp.vue'
const records = ref([]), loading = ref(false), error = ref(''), notice = ref(''), busy = ref(false)
const editing = ref(null), date = ref(''), time = ref(''), slots = ref([]), slotsLoading = ref(false), slotsError = ref('')
const now = useClock()
let timer, request = 0, slotRequest = 0
const manageable = (t) => ['pendiente','confirmado'].includes(t.estado) && isFutureSlot(t.fecha, t.hora.slice(0,5), now.value)
async function refresh() {
  const version = ++request, user = authState.user?.id
  if (!user) return
  loading.value = true; error.value = ''
  try { const data = await myAppointments(); if (version === request && authState.user?.id === user) records.value = data }
  catch (e) { if (version === request) error.value = e.message }
  finally { if (version === request) loading.value = false }
}
function edit(t) { notice.value = ''; editing.value = t; time.value = ''; if (date.value === t.fecha) loadSlots(); else date.value = t.fecha }
function closeEdit() { slotRequest++; editing.value = null; slots.value = []; slotsError.value = '' }
async function loadSlots() {
  const seq = ++slotRequest, record = editing.value, owner = authState.user?.id
  time.value = ''; slots.value = []; slotsError.value = ''
  if (!record || !isBookableDate(date.value, now.value)) { slotsLoading.value = false; return }
  slotsLoading.value = true
  try {
    const result = await customerSlots(record.id, date.value)
    if (seq === slotRequest && authState.user?.id === owner) slots.value = result.map((s) => s.hora.slice(0,5))
  } catch (e) { if (seq === slotRequest) slotsError.value = e.message }
  finally { if (seq === slotRequest) slotsLoading.value = false }
}
watch(date, loadSlots)
async function change(t, action) {
  if (busy.value || !manageable(t)) return
  if (action === 'cancelar' && !window.confirm(`¿Cancelar tu turno del ${formatDate(t.fecha)} a las ${t.hora.slice(0,5)}?`)) return
  if (action === 'reprogramar' && (!slots.value.includes(time.value) || !isFutureSlot(date.value,time.value,now.value))) return
  if (action === 'reprogramar' && date.value === t.fecha && time.value === t.hora.slice(0,5)) { slotsError.value = 'Elegí una fecha u horario diferente.'; return }
  busy.value = true; error.value = ''; notice.value = ''
  const owner = authState.user?.id
  try {
    await changeMyAppointment(t, action, action === 'reprogramar' ? date.value : null, action === 'reprogramar' ? time.value : null)
    if (authState.user?.id !== owner) return
    closeEdit()
    notice.value = action === 'cancelar' ? 'Cancelaste tu turno. El horario quedó disponible.' : 'Solicitaste la reprogramación. El nuevo turno está pendiente de aprobación del barbero.'
    await refresh()
  } catch (e) { if (authState.user?.id === owner) error.value = e.message }
  finally { busy.value = false }
}
onMounted(() => { refresh(); timer = setInterval(refresh, 15000); window.addEventListener('focus', refresh) })
onUnmounted(() => { request++; slotRequest++; clearInterval(timer); window.removeEventListener('focus', refresh) })
watch(() => authState.user?.id, () => { request++; records.value = []; closeEdit(); notice.value = ''; error.value = '' })
const label = (status) => ({ pendiente: 'Pendiente de aceptación', confirmado: 'Confirmado', cancelado: 'Rechazado o cancelado' }[status] || status)
</script>
<template>
  <main class="customer-dashboard">
    <h1>Mis turnos</h1><p>Revisá tus reservas. Podés cancelar o solicitar una reprogramación hasta antes del horario del turno. Las reprogramaciones requieren aprobación de la barbería.</p>
    <InstallApp />
    <div class="customer-actions"><router-link class="btn btn--teal" :to="{ name: 'select-service' }">Reservar un turno</router-link><button class="btn btn--ghost" :disabled="loading || busy" @click="refresh">Actualizar</button></div>
    <p v-if="loading" role="status">Actualizando turnos…</p><p v-if="error" class="form-error" role="alert">{{ error }}</p><p v-if="notice" class="form-notice" role="status">{{ notice }}</p>
    <p v-if="!loading && !error && !records.length" role="status">Todavía no tenés turnos asociados a esta cuenta. Las reservas hechas sin sesión no se vinculan automáticamente.</p>
    <ul class="customer-list"><li v-for="t in records" :key="t.id" class="card">
      <h2>{{ t.servicio_nombre }}</h2><p>{{ t.local }} · {{ t.profesional }}</p><p>{{ formatDate(t.fecha) }} · {{ t.hora.slice(0,5) }} h</p><strong>{{ label(t.estado) }}</strong><p>Total: ${{ Number(t.precio_total).toLocaleString('es-AR') }} <span v-if="t.vip">· VIP</span></p><small>Referencia: {{ t.id }}</small>
      <div v-if="manageable(t)" class="appointment-actions"><button class="btn btn--ghost" :disabled="busy" @click="edit(t)">Reprogramar turno</button><button class="btn btn--ghost btn--danger" :disabled="busy" @click="change(t,'cancelar')">Cancelar turno</button></div>
      <form v-if="editing?.id === t.id" class="reschedule-form" aria-label="Reprogramar turno" @submit.prevent="change(t,'reprogramar')">
        <h3>Elegí el nuevo horario</h3>
        <fieldset :disabled="busy"><div class="field"><label :for="'new-date-'+t.id">Nueva fecha</label><input :id="'new-date-'+t.id" v-model="date" type="date" :min="businessDate(now)" required /></div>
        <div class="field"><label :for="'new-time-'+t.id">Nuevo horario</label><select :id="'new-time-'+t.id" v-model="time" :disabled="slotsLoading" required><option value="">Elegí un horario disponible</option><option v-for="s in slots" :key="s">{{ s }}</option></select></div>
        <p v-if="slotsLoading" role="status">Consultando disponibilidad…</p><p v-if="!slotsLoading && !slots.length && !slotsError">No hay horarios disponibles para esa fecha.</p><p v-if="slotsError" class="form-error" role="alert">{{ slotsError }}</p>
        <p>El servicio y el precio se conservan. El nuevo horario quedará pendiente de aprobación.</p>
        <div class="appointment-actions"><button class="btn btn--teal" :disabled="busy || slotsLoading || !time">{{ busy ? 'Guardando…' : 'Solicitar reprogramación' }}</button><button type="button" class="btn btn--ghost" :disabled="busy" @click="closeEdit">Volver sin cambios</button></div></fieldset>
      </form>
    </li></ul>
  </main>
</template>
