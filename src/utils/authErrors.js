export function confirmationError(error) {
  return ['email_not_confirmed','email_address_not_authorized','over_email_send_rate_limit'].includes(error?.code)
    || /email not confirmed|error sending.*email|smtp|mailer/i.test(String(error?.message || ''))
}
export function authErrorMessage(error, fallback = 'No pudimos completar el acceso. Revisá los datos e intentá nuevamente.') {
  if (error?.accountSetup) return error.message
  if (error?.code === 'email_not_confirmed' || /email not confirmed/i.test(String(error?.message || ''))) return 'Confirmá tu email para ingresar. Si no te llegó el correo, podés reenviar el enlace.'
  if (['over_email_send_rate_limit','over_request_rate_limit','email_send_rate_limit'].includes(error?.code)
    || /email rate limit|security purposes.*seconds/i.test(String(error?.message || ''))) return 'Se alcanzó el límite de envío de correos. Esperá antes de volver a solicitarlo; si continúa, contactá a la barbería.'
  if (error?.code === 'email_address_not_authorized') return 'El servicio de correo todavía no permite enviar a esta dirección. Contactá a la barbería para que revise el envío.'
  if (/error sending.*email|smtp|mailer/i.test(String(error?.message || ''))) return 'El servicio de correo no pudo enviar el mensaje. Intentá más tarde o contactá a la barbería.'
  if (error?.code === 'signup_disabled' || error?.code === 'email_provider_disabled') return 'El registro por correo no está habilitado en este momento.'
  if (error?.code === 'email_address_invalid') return 'Ingresá una dirección de email válida.'
  return fallback
}
