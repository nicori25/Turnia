# Publicar la rama App en GitHub Pages

Esta rama usa Expo y necesita una exportación web. En GitHub → Settings → Pages → Build and deployment → Source, seleccionar **GitHub Actions**. Publicar la raíz de App con «Deploy from a branch» sirve código fuente, no la aplicación compilada.

El workflow `.github/workflows/deploy-pages.yml` se ejecuta al actualizar `App`. También se puede abrir Actions → workflow de Pages → Run workflow → Branch: App. Compila con la ruta que informa Pages, comprueba los recursos JavaScript y las rutas directas, y publica únicamente `dist`.

La URL habitual es `https://nicori25.github.io/Turnia/`. No incluye el nombre de la rama. El repositorio tiene un solo sitio de Pages: si se despliega `main`, reemplaza la versión publicada de `App`, y viceversa.

`app.config.js` aplica `TURNIA_WEB_BASE_PATH` a Expo para que los recursos y enlaces respeten `/Turnia/`. No se deben subir los archivos fuente o `node_modules` como sitio estático. Las variables de Supabase se leen durante la exportación desde la configuración pública de Expo.

La validación local consiste en exportar con `TURNIA_WEB_BASE_PATH=/Turnia`, comprobar que cada JavaScript del HTML exista dentro de `dist`, y probar la exportación en Chromium bajo esa subruta. Esto verifica la compilación; el ajuste de Source se realiza en GitHub y no cambia al hacer push.
