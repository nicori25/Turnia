-- Clientes, historial privado y notificaciones. Ejecutar después de las migraciones v2.
begin;
create table if not exists public.cuentas_cliente (
 usuario_id uuid primary key references auth.users(id) on delete cascade,
 nombre text not null, creada_at timestamptz not null default now()
);
alter table public.turnos add column if not exists usuario_cliente_id uuid references auth.users(id) on delete set null;
create index if not exists turnos_cliente_usuario on public.turnos(usuario_cliente_id,fecha);
create table if not exists public.notificaciones_cliente (
 id uuid primary key default gen_random_uuid(), usuario_id uuid not null references auth.users(id) on delete cascade,
 turno_id uuid references public.turnos(id) on delete set null,
 tipo text not null, mensaje text not null, datos jsonb not null default '{}',
 leida_at timestamptz, creada_at timestamptz not null default now()
);
create index if not exists notificaciones_usuario_fecha on public.notificaciones_cliente(usuario_id,creada_at desc);
alter table public.cuentas_cliente enable row level security;
alter table public.notificaciones_cliente enable row level security;
revoke all on public.cuentas_cliente,public.notificaciones_cliente from public,anon,authenticated;
-- Todas las operaciones de clientes usan RPC con auth.uid(), sin acceso público a tablas.
create or replace function public.turnia_v3_preparar_cliente(p_nombre text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_nombre text;
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 select coalesce(nullif(trim(p_nombre),''),nullif(trim(raw_user_meta_data->>'display_name'),''),'Cliente')
 into v_nombre from auth.users where id=auth.uid();
 if v_nombre is null or length(v_nombre) not between 2 and 100 then raise exception 'Nombre inválido'; end if;
 insert into public.cuentas_cliente(usuario_id,nombre) values(auth.uid(),v_nombre)
 on conflict(usuario_id) do nothing;
 return jsonb_build_object('usuario_id',auth.uid());
end $$;
create or replace function public.turnia_v3_solicitar_cliente(
 p_profesional_id uuid,p_servicio_id uuid,p_fecha date,p_hora time,p_nombre text,p_telefono text,p_vip boolean,p_solicitud_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profesionales; s public.servicios; t public.turnos; v_cliente uuid;
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 if p_solicitud_id is null then raise exception 'Falta el identificador de solicitud'; end if;
 if p_nombre is null or length(trim(p_nombre)) not between 2 and 100 then raise exception 'Nombre inválido'; end if;
 if p_telefono is null or length(trim(p_telefono))>30 or p_telefono !~ '^[+()0-9 .-]+$'
 or length(regexp_replace(p_telefono,'[^0-9]','','g')) not between 6 and 20 then raise exception 'Teléfono inválido'; end if;
 select * into p from public.profesionales where id=p_profesional_id and activo;
 if not found then raise exception 'Profesional no disponible'; end if;
 -- Serializa escrituras de la organización para resolver reintentos y clientes.
 perform 1 from public.organizaciones where id=p.organizacion_id for update;
 select * into t from public.turnos where solicitud_id=p_solicitud_id;
 if found then
  if t.usuario_cliente_id is distinct from auth.uid() or t.profesional_id is distinct from p.id or t.servicio_id is distinct from p_servicio_id
  or t.fecha is distinct from p_fecha or t.hora is distinct from p_hora
  or t.cliente_nombre is distinct from trim(p_nombre) or t.cliente_telefono is distinct from trim(p_telefono)
  or t.vip is distinct from coalesce(p_vip,false) then raise exception 'Identificador de solicitud ya utilizado'; end if;
  return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora,'precio_total',t.precio_total);
 end if;
 select * into s from public.servicios where id=p_servicio_id and activo and organizacion_id=p.organizacion_id
 and (profesional_id is null or profesional_id=p.id);
 if not found then raise exception 'Servicio no disponible para este profesional'; end if;
 if p_fecha is null or p_hora is null or p_fecha+p_hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') then raise exception 'Fecha u horario pasado'; end if;
 if not(p_hora=any(array['10:00'::time,'11:00'::time,'12:30'::time,'16:00'::time,'17:30'::time,'18:30'::time])) then raise exception 'Horario inválido'; end if;
 if exists(select 1 from public.turnos x where x.profesional_id=p.id and x.estado in ('pendiente','confirmado')
 and x.periodo && tsrange(p_fecha+p_hora,p_fecha+p_hora+make_interval(mins=>s.duracion_min),'[)')) then raise exception 'Horario ocupado'; end if;
 select id into v_cliente from public.clientes where organizacion_id=p.organizacion_id and telefono=trim(p_telefono) order by created_at,id limit 1;
 if v_cliente is null then
  insert into public.clientes(id,organizacion_id,nombre,telefono,created_at)
  values(gen_random_uuid(),p.organizacion_id,trim(p_nombre),trim(p_telefono),now()) returning id into v_cliente;
 end if;
 insert into public.turnos(id,organizacion_id,profesional_id,servicio_id,servicio_nombre,cliente_id,
 cliente_nombre,cliente_telefono,fecha,hora,vip,precio_total,estado,duracion_min,solicitud_id,created_at,usuario_cliente_id)
 values(gen_random_uuid(),p.organizacion_id,p.id,s.id,s.nombre,v_cliente,trim(p_nombre),trim(p_telefono),p_fecha,p_hora,
 coalesce(p_vip,false),s.precio+case when coalesce(p_vip,false) then 1500 else 0 end,'pendiente',s.duracion_min,p_solicitud_id,now(),auth.uid()) returning * into t;
 return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora,'precio_total',t.precio_total);
end $$;

create or replace function public.turnia_v3_mis_turnos() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (
 select t.id,t.fecha,t.hora,t.estado,t.servicio_nombre,t.precio_total,t.vip,
 o.nombre as local,p.nombre as profesional
 from public.turnos t join public.organizaciones o on o.id=t.organizacion_id
 join public.profesionales p on p.id=t.profesional_id
 where t.usuario_cliente_id=auth.uid() order by t.fecha desc,t.hora desc,t.id limit 100
 ) x),'[]'::jsonb);
end $$;
create or replace function public.turnia_v3_notificaciones() returns setof public.notificaciones_cliente
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 return query select * from public.notificaciones_cliente where usuario_id=auth.uid() order by creada_at desc,id limit 100;
end $$;
create or replace function public.turnia_v3_leer_notificacion(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 update public.notificaciones_cliente set leida_at=coalesce(leida_at,now()) where id=p_id and usuario_id=auth.uid();
 return found;
end $$;
create or replace function public.turnia_v3_avisar_cambio() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_tipo text; v_mensaje text;
begin
 if old.usuario_cliente_id is null then return null; end if;
 if tg_op='DELETE' then
  insert into public.notificaciones_cliente(usuario_id,tipo,mensaje,datos)
  values(old.usuario_cliente_id,'eliminado','La barbería eliminó tu turno del '||to_char(old.fecha,'DD/MM/YYYY')||' a las '||to_char(old.hora,'HH24:MI'),
   jsonb_build_object('turno_id',old.id,'fecha',old.fecha,'hora',old.hora));
  return null;
 end if;
 if old.estado is distinct from new.estado then
  v_tipo := case when new.estado='confirmado' then 'aprobado' when new.estado='cancelado' and old.estado='pendiente' then 'rechazado' when new.estado='cancelado' then 'cancelado' else 'pendiente' end;
  v_mensaje := case v_tipo when 'aprobado' then 'El barbero aprobó tu solicitud.' when 'rechazado' then 'El barbero rechazó tu solicitud.' when 'cancelado' then 'La barbería canceló tu turno.' else 'Tu turno volvió a estar pendiente de aceptación.' end;
  v_mensaje := v_mensaje || ' Turno del ' || to_char(new.fecha,'DD/MM/YYYY') || ' a las ' || to_char(new.hora,'HH24:MI') || '.';
  insert into public.notificaciones_cliente(usuario_id,turno_id,tipo,mensaje,datos)
  values(old.usuario_cliente_id,new.id,v_tipo,v_mensaje,jsonb_build_object('fecha',new.fecha,'hora',new.hora));
 end if;
 if old.fecha is distinct from new.fecha or old.hora is distinct from new.hora or old.profesional_id is distinct from new.profesional_id then
  insert into public.notificaciones_cliente(usuario_id,turno_id,tipo,mensaje,datos)
  values(old.usuario_cliente_id,new.id,'reprogramado','La barbería cambió tu turno al '||to_char(new.fecha,'DD/MM/YYYY')||' a las '||to_char(new.hora,'HH24:MI'),
   jsonb_build_object('fecha_anterior',old.fecha,'hora_anterior',old.hora,'fecha',new.fecha,'hora',new.hora));
 end if;
 return null;
end $$;
drop trigger if exists turnia_avisos_cliente on public.turnos;
create trigger turnia_avisos_cliente after update or delete on public.turnos for each row execute function public.turnia_v3_avisar_cambio();
revoke all on function public.turnia_v3_avisar_cambio() from public,anon,authenticated;
revoke all on function public.turnia_v3_preparar_cliente(text),public.turnia_v3_solicitar_cliente(uuid,uuid,date,time,text,text,boolean,uuid),public.turnia_v3_mis_turnos(),public.turnia_v3_notificaciones(),public.turnia_v3_leer_notificacion(uuid) from public,anon,authenticated;
grant execute on function public.turnia_v3_preparar_cliente(text),public.turnia_v3_solicitar_cliente(uuid,uuid,date,time,text,text,boolean,uuid),public.turnia_v3_mis_turnos(),public.turnia_v3_notificaciones(),public.turnia_v3_leer_notificacion(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
