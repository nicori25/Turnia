import { timingSafeEqual } from 'node:crypto'
export function validPushEndpoint(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && (!url.port || url.port === '443')
      && /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname)
      && value.length <= 2048 && url.pathname.length > 1
  } catch { return false }
}
function authorized(provided,expected) {
  if (!provided || !expected) return false
  const a = new TextEncoder().encode(provided), b = new TextEncoder().encode(expected)
  return a.length === b.length && timingSafeEqual(a,b)
}
const json = (body,status=200) => new Response(JSON.stringify(body),{ status,headers:{ 'Content-Type':'application/json','Cache-Control':'no-store' } })
export function createPushHandler({ getEnv, createClient, sendNotification }) {
  return async (request) => {
    if (request.method !== 'POST') return json({ error:'Método no permitido' },405)
    const workerKey = getEnv('TURNIA_PUSH_WORKER_SECRET')
    if (!workerKey) return json({ error:'Worker pendiente de configuración' },503)
    if (!authorized(request.headers.get('x-turnia-worker-key'),workerKey)) return json({ error:'No autorizado' },401)
    const publicKey = getEnv('TURNIA_VAPID_PUBLIC_KEY'), privateKey = getEnv('TURNIA_VAPID_PRIVATE_KEY'), subject = getEnv('TURNIA_VAPID_SUBJECT')
    const supabaseUrl = getEnv('SUPABASE_URL'), serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY')
    if (!publicKey || !privateKey || !subject || !supabaseUrl || !serviceKey) return json({ error:'Configuración incompleta' },503)
    let app
    try {
      app = new URL(getEnv('TURNIA_PUBLIC_APP_URL') || 'https://nicori25.github.io/Turnia/')
      if (app.protocol !== 'https:' || app.username || app.password || app.search || app.hash) throw new Error()
      if (!app.pathname.endsWith('/')) app.pathname += '/'
    } catch { return json({ error:'URL de la aplicación inválida' },503) }
    try {
      const client = createClient(supabaseUrl,serviceKey,{ auth:{ persistSession:false,autoRefreshToken:false },global:{ fetch:(url,init)=>fetch(url,{...init,signal:init?.signal||AbortSignal.timeout(10000)}) } })
      const config = await client.rpc('turnia_push_configuracion_valida',{ p_public_key:publicKey })
      if (config.error || config.data !== true) return json({ error:'Push no habilitado o clave pública diferente' },503)
      const claimed = await client.rpc('turnia_push_reclamar',{ p_limite:10 })
      if (claimed.error || !Array.isArray(claimed.data)) return json({ error:'No pudimos consultar la cola' },503)
      let sent=0,expired=0,retry=0,unacknowledged=0
      const jobs=[...claimed.data]
      await Promise.all(Array.from({ length:Math.min(5,jobs.length) },async()=>{
        while (jobs.length) {
          const job=jobs.shift()
          let result='enviado',error=null
          try {
            if (!validPushEndpoint(job.endpoint)) { result='expirado'; error='Endpoint no permitido' }
            else {
              await sendNotification({ endpoint:job.endpoint,keys:job.keys },JSON.stringify({
                title:'Turnia · Novedades de tu turno',body:job.message,notificationId:job.notificationId,
                type:job.type,url:new URL('#/mis-turnos',app).href,
              }),{ vapidDetails:{ subject,publicKey,privateKey },TTL:3600,urgency:'high',timeout:10000 })
            }
          } catch (failure) {
            const status=Number(failure?.statusCode)
            result=[404,410].includes(status)?'expirado':'reintentar'
            // Nunca guardar cuerpos, endpoints, claves o cabeceras devueltos por el proveedor.
            error=Number.isFinite(status)?`Proveedor push: HTTP ${status}`:'Proveedor push: conexión fallida'
          }
          const ack=await client.rpc('turnia_push_resultado',{ p_id:job.id,p_claim:job.claim,p_resultado:result,p_error:error })
          if (ack.error || ack.data !== true) unacknowledged++
          if (result==='enviado') sent++;else if (result==='expirado') expired++;else retry++
        }
      }))
      return json({ sent,expired,retry,unacknowledged },unacknowledged?503:200)
    } catch { return json({ error:'No pudimos procesar la cola; se reintentará.' },503) }
  }
}
