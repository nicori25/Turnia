# Cuentas de clientes, turnos y notificaciones

La versión web Vue de `main` incorpora registro e ingreso de clientes, historial privado de reservas, avisos de aprobación, rechazo, cancelación, cambio de fecha/hora/profesional y eliminación del turno. Clientes y barberos también pueden recuperar su contraseña por correo mediante Supabase Auth.

## Actualización: reservas exclusivamente con cuenta

Después del SQL de clientes y notificaciones ya instalado, ejecutar **`supabase/migrations/20261202_reservas_solo_clientes.sql`** en **SQL Editor → New query → Run**. Esta es la nueva migración necesaria para esta actualización. El frontend utiliza RPC v4; no debe reutilizar los contratos anteriores para crear reservas. Aplicar esta migración al final, después de las anteriores, también si se reinstala la base.

La reserva está dentro de la cuenta del cliente. Las rutas de selección, confirmación y comprobante requieren sesión. La confirmación muestra el nombre del registro y el email de Supabase Auth, sin campos de nombre o teléfono. El servidor obtiene ambos datos de la cuenta y no los acepta como parámetros de la reserva.

El SQL agrega `turnos.cliente_email`, permite teléfono vacío (`NULL`) en reservas de cuenta y conserva los teléfonos existentes. El barbero ve el email en el detalle y puede editar servicio, profesional, horario, VIP y estado; el nombre y contacto de una cuenta se conservan. Los turnos presenciales/manuales del barbero mantienen el CRUD de nombre y teléfono.

Las antiguas RPC de solicitud v2 y v3 quedan sin permisos para anónimos y usuarios autenticados. Los clientes web/móvil que usen esos contratos deben actualizarse a `turnia_v4_reservar`. El catálogo y la disponibilidad conservan sus lecturas públicas, pero ya no se pueden crear solicitudes sin cuenta. La interfaz comparte paleta, botones y estilos entre clientes y barberos.

## Instalación inicial en Supabase

1. En el proyecto Supabase que usa la web, abrir **SQL Editor → New query** y ejecutar completo `supabase/migrations/20261202_clientes_y_notificaciones.sql`. Requiere las migraciones v2 de reservas, alta de barberos y CRUD ya instaladas. Se puede ejecutar nuevamente: no borra registros ni reemplaza las políticas existentes. Después ejecutar `supabase/migrations/20261202_reservas_solo_clientes.sql`. Publicar el frontend no ejecuta estos SQL automáticamente.
2. En **Authentication → URL Configuration**, configurar **Site URL** como `https://nicori25.github.io/Turnia/` y agregar en **Redirect URLs** estas dos direcciones exactas:
   - `https://nicori25.github.io/Turnia/`
   - `https://nicori25.github.io/Turnia/?auth=recovery`
3. Mantener habilitado el proveedor de email/password en **Authentication → Sign In / Providers**. En **Email**, activar **Confirm email** para exigir confirmación: si está desactivado, Supabase confirma automáticamente y no envía ese correo. El cambio se prueba con una cuenta nueva; las ya confirmadas siguen confirmadas. Revisar **Email** y configurar un SMTP propio para enviar confirmaciones y recuperaciones a usuarios reales; el servicio de correo predeterminado de Supabase tiene restricciones de destinatarios y límites. No guardar credenciales SMTP ni claves `service_role` en Vue ni en el repositorio.
4. Comprobar con dos cuentas de prueba reales el alta, el correo de confirmación, la reserva, los avisos del barbero y el enlace de recuperación. Confirmar que Actions terminó el despliegue de `main` y actualizar la web.

Para otra URL de publicación, reemplazar esas direcciones por la raíz real de la aplicación y esa misma raíz con `?auth=recovery`. El enlace de recuperación usa la raíz sin ruta hash para que Supabase pueda leer sus tokens antes de que Vue abra el formulario. Los enlaces vencidos requieren solicitar uno nuevo.

## Uso

- En Inicio, elegir **Ingresar como cliente** y **Crear una cuenta de cliente**. Los barberos conservan su acceso separado.
- Iniciar sesión como cliente y elegir **Reservar un turno** dentro de **Mis turnos**. La reserva aparece en **Mis turnos**, incluso al cerrar y volver a abrir la web.
- Cuando el barbero confirma, rechaza o modifica el turno desde su panel, el aviso se guarda en la base de datos. El panel de cliente consulta novedades cada 15 segundos y al volver a la ventana; también permite actualizar manualmente los turnos.
- **Notificaciones** muestra los últimos 100 avisos y permite marcarlos como leídos. El contador corresponde a los avisos sin leer dentro de esa lista. **Mis turnos** muestra las últimas 100 reservas por fecha.
- **Activar notificaciones en el celular** registra el dispositivo para Web Push. Requiere activar la Edge Function y las claves en Supabase; ver `INSTALACION_Y_NOTIFICACIONES.md`. Una vez activado el servidor, los cambios del barbero pueden llegar con la app cerrada. Los avisos guardados dentro de Turnia no requieren push. No se envían correos de cambios de turno.
- **Reenviar confirmación** permite pedir otro enlace después del registro o cuando el ingreso indica que el correo sigue sin confirmar. Hay una espera de 60 segundos entre solicitudes; los límites y la entrega dependen del servicio de correo configurado en Supabase.
- **Olvidé mi contraseña** envía un enlace de recuperación. Elegir una contraseña nueva, repetirla y volver a iniciar sesión.

Las reservas anteriores o hechas como invitado siguen en la agenda del barbero. No se asignan a una cuenta automáticamente por coincidencia de nombre o teléfono. Las reservas creadas por el barbero tampoco se adjudican automáticamente a una cuenta.

## Archivos principales

| Archivo | Responsabilidad |
| --- | --- |
| `src/store/auth.js` | Sesión, registro de clientes, acceso y recuperación de contraseña. |
| `src/utils/authRedirect.js` | URLs de regreso de confirmación y recuperación, compatibles con GitHub Pages. |
| `src/views/account/` | Pantallas de ingreso/registro, historial y recuperación/restablecimiento. |
| `src/components/CustomerNav.vue` | Navegación de cliente, consulta de avisos, lectura y permisos del navegador. |
| `src/store/booking.js` | Envía exclusivamente reservas con sesión; el servidor obtiene la identidad de la cuenta. |
| `src/services/turnia.js` | Llamadas RPC a Supabase. |
| `src/router/index.js` | Rutas y protección de pantallas según la sesión. |
| `supabase/migrations/20261202_clientes_y_notificaciones.sql` | Cuentas, relación del turno con Auth, historial privado y avisos mediante trigger. |
| `supabase/migrations/20261202_reservas_solo_clientes.sql` | Reserva v4 con cuenta y email, cierre de solicitudes anónimas y adaptación del CRUD. |
| `tests/supabase.test.js` | Pruebas de base de datos local, permisos, aislamiento y cambios del barbero. |

## Privacidad y validación

El propietario de una reserva se toma de `auth.uid()` en el servidor. El historial y los avisos filtran por ese ID; el cliente no envía el ID de otro usuario. Las tablas nuevas tienen RLS habilitado y no permiten acceso directo de los roles anónimo y autenticado. Las operaciones pasan por funciones acotadas. Las cuentas de cliente no reciben un rol de barbero mediante estas funciones.

`npm test` comprueba fechas, URLs de recuperación y las reglas SQL con PostgreSQL local (PGlite), incluyendo aislamiento entre dos clientes, reintentos, notificaciones y conservación de las políticas anteriores. La migración se prueba dos veces para comprobar que puede repetirse. La compilación se valida con `VITE_ROUTER_MODE=hash npm run build -- --base /Turnia/`.

La interfaz también se verifica en Chromium con respuestas de Auth y RPC simuladas: registro, ingreso, reserva, recarga del historial, aprobación, reprogramación, lectura de avisos y recuperación. Estas pruebas no envían correos ni modifican usuarios reales. No sustituyen la comprobación final del correo y las URLs en el Supabase publicado.

## PWA y acciones del cliente

Para instalar Turnia y activar cancelación/reprogramación, ejecutar después de los SQL anteriores `supabase/migrations/20261202_turnos_cliente_y_push.sql`. Los pasos de instalación y el despliegue del servidor push están en `INSTALACION_Y_NOTIFICACIONES.md`. Instalar la PWA por sí solo no activa el envío con la app cerrada.
