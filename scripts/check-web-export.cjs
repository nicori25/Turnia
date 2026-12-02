const { readFileSync, existsSync } = require('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')
const base = (process.env.TURNIA_WEB_BASE_PATH || '').replace(/\/$/, '')
const html = readFileSync('dist/index.html', 'utf8')
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1])
assert(scripts.length > 0, 'La exportación debe incluir JavaScript compilado.')
for (const src of scripts) {
  assert(src.startsWith(base + '/'), `Ruta fuera de Pages: ${src}`)
  const relative = decodeURIComponent(src.slice(base.length + 1))
  assert(existsSync(path.join('dist', relative)), `Falta el recurso: ${relative}`)
}
for (const route of ['reservar', 'confirmar', 'confirmacion', 'admin/login', 'admin/panel', 'admin/registro']) {
  assert(existsSync(`dist/${route}/index.html`), `Falta el acceso directo a ${route}.`)
}
assert(existsSync('dist/404.html'), 'Falta la página de error de rutas.')
console.log(`Exportación válida: ${scripts.length} scripts bajo ${base || '/'} y rutas directas disponibles.`)
