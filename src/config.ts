import { InjectionToken } from '@angular/core'
import type { LogoutMethod } from './url.js'

export interface SSOJetConfig {
  /**
   * Where the backend running an SSOJet adapter (`@ssojet/nestjs`,
   * `@ssojet/hono`) lives. `""` (default) for the same origin, a path prefix
   * such as `/api`, or an absolute URL such as `https://api.example.com`.
   */
  baseUrl?: string
  /** Re-check the session when the tab regains focus. Default `true`. */
  refetchOnWindowFocus?: boolean
  /**
   * How to send the browser to login/logout. Defaults to
   * `window.location.assign`. Override for tests or custom navigation.
   * Not used by a `'post'` logout, which submits a form instead.
   */
  onRedirect?: (url: string) => void
  /**
   * How `logout()` reaches `/auth/logout`. Default `'get'`, which works with
   * every backend adapter. `'post'` is safe against cross-site logout and
   * needs a backend adapter that accepts `POST /auth/logout`. The default
   * becomes `'post'` in the next major version.
   */
  logoutMethod?: LogoutMethod
  /** The `fetch` to use. Defaults to the global `fetch`. */
  fetch?: typeof fetch
  /**
   * Where `ssojetAuthGuard` sends the user when it cannot send them to login:
   * the session check failed, or login is not sticking. Must be a route
   * anyone can open. Default `/`.
   */
  fallbackUrl?: string
}

export const SSOJET_CONFIG = new InjectionToken<SSOJetConfig>('SSOJET_CONFIG')
