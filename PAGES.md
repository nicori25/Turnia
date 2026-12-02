# Exportación web de App

El sitio https://nicori25.github.io/Turnia/ publica exclusivamente la rama **main** (Vue).

Esta rama App (Expo) conserva el workflow `Check App web (Pages publishes main)`: compila, comprueba las rutas y guarda el resultado como artefacto `App-web-build` en Actions. No publica en GitHub Pages ni solicita permisos de despliegue.

Para volver a publicar el sitio, usar Actions → Deploy main to GitHub Pages → Run workflow → Branch: main. En Settings → Pages → Source debe estar seleccionado GitHub Actions.

`app.config.js` conserva el soporte de la subruta de exportación de Expo. El cambio de hosting no modifica las pantallas ni los datos de App.
