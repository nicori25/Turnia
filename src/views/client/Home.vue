<script setup>
import InstallApp from '../../components/InstallApp.vue'
import { authState } from '../../store/auth'
</script>

<template>
  <div class="screen screen--client">
    <div class="card home-card">
      <p class="home-card__eyebrow">Reservas para barberías</p>
      <h1 class="home-card__title">Turnia</h1>
      <p class="home-card__tagline">Ingresá con tu cuenta para reservar y seguir tus turnos.</p>

      <div class="home-card__actions">
        <router-link class="btn btn--teal" :to="{ name: authState.user && authState.mode === 'client' ? 'my-appointments' : 'client-login' }">{{ authState.user && authState.mode === 'client' ? 'Mi cuenta · Mis turnos' : 'Ingresar como cliente' }}</router-link>
        <router-link v-if="!authState.user" class="btn btn--ghost" :to="{ name: 'client-register' }">Crear cuenta de cliente</router-link>
        <router-link class="btn btn--ghost" :to="{ name: 'admin-login' }">
          Soy el barbero
        </router-link>
      </div>
      <InstallApp />
    </div>
  </div>
</template>

<style scoped>
.home-card {
  text-align: center;
  padding: 40px 28px;
}

.home-card__eyebrow {
  font-size: 13px;
  color: var(--color-text-muted);
  margin-bottom: 18px;
}

.home-card__title {
  font-size: 56px;
  color: var(--color-teal);
  line-height: 1;
}

.home-card__tagline {
  margin-top: 10px;
  margin-bottom: 32px;
}

.home-card__actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
