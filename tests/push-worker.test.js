import test from 'node:test'
import assert from 'node:assert/strict'
import { createPushHandler,validPushEndpoint } from '../supabase/functions/push-worker/handler.js'
import { publicKeyBytes } from '../src/pwa/push.js'
import { mkdtempSync,mkdirSync,readFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preparePushSetup } from '../scripts/setup-web-push.mjs'
import { createECDH } from 'node:crypto'
const env={ TURNIA_PUSH_WORKER_SECRET:'worker-secret',TURNIA_VAPID_PUBLIC_KEY:'public-key',TURNIA_VAPID_PRIVATE_KEY:'private-key',TURNIA_VAPID_SUBJECT:'mailto:test@example.invalid',SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'service-secret',TURNIA_PUBLIC_APP_URL:'https://nicori25.github.io/Turnia/' }
const request=(secret='worker-secret')=>new Request('https://project.supabase.co/functions/v1/push-worker',{method:'POST',headers:{'x-turnia-worker-key':secret}})
const job=(id=1,endpoint='https://fcm.googleapis.com/send/token')=>({id:String(id),claim:'claim-'+id,notificationId:'notice-'+id,endpoint,keys:{p256dh:'public-subscription-key',auth:'auth-key'},message:'El barbero aprobó tu solicitud.',type:'aprobado'})
function setup(jobs,{send=async()=>{},config=true,ack=true,envOverride={}}={}){
 const calls=[],sent=[];let clients=0
 const handler=createPushHandler({getEnv:(key)=>({...env,...envOverride})[key],createClient:()=>{clients++;return {rpc:async(name,args)=>{calls.push([name,args]);return {data:name==='turnia_push_configuracion_valida'?config:name==='turnia_push_reclamar'?jobs:ack,error:null}}}},sendNotification:async(...args)=>{sent.push(args);return send(...args)}})
 return {handler,calls,sent,get clients(){return clients}}
}
test('worker rejects unauthenticated invocation before accessing the service-role client',async()=>{
 const s=setup([job()]);assert.equal((await s.handler(request('wrong'))).status,401);assert.equal(s.clients,0)
 const response=await s.handler(new Request('https://example.invalid'));assert.equal(response.status,405);assert.equal(s.clients,0)
 const missing=setup([],{envOverride:{TURNIA_PUSH_WORKER_SECRET:''}});assert.equal((await missing.handler(request())).status,503)
})
test('worker checks configured VAPID key and sends only safe push payloads',async()=>{
 const wrong=setup([job()],{config:false});assert.equal((await wrong.handler(request())).status,503);assert.equal(wrong.sent.length,0)
 const s=setup([job()]);const response=await s.handler(request());assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{sent:1,expired:0,retry:0,unacknowledged:0})
 const [subscription,payload,options]=s.sent[0];assert.equal(subscription.endpoint,job().endpoint)
 const data=JSON.parse(payload);assert.equal(data.url,'https://nicori25.github.io/Turnia/#/mis-turnos');assert.equal(data.notificationId,'notice-1')
 assert(!payload.includes('private-key')&&!payload.includes('service-secret'));assert.equal(options.vapidDetails.privateKey,'private-key')
 assert.equal(s.calls.at(-1)[1].p_resultado,'enviado')
})
test('worker rejects private/foreign endpoints and classifies provider expiration and retry without leaking error bodies',async()=>{
 for(const url of ['http://fcm.googleapis.com/token','https://127.0.0.1/token','https://fcm.googleapis.com.evil.test/token','https://fcm.googleapis.com@evil.test/token','https://web.push.apple.com:444/token'])assert.equal(validPushEndpoint(url),false)
 for(const url of ['https://web.push.apple.com/token','https://updates.push.services.mozilla.com/wpush/v2/token','https://fcm.googleapis.com/fcm/send/token'])assert.equal(validPushEndpoint(url),true)
 const s=setup([job(1),job(2),job(3,'https://localhost/private')],{send:async(subscription,_payload)=>{const error=new Error('sensitive-provider-body');error.statusCode=subscription===null?0:410;throw error}})
 const response=await s.handler(request());assert.equal(response.status,200);assert.equal(s.sent.length,2)
 assert(s.calls.filter(([n])=>n==='turnia_push_resultado').every(([,args])=>args.p_resultado==='expirado'&&!args.p_error.includes('sensitive-provider-body')))
 const retry=setup([job()],{send:async()=>{throw {statusCode:429,body:'secret'}}});await retry.handler(request());assert.equal(retry.calls.at(-1)[1].p_resultado,'reintentar')
 const unacked=setup([job()],{ack:false});assert.equal((await unacked.handler(request())).status,503)
})
test('worker limits parallel sends and acknowledges every job once',async()=>{
 let active=0,max=0
 const s=setup(Array.from({length:12},(_,i)=>job(i)),{send:async()=>{max=Math.max(max,++active);await new Promise(resolve=>setTimeout(resolve,2));active--}})
 assert.equal((await s.handler(request())).status,200);assert(max<=5);assert.equal(s.sent.length,12)
 assert.equal(new Set(s.calls.filter(([name])=>name==='turnia_push_resultado').map(([,args])=>args.p_id)).size,12)
})
test('VAPID public key conversion accepts an actual uncompressed P-256 key and rejects malformed bytes',()=>{
 const curve=createECDH('prime256v1');curve.generateKeys();const bytes=curve.getPublicKey()
 assert.deepEqual(publicKeyBytes(bytes.toString('base64url')),new Uint8Array(bytes))
 assert.throws(()=>publicKeyBytes('short'),/clave pública/)
})

test('push setup accepts an HTTPS project contact and rejects untrusted schemes or injected lines',()=>{
 const dir=mkdtempSync(join(tmpdir(),'turnia-contact-'))
 try {
  mkdirSync(join(dir,'supabase'))
  const options={url:'https://testproject.supabase.co',directory:dir}
  assert.throws(()=>preparePushSetup({...options,subject:'http://example.invalid'}),/contacto/)
  assert.throws(()=>preparePushSetup({...options,subject:'https://example.invalid/\nINJECT=value'}),/contacto/)
  const output=preparePushSetup({...options,subject:'https://nicori25.github.io/Turnia/'})
  const text=readFileSync(output.envPath,'utf8')
  assert(text.includes('TURNIA_VAPID_SUBJECT=https://nicori25.github.io/Turnia/\n'))
  assert.equal(text.trim().split('\n').length,5)
 } finally { rmSync(dir,{recursive:true,force:true}) }
})
