<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ResendConfirmation from '../../components/ResendConfirmation.vue'
import { authErrorMessage, confirmationError } from '../../utils/authErrors'
import { login, registerCustomer } from '../../store/auth'
const props = defineProps({ registration: Boolean })
const route = useRoute(), router = useRouter()
const name = ref(''), email = ref(''), password = ref(''), repeat = ref('')
const needsConfirmation = ref(false)
const busy = ref(false), error = ref(''), notice = ref('')
watch(() => props.registration, () => { error.value = ''; notice.value = ''; needsConfirmation.value = false; password.value = ''; repeat.value = '' })
async function submit() {
  if (busy.value) return
  error.value = ''; notice.value = ''; needsConfirmation.value = false
  if (props.registration && (name.value.trim().length < 2 || name.value.trim().length > 100)) { error.value = 'Completá tu nombre.'; return }
  if (password.value.length < 6 || (props.registration && password.value !== repeat.value)) { error.value = 'Revisá la contraseña y su confirmación (mínimo 6 caracteres).'; return }
  busy.value = true
  try {
    const data = props.registration
      ? await registerCustomer({ name: name.value, email: email.value, password: password.value })
      : await login({ email: email.value, password: password.value, asClient: true })
    if (!data.session) { needsConfirmation.value = true; notice.value = 'Revisá tu correo para confirmar la cuenta. Si ya la confirmaste, iniciá sesión.'; return }
    router.push({ name: ['confirm-data', 'select-service'].includes(route.query.next) ? route.query.next : 'my-appointments' })
  } catch (e) { needsConfirmation.value = confirmationError(e); error.value = authErrorMessage(e,'No pudimos completar el acceso. Revisá los datos o recuperá tu contraseña.') }
  finally { busy.value = false }
}
</script>
<template>
  <main class="screen screen--client"><div class="card account-card">
    <router-link class="account-back" :to="{ name: 'home' }">← Inicio</router-link>
    <p class="account-eyebrow">Turnia · Cuenta de cliente</p><h1>{{ registration ? 'Creá tu cuenta' : 'Ingresá a tus turnos' }}</h1>
    <p>Guardá tus reservas y recibí avisos de la barbería.</p>
    <form @submit.prevent="submit">
      <fieldset :disabled="busy">
        <div v-if="registration" class="field"><label for="customer-name">Nombre</label><input id="customer-name" v-model="name" maxlength="100" autocomplete="name" required /></div>
        <div class="field"><label for="customer-email">Email</label><input id="customer-email" v-model="email" type="email" autocomplete="email" required /></div>
        <div class="field"><label for="customer-password">Contraseña</label><input id="customer-password" v-model="password" type="password" :autocomplete="registration ? 'new-password' : 'current-password'" minlength="6" required /></div>
        <div v-if="registration" class="field"><label for="customer-repeat">Repetir contraseña</label><input id="customer-repeat" v-model="repeat" type="password" autocomplete="new-password" required /></div>
        <button class="btn btn--teal" :disabled="busy">{{ busy ? 'Procesando…' : registration ? 'Crear cuenta' : 'Ingresar' }}</button>
      </fieldset>
    </form>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p><p v-if="notice" class="form-notice" role="status">{{ notice }}</p>
    <ResendConfirmation v-if="needsConfirmation" :email="email" />
    <router-link class="account-back" :to="{ name: registration ? 'client-login' : 'client-register', query: { next: route.query.next } }">{{ registration ? 'Ya tengo cuenta' : 'Crear una cuenta de cliente' }}</router-link>
    <router-link class="account-back" :to="{ name: 'recover-password' }">Olvidé mi contraseña</router-link>
  </div></main>
</template>
