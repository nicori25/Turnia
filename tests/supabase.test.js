import test,{before,beforeEach,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {createECDH} from 'node:crypto'
import {join} from 'node:path'
import {preparePushSetup} from '../scripts/setup-web-push.mjs'
import {PGlite} from '@electric-sql/pglite'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
const migration=await readFile(new URL('../supabase/migrations/20261119_organizaciones_profesionales.sql',import.meta.url),'utf8')
const onboarding=await readFile(new URL('../supabase/migrations/20261125_alta_barbero.sql',import.meta.url),'utf8')
const crud=await readFile(new URL('../supabase/migrations/20261125_crud_turnos.sql',import.meta.url),'utf8')
const customers=await readFile(new URL('../supabase/migrations/20261202_clientes_y_notificaciones.sql',import.meta.url),'utf8')
const fixture=await readFile(new URL('./fixtures/organizaciones.sql',import.meta.url),'utf8')
const uuid=(n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const orgA=uuid(1),orgB=uuid(2),adminA=uuid(3),userA=uuid(4),adminB=uuid(5),userB=uuid(6)
const proA=uuid(7),proB=uuid(8),proC=uuid(9),serviceA=uuid(10),serviceB=uuid(11),longService=uuid(12),privateService=uuid(13)
let db,policies,tokenId=100,mobileReady=false
async function role(name,user,sql,params=[]){
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user??''])
 await db.exec(`set role ${name}`)
 try{return await db.query(sql,params)}finally{await db.exec('reset role')}
}
const token=()=>uuid(tokenId++)
async function request(options={}){
 const r=await role('anon',null,'select turnia_v2_solicitar($1,$2,$3::date,$4::time,$5,$6,$7,$8) as receipt',
 [options.pro??proA,options.service??serviceA,options.date??'2099-05-01',options.time??'10:00',options.name??'Cliente de prueba',options.phone??'1112345678',options.vip??false,options.token??token()])
 return r.rows[0].receipt
}
const change=(user,id,status)=>role('authenticated',user,'select turnia_v2_estado($1,$2)',[id,status])
const agenda=async(user,date='2099-05-01')=>(await role('authenticated',user,'select * from turnia_v2_agenda($1::date,null)',[date])).rows
before(async()=>{
 db=new PGlite({extensions:{btree_gist}})
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}', email text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`)
 await db.exec(fixture)
 for(const user of [adminA,userA,adminB,userB])await db.query('insert into auth.users values($1)',[user])
 await db.query("insert into organizaciones(id,nombre,slug) values($1,'Local A','a'),($2,'Local B','b')",[orgA,orgB])
 for(const [user,org,name,rol] of [[adminA,orgA,'Admin A','admin'],[userA,orgA,'Profesional A','profesional'],[adminB,orgB,'Admin B','admin'],[userB,orgA,'Profesional B','profesional']])
  await db.query('insert into perfiles(id,organizacion_id,nombre,rol)values($1,$2,$3,$4)',[user,org,name,rol])
 await db.query("insert into profesionales(id,organizacion_id,perfil_id,nombre)values($1,$2,$3,'Pro A'),($4,$2,$5,'Pro B'),($6,$7,null,'Pro C')",[proA,orgA,userA,proB,userB,proC,orgB])
 for(const [id,org,pro,name,duration,price] of [[serviceA,orgA,null,'Corte',30,4500],[serviceB,orgB,null,'Corte B',30,5000],[longService,orgA,null,'Servicio largo',90,7000],[privateService,orgA,proA,'Solo A',30,3000]])
  await db.query('insert into servicios(id,organizacion_id,profesional_id,nombre,duracion_min,precio)values($1,$2,$3,$4,$5,$6)',[id,org,pro,name,duration,price])
 policies=(await db.query('select * from pg_policies order by policyname')).rows
 await db.exec(migration);await db.exec(migration);await db.exec(onboarding);await db.exec(onboarding);await db.exec(crud);await db.exec(crud);await db.exec(customers);await db.exec(customers)
})
beforeEach(async()=>{await db.exec('delete from turnos;delete from notificaciones_cliente;delete from cuentas_cliente;delete from clientes');if(mobileReady)await db.exec("delete from push_suscripciones;update turnia_push_config set enabled=false,public_key=null")})
after(async()=>db.close())

test('migration is repeatable and leaves existing policies and records intact',async()=>{
 assert.deepEqual((await db.query('select * from pg_policies order by policyname')).rows,policies)
 assert.equal((await db.query("select count(*)::int n from servicios")).rows[0].n,4)
 assert.equal((await db.query("select count(*)::int n from pg_tables where schemaname='public' and tablename='barberos'")).rows[0].n,0)
})
test('public directory and catalog select active professionals and compatible services',async()=>{
 const rows=(await role('anon',null,'select * from turnia_v2_locales()')).rows
 assert.equal(rows.length,3);assert.deepEqual(Object.keys(rows[0]).sort(),['business_name','id'])
 const services=(await role('anon',null,'select * from turnia_v2_servicios($1)',[proB])).rows
 assert(!services.some(s=>s.id===privateService));assert(services.some(s=>s.id===serviceA))
 await assert.rejects(request({pro:proB,service:privateService}),/Servicio no disponible/)
 await assert.rejects(request({pro:proA,service:serviceB}),/Servicio no disponible/)
})
test('request snapshots price and duration, links a client, retries without duplication',async()=>{
 const key=token();const a=await request({vip:true,token:key}),b=await request({vip:true,token:key})
 assert.equal(a.id,b.id);assert.equal(a.precio_total,6000)
 const t=(await db.query('select * from turnos')).rows[0]
 assert.equal(t.servicio_nombre,'Corte');assert.equal(t.duracion_min,30);assert(t.cliente_id)
 assert.equal((await db.query('select count(*)::int n from clientes')).rows[0].n,1)
 await assert.rejects(request({token:key,name:'Otra persona'}),/ya utilizado/)
})
test('pending and confirmed appointments block overlapping durations, not another professional',async()=>{
 const t=await request({service:longService})
 await assert.rejects(request({time:'11:00'}),/ocupado/)
 const occupied=(await role('anon',null,'select * from turnia_v2_ocupados($1,$2::date,$3)',[proA,'2099-05-01',serviceA])).rows
 assert.deepEqual(occupied.map(r=>r.hora),['10:00:00','11:00:00']);assert.deepEqual(Object.keys(occupied[0]),['hora'])
 await request({pro:proB,time:'11:00'})
 await change(userA,t.id,'confirmado')
 await assert.rejects(request(),/ocupado/)
 await change(adminA,t.id,'cancelado');await request()
})
test('admin sees the organization and professionals only their own appointments',async()=>{
 const t=await request();await request({pro:proB});await request({pro:proC,service:serviceB})
 assert.equal((await agenda(adminA)).length,2)
 assert.deepEqual((await agenda(userA)).map(t=>t.id),[t.id])
 assert.equal((await agenda(adminB)).length,1)
 await assert.rejects(change(userB,t.id,'confirmado'),/sin permiso/)
 await assert.rejects(change(adminB,t.id,'cancelado'),/sin permiso/)
 await change(userA,t.id,'confirmado');await change(adminA,t.id,'cancelado')
})
test('anonymous users cannot inspect clients or change appointment states',async()=>{
 const t=await request()
 assert.equal((await role('anon',null,'select * from turnos')).rows.length,0)
 await assert.rejects(role('anon',null,'select * from turnia_v2_agenda($1::date,null)',['2099-05-01']),/permission denied/)
 await assert.rejects(role('anon',null,'select turnia_v2_estado($1,$2)',[t.id,'confirmado']),/permission denied/)
})
test('server rejects past dates, invalid input, arbitrary slots and unaffiliated users',async()=>{
 await assert.rejects(request({date:'2000-01-01'}),/pasado/)
 await assert.rejects(request({time:'10:15'}),/Horario inválido/)
 await assert.rejects(request({phone:'abcdef'}),/Teléfono inválido/)
 await assert.rejects(request({name:' '}),/Nombre inválido/)
 const t=await request()
 await assert.rejects(change(adminA,t.id,'otro'),/Estado inválido/)
 await assert.rejects(role('authenticated',uuid(99),'select * from turnia_v2_agenda($1::date,null)',['2099-05-01']),/perfil asignado/)
})
test('existing exclusion constraint prevents overlap outside the public RPC',async()=>{
 await request({service:longService})
 const other=await request({time:'12:30'})
 await assert.rejects(db.query("update turnos set hora='11:00' where id=$1",[other.id]),/exclusion constraint/)
})

const prepare=(user)=>role('authenticated',user,'select turnia_v2_preparar_cuenta() as setup')
test('new barber onboarding creates its own organization, linked active professional and catalog once',async()=>{
 const id=uuid(501)
 await db.query('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{business_name:'Local nuevo',rol:'admin',organizacion_id:orgA}])
 const first=(await prepare(id)).rows[0].setup,again=(await prepare(id)).rows[0].setup
 assert.deepEqual(first,again);assert.notEqual(first.organizacion_id,orgA);assert.equal(first.activo,true)
 const profile=(await db.query('select * from perfiles where id=$1',[id])).rows[0]
 assert.equal(profile.rol,'admin');assert.equal(profile.organizacion_id,first.organizacion_id)
 const pro=(await db.query('select * from profesionales where id=$1',[first.profesional_id])).rows[0]
 assert.equal(pro.perfil_id,id)
 assert.equal((await db.query('select count(*)::int n from servicios where profesional_id=$1',[pro.id])).rows[0].n,3)
 const directory=(await role('anon',null,'select * from turnia_v2_locales()')).rows
 assert(directory.some(p=>p.id===pro.id))
})
test('onboarding preserves an existing professional and does not reactivate disabled staff',async()=>{
 const before=(await db.query('select count(*)::int n from servicios')).rows[0].n
 await db.query('update profesionales set activo=false where id=$1',[proA])
 const setup=(await prepare(userA)).rows[0].setup
 assert.equal(setup.organizacion_id,orgA);assert.equal(setup.profesional_id,proA);assert.equal(setup.activo,false)
 assert.equal((await db.query('select count(*)::int n from servicios')).rows[0].n,before)
 await db.query('update profesionales set activo=true where id=$1',[proA])
})
test('unlinked employee cannot self-assign a new professional in an existing organization',async()=>{
 const id=uuid(502)
 await db.query('insert into auth.users(id)values($1)',[id])
 await db.query("insert into perfiles(id,organizacion_id,nombre,rol)values($1,$2,'Empleado','profesional')",[id,orgA])
 await assert.rejects(prepare(id),/todavía no está vinculada/)
 assert.equal((await db.query('select count(*)::int n from profesionales where perfil_id=$1',[id])).rows[0].n,0)
})
test('onboarding requires an authenticated user and valid business name',async()=>{
 await assert.rejects(role('anon',null,'select turnia_v2_preparar_cuenta()'),/permission denied/)
 const id=uuid(503)
 await db.query('insert into auth.users(id)values($1)',[id])
 await assert.rejects(prepare(id),/nombre del local/)
 assert.equal((await db.query('select count(*)::int n from perfiles where id=$1',[id])).rows[0].n,0)
})

async function save(user,options={}){
 const r=await role('authenticated',user,'select turnia_v2_guardar_turno($1,$2,$3,$4::date,$5::time,$6,$7,$8,$9,$10) as receipt',
 [options.id??null,options.pro??proA,options.service??serviceA,options.date??'2099-05-01',options.time??'10:00',options.name??'Cliente editado',options.phone??'1112345678',options.vip??false,options.status??'pendiente',options.token??token()])
 return r.rows[0].receipt
}
const remove=(user,id)=>role('authenticated',user,'select turnia_v2_eliminar_turno($1)',[id])
test('CRUD form options only expose authorized professionals and compatible services',async()=>{
 const own=(await role('authenticated',userA,'select turnia_v2_opciones_turno() as options')).rows[0].options
 assert.deepEqual(own.profesionales.map(p=>p.id),[proA])
 assert(!own.servicios.some(s=>s.id===serviceB))
 const admin=(await role('authenticated',adminA,'select turnia_v2_opciones_turno() as options')).rows[0].options
 assert(admin.profesionales.some(p=>p.id===proA));assert(admin.profesionales.some(p=>p.id===proB));assert(!admin.profesionales.some(p=>p.id===proC))
 await assert.rejects(role('anon',null,'select turnia_v2_opciones_turno()'),/permission denied/)
})
test('CRUD creates once, edits all fields and preserves appointment identity',async()=>{
 const key=token(),created=await save(adminA,{token:key,status:'confirmado'})
 assert.equal((await save(adminA,{token:key,status:'confirmado'})).id,created.id)
 assert.equal((await db.query('select count(*)::int n from turnos')).rows[0].n,1)
 await save(adminA,{id:created.id,pro:proB,service:longService,date:'2099-05-02',time:'16:00',name:'Nombre nuevo',phone:'1198765432',vip:true,status:'pendiente'})
 const record=(await db.query('select * from turnos where id=$1',[created.id])).rows[0]
 assert.equal(record.profesional_id,proB);assert.equal(record.servicio_id,longService);assert.equal(record.duracion_min,90)
 assert.equal(record.precio_total,'8500');assert.equal(record.cliente_nombre,'Nombre nuevo');assert.equal(record.cliente_telefono,'1198765432')
 assert.equal(record.estado,'pendiente');assert.equal(record.fecha.toISOString().slice(0,10),'2099-05-02')
})
test('CRUD rejects editing or deleting other organizations and other professionals',async()=>{
 const record=await save(userA)
 await assert.rejects(save(adminB,{id:record.id,pro:proC,service:serviceB}),/sin permiso/)
 await assert.rejects(save(userB,{id:record.id,pro:proB}),/sin permiso/)
 await assert.rejects(save(userA,{id:record.id,pro:proB}),/fuera de tu acceso/)
 await assert.rejects(remove(adminB,record.id),/sin permiso/)
 await assert.rejects(remove(userB,record.id),/sin permiso/)
 assert.equal((await db.query('select profesional_id from turnos where id=$1',[record.id])).rows[0].profesional_id,proA)
})
test('CRUD detects rescheduling conflicts without altering the original record',async()=>{
 await request({service:longService})
 const record=await save(userA,{time:'12:30'})
 await assert.rejects(save(userA,{id:record.id,time:'11:00'}),/ocupado/)
 assert.equal((await db.query('select hora from turnos where id=$1',[record.id])).rows[0].hora,'12:30:00')
})
test('CRUD physical deletion releases the slot and preserves the client record',async()=>{
 const record=await save(userA,{status:'confirmado'})
 await remove(userA,record.id)
 assert.equal((await db.query('select count(*)::int n from turnos')).rows[0].n,0)
 assert.equal((await db.query('select count(*)::int n from clientes')).rows[0].n,1)
 await request()
})
test('CRUD rejects past creation, invalid data and anonymous writes',async()=>{
 await assert.rejects(save(adminA,{date:'2000-01-01'}),/pasado/)
 await assert.rejects(save(adminA,{phone:'abcdef'}),/Teléfono inválido/)
 await assert.rejects(save(adminA,{status:'desconocido'}),/Estado inválido/)
 await assert.rejects(role('anon',null,'select turnia_v2_eliminar_turno($1)',[token()]),/permission denied/)
})

const customerA=uuid(601),customerB=uuid(602)
async function customerRequest(user,options={}){
 const r=await role('authenticated',user,'select turnia_v3_solicitar_cliente($1,$2,$3::date,$4::time,$5,$6,$7,$8) as receipt',
 [proA,serviceA,options.date??'2099-05-01',options.time??'10:00','Cliente de prueba','1112345678',false,options.token??token()])
 return r.rows[0].receipt
}
const mine=async(user)=>(await role('authenticated',user,'select turnia_v3_mis_turnos() as items')).rows[0].items
const notifications=async(user)=>(await role('authenticated',user,'select * from turnia_v3_notificaciones()')).rows

test('customer onboarding grants no barber profile or organization',async()=>{
 for(const id of [customerA,customerB])await db.query('insert into auth.users(id)values($1)on conflict do nothing',[id])
 const before=(await db.query('select count(*)::int n from organizaciones')).rows[0].n
 await role('authenticated',customerA,"select turnia_v3_preparar_cliente('Cliente A')")
 assert.equal((await db.query('select count(*)::int n from perfiles where id=$1',[customerA])).rows[0].n,0)
 assert.equal((await db.query('select count(*)::int n from organizaciones')).rows[0].n,before)
 await assert.rejects(role('anon',null,'select turnia_v3_mis_turnos()'),/permission denied/)
})
test('customer reservations persist privately and cannot be claimed by another account',async()=>{
 const key=token(),t=await customerRequest(customerA,{token:key})
 assert.equal((await customerRequest(customerA,{token:key})).id,t.id)
 assert.deepEqual((await mine(customerA)).map(t=>t.id),[t.id])
 assert.deepEqual(await mine(customerB),[])
 await assert.rejects(customerRequest(customerB,{token:key}),/ya utilizado/)
 await request({time:'11:00'}) // guest reservation, same phone: must not appear in customer history
 assert.equal((await mine(customerA)).length,1)
 await assert.rejects(change(customerA,t.id,'confirmado'),/perfil requerido/)
})
test('approval, rejection and rescheduling generate durable customer-only notifications',async()=>{
 const t=await customerRequest(customerA)
 await change(userA,t.id,'confirmado')
 let rows=await notifications(customerA)
 assert.equal(rows.length,1);assert.equal(rows[0].tipo,'aprobado');assert.equal(rows[0].leida_at,null)
 await save(adminA,{id:t.id,time:'11:00',status:'confirmado'})
 rows=await notifications(customerA);assert(rows.some(n=>n.tipo==='reprogramado'&&n.datos.hora.startsWith('11:00')))
 assert.deepEqual(await notifications(customerB),[])
 const notice=rows[0]
 const other=(await role('authenticated',customerB,'select turnia_v3_leer_notificacion($1) as ok',[notice.id])).rows[0].ok
 assert.equal(other,false)
 await role('authenticated',customerA,'select turnia_v3_leer_notificacion($1)',[notice.id])
 assert((await notifications(customerA)).find(n=>n.id===notice.id).leida_at)
 const pending=await customerRequest(customerA,{time:'16:00'})
 await change(userA,pending.id,'cancelado')
 assert((await notifications(customerA)).some(n=>n.tipo==='rechazado'))
})
test('physical deletion retains an owned notification and legacy bookings are never phone-linked',async()=>{
 const t=await customerRequest(customerA)
 await remove(adminA,t.id)
 assert.deepEqual(await mine(customerA),[])
 const notice=(await notifications(customerA))[0]
 assert.equal(notice.tipo,'eliminado');assert.equal(notice.turno_id,null);assert.equal(notice.datos.turno_id,t.id)
 const guest=await request()
 await change(userA,guest.id,'confirmado')
 assert.equal((await notifications(customerA)).length,1)
 await assert.rejects(role('authenticated',customerB,'select * from notificaciones_cliente'),/permission denied/)
})

// La migración final cierra los contratos anteriores después de comprobar su compatibilidad.
const registered=await readFile(new URL('../supabase/migrations/20261202_reservas_solo_clientes.sql',import.meta.url),'utf8')
const profile=async(user)=>(await role('authenticated',user,'select turnia_v4_preparar_cliente(null) as account')).rows[0].account
async function accountRequest(user,options={}){
 const result=await role('authenticated',user,'select turnia_v4_reservar($1,$2,$3::date,$4::time,$5,$6) as receipt',
 [proA,options.service??serviceA,options.date??'2099-05-01',options.time??'10:00',options.vip??false,options.token??token()])
 return result.rows[0].receipt
}
test('registered-only migration preserves history and closes both previous reservation APIs',async()=>{
 const legacy=await customerRequest(customerA)
 await db.exec(registered);await db.exec(registered)
 assert.equal((await db.query('select cliente_telefono from turnos where id=$1',[legacy.id])).rows[0].cliente_telefono,'1112345678')
 assert.deepEqual((await db.query('select * from pg_policies order by policyname')).rows,policies)
 await assert.rejects(request(),/permission denied/)
 await assert.rejects(customerRequest(customerA),/permission denied/)
 await assert.rejects(role('anon',null,'select turnia_v4_reservar($1,$2,$3::date,$4::time,false,$5)',[proA,serviceA,'2099-05-01','11:00',token()]),/permission denied/)
 await assert.rejects(role('authenticated',null,'select turnia_v4_reservar($1,$2,$3::date,$4::time,false,$5)',[proA,serviceA,'2099-05-01','11:00',token()]),/Sesión requerida/)
})
test('new reservations use the account name and authoritative Auth email without a phone',async()=>{
 await db.query('update auth.users set email=$1,raw_user_meta_data=$2 where id=$3',['client@example.invalid',{display_name:'Cliente registrado',email:'forged@example.invalid'},customerA])
 const p=await profile(customerA)
 assert.equal(p.nombre,'Cliente registrado');assert.equal(p.email,'client@example.invalid')
 const t=await accountRequest(customerA)
 assert.equal(t.cliente_nombre,p.nombre);assert.equal(t.cliente_email,p.email)
 const row=(await db.query('select * from turnos where id=$1',[t.id])).rows[0]
 assert.equal(row.cliente_telefono,null);assert.equal(row.usuario_cliente_id,customerA)
 const client=(await db.query('select * from clientes where id=$1',[row.cliente_id])).rows[0]
 assert.equal(client.email,p.email);assert.equal(client.telefono,null)
 assert.deepEqual((await mine(customerA)).map(t=>t.id),[t.id]);assert.deepEqual(await mine(customerB),[])
})
test('account-only booking checks profile, idempotency, competing clients and valid dates',async()=>{
 await assert.rejects(accountRequest(adminA),/cuenta de cliente/)
 await profile(customerB);await assert.rejects(accountRequest(customerB),/cuenta de cliente/)
 await profile(customerA)
 await db.query('update auth.users set email=$1,raw_user_meta_data=$2 where id=$3',['other@example.invalid',{display_name:'Otro cliente'},customerB]);await profile(customerB)
 const key=token(),t=await accountRequest(customerA,{token:key})
 assert.equal((await accountRequest(customerA,{token:key})).id,t.id)
 await assert.rejects(accountRequest(customerB,{token:key}),/ya utilizado/)
 await assert.rejects(accountRequest(customerB),/ocupado/)
 await assert.rejects(accountRequest(customerA,{date:'2000-01-01'}),/pasado/)
 await assert.rejects(accountRequest(customerA,{time:'10:15'}),/Horario inválido/)
 await assert.rejects(accountRequest(customerA,{service:serviceB}),/Servicio no disponible/)
 const t2=await accountRequest(customerB,{time:'11:00'})
 assert.deepEqual((await mine(customerB)).map(t=>t.id),[t2.id])
})
test('barber CRUD preserves registered identity and still sends owned change notifications',async()=>{
 await profile(customerA);const t=await accountRequest(customerA)
 await save(adminA,{id:t.id,time:'11:00',name:'Nombre alterado',phone:'not-a-phone',status:'confirmado'})
 const row=(await db.query('select * from turnos where id=$1',[t.id])).rows[0]
 assert.equal(row.cliente_nombre,t.cliente_nombre);assert.equal(row.cliente_email,t.cliente_email);assert.equal(row.cliente_telefono,null)
 const notices=await notifications(customerA)
 assert(notices.some(n=>n.tipo==='reprogramado'));assert(notices.some(n=>n.tipo==='aprobado'))
 assert.deepEqual(await notifications(customerB),[])
 await assert.rejects(save(adminB,{id:t.id,time:'12:30'}),/sin permiso/)
 await remove(adminA,t.id);assert((await notifications(customerA)).some(n=>n.tipo==='eliminado'))
})
test('barber manual appointments retain phone CRUD after the account-only migration',async()=>{
 const t=await save(adminA)
 await save(adminA,{id:t.id,name:'Cliente presencial',phone:'1198765432'})
 const row=(await db.query('select * from turnos where id=$1',[t.id])).rows[0]
 assert.equal(row.cliente_telefono,'1198765432');assert.equal(row.cliente_nombre,'Cliente presencial');assert.equal(row.cliente_email,null)
 await assert.rejects(save(adminA,{phone:'invalid'}),/Teléfono inválido/)
})

const mobile=await readFile(new URL('../supabase/migrations/20261202_turnos_cliente_y_push.sql',import.meta.url),'utf8')
const manage=async(user,t,action,date=null,time=null)=>(await role('authenticated',user,'select turnia_v5_cambiar_mi_turno($1,$2,$3::date,$4::time,$5::date,$6::time) as receipt',[t.id,action,t.fecha,t.hora,date,time])).rows[0].receipt
const slotsFor=async(user,id,date='2099-05-01')=>(await role('authenticated',user,'select * from turnia_v5_horarios_cliente($1,$2::date)',[id,date])).rows
const owned=async(user=customerA,options={})=>{await profile(user);return accountRequest(user,options)}
test('mobile migration is repeatable, preserves RLS and keeps its helper private',async()=>{
 await db.exec(mobile);await db.exec(mobile);mobileReady=true
 assert.deepEqual((await db.query('select * from pg_policies order by policyname')).rows,policies)
 const t=await owned()
 await assert.rejects(role('authenticated',customerA,'select turnia_v5_mi_turno($1)',[t.id]),/permission denied/)
 await assert.rejects(role('anon',null,'select turnia_v5_cambiar_mi_turno($1,$2,$3::date,$4::time,null,null)',[t.id,'cancelar',t.fecha,t.hora]),/permission denied/)
})
test('client cancellation is private, repeatable, frees the slot and uses a client-specific notice',async()=>{
 const t=await owned();await change(userA,t.id,'confirmado')
 await assert.rejects(manage(customerB,t,'cancelar'),/sin permiso/)
 await assert.rejects(manage(adminA,t,'cancelar'),/sin permiso/)
 assert.equal((await manage(customerA,t,'cancelar')).estado,'cancelado')
 const count=(await notifications(customerA)).length
 await manage(customerA,t,'cancelar');assert.equal((await notifications(customerA)).length,count)
 assert((await notifications(customerA)).some(n=>n.tipo==='cancelado_cliente'&&n.mensaje.startsWith('Cancelaste')))
 await accountRequest(customerA)
 assert.equal((await mine(customerA)).length,2)
})
test('client rescheduling preserves snapshots, requires approval and an exact retry preserves later acceptance',async()=>{
 const t=await owned();await change(userA,t.id,'confirmado')
 const result=await manage(customerA,t,'reprogramar','2099-05-02','11:00')
 assert.equal(result.estado,'pendiente')
 const row=(await db.query('select * from turnos where id=$1',[t.id])).rows[0]
 assert.equal(row.cliente_nombre,t.cliente_nombre);assert.equal(row.cliente_email,t.cliente_email);assert.equal(Number(row.precio_total),Number(t.precio_total))
 assert.equal(row.duracion_min,30);assert.equal(row.usuario_cliente_id,customerA)
 await accountRequest(customerA) // old slot is free
 assert((await notifications(customerA)).some(n=>n.tipo==='reprogramado_cliente'))
 await change(userA,t.id,'confirmado')
 assert.equal((await manage(customerA,t,'reprogramar','2099-05-02','11:00')).estado,'confirmado')
})
test('conflicts, stale versions and past/cancelled appointments cannot be rescheduled',async()=>{
 await owned(customerA,{service:longService})
 const t=await owned(customerB,{time:'12:30'})
 const available=await slotsFor(customerB,t.id)
 assert(!available.some(x=>x.hora==='11:00:00'));assert(available.some(x=>x.hora==='12:30:00'))
 await assert.rejects(slotsFor(customerA,t.id),/sin permiso/)
 await assert.rejects(manage(customerB,t,'reprogramar','2099-05-01','11:00'),/ocupado/)
 assert.equal((await db.query('select hora from turnos where id=$1',[t.id])).rows[0].hora,'12:30:00')
 await assert.rejects(manage(customerB,t,'reprogramar','2000-01-01','16:00'),/pasado/)
 await assert.rejects(manage(customerB,t,'confirmar'),/Acción inválida/)
 await save(adminA,{id:t.id,time:'16:00'})
 await assert.rejects(manage(customerB,t,'cancelar'),/El turno cambió/)
 const latest={...t,hora:'16:00:00'}
 await manage(customerB,latest,'cancelar')
 await assert.rejects(manage(customerB,latest,'reprogramar','2099-05-02','11:00'),/cancelado/)
 const past=await owned(customerA,{time:'18:30'})
 await db.query("update turnos set fecha='2000-01-01' where id=$1",[past.id])
 await assert.rejects(manage(customerA,{...past,fecha:'2000-01-01'},'cancelar'),/pasado/)
})
const endpointA='https://fcm.googleapis.com/fcm/send/device-a',endpointB='https://web.push.apple.com/device-b'
const sub=async(user,endpoint=endpointA,key='B'+'a'.repeat(86),auth='b'.repeat(22))=>role('authenticated',user,'select turnia_v5_suscribir_push($1,$2,$3,$4,$5)',[endpoint,key,auth,user,(await db.query('select public_key from turnia_push_config')).rows[0].public_key])
async function enableServer(){await db.exec("update turnia_push_config set enabled=true,public_key='public-test-key'")}
const claim=async()=>(await role('service_role',null,'select * from turnia_push_reclamar(30)')).rows.map(r=>r.turnia_push_reclamar)
const ack=async(job,result,claimId=job.claim)=>(await role('service_role',null,'select turnia_push_resultado($1,$2,$3,$4) as ok',[job.id,claimId,result,null])).rows[0].ok

test('push settings start disabled and subscription RPCs reject other roles, hosts and account takeover',async()=>{
 await profile(customerA);await profile(customerB)
 const config=(await role('authenticated',customerA,'select turnia_v5_push_config() as settings')).rows[0].settings
 assert.equal(config.enabled,false);assert.equal(config.publicKey,null)
 await assert.rejects(sub(customerA),/no están configuradas/)
 await enableServer();await sub(customerA)
 await assert.rejects(role('authenticated',customerA,'select turnia_v5_suscribir_push($1,$2,$3,$4,$5)',[endpointB,'B'+'a'.repeat(86),'b'.repeat(22),customerA,'stale-key']),/configuración de avisos cambió/)
 await assert.rejects(sub(customerB),/Renová la suscripción/)
 await assert.rejects(sub(customerA,'https://127.0.0.1/private'),/inválida/)
 await assert.rejects(sub(customerA,'https://fcm.googleapis.com@evil.test/token'),/inválida/)
 await assert.rejects(sub(customerA,endpointB,'short'),/inválida/)
 await assert.rejects(role('anon',null,'select turnia_v5_push_config()'),/permission denied/)
 for(const table of ['push_suscripciones','push_outbox','turnia_push_config'])await assert.rejects(role('authenticated',customerA,`select * from ${table}`),/permission denied/)
 await assert.rejects(role('authenticated',customerA,'select * from turnia_push_reclamar(30)'),/permission denied/)
})
test('barber changes enqueue only the owner devices; claims are leased and acknowledged by token',async()=>{
 const t=await owned();await profile(customerB);await enableServer();await sub(customerA);await sub(customerB,endpointB)
 await change(userA,t.id,'confirmado')
 const jobs=await claim();assert.equal(jobs.length,1);assert.equal(jobs[0].endpoint,endpointA);assert(jobs[0].message.includes('aprobó'))
 assert.deepEqual(await claim(),[])
 assert.equal(await ack(jobs[0],'enviado',token()),false)
 assert.equal(await ack(jobs[0],'reintentar'),true)
 assert.deepEqual(await claim(),[])
 await db.exec("update push_outbox set disponible_at=now()-interval '1 minute'")
 const retry=(await claim())[0];assert.notEqual(retry.claim,jobs[0].claim)
 assert.equal(await ack(jobs[0],'enviado'),false);assert.equal(await ack(retry,'enviado'),true)
 assert.deepEqual(await claim(),[])
})
test('unsubscribe is owned, disables queued deliveries and expired provider subscriptions stop new pushes',async()=>{
 const t=await owned();await enableServer();await sub(customerA)
 await change(userA,t.id,'confirmado')
 await role('authenticated',customerB,'select turnia_v5_desuscribir_push($1)',[endpointA])
 assert.equal((await db.query('select activo from push_suscripciones')).rows[0].activo,true)
 let jobs=await claim();assert.equal(jobs.length,1)
 assert.equal(await ack(jobs[0],'expirado'),true)
 assert.equal((await db.query('select activo from push_suscripciones')).rows[0].activo,false)
 await save(userA,{id:t.id,time:'11:00',status:'confirmado'});assert.deepEqual(await claim(),[])
 await sub(customerA);await change(userA,t.id,'cancelado')
 await role('authenticated',customerA,'select turnia_v5_desuscribir_push($1)',[endpointA])
 assert.deepEqual(await claim(),[])
 assert((await notifications(customerA)).some(n=>n.tipo==='cancelado'))
})

test('an account used as both barber and client receives notices for the action actually performed',async()=>{
 await db.query('update auth.users set email=$1 where id=$2',['admin@example.invalid',adminA])
 const t=await owned(adminA);await change(adminA,t.id,'confirmado')
 assert((await notifications(adminA)).some(n=>n.tipo==='aprobado'))
 await manage(adminA,t,'cancelar');assert((await notifications(adminA)).some(n=>n.tipo==='cancelado_cliente'))
})
test('push claims survive a worker crash, reject a stale acknowledgment and stop after five attempts',async()=>{
 const t=await owned();await enableServer();await sub(customerA);await change(userA,t.id,'confirmado')
 const first=(await claim())[0]
 await db.exec("update push_outbox set lease_until=now()-interval '1 minute'")
 const second=(await claim())[0];assert(second);assert.notEqual(first.claim,second.claim)
 assert.equal(await ack(first,'enviado'),false)
 await db.exec("update push_outbox set intentos=5,lease_until=now()-interval '1 minute'")
 assert.deepEqual(await claim(),[])
 await assert.rejects(role('authenticated',customerB,'select turnia_v5_suscribir_push($1,$2,$3,$4,$5)',[endpointB,'B'+'a'.repeat(86),'b'.repeat(22),customerA,'public-test-key']),/Sesión requerida/)
})

test('push enrollment caps active devices without breaking retries or deactivation',async()=>{
 await profile(customerA);await enableServer()
 for(let i=0;i<10;i++)await sub(customerA,endpointA+i)
 await sub(customerA,endpointA+'0')
 await assert.rejects(sub(customerA,endpointA+'extra'),/10 dispositivos/)
 await role('authenticated',customerA,'select turnia_v5_desuscribir_push($1)',[endpointA+'0'])
 await sub(customerA,endpointA+'extra')
 assert.equal((await db.query('select count(*)::int n from push_suscripciones where activo')).rows[0].n,10)
})

test('private setup files activate an idempotent webhook and cron without sending real requests',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'turnia-push-'))
 try{
  await mkdir(join(dir,'supabase'))
  const output=preparePushSetup({url:'https://testproject.supabase.co',subject:'mailto:owner@example.invalid',directory:dir})
  const stdout=JSON.stringify(output)
  const env=Object.fromEntries((await readFile(join(dir,'.turnia-push-secrets.env'),'utf8')).trim().split('\n').map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]))
  assert(!stdout.includes(env.TURNIA_VAPID_PRIVATE_KEY));assert(!stdout.includes(env.TURNIA_PUSH_WORKER_SECRET))
  const keyBytes=Buffer.from(env.TURNIA_VAPID_PRIVATE_KEY,'base64url');assert.equal(keyBytes.length,32)
  const checkKey=createECDH('prime256v1');checkKey.setPrivateKey(keyBytes);assert.equal(checkKey.getPublicKey().toString('base64url'),env.TURNIA_VAPID_PUBLIC_KEY)
  assert.equal((await stat(join(dir,'.turnia-push-secrets.env'))).mode&0o777,0o600)
  const generated=await readFile(join(dir,'supabase/push-activation.local.sql'),'utf8')
  assert(!generated.includes(env.TURNIA_VAPID_PRIVATE_KEY))
  await db.exec(`create schema vault;create schema net;create schema cron;
   create table vault.secrets(id uuid primary key default gen_random_uuid(),name text unique,secret text);
   create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
   create function vault.create_secret(text,text) returns uuid language sql as $$insert into vault.secrets(secret,name)values($1,$2)returning id$$;
   create function vault.update_secret(uuid,text) returns void language sql as $$update vault.secrets set secret=$2 where id=$1$$;
   create table net.requests(id bigserial primary key,url text,headers jsonb,body jsonb);
   create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)returns bigint language sql as $$insert into net.requests(url,headers,body)values($1,$2,$3)returning id$$;
   create table cron.job(jobid bigserial primary key,jobname text,schedule text,command text);
   create function cron.schedule(text,text,text)returns bigint language sql as $$insert into cron.job(jobname,schedule,command)values($1,$2,$3)returning jobid$$;
   create function cron.unschedule(bigint)returns boolean language plpgsql as $$begin delete from cron.job where jobid=$1;return found;end$$;
  `)
  // pg_net/pg_cron themselves are Supabase extensions; exercise their exact function contracts locally.
  const activation=generated.replace(/^create extension if not exists (pg_net|pg_cron)[^;]+;/gm,'')
  await db.exec(activation);await db.exec(activation)
  assert.equal((await db.query('select count(*)::int n from cron.job')).rows[0].n,1)
  assert.equal((await db.query('select public_key from turnia_push_config')).rows[0].public_key,env.TURNIA_VAPID_PUBLIC_KEY)
  const t=await owned();await sub(customerA);await change(userA,t.id,'confirmado')
  const requests=(await db.query('select * from net.requests')).rows
  assert.equal(requests.length,1);assert.equal(requests[0].url,'https://testproject.supabase.co/functions/v1/push-worker')
  assert.equal(requests[0].headers['x-turnia-worker-key'],env.TURNIA_PUSH_WORKER_SECRET)
  await db.exec((await db.query('select command from cron.job')).rows[0].command)
  assert.equal((await db.query('select count(*)::int n from net.requests')).rows[0].n,2)
  await db.exec("create or replace function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)returns bigint language plpgsql as $$begin raise exception 'offline';end$$")
  await change(userA,t.id,'cancelado')
  assert.equal((await db.query('select estado from turnos where id=$1',[t.id])).rows[0].estado,'cancelado')
  assert.equal((await db.query('select count(*)::int n from push_outbox')).rows[0].n,2)
 }finally{await rm(dir,{recursive:true,force:true})}
})
