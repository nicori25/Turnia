<script setup>
import { ref } from 'vue'
import { installApp, installState, isIos, updateApp } from '../pwa/install'
const ios = isIos(), busy = ref(false), message = ref('')
async function install() {
  busy.value = true
  try { message.value = await installApp() ? 'La instalación fue aceptada.' : 'Podés instalarla más tarde desde el menú del navegador.' }
  catch { message.value = 'Usá el menú del navegador para instalar Turnia.' }
  finally { busy.value = false }
}
</script>
<template>
  <section class="install-app" aria-label="Instalar Turnia">
    <h2>{{ installState.installed ? 'Turnia en tu dispositivo' : 'Instalá Turnia en tu celular' }}</h2>
    <p v-if="installState.installed">Abrila desde tu pantalla de inicio. Activá los avisos en Notificaciones para recibir cambios de tus turnos.</p>
    <template v-else><p>Accedé desde tu pantalla de inicio, sin buscar el enlace.</p><button v-if="installState.available" class="btn btn--teal" :disabled="busy" @click="install">Instalar Turnia</button>
    <p v-else-if="ios">En Safari: Compartir → Agregar a inicio → Agregar. Luego abrí Turnia desde su icono para activar las notificaciones (iOS 16.4 o posterior).</p>
    <p v-else>En Chrome o Edge: menú ⋮ → Instalar aplicación o Agregar a pantalla de inicio.</p></template>
    <p v-if="message" role="status">{{ message }}</p><p v-if="installState.error" class="form-error" role="alert">{{ installState.error }}</p>
    <button v-if="installState.updateReady" class="btn btn--ghost" @click="updateApp">Actualizar Turnia</button>
  </section>
</template>
