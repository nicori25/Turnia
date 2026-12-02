-- Ejecutar después de 20261202_reservas_solo_clientes.sql.
begin;
create or replace function public.turnia_v5_mi_turno(p_id uuid) returns public.turnos
language plpgsql security definer set search_path='' as $$
declare t public.turnos;
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 select * into t from public.turnos where id=p_id and usuario_cliente_id=auth.uid();
 if not found then raise exception 'Turno no encontrado o sin permiso' using errcode='42501'; end if;
 return t;
end $$;
-- Función interna, sin permisos de ejecución desde el API.
revoke all on function public.turnia_v5_mi_turno(uuid) from public,anon,authenticated;

create or replace function public.turnia_v5_horarios_cliente(p_id uuid,p_fecha date) returns table(hora time)
language plpgsql security definer set search_path='' as $$
declare t public.turnos;
begin
 t := public.turnia_v5_mi_turno(p_id);
 if t.estado not in ('pendiente','confirmado') then raise exception 'El turno está cancelado'; end if;
 if t.fecha+t.hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') then raise exception 'Fecha u horario pasado'; end if;
 if not exists(select 1 from public.profesionales p where p.id=t.profesional_id and p.activo) then raise exception 'Profesional no disponible'; end if;
 return query select h from unnest(array['10:00'::time,'11:00'::time,'12:30'::time,'16:00'::time,'17:30'::time,'18:30'::time]) h
 where p_fecha+h > (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')
 and not exists(select 1 from public.turnos x where x.id<>t.id and x.profesional_id=t.profesional_id
 and x.estado in ('pendiente','confirmado') and x.periodo && tsrange(p_fecha+h,p_fecha+h+make_interval(mins=>t.duracion_min),'[)')) order by h;
end $$;

create or replace function public.turnia_v5_cambiar_mi_turno(
 p_id uuid,p_accion text,p_fecha_actual date,p_hora_actual time,p_fecha date default null,p_hora time default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.turnos; v_context text;
begin
 t := public.turnia_v5_mi_turno(p_id);
 -- Mismo orden de bloqueo que los RPC de reservas y agenda.
 perform 1 from public.organizaciones where id=t.organizacion_id for update;
 select * into t from public.turnos where id=p_id and usuario_cliente_id=auth.uid() for update;
 if not found then raise exception 'Turno no encontrado o sin permiso' using errcode='42501'; end if;
 if p_accion is null or p_accion not in ('cancelar','reprogramar') then raise exception 'Acción inválida'; end if;
 if p_accion='cancelar' and t.estado='cancelado' then
  return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora);
 end if;
 if t.estado not in ('pendiente','confirmado') then raise exception 'El turno está cancelado'; end if;
 if t.fecha+t.hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') then raise exception 'Fecha u horario pasado'; end if;
 -- Reintentar el mismo cambio no revierte una aprobación posterior del barbero.
 if p_accion='reprogramar' and t.fecha=p_fecha and t.hora=p_hora then
  return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora);
 end if;
 if t.fecha is distinct from p_fecha_actual or t.hora is distinct from p_hora_actual then
  raise exception 'El turno cambió. Actualizá Mis turnos antes de continuar.';
 end if;
 if p_accion='cancelar' then
  v_context := pg_catalog.current_setting('turnia.actor',true);
  perform pg_catalog.set_config('turnia.actor','cliente',true);
  update public.turnos set estado='cancelado' where id=t.id;
  perform pg_catalog.set_config('turnia.actor',coalesce(v_context,''),true);
  return jsonb_build_object('id',t.id,'estado','cancelado','fecha',t.fecha,'hora',t.hora);
 end if;
 if p_fecha is null or p_hora is null or p_fecha+p_hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') then raise exception 'Fecha u horario pasado'; end if;
 if not(p_hora=any(array['10:00'::time,'11:00'::time,'12:30'::time,'16:00'::time,'17:30'::time,'18:30'::time])) then raise exception 'Horario inválido'; end if;
 if not exists(select 1 from public.profesionales p where p.id=t.profesional_id and p.activo) then raise exception 'Profesional no disponible'; end if;
 if exists(select 1 from public.turnos x where x.id<>t.id and x.profesional_id=t.profesional_id and x.estado in ('pendiente','confirmado')
 and x.periodo && tsrange(p_fecha+p_hora,p_fecha+p_hora+make_interval(mins=>t.duracion_min),'[)')) then raise exception 'Horario ocupado'; end if;
 v_context := pg_catalog.current_setting('turnia.actor',true);
  perform pg_catalog.set_config('turnia.actor','cliente',true);
  update public.turnos set fecha=p_fecha,hora=p_hora,estado='pendiente' where id=t.id;
  perform pg_catalog.set_config('turnia.actor',coalesce(v_context,''),true);
 return jsonb_build_object('id',t.id,'estado','pendiente','fecha',p_fecha,'hora',p_hora);
end $$;

create or replace function public.turnia_v3_avisar_cambio() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_tipo text; v_mensaje text; v_datos jsonb;
begin
 if old.usuario_cliente_id is null then return null; end if;
 if tg_op='DELETE' then
  insert into public.notificaciones_cliente(usuario_id,tipo,mensaje,datos)
  values(old.usuario_cliente_id,'eliminado','La barbería eliminó tu turno del '||to_char(old.fecha,'DD/MM/YYYY')||' a las '||to_char(old.hora,'HH24:MI'),
   jsonb_build_object('turno_id',old.id,'fecha',old.fecha,'hora',old.hora)); return null;
 end if;
 v_datos := jsonb_build_object('fecha',new.fecha,'hora',new.hora,'fecha_anterior',old.fecha,'hora_anterior',old.hora);
 if auth.uid()=old.usuario_cliente_id and pg_catalog.current_setting('turnia.actor',true)='cliente' then
  if new.estado='cancelado' and old.estado is distinct from new.estado then
   v_tipo := 'cancelado_cliente'; v_mensaje := 'Cancelaste tu turno del '||to_char(new.fecha,'DD/MM/YYYY')||' a las '||to_char(new.hora,'HH24:MI')||'.';
  elsif old.fecha is distinct from new.fecha or old.hora is distinct from new.hora then
   v_tipo := 'reprogramado_cliente'; v_mensaje := 'Solicitaste reprogramar tu turno al '||to_char(new.fecha,'DD/MM/YYYY')||' a las '||to_char(new.hora,'HH24:MI')||'. Está pendiente de aprobación.';
  else return null;
  end if;
  insert into public.notificaciones_cliente(usuario_id,turno_id,tipo,mensaje,datos) values(old.usuario_cliente_id,new.id,v_tipo,v_mensaje,v_datos);
  return null;
 end if;
 if old.estado is distinct from new.estado then
  v_tipo := case when new.estado='confirmado' then 'aprobado' when new.estado='cancelado' and old.estado='pendiente' then 'rechazado' when new.estado='cancelado' then 'cancelado' else 'pendiente' end;
  v_mensaje := case v_tipo when 'aprobado' then 'El barbero aprobó tu solicitud.' when 'rechazado' then 'El barbero rechazó tu solicitud.' when 'cancelado' then 'La barbería canceló tu turno.' else 'Tu turno volvió a estar pendiente de aceptación.' end;
  v_mensaje := v_mensaje||' Turno del '||to_char(new.fecha,'DD/MM/YYYY')||' a las '||to_char(new.hora,'HH24:MI')||'.';
  insert into public.notificaciones_cliente(usuario_id,turno_id,tipo,mensaje,datos) values(old.usuario_cliente_id,new.id,v_tipo,v_mensaje,v_datos);
 end if;
 if old.fecha is distinct from new.fecha or old.hora is distinct from new.hora or old.profesional_id is distinct from new.profesional_id then
  insert into public.notificaciones_cliente(usuario_id,turno_id,tipo,mensaje,datos)
  values(old.usuario_cliente_id,new.id,'reprogramado','La barbería cambió tu turno al '||to_char(new.fecha,'DD/MM/YYYY')||' a las '||to_char(new.hora,'HH24:MI'),v_datos);
 end if;
 return null;
end $$;
revoke all on function public.turnia_v3_avisar_cambio() from public,anon,authenticated;
revoke all on function public.turnia_v5_horarios_cliente(uuid,date),public.turnia_v5_cambiar_mi_turno(uuid,text,date,time,date,time) from public,anon,authenticated;
grant execute on function public.turnia_v5_horarios_cliente(uuid,date),public.turnia_v5_cambiar_mi_turno(uuid,text,date,time,date,time) to authenticated;

create table if not exists public.turnia_push_config (
 singleton boolean primary key default true check(singleton), public_key text, enabled boolean not null default false
);
insert into public.turnia_push_config(singleton) values(true) on conflict do nothing;
create table if not exists public.push_suscripciones (
 id uuid primary key default gen_random_uuid(), usuario_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique, p256dh text not null, auth_key text not null, activo boolean not null default true,
 creada_at timestamptz not null default now()
);
create index if not exists push_suscripciones_usuario on public.push_suscripciones(usuario_id) where activo;
create table if not exists public.push_outbox (
 id uuid primary key default gen_random_uuid(), notificacion_id uuid not null references public.notificaciones_cliente(id) on delete cascade,
 suscripcion_id uuid not null references public.push_suscripciones(id) on delete cascade,
 intentos integer not null default 0, disponible_at timestamptz not null default now(), lease_until timestamptz,
 claim_id uuid, finalizado_at timestamptz, resultado text, ultimo_error text, creada_at timestamptz not null default now(),
 unique(notificacion_id,suscripcion_id)
);
create index if not exists push_outbox_pendiente on public.push_outbox(disponible_at) where finalizado_at is null;
alter table public.turnia_push_config enable row level security;
alter table public.push_suscripciones enable row level security;
alter table public.push_outbox enable row level security;
revoke all on public.turnia_push_config,public.push_suscripciones,public.push_outbox from public,anon,authenticated;

create or replace function public.turnia_v5_push_config() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 return (select jsonb_build_object('enabled',enabled and public_key is not null,'publicKey',case when enabled then public_key end) from public.turnia_push_config where singleton);
end $$;
create or replace function public.turnia_v5_suscribir_push(p_endpoint text,p_p256dh text,p_auth text,p_usuario_actual uuid,p_clave_publica text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_usuario_actual is distinct from auth.uid() or not exists(select 1 from public.cuentas_cliente where usuario_id=auth.uid()) then raise exception 'Sesión requerida' using errcode='42501'; end if;
 perform 1 from public.cuentas_cliente where usuario_id=auth.uid() for update;
 if not exists(select 1 from public.turnia_push_config where singleton and enabled and public_key is not null) then raise exception 'Las notificaciones móviles todavía no están configuradas.'; end if;
 if not exists(select 1 from public.turnia_push_config where singleton and public_key=p_clave_publica) then raise exception 'La configuración de avisos cambió. Volvé a abrir Notificaciones.'; end if;
 if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/[^[:space:]#]+$'
 or p_p256dh is null or rtrim(p_p256dh,'=') !~ '^[A-Za-z0-9_-]{87}$'
 or p_auth is null or rtrim(p_auth,'=') !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Suscripción push inválida'; end if;
 if exists(select 1 from public.push_suscripciones where endpoint=p_endpoint and usuario_id<>auth.uid()) then raise exception 'Renová la suscripción de este dispositivo.'; end if;
 if not exists(select 1 from public.push_suscripciones where endpoint=p_endpoint and usuario_id=auth.uid() and activo)
 and (select count(*) from public.push_suscripciones where usuario_id=auth.uid() and activo)>=10 then raise exception 'Ya activaste avisos en 10 dispositivos. Desactivá uno para continuar.'; end if;
 insert into public.push_suscripciones(usuario_id,endpoint,p256dh,auth_key) values(auth.uid(),p_endpoint,rtrim(p_p256dh,'='),rtrim(p_auth,'='))
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,activo=true where public.push_suscripciones.usuario_id=auth.uid();
 if not found then raise exception 'Renová la suscripción de este dispositivo.'; end if;
 return true;
end $$;
create or replace function public.turnia_v5_desuscribir_push(p_endpoint text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 update public.push_suscripciones set activo=false where endpoint=p_endpoint and usuario_id=auth.uid();
 update public.push_outbox q set finalizado_at=now(),resultado='desactivado' from public.push_suscripciones s
 where q.suscripcion_id=s.id and s.endpoint=p_endpoint and s.usuario_id=auth.uid() and q.finalizado_at is null;
 return true;
end $$;
create or replace function public.turnia_push_encolar() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.push_outbox(notificacion_id,suscripcion_id)
 select new.id,s.id from public.push_suscripciones s where s.usuario_id=new.usuario_id and s.activo
 on conflict do nothing;
 return new;
end $$;
drop trigger if exists turnia_push_encolar on public.notificaciones_cliente;
create trigger turnia_push_encolar after insert on public.notificaciones_cliente for each row execute function public.turnia_push_encolar();

create or replace function public.turnia_push_configuracion_valida(p_public_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.turnia_push_config where singleton and enabled and public_key=p_public_key)
$$;
create or replace function public.turnia_push_reclamar(p_limite integer default 30) returns setof jsonb
language plpgsql security definer set search_path='' as $$
begin
 return query with elegidos as (
  select q.id from public.push_outbox q join public.push_suscripciones s on s.id=q.suscripcion_id
  where q.finalizado_at is null and q.intentos<5 and q.disponible_at<=now() and (q.lease_until is null or q.lease_until<=now()) and s.activo
  order by q.creada_at,q.id for update of q skip locked limit greatest(1,least(coalesce(p_limite,30),50))
 ), tomados as (
  update public.push_outbox q set intentos=q.intentos+1,claim_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  from elegidos e where q.id=e.id returning q.*
 ) select jsonb_build_object('id',q.id,'claim',q.claim_id,'endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_key),
 'notificationId',n.id,'message',n.mensaje,'type',n.tipo)
 from tomados q join public.push_suscripciones s on s.id=q.suscripcion_id join public.notificaciones_cliente n on n.id=q.notificacion_id
 where s.usuario_id=n.usuario_id;
end $$;
create or replace function public.turnia_push_resultado(p_id uuid,p_claim uuid,p_resultado text,p_error text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_sub uuid;
begin
 if p_resultado not in ('enviado','expirado','reintentar') or p_resultado is null then raise exception 'Resultado inválido'; end if;
 update public.push_outbox set lease_until=null,
 finalizado_at=case when p_resultado in ('enviado','expirado') then now() else null end,
 disponible_at=now()+make_interval(secs=>least(3600,30*power(2,intentos)::int)),
 resultado=p_resultado,ultimo_error=left(p_error,200)
 where id=p_id and claim_id=p_claim and finalizado_at is null returning suscripcion_id into v_sub;
 if not found then return false; end if;
 if p_resultado='expirado' then
  update public.push_suscripciones set activo=false where id=v_sub;
  update public.push_outbox set finalizado_at=now(),resultado='desactivado' where suscripcion_id=v_sub and finalizado_at is null;
 end if;
 return true;
end $$;
revoke all on function public.turnia_v5_push_config(),public.turnia_v5_suscribir_push(text,text,text,uuid,text),public.turnia_v5_desuscribir_push(text) from public,anon,authenticated;
grant execute on function public.turnia_v5_push_config(),public.turnia_v5_suscribir_push(text,text,text,uuid,text),public.turnia_v5_desuscribir_push(text) to authenticated;
revoke all on function public.turnia_push_encolar(),public.turnia_push_configuracion_valida(text),public.turnia_push_reclamar(integer),public.turnia_push_resultado(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.turnia_push_configuracion_valida(text),public.turnia_push_reclamar(integer),public.turnia_push_resultado(uuid,uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;
