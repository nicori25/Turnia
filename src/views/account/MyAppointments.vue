<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { authState } from '../../store/auth'
import { myAppointments } from '../../services/turnia'
import { formatDate } from '../../utils/dates'
const records = ref([]), loading = ref(false), error = ref('')
let timer, request = 0
async function refresh() {
  const version = ++request, user = authState.user?.id
  if (!user) return
  loading.value = true; error.value = ''
  try { const data = await myAppointments(); if (version === request && authState.user?.id === user) records.value = data }
  catch (e) { if (version === request) error.value = e.message }
  finally { if (version === request) loading.value = false }
}
onMounted(() => { refresh(); timer = setInterval(refresh, 15000); window.addEventListener('focus', refresh) })
onUnmounted(() => { request++; clearInterval(timer); window.removeEventListener('focus', refresh) })
watch(() => authState.user?.id, () => { request++; records.value = [] })
const label = (status) => ({ pendiente: 'Pendiente de aceptación', confirmado: 'Confirmado', cancelado: 'Rechazado o cancelado' }[status] || status)
</script>
<template>
  <main class="customer-dashboard"><h1>Mis turnos</h1><p>Las reservas hechas con tu cuenta se conservan al cerrar la web. Revisá aquí su fecha y estado actual.</p>
    <div class="customer-actions"><router-link class="btn btn--teal" :to="{ name: 'select-service' }">Reservar un turno</router-link><button class="btn btn--ghost" :disabled="loading" @click="refresh">Actualizar</button></div>
    <p v-if="loading" role="status">Actualizando turnos…</p><p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="!loading && !error && !records.length" role="status">Todavía no tenés turnos asociados a esta cuenta. Las reservas hechas sin sesión no se vinculan automáticamente.</p>
    <ul class="customer-list"><li v-for="t in records" :key="t.id" class="card"><h2>{{ t.servicio_nombre }}</h2><p>{{ t.local }} · {{ t.profesional }}</p><p>{{ formatDate(t.fecha) }} · {{ t.hora.slice(0,5) }} h</p><strong>{{ label(t.estado) }}</strong><p>Total: ${{ Number(t.precio_total).toLocaleString('es-AR') }} <span v-if="t.vip">· VIP</span></p><small>Referencia: {{ t.id }}</small></li></ul>
  </main>
</template>
