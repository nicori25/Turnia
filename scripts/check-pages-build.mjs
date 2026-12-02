import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'

const root = resolve(process.env.TURNIA_BUILD_DIR || 'dist')
const base = process.argv[2] || '/Turnia/'
const html = readFileSync(resolve(root, 'index.html'), 'utf8')
assert(!/\b(?:src|href)=["'][^"']*\/src\//.test(html), 'Pages debe recibir la compilación de Vite, nunca /src/main.js.')
const resources = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/g)]
let scripts = 0
for (const [tag, url] of resources) {
  if (/^(?:https?:)?\/\//.test(url)) continue
  assert(url.startsWith(base), `El recurso no respeta la ruta ${base}: ${url}`)
  const file = resolve(root, decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]))
  assert(file.startsWith(root + sep) && existsSync(file), `Falta el recurso compilado: ${url}`)
  if (tag.startsWith('<script')) scripts++
}
assert(scripts > 0, 'Falta el JavaScript compilado de la aplicación.')
const manifest = JSON.parse(readFileSync(resolve(root,'manifest.webmanifest'),'utf8'))
assert.equal(manifest.start_url,'./#/');assert.equal(manifest.scope,'./');assert.equal(manifest.display,'standalone')
const worker = readFileSync(resolve(root,'sw.js'),'utf8')
assert(!worker.includes('__TURNIA_'),'El service worker debe estar compilado.')
const files = JSON.parse(worker.match(/const FILES = (.+)/)[1])
for (const url of files) {
  assert(url.startsWith(base),'El caché no debe salir del scope de la aplicación.')
  assert(existsSync(resolve(root,url === base ? 'index.html' : url.slice(base.length))),`Falta un recurso PWA: ${url}`)
}
for (const size of [192,512]) {
  const png=readFileSync(resolve(root,`icons/icon-${size}.png`))
  assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size)
}
writeFileSync(resolve(root, 'build-info.json'), JSON.stringify({ branch: 'main', revision: process.env.GITHUB_SHA || 'local', base }, null, 2) + '\n')
console.log(`Pages: HTML compilado válido, ${scripts} script(s), base ${base}.`)
