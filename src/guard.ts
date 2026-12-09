import { isPlatformBrowser } from '@angular/common'
import { inject, PLATFORM_ID } from '@angular/core'
import { type CanActivateFn, Router } from '@angular/router'
import { SSOJetAuthService } from './auth.service.js'
import { SSOJET_CONFIG } from './config.js'
import { safeReturnTo } from './url.js'

/** sessionStorage key holding the time of the last automatic login redirect. */
export const AUTO_LOGIN_KEY = 'ssojet:auto-login-at'
/** A second automatic redirect within this window means login is not sticking. */
const LOOP_WINDOW_MS = 30_000

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

/**
 * Route guard: lets signed-in users through; sends everyone else to login and
 * back to the page they asked for.
 *
 * It never sends the user to login after a failed session check (the backend
 * is down or misconfigured: it would not help), nor twice within 30 s (the
 * session cookie is being refused: it would loop). In both cases the user
 * lands on `fallbackUrl` (default `/`), where the app can explain, using
 * `error()` and `isLoginLoopDetected()`.
 * During server-side rendering it renders nothing; the browser decides.
 *
 * Use as `canActivate: [ssojetAuthGuard]` or `canActivateChild`.
 */
export const ssojetAuthGuard: CanActivateFn = async (_route, state) => {
  // inject() only works before the first await: take everything needed now.
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return false
  const auth = inject(SSOJetAuthService)
  const router = inject(Router)
  const fallback = safeReturnTo(inject(SSOJET_CONFIG, { optional: true })?.fallbackUrl, '/')
  await auth.whenReady()

  if (auth.isAuthenticated()) {
    storage()?.removeItem(AUTO_LOGIN_KEY)
    return true
  }
  // Never send a page to itself: a guarded fallback would loop.
  const toFallback = () =>
    pathOf(state.url) === pathOf(fallback) ? false : router.parseUrl(fallback)

  if (auth.error()) return toFallback()

  const store = storage()
  const last = Number(store?.getItem(AUTO_LOGIN_KEY) ?? 0)
  if (last && Date.now() - last < LOOP_WINDOW_MS) return toFallback()
  store?.setItem(AUTO_LOGIN_KEY, String(Date.now()))
  auth.login({ returnTo: safeReturnTo(state.url, '/') })
  return false
}

function pathOf(url: string): string {
  return url.split(/[?#]/)[0] || '/'
}

/**
 * True when the last navigation was stopped because login is not sticking
 * (see ssojetAuthGuard). Show a message instead of a blank page.
 */
export function isLoginLoopDetected(): boolean {
  const last = Number(storage()?.getItem(AUTO_LOGIN_KEY) ?? 0)
  return last > 0 && Date.now() - last < LOOP_WINDOW_MS
}
