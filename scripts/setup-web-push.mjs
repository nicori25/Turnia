import { createECDH, randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
export function preparePushSetup({ url, subject, appUrl='https://nicori25.github.io/Turnia/', directory=process.cwd() }) {
const project=new URL(url || 'https://REEMPLAZAR.supabase.co')
const app=new URL(appUrl)
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/$/.test(project.href) || project.hostname.includes('reemplazar')) throw new Error('Indicá --url https://TU_PROYECTO.supabase.co')
let httpsContact=false
try {
 const contact=new URL(subject)
 httpsContact=contact.protocol==='https:' && !contact.username && !contact.password && !contact.hash && !/\s/.test(subject)
} catch {}
if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject || '') && !httpsContact) throw new Error('Indicá --subject mailto:TU_CORREO o una URL HTTPS de contacto.')
if (app.protocol!=='https:' || app.username || app.password || app.search || app.hash) throw new Error('La URL pública debe ser HTTPS sin usuario, query ni fragmento.')
if (!app.pathname.endsWith('/')) app.pathname+='/'
const envPath=resolve(directory,'.turnia-push-secrets.env'),sqlPath=resolve(directory,'supabase/push-activation.local.sql')
if (existsSync(envPath)||existsSync(sqlPath)) throw new Error('Ya existen archivos de configuración locales. Reutilizalos; no rotes las claves de dispositivos activos.')
const curve=createECDH('prime256v1');curve.generateKeys()
const privateBytes=Buffer.alloc(32),rawPrivate=curve.getPrivateKey()
rawPrivate.copy(privateBytes,32-rawPrivate.length)
const publicKey=curve.getPublicKey().toString('base64url'),privateKey=privateBytes.toString('base64url'),workerKey=randomBytes(32).toString('base64url')
const env=`TURNIA_VAPID_PUBLIC_KEY=${publicKey}\nTURNIA_VAPID_PRIVATE_KEY=${privateKey}\nTURNIA_VAPID_SUBJECT=${subject}\nTURNIA_PUSH_WORKER_SECRET=${workerKey}\nTURNIA_PUBLIC_APP_URL=${app.href}\n`
const quote=(s)=>"'"+s.replaceAll("'","''")+"'"
const endpoint=new URL('functions/v1/push-worker',project).href
const invoke=`select net.http_post(url:=${quote(endpoint)},headers:=jsonb_build_object('Content-Type','application/json','x-turnia-worker-key',(select decrypted_secret from vault.decrypted_secrets where name='turnia_push_worker_key')),body:='{}'::jsonb,timeout_milliseconds:=70000);`
const sql=`-- Archivo privado generado localmente. No subir al repositorio.\nbegin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
do $setup$ declare sid uuid; begin
 select id into sid from vault.secrets where name='turnia_push_worker_key';
 if sid is null then perform vault.create_secret(${quote(workerKey)},'turnia_push_worker_key');
 else perform vault.update_secret(sid,${quote(workerKey)}); end if;
end $setup$;
update public.turnia_push_config set public_key=${quote(publicKey)},enabled=true where singleton;
create or replace function public.turnia_push_despertar() returns trigger
language plpgsql security definer set search_path='' as $worker$
begin
 if exists(select 1 from public.push_suscripciones where usuario_id=new.usuario_id and activo) then
  ${invoke.replace('select net.http_post','perform net.http_post')}
 end if;
 return new;
exception when others then return new; -- La cola y cron conservan el reintento sin bloquear los turnos.
end $worker$;
revoke all on function public.turnia_push_despertar() from public,anon,authenticated,service_role;
drop trigger if exists zz_turnia_push_despertar on public.notificaciones_cliente;
create trigger zz_turnia_push_despertar after insert on public.notificaciones_cliente for each row execute function public.turnia_push_despertar();
select cron.unschedule(jobid) from cron.job where jobname='turnia-push-worker';
select cron.schedule('turnia-push-worker','* * * * *',$cron$${invoke}$cron$);
commit;\n`
writeFileSync(envPath,env,{flag:'wx',mode:0o600});writeFileSync(sqlPath,sql,{flag:'wx',mode:0o600})
return { envPath,sqlPath }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args=new Map()
  for (let i=2;i<process.argv.length;i+=2) args.set(process.argv[i],process.argv[i+1])
  preparePushSetup({url:args.get('--url'),subject:args.get('--subject'),appUrl:args.get('--app')})
  console.log('Configuración creada en .turnia-push-secrets.env y supabase/push-activation.local.sql. Son archivos privados; no los subas a GitHub. Seguí INSTALACION_Y_NOTIFICACIONES.md para desplegar el worker.')
}
