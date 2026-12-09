// The published file parses as ESM and exposes the public API names.
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8')
const exported = /export\s*\{([^}]*)\}/.exec(src)?.[1] ?? ''
const names = exported.split(',').map((s) =>
  s
    .trim()
    .split(/\s+as\s+/)
    .pop(),
)
const want = [
  'provideSSOJet',
  'SSOJetAuthService',
  'ssojetAuthGuard',
  'ssojetCredentialsInterceptor',
  'SSOJetAngularError',
  'isLoginLoopDetected',
]
const missing = want.filter((n) => !names.includes(n))
if (missing.length) {
  console.error(`ESM build is missing: ${missing.join(', ')}`)
  process.exit(1)
}
console.log('ESM OK')
