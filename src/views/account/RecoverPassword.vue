<script setup>
import { ref } from 'vue'
import { recoverPassword } from '../../store/auth'
const email = ref(''), busy = ref(false), error = ref(''), sent = ref(false)
async function submit() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { await recoverPassword(email.value); sent.value = true }
  catch { error.value = 'No pudimos enviar el enlace. Revisá el email y volvé a intentar.' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="screen screen--client"><div class="card account-card">
    <h1>Recuperar contraseña</h1><p>Te enviaremos un enlace para elegir una nueva contraseña. Sirve para clientes y barberos.</p>
    <form v-if="!sent" @submit.prevent="submit"><div class="field"><label for="recovery-email">Email de la cuenta</label><input id="recovery-email" v-model="email" type="email" autocomplete="email" required :disabled="busy" /></div><button class="btn btn--teal" :disabled="busy">{{ busy ? 'Enviando…' : 'Enviar enlace' }}</button></form>
    <p v-else role="status">Si existe una cuenta con ese email, recibirás un enlace de recuperación. Revisá también spam.</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <router-link class="account-back" :to="{ name: 'client-login' }">Ingresar como cliente</router-link>
    <router-link class="account-back" :to="{ name: 'admin-login' }">Ingresar como barbero</router-link>
  </div></main>
</template>
