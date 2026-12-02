# Cuentas de clientes, turnos y notificaciones

La versión web Vue de `main` incorpora registro e ingreso de clientes, historial privado de reservas, avisos de aprobación, rechazo, cancelación, cambio de fecha/hora/profesional y eliminación del turno. Clientes y barberos también pueden recuperar su contraseña por correo mediante Supabase Auth.

## Activar en Supabase

1. En el proyecto Supabase que usa la web, abrir **SQL Editor → New query** y ejecutar completo `supabase/migrations/20261202_clientes_y_notificaciones.sql`. Requiere las migraciones v2 de reservas, alta de barberos y CRUD ya instaladas. Se puede ejecutar nuevamente: no borra registros ni reemplaza las políticas existentes. Publicar el frontend no ejecuta este SQL automáticamente.
2. En **Authentication → URL Configuration**, configurar **Site URL** como `https://nicori25.github.io/Turnia/` y agregar en **Redirect URLs** estas dos direcciones exactas:
   - `https://nicori25.github.io/Turnia/`
   - `https://nicori25.github.io/Turnia/?auth=recovery`
3. Mantener habilitado el proveedor de email/password en **Authentication → Sign In / Providers**. Revisar **Email** y configurar un SMTP propio para enviar confirmaciones y recuperaciones a usuarios reales; el servicio de correo predeterminado de Supabase tiene restricciones de destinatarios y límites. No guardar credenciales SMTP ni claves `service_role` en Vue ni en el repositorio.
4. Comprobar con dos cuentas de prueba reales el alta, el correo de confirmación, la reserva, los avisos del barbero y el enlace de recuperación. Confirmar que Actions terminó el despliegue de `main` y actualizar la web.

Para otra URL de publicación, reemplazar esas direcciones por la raíz real de la aplicación y esa misma raíz con `?auth=recovery`. El enlace de recuperación usa la raíz sin ruta hash para que Supabase pueda leer sus tokens antes de que Vue abra el formulario. Los enlaces vencidos requieren solicitar uno nuevo.

## Uso

- En Inicio, elegir **Ingresar como cliente** y **Crear una cuenta de cliente**. Los barberos conservan su acceso separado.
- Iniciar sesión como cliente **antes de enviar la solicitud**. La reserva aparece en **Mis turnos**, incluso al cerrar y volver a abrir la web.
- Cuando el barbero confirma, rechaza o modifica el turno desde su panel, el aviso se guarda en la base de datos. El panel de cliente consulta novedades cada 15 segundos y al volver a la ventana; también permite actualizar manualmente los turnos.
- **Notificaciones** muestra los últimos 100 avisos y permite marcarlos como leídos. El contador corresponde a los avisos sin leer dentro de esa lista. **Mis turnos** muestra las últimas 100 reservas por fecha.
- **Activar avisos del navegador** solicita permiso al usuario. Los avisos del sistema requieren compatibilidad y HTTPS, y se detectan mientras la web esté abierta. Con la web cerrada no hay push ni email de cambios de turnos; los avisos guardados se ven al volver a ingresar.
- **Olvidé mi contraseña** envía un enlace de recuperación. Elegir una contraseña nueva, repetirla y volver a iniciar sesión.

Las reservas anteriores o hechas como invitado siguen en la agenda del barbero. No se asignan a una cuenta automáticamente por coincidencia de nombre o teléfono. Las reservas creadas por el barbero tampoco se adjudican automáticamente a una cuenta.

## Archivos principales

| Archivo | Responsabilidad |
| --- | --- |
| `src/store/auth.js` | Sesión, registro de clientes, acceso y recuperación de contraseña. |
| `src/utils/authRedirect.js` | URLs de regreso de confirmación y recuperación, compatibles con GitHub Pages. |
| `src/views/account/` | Pantallas de ingreso/registro, historial y recuperación/restablecimiento. |
| `src/components/CustomerNav.vue` | Navegación de cliente, consulta de avisos, lectura y permisos del navegador. |
| `src/store/booking.js` | Envía la reserva autenticada con su propietario, o conserva el flujo de invitados. |
| `src/services/turnia.js` | Llamadas RPC a Supabase. |
| `src/router/index.js` | Rutas y protección de pantallas según la sesión. |
| `supabase/migrations/20261202_clientes_y_notificaciones.sql` | Cuentas, relación del turno con Auth, historial privado y avisos mediante trigger. |
| `tests/supabase.test.js` | Pruebas de base de datos local, permisos, aislamiento y cambios del barbero. |

## Privacidad y validación

El propietario de una reserva se toma de `auth.uid()` en el servidor. El historial y los avisos filtran por ese ID; el cliente no envía el ID de otro usuario. Las tablas nuevas tienen RLS habilitado y no permiten acceso directo de los roles anónimo y autenticado. Las operaciones pasan por funciones acotadas. Las cuentas de cliente no reciben un rol de barbero mediante estas funciones.

`npm test` comprueba fechas, URLs de recuperación y las reglas SQL con PostgreSQL local (PGlite), incluyendo aislamiento entre dos clientes, reintentos, notificaciones y conservación de las políticas anteriores. La migración se prueba dos veces para comprobar que puede repetirse. La compilación se valida con `VITE_ROUTER_MODE=hash npm run build -- --base /Turnia/`.

La interfaz también se verifica en Chromium con respuestas de Auth y RPC simuladas: registro, ingreso, reserva, recarga del historial, aprobación, reprogramación, lectura de avisos y recuperación. Estas pruebas no envían correos ni modifican usuarios reales. No sustituyen la comprobación final del correo y las URLs en el Supabase publicado.
