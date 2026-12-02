<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { authState, changePassword, logout } from '../../store/auth'
const router = useRouter()
const password = ref(''), repeat = ref(''), busy = ref(false), error = ref(''), saved = ref(false)
async function leave(name) {
  if (busy.value) return
  busy.value = true
  try { await logout(); await router.push({ name }) }
  catch { error.value = 'No pudimos cerrar la sesión. Volvé a intentar.' }
  finally { busy.value = false }
}
async function submit() {
  if (busy.value) return
  error.value = ''
  if (password.value.length < 6 || password.value !== repeat.value) { error.value = 'Las contraseñas deben coincidir y tener al menos 6 caracteres.'; return }
  busy.value = true
  try { await changePassword(password.value); saved.value = true; password.value = ''; repeat.value = '' }
  catch { error.value = 'No pudimos cambiar la contraseña. Pedí otro enlace si venció.' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="screen screen--client"><div class="card account-card">
    <h1>Nueva contraseña</h1>
    <p v-if="saved" role="status">Contraseña actualizada. Volvé a iniciar sesión con la nueva contraseña.</p>
    <form v-else-if="authState.user" @submit.prevent="submit">
      <fieldset :disabled="busy"><div class="field"><label for="new-password">Nueva contraseña</label><input id="new-password" v-model="password" type="password" autocomplete="new-password" minlength="6" required /></div><div class="field"><label for="repeat-password">Repetir contraseña</label><input id="repeat-password" v-model="repeat" type="password" autocomplete="new-password" minlength="6" required /></div><button class="btn btn--teal" :disabled="busy">{{ busy ? 'Guardando…' : 'Guardar contraseña' }}</button></fieldset>
    </form>
    <p v-else role="alert">El enlace no abrió una sesión válida o ya venció. Solicitá otro enlace de recuperación.</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <button class="btn btn--ghost" :disabled="busy" @click="leave('recover-password')">Pedir otro enlace</button>
    <button class="btn btn--ghost" :disabled="busy" @click="leave(authState.mode === 'client' ? 'client-login' : 'admin-login')">Volver a ingresar</button>
  </div></main>
</template>
