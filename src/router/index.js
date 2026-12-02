import { watch } from 'vue'
import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { authState, initAuth, recoveryRequested } from '../store/auth'

const routes = [
  {
    path: '/',
    name: 'home',
    component: () => import('../views/client/Home.vue'),
  },
  {
    path: '/reservar',
    name: 'select-service',
    meta: { requiresAuth: true, client: true },
    component: () => import('../views/client/SelectService.vue'),
  },
  {
    path: '/confirmar',
    name: 'confirm-data',
    meta: { requiresAuth: true, client: true },
    component: () => import('../views/client/ConfirmData.vue'),
  },
  {
    path: '/confirmacion',
    name: 'confirmation',
    meta: { requiresAuth: true, client: true },
    component: () => import('../views/client/Confirmation.vue'),
  },
  { path: '/cuenta/ingresar', name: 'client-login', component: () => import('../views/account/CustomerAccess.vue') },
  { path: '/cuenta/registro', name: 'client-register', component: () => import('../views/account/CustomerAccess.vue'), props: { registration: true } },
  { path: '/mis-turnos', name: 'my-appointments', component: () => import('../views/account/MyAppointments.vue'), meta: { requiresAuth: true, client: true } },
  { path: '/recuperar', name: 'recover-password', component: () => import('../views/account/RecoverPassword.vue') },
  { path: '/restablecer', name: 'reset-password', component: () => import('../views/account/ResetPassword.vue') },
  {
    path: '/admin/login',
    name: 'admin-login',
    component: () => import('../views/admin/Login.vue'),
  },
  {
    path: '/admin/registro',
    name: 'admin-registro',
    component: () => import('../views/admin/Register.vue'),
  },
  {
    path: '/admin/panel',
    name: 'admin-panel',
    component: () => import('../views/admin/Panel.vue'),
    meta: { requiresAuth: true },
  },
  {
    path: '/admin/turno/nuevo',
    name: 'admin-turno-nuevo',
    component: () => import('../views/admin/TurnoForm.vue'),
    meta: { requiresAuth: true },
  },
  {
    path: '/admin/turno/:id/editar',
    name: 'admin-turno-editar',
    component: () => import('../views/admin/TurnoForm.vue'),
    props: true,
    meta: { requiresAuth: true },
  },
  {
    path: '/admin/turno/:id',
    name: 'admin-turno-detalle',
    component: () => import('../views/admin/TurnoDetail.vue'),
    props: true,
    meta: { requiresAuth: true },
  },
]

const router = createRouter({
  history: import.meta.env.VITE_ROUTER_MODE === 'hash'
    ? createWebHashHistory(import.meta.env.BASE_URL)
    : createWebHistory(import.meta.env.BASE_URL),
  routes,
})

// Las pantallas del panel del barbero requieren sesión activa en Supabase.
router.beforeEach(async (to) => {
  if (to.meta.requiresAuth || to.name === 'reset-password' || recoveryRequested()) await initAuth()
  if ((authState.recovery || recoveryRequested()) && to.name !== 'reset-password') return { name: 'reset-password' }
  if (to.meta.requiresAuth && !authState.user) {
    return { name: to.meta.client ? 'client-login' : 'admin-login', query: to.meta.client && to.name === 'select-service' ? { next: 'select-service' } : {} }
  }
  if (to.meta.requiresAuth && !to.meta.client && authState.mode === 'client') return { name: 'my-appointments' }
  if (to.meta.client && authState.user && authState.mode !== 'client') return { name: 'client-login' }
})

watch(() => authState.user, (user) => {
  if (authState.ready && !user && router.currentRoute.value.meta.requiresAuth) {
    router.replace({ name: router.currentRoute.value.meta.client ? 'client-login' : 'admin-login' })
  }
})

watch(() => authState.recovery, (value) => { if (value) router.replace({ name: 'reset-password' }) })

export default router
