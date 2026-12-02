# Publicación web de Turnia

GitHub Pages publica la aplicación Vue de **main** en https://nicori25.github.io/Turnia/.

En GitHub → Settings → Pages → Source debe estar seleccionado **GitHub Actions**. El workflow `Deploy main to GitHub Pages` se ejecuta al actualizar main, valida las reglas de turnos y permisos, compila Vue con base `/Turnia/` y publica `dist`. También puede ejecutarse desde Actions → Run workflow → Branch: main.

Los trabajos de compilación y despliegue exigen `refs/heads/main`. La rama App conserva una validación y exportación de Expo como artefacto descargable de Actions, sin permisos ni trabajo de despliegue a Pages. Así, actualizar App no reemplaza el sitio de main.

Las migraciones SQL se aplican por separado en Supabase. Para las funciones de clientes y reservas ver `CLIENTES_Y_NOTIFICACIONES.md`.

El workflow comprueba que `dist/index.html` cargue archivos compilados existentes bajo `/Turnia/`, y rechaza referencias a `/src/main.js`. La publicación incluye `build-info.json` con la revisión desplegada. Si aparece un 404 de `/src/main.js`, el navegador está recibiendo código fuente o un HTML anterior: seleccionar GitHub Actions como Source y volver a ejecutar el despliegue de main.
