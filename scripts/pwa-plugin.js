import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
export function turniaPwa() {
  let base = '/'
  return {
    name: 'turnia-pwa', apply: 'build',
    configResolved(config) { base = config.base },
    generateBundle(_options,bundle) {
      const template = readFileSync(new URL('../src/pwa/sw.template.js',import.meta.url),'utf8')
      const files = [base,base+'manifest.webmanifest',base+'icons/icon-192.png',base+'icons/icon-512.png',base+'icons/badge-96.png',
        ...Object.keys(bundle).filter((file) => /\.(js|css|png|svg|webp)$/.test(file)).map((file) => base+file)]
      const hash = createHash('sha256').update(template+JSON.stringify(files))
      for (const file of ['manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','icons/badge-96.png']) hash.update(readFileSync(new URL('../public/'+file,import.meta.url)))
      const version = hash.digest('hex').slice(0,16)
      this.emitFile({ type:'asset',fileName:'sw.js',source:template.replace('__TURNIA_BASE__',JSON.stringify(base)).replace('__TURNIA_VERSION__',JSON.stringify(version)).replace('__TURNIA_FILES__',JSON.stringify(files)) })
    },
  }
}
