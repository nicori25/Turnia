<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { resendConfirmation } from '../store/auth'
import { authErrorMessage } from '../utils/authErrors'
const props = defineProps({ email: { type: String, default: '' } })
const busy = ref(false), error = ref(''), notice = ref(''), seconds = ref(0)
const valid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(props.email.trim()))
let timer, deadline = 0
function cooldown() {
  clearInterval(timer); deadline = Date.now()+60000; seconds.value = 60
  timer = setInterval(() => { seconds.value = Math.max(0,Math.ceil((deadline-Date.now())/1000)); if (!seconds.value) clearInterval(timer) },1000)
}
async function resend() {
  if (!valid.value || busy.value || seconds.value) return
  busy.value = true; error.value = ''; notice.value = ''; cooldown()
  try {
    await resendConfirmation(props.email)
    notice.value = 'Si la cuenta está pendiente de confirmación, se solicitó un nuevo enlace. Revisá tu correo y la carpeta de spam.'
  } catch (e) { error.value = authErrorMessage(e,'No pudimos solicitar el enlace. Esperá unos minutos y volvé a intentar.') }
  finally { busy.value = false }
}
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <section class="resend-confirmation" aria-label="Reenviar confirmación">
    <h2>¿No te llegó el correo?</h2><p>Revisá Spam o Correo no deseado. Usá arriba el mismo email con el que creaste tu cuenta.</p>
    <button class="btn btn--ghost" type="button" :disabled="!valid || busy || seconds > 0" @click="resend">{{ busy ? 'Solicitando…' : seconds ? `Reenviar en ${seconds} s` : 'Reenviar confirmación' }}</button>
    <p v-if="notice" class="form-notice" role="status">{{ notice }}</p><p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </section>
</template>
