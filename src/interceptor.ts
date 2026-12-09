import type { HttpInterceptorFn } from '@angular/common/http'
import { inject } from '@angular/core'
import { SSOJetAuthService } from './auth.service.js'

/**
 * Sends cookies with HttpClient requests to the SSOJet backend when it is on
 * another origin (`provideSSOJet({ baseUrl: 'https://api.example.com' })`).
 * Only requests to that exact origin get credentials; every other URL is
 * left alone. Same-origin apps do not need it.
 *
 * `provideHttpClient(withInterceptors([ssojetCredentialsInterceptor]))`
 */
export const ssojetCredentialsInterceptor: HttpInterceptorFn = (req, next) => {
  const base = inject(SSOJetAuthService).baseUrl
  if (!/^https?:\/\//.test(base) || req.withCredentials) return next(req)
  let target: URL
  try {
    target = new URL(req.url)
  } catch {
    return next(req) // relative URL: same origin, cookies are sent anyway
  }
  const api = new URL(base)
  const underBase =
    target.origin === api.origin &&
    (api.pathname === '/' ||
      target.pathname === api.pathname ||
      target.pathname.startsWith(`${api.pathname.replace(/\/$/, '')}/`))
  return next(underBase ? req.clone({ withCredentials: true }) : req)
}
