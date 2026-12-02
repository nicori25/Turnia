# Turnia instalable, cambios del cliente y avisos push

## Qué incorpora

- Instalación como PWA en Android, iPhone y escritorio; mismo sitio y mismas cuentas, sin tienda.
- Cancelar y reprogramar reservas propias hasta antes del horario original. Al reprogramar se conserva identidad, servicio, profesional, precio y duración; el estado vuelve a pendiente de aprobación. Un conflicto no libera ni altera la reserva original. Los turnos cancelados o pasados no se pueden reprogramar.
- Avisos de aprobación, rechazo, cancelación, eliminación o cambio de horario del barbero. También se registra la acción propia del cliente con un texto diferente.
- Suscripción por dispositivo con permiso explícito. Push funciona con la web cerrada después de desplegar el servidor descrito abajo. Los avisos dentro de Turnia siguen funcionando si push no está configurado.

## 1. SQL de esta actualización

En Supabase → SQL Editor → New query, ejecutar completo **`supabase/migrations/20261202_turnos_cliente_y_push.sql`**. Requiere los SQL de clientes/notificaciones y reservas exclusivamente con cuenta ya aplicados. Es repetible y no borra turnos ni cambia las políticas existentes.

Este paso habilita cancelación y reprogramación. Push queda deshabilitado hasta terminar el despliegue del worker; instalar la PWA por sí solo no envía avisos con la app cerrada.

## 2. Activar el servidor de Web Push

Se necesita acceso administrativo al proyecto Supabase. Estas operaciones se hacen en una copia local del repositorio con Node.js y la CLI de Supabase; las claves privadas no van en Pages, variables VITE ni commits.

1. Autenticarse y vincular el proyecto (reemplazar TU_PROYECTO por el identificador que aparece en su URL de Supabase):
   ```sh
   npx supabase login
   npx supabase link --project-ref TU_PROYECTO
   ```
2. Generar claves y configuración una sola vez, usando un correo real de contacto:
   ```sh
   node scripts/setup-web-push.mjs --url https://TU_PROYECTO.supabase.co --subject mailto:TU_CORREO
   ```
   Crea `.turnia-push-secrets.env` y `supabase/push-activation.local.sql`, ambos excluidos de Git. No publicar ni compartir esos archivos. Reutilizarlos evita invalidar las suscripciones al cambiar la clave VAPID.
3. Subir los secretos al servidor y desplegar la función:
   ```sh
   npx supabase secrets set --env-file .turnia-push-secrets.env
   npx supabase functions deploy push-worker --no-verify-jwt --use-api
   ```
   La función comprueba su propia clave privada de invocación. `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` son variables internas que Supabase proporciona a la Edge Function; no se agregan al frontend.
4. En Supabase → SQL Editor, ejecutar el contenido del archivo **privado generado** `supabase/push-activation.local.sql`. Usa Supabase Vault para la clave del worker, pg_net para despertarlo al crear avisos y pg_cron para reintentar cada minuto. Vault viene disponible en Supabase; habilitar pg_net y pg_cron desde Database → Extensions si el proyecto lo requiere.
5. Probar desde el celular como se indica abajo. Si push no se activa, revisar Edge Functions → push-worker → Logs y Database → Cron. Los errores del proveedor no bloquean la confirmación o modificación de turnos; quedan en `push_outbox` para reintentos.

La invocación inmediata sale después de confirmar la transacción SQL. Si falla, cron recupera la cola; los envíos fallidos se reintentan con espera creciente, hasta cinco intentos. Un envío aceptado por el proveedor no garantiza que el sistema operativo lo muestre si no hay conexión o los permisos/modos de ahorro lo bloquean. Los reintentos tienen un identificador común para reducir avisos repetidos.

## 3. Instalar y usar

- **Android:** abrir Turnia en Chrome → Instalar Turnia, o menú ⋮ → Instalar aplicación / Agregar a pantalla de inicio.
- **iPhone (iOS 16.4 o posterior):** abrir en Safari → Compartir → Agregar a inicio. Abrirla desde el icono nuevo; Web Push requiere esa instalación.
- Ingresar como cliente, abrir **Notificaciones → Activar notificaciones en el celular** y aceptar el permiso. Cada dispositivo se habilita por separado (hasta 10 activos por cuenta).
- Para desactivar: **Desactivar avisos de este dispositivo**. Al salir o cambiar de cuenta también se desactiva la suscripción para que otro usuario del celular no reciba los avisos anteriores.
- En **Mis turnos**, usar Cancelar turno o Reprogramar turno. El servidor valida propietario, horario futuro, disponibilidad y cambios simultáneos. La fecha/hora anterior solo se libera al completar el cambio.
- Para probar push: cerrar la PWA en el celular, aprobar/cambiar/cancelar el turno desde otra cuenta o dispositivo y comprobar el aviso. Tocarlo abre Mis turnos; si la sesión venció, se pide ingresar.

No hay que publicar en Play Store ni App Store. Forzar el cierre del navegador desde ajustes del sistema o revocar permisos puede impedir la entrega hasta volver a abrirlo.

## Caché y publicación

El service worker guarda el shell público y los archivos estáticos compilados. Las consultas de Supabase, credenciales y datos personales no se guardan en Cache Storage; reservar/cancelar/reprogramar requiere conexión. Abrir la interfaz sin conexión no confirma ninguna operación.

La navegación intenta red primero y usa el shell guardado solo si no puede cargarlo. Las actualizaciones muestran Actualizar Turnia; el usuario puede aplicarlas o cerrar y volver a abrir la app. El scope está limitado a `/Turnia/` y las notificaciones siempre abren una ruta de este mismo sitio.

## Validación

Las pruebas SQL usan PostgreSQL local (PGlite), con dos clientes y varias barberías para comprobar permisos, conflictos, reintentos y colas. Las pruebas del worker simulan el proveedor push: no envían notificaciones a dispositivos reales. La prueba final con la app cerrada requiere el despliegue y los permisos en un teléfono real; no se da por activada solo por compilar el frontend.
