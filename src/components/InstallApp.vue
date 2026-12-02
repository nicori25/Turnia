<script setup>
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { installApp, installState, isIos, updateApp } from '../pwa/install'
const ios = isIos(), busy = ref(false), message = ref(''), expanded = ref(false)
async function install() {
  busy.value = true
  try { message.value = await installApp() ? 'La instalación fue aceptada.' : 'Podés instalarla más tarde desde el menú del navegador.' }
  catch { message.value = 'Usá el menú del navegador para instalar Turnia.' }
  finally { busy.value = false }
}
</script>
<template>
  <section v-if="!installState.installed || installState.updateReady" class="install-app" aria-label="Instalar Turnia">
    <div class="install-app__heading"><span class="install-app__icon"><AppIcon name="download" /></span><div><h2>{{ installState.updateReady ? 'Hay una nueva versión' : 'Instalá Turnia en tu celular' }}</h2><p>Acceso rápido desde tu pantalla de inicio.</p></div>
      <button v-if="installState.updateReady" class="btn btn--teal btn--compact" @click="updateApp">Actualizar Turnia</button>
      <button v-else-if="installState.available" class="btn btn--ghost btn--compact" :disabled="busy" @click="install">Instalar Turnia</button>
      <button v-else class="btn btn--ghost btn--compact" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? 'Ocultar ayuda' : 'Cómo instalar' }}</button>
    </div>
    <div v-if="expanded" class="install-app__body"><p v-if="ios">En Safari: Compartir → Agregar a inicio → Agregar. Abrí Turnia desde su icono para activar los avisos (iOS 16.4 o posterior).</p><p v-else>En Chrome o Edge: menú ⋮ → Instalar aplicación o Agregar a pantalla de inicio.</p><p v-if="installState.error" class="form-error" role="alert">{{ installState.error }}</p></div>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
