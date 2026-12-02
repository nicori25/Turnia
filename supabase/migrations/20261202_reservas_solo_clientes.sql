-- Reservas exclusivamente con cuenta y contacto por email.
-- Ejecutar después de 20261202_clientes_y_notificaciones.sql.
begin;
alter table public.turnos add column if not exists cliente_email text;
alter table public.turnos alter column cliente_telefono drop not null;
alter table public.clientes alter column telefono drop not null;
create index if not exists clientes_org_email on public.clientes(organizacion_id,email);

create or replace function public.turnia_v4_preparar_cliente(p_nombre text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_nombre text; v_email text;
begin
 perform public.turnia_v3_preparar_cliente(p_nombre);
 select c.nombre,u.email into v_nombre,v_email from public.cuentas_cliente c
 join auth.users u on u.id=c.usuario_id where c.usuario_id=auth.uid();
 return jsonb_build_object('usuario_id',auth.uid(),'nombre',v_nombre,'email',v_email);
end $$;

create or replace function public.turnia_v4_reservar(
 p_profesional_id uuid,p_servicio_id uuid,p_fecha date,p_hora time,p_vip boolean,p_solicitud_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profesionales; s public.servicios; t public.turnos; v_cliente uuid; v_nombre text; v_email text;
begin
 if auth.uid() is null then raise exception 'Sesión requerida' using errcode='42501'; end if;
 if p_solicitud_id is null then raise exception 'Falta el identificador de solicitud'; end if;
 select c.nombre,u.email into v_nombre,v_email from public.cuentas_cliente c
 join auth.users u on u.id=c.usuario_id where c.usuario_id=auth.uid();
 if not found or nullif(trim(v_email),'') is null or length(v_nombre) not between 2 and 100 then
  raise exception 'Completá tu cuenta de cliente antes de reservar' using errcode='42501';
 end if;
 select * into p from public.profesionales where id=p_profesional_id and activo;
 if not found then raise exception 'Profesional no disponible'; end if;
 -- Serializa escrituras de la organización para resolver reintentos y clientes.
 perform 1 from public.organizaciones where id=p.organizacion_id for update;
 select * into t from public.turnos where solicitud_id=p_solicitud_id;
 if found then
  if t.usuario_cliente_id is distinct from auth.uid() or t.profesional_id is distinct from p.id or t.servicio_id is distinct from p_servicio_id
  or t.fecha is distinct from p_fecha or t.hora is distinct from p_hora
  or t.cliente_nombre is distinct from v_nombre or t.cliente_email is distinct from v_email
  or t.vip is distinct from coalesce(p_vip,false) then raise exception 'Identificador de solicitud ya utilizado'; end if;
  return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora,'precio_total',t.precio_total,'cliente_nombre',t.cliente_nombre,'cliente_email',t.cliente_email);
 end if;
 select * into s from public.servicios where id=p_servicio_id and activo and organizacion_id=p.organizacion_id
 and (profesional_id is null or profesional_id=p.id);
 if not found then raise exception 'Servicio no disponible para este profesional'; end if;
 if p_fecha is null or p_hora is null or p_fecha+p_hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') then raise exception 'Fecha u horario pasado'; end if;
 if not(p_hora=any(array['10:00'::time,'11:00'::time,'12:30'::time,'16:00'::time,'17:30'::time,'18:30'::time])) then raise exception 'Horario inválido'; end if;
 if exists(select 1 from public.turnos x where x.profesional_id=p.id and x.estado in ('pendiente','confirmado')
 and x.periodo && tsrange(p_fecha+p_hora,p_fecha+p_hora+make_interval(mins=>s.duracion_min),'[)')) then raise exception 'Horario ocupado'; end if;
 select id into v_cliente from public.clientes where organizacion_id=p.organizacion_id and email=v_email order by created_at,id limit 1;
 if v_cliente is null then
  insert into public.clientes(id,organizacion_id,nombre,email,created_at)
  values(gen_random_uuid(),p.organizacion_id,v_nombre,v_email,now()) returning id into v_cliente;
 end if;
 insert into public.turnos(id,organizacion_id,profesional_id,servicio_id,servicio_nombre,cliente_id,
 cliente_nombre,cliente_telefono,cliente_email,fecha,hora,vip,precio_total,estado,duracion_min,solicitud_id,created_at,usuario_cliente_id)
 values(gen_random_uuid(),p.organizacion_id,p.id,s.id,s.nombre,v_cliente,v_nombre,null,v_email,p_fecha,p_hora,
 coalesce(p_vip,false),s.precio+case when coalesce(p_vip,false) then 1500 else 0 end,'pendiente',s.duracion_min,p_solicitud_id,now(),auth.uid()) returning * into t;
 return jsonb_build_object('id',t.id,'estado',t.estado,'fecha',t.fecha,'hora',t.hora,'precio_total',t.precio_total,'cliente_nombre',t.cliente_nombre,'cliente_email',t.cliente_email);
end $$;

create or replace function public.turnia_v2_guardar_turno(
 p_id uuid,p_profesional_id uuid,p_servicio_id uuid,p_fecha date,p_hora time,p_nombre text,
 p_telefono text,p_vip boolean,p_estado text,p_solicitud_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_perfil public.perfiles; v_pro public.profesionales; s public.servicios; t public.turnos; v_cliente uuid; v_id uuid;
begin
 select * into v_perfil from public.perfiles where id=auth.uid();
 if not found then raise exception 'Sesión o perfil requerido' using errcode='42501'; end if;
 perform 1 from public.organizaciones where id=v_perfil.organizacion_id for update;
 if p_id is not null then
  select x.* into t from public.turnos x where x.id=p_id and x.organizacion_id=v_perfil.organizacion_id
  and (v_perfil.rol='admin' or (v_perfil.rol='profesional' and exists(select 1 from public.profesionales p
  where p.id=x.profesional_id and p.perfil_id=v_perfil.id and p.organizacion_id=v_perfil.organizacion_id))) for update of x;
  if not found then raise exception 'Turno no encontrado o sin permiso' using errcode='42501'; end if;
  v_id := t.id;
 end if;
 select * into v_pro from public.profesionales p where p.id=p_profesional_id and p.organizacion_id=v_perfil.organizacion_id
 and p.activo and (v_perfil.rol='admin' or (v_perfil.rol='profesional' and p.perfil_id=v_perfil.id));
 if not found then raise exception 'Profesional fuera de tu acceso o inactivo' using errcode='42501'; end if;
 select * into s from public.servicios where id=p_servicio_id and organizacion_id=v_perfil.organizacion_id and activo
 and (profesional_id is null or profesional_id=v_pro.id);
 if not found then raise exception 'Servicio no disponible para este profesional'; end if;
 -- La identidad de un cliente registrado no se modifica desde la agenda.
 if t.usuario_cliente_id is not null then
  p_nombre := t.cliente_nombre; p_telefono := t.cliente_telefono;
 else
 if p_nombre is null or length(trim(p_nombre)) not between 2 and 100 then raise exception 'Nombre inválido'; end if;
 if p_telefono is null or length(trim(p_telefono))>30 or p_telefono !~ '^[+()0-9 .-]+$'
 or length(regexp_replace(p_telefono,'[^0-9]','','g')) not between 6 and 20 then raise exception 'Teléfono inválido'; end if;
 end if;
 if p_estado is null or p_estado not in ('pendiente','confirmado','cancelado') then raise exception 'Estado inválido'; end if;
 if p_fecha is null or p_hora is null or not(p_hora=any(array['10:00'::time,'11:00'::time,'12:30'::time,'16:00'::time,'17:30'::time,'18:30'::time])) then raise exception 'Horario inválido'; end if;
 -- Reintentos exactos de creación no generan duplicados.
 if p_id is null then
  if p_solicitud_id is null then raise exception 'Falta el identificador de solicitud'; end if;
  select * into t from public.turnos where solicitud_id=p_solicitud_id;
  if found then
   if t.organizacion_id<>v_perfil.organizacion_id or t.profesional_id<>v_pro.id or t.servicio_id is distinct from s.id
   or t.fecha<>p_fecha or t.hora<>p_hora or t.cliente_nombre<>trim(p_nombre) or t.cliente_telefono<>trim(p_telefono)
   or t.vip is distinct from coalesce(p_vip,false) or t.estado<>p_estado then raise exception 'Identificador de solicitud ya utilizado'; end if;
   return jsonb_build_object('id',t.id,'fecha',t.fecha,'estado',t.estado);
  end if;
 end if;
 -- Editar datos de un registro histórico no permite reprogramarlo al pasado.
 if p_fecha+p_hora <= (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires') and
 (p_id is null or t.fecha<>p_fecha or t.hora<>p_hora or t.profesional_id<>v_pro.id
 or t.servicio_id is distinct from s.id or t.estado<>p_estado) then raise exception 'Fecha u horario pasado'; end if;
 if p_estado in ('pendiente','confirmado') and exists(select 1 from public.turnos x
 where x.profesional_id=v_pro.id and x.id is distinct from v_id and x.estado in ('pendiente','confirmado')
 and x.periodo && tsrange(p_fecha+p_hora,p_fecha+p_hora+make_interval(mins=>s.duracion_min),'[)')) then raise exception 'Horario ocupado'; end if;
 if t.usuario_cliente_id is not null then
  v_cliente := t.cliente_id;
 else
 select id into v_cliente from public.clientes where organizacion_id=v_perfil.organizacion_id and telefono=trim(p_telefono) order by created_at,id limit 1;
 if v_cliente is null then
  insert into public.clientes(id,organizacion_id,nombre,telefono,created_at)
  values(gen_random_uuid(),v_perfil.organizacion_id,trim(p_nombre),trim(p_telefono),now()) returning id into v_cliente;
 end if;
 end if;
 if p_id is null then
  insert into public.turnos(id,organizacion_id,profesional_id,servicio_id,servicio_nombre,cliente_id,cliente_nombre,cliente_telefono,
  fecha,hora,vip,precio_total,estado,duracion_min,solicitud_id,created_at)
  values(gen_random_uuid(),v_perfil.organizacion_id,v_pro.id,s.id,s.nombre,v_cliente,trim(p_nombre),trim(p_telefono),p_fecha,p_hora,
  coalesce(p_vip,false),s.precio+case when coalesce(p_vip,false) then 1500 else 0 end,p_estado,s.duracion_min,p_solicitud_id,now()) returning id into v_id;
 else
  update public.turnos set profesional_id=v_pro.id,servicio_id=s.id,servicio_nombre=s.nombre,cliente_id=v_cliente,
  cliente_nombre=trim(p_nombre),cliente_telefono=trim(p_telefono),fecha=p_fecha,hora=p_hora,vip=coalesce(p_vip,false),
  precio_total=s.precio+case when coalesce(p_vip,false) then 1500 else 0 end,estado=p_estado,duracion_min=s.duracion_min
  where id=v_id;
 end if;
 return jsonb_build_object('id',v_id,'fecha',p_fecha,'estado',p_estado);
end $$;


-- Deshabilita las vías antiguas que aceptaban datos arbitrarios o reservas anónimas.
revoke all on function public.turnia_v2_solicitar(uuid,uuid,date,time,text,text,boolean,uuid),
 public.turnia_v3_solicitar_cliente(uuid,uuid,date,time,text,text,boolean,uuid) from public,anon,authenticated;
revoke all on function public.turnia_v4_preparar_cliente(text),
 public.turnia_v4_reservar(uuid,uuid,date,time,boolean,uuid) from public,anon,authenticated;
grant execute on function public.turnia_v4_preparar_cliente(text),
 public.turnia_v4_reservar(uuid,uuid,date,time,boolean,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
