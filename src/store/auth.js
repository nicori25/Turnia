import { reactive } from 'vue'
import { getSupabase, supabase } from '../lib/supabaseClient.js'
import { prepareAccount, prepareCustomer } from '../services/turnia.js'
import { disablePush } from '../pwa/push.js'
import { authRedirect } from '../utils/authRedirect.js'

function storedMode(user) {
  try {
    const value = localStorage.getItem('turnia.authMode')
    if (user?.id === localStorage.getItem('turnia.authModeUser') && ['client','barber'].includes(value)) return value
  } catch {}
  return user?.user_metadata?.account_type === 'cliente' ? 'client' : 'barber'
}
function setMode(mode, user) {
  authState.mode = mode
  try {
    localStorage.setItem('turnia.authMode', mode)
    if (user?.id) localStorage.setItem('turnia.authModeUser', user.id)
    else localStorage.removeItem('turnia.authModeUser')
  } catch {}
}
export function recoveryRequested() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('auth') === 'recovery'
}
export const authState = reactive({ user: null, customer: null, ready: false, error: '', mode: 'barber', recovery: false })
async function ensureAccount() {
  const owner = authState.user?.id
  try {
    if (authState.mode === 'client') {
      const profile = await prepareCustomer()
      if (authState.user?.id === owner) authState.customer = profile
    } else { authState.customer = null; await prepareAccount() }
    authState.error = ''
  } catch (e) { authState.error = e.message; e.accountSetup = true; throw e }
}
let initialization
export function initAuth() {
  if (initialization) return initialization
  initialization = (async () => {
    try {
      const client = getSupabase()
      client.auth.onAuthStateChange((event, session) => {
        if (authState.user?.id !== session?.user?.id) authState.customer = null
        authState.user = session?.user ?? null
        if (session) authState.mode = storedMode(session.user)
        if (event === 'PASSWORD_RECOVERY' || (recoveryRequested() && session)) authState.recovery = true
      })
      const { data, error } = await client.auth.getSession()
      if (error) throw error
      authState.user = data.session?.user ?? null
      authState.mode = storedMode(authState.user)
      if (recoveryRequested() && authState.user) authState.recovery = true
      if (authState.user && !authState.recovery) await ensureAccount()
    } catch (e) { authState.error = supabase ? e.message : 'Falta configurar Supabase.' }
    finally { authState.ready = true }
  })()
  return initialization
}
export async function register({ email, password, businessName }) {
  await disablePush()
  const { data, error } = await getSupabase().auth.signUp({ email: email.trim(), password,
    options: { data: { business_name: businessName.trim() },
      emailRedirectTo: authRedirect(window.location.origin, import.meta.env.BASE_URL) } })
  if (error) throw error
  setMode('barber', data.user)
  authState.user = data.session?.user ?? null
  if (data.session) await ensureAccount()
  return data
}
export async function registerCustomer({ email, password, name }) {
  await disablePush()
  const { data, error } = await getSupabase().auth.signUp({ email: email.trim(), password,
    options: { data: { account_type: 'cliente', display_name: name.trim() },
      emailRedirectTo: authRedirect(window.location.origin, import.meta.env.BASE_URL) } })
  if (error) throw error
  setMode('client', data.user)
  authState.user = data.session?.user ?? null
  if (data.session) await ensureAccount()
  return data
}
export async function login({ email, password, asClient = false }) {
  await disablePush()
  const { data, error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
  setMode(asClient ? 'client' : 'barber', data.user)
  authState.user = data.session?.user ?? null
  if (!authState.recovery) await ensureAccount()
  return data
}
export async function recoverPassword(email) {
  const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), {
    redirectTo: authRedirect(window.location.origin, import.meta.env.BASE_URL, true),
  })
  if (error) throw error
}
export async function changePassword(password) {
  const { error } = await getSupabase().auth.updateUser({ password })
  if (error) throw error
  await logout()
}
export async function logout() {
  await disablePush()
  const { error } = await getSupabase().auth.signOut()
  if (error) throw error
  authState.user = null; authState.customer = null; authState.recovery = false
  if (recoveryRequested()) {
    const url = new URL(window.location.href); url.searchParams.delete('auth')
    window.history.replaceState(window.history.state, '', url.href)
  }
}

export async function resendConfirmation(email) {
  const { error } = await getSupabase().auth.resend({ type: 'signup', email: email.trim(),
    options: { emailRedirectTo: authRedirect(window.location.origin, import.meta.env.BASE_URL) },
  })
  if (error) throw error
}
