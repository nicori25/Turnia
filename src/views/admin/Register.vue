<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import ResendConfirmation from '../../components/ResendConfirmation.vue'
import { authErrorMessage, confirmationError } from '../../utils/authErrors'
import { register } from '../../store/auth'

const router = useRouter()
const businessName = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const error = ref('')
const notice = ref('')
const needsConfirmation = ref(false)
const loading = ref(false)

function canContinue() {
  return (
    businessName.value.trim().length > 1 &&
    email.value.trim().length > 3 &&
    password.value.length >= 6 &&
    password.value === confirmPassword.value
  )
}

async function submit() {
  if (!canContinue() || loading.value) return
  loading.value = true
  error.value = ''
  notice.value = ''; needsConfirmation.value = false
  try {
    const data = await register({
      email: email.value,
      password: password.value,
      businessName: businessName.value,
    })
    if (!data.session) {
      // Con la confirmación por email activada, Supabase no abre sesión
      // hasta que el usuario confirma el link que le llega al mail.
      needsConfirmation.value = true
      notice.value = 'Revisá tu correo para confirmar tu cuenta. Si ya la confirmaste, iniciá sesión para activar tu local.'
      return
    }
    router.push({ name: 'admin-panel' })
  } catch (e) {
    needsConfirmation.value = confirmationError(e)
    error.value = authErrorMessage(e,'No pudimos crear la cuenta. Revisá los datos y volvé a intentar.')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="screen screen--client admin-theme">
    <div class="card account-card">
      <p class="account-eyebrow">Turnia · panel del barbero</p>
      <h1 >Creá tu cuenta</h1>

      <form @submit.prevent="submit"><fieldset :disabled="loading">
      <div class="field">
        <label for="business">Nombre del local</label>
        <input id="business" v-model="businessName" type="text" minlength="2" maxlength="100" required placeholder="Martín Barber Studio" />
      </div>

      <div class="field">
        <label for="email">Email</label>
        <input id="email" v-model="email" type="email" autocomplete="email" required placeholder="martin@turnia.com" />
      </div>

      <div class="field">
        <label for="password">Contraseña</label>
        <input id="password" v-model="password" type="password" minlength="6" required autocomplete="new-password" placeholder="Mínimo 6 caracteres" />
      </div>

      <div class="field">
        <label for="confirm">Repetir contraseña</label>
        <input id="confirm" v-model="confirmPassword" type="password" minlength="6" required autocomplete="new-password" placeholder="••••••••" />
      </div>


      <button class="btn btn--teal" :disabled="!canContinue() || loading" type="submit">
        {{ loading ? 'Creando cuenta…' : 'Crear cuenta' }}
      </button>

      </fieldset></form>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="form-notice" role="status">{{ notice }}</p>

      <ResendConfirmation v-if="needsConfirmation" :email="email" />
      <router-link class="account-back" :to="{ name: 'admin-login' }">
        Ya tengo cuenta — iniciar sesión
      </router-link>
    </div>
  </div>
</template>
