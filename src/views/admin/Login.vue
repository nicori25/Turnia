<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { login } from '../../store/auth'

const router = useRouter()
const email = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)

function canContinue() {
  return email.value.trim().length > 3 && password.value.length >= 6
}

async function submit() {
  if (!canContinue() || loading.value) return
  loading.value = true
  error.value = ''
  try {
    await login({ email: email.value, password: password.value })
    router.push({ name: 'admin-panel' })
  } catch (e) {
    error.value = e.accountSetup ? e.message : 'Email o contraseña incorrectos.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="screen screen--client admin-theme">
    <div class="card account-card">
      <p class="account-eyebrow">Turnia · panel del barbero</p>
      <h1 >Ingresá a tu agenda</h1>

      <form @submit.prevent="submit"><fieldset :disabled="loading">
      <div class="field">
        <label for="email">Email</label>
        <input id="email" v-model="email" type="email" autocomplete="email" required placeholder="martin@turnia.com" />
      </div>

      <div class="field">
        <label for="password">Contraseña</label>
        <input id="password" v-model="password" type="password" minlength="6" required autocomplete="current-password" placeholder="••••••••" />
      </div>


      <button class="btn btn--teal" :disabled="!canContinue() || loading" type="submit">
        {{ loading ? 'Ingresando…' : 'Entrar' }}
      </button>

      </fieldset></form>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <router-link class="account-back" :to="{ name: 'recover-password' }">Olvidé mi contraseña</router-link>
      <router-link class="account-back" :to="{ name: 'admin-registro' }">
        No tenés cuenta todavía — registrate
      </router-link>
      <router-link class="account-back" :to="{ name: 'home' }">
        Volver al inicio
      </router-link>
    </div>
  </div>
</template>
