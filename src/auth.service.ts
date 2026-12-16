import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import { computed, DestroyRef, inject, PLATFORM_ID, type Signal, signal } from '@angular/core'
import { SSOJET_CONFIG } from './config.js'
import { SSOJetAngularError } from './errors.js'
import { fetchSession, isAbort } from './session.js'
import type { LoginOptions, LogoutOptions, SessionResponse, SSOJetUser } from './types.js'
import {
  buildUrl,
  checkLogoutMethod,
  currentPath,
  type LogoutMethod,
  normalizeBaseUrl,
  pickLogoutMethod,
  postLogout,
  safeReturnTo,
} from './url.js'

const FOCUS_THROTTLE_MS = 5_000
/** setTimeout overflows past ~24.8 days; re-check at least daily anyway. */
const MAX_TIMER_MS = 24 * 60 * 60 * 1000

/**
 * Who is signed in, as signals, plus `login`, `logout` and `refresh`.
 *
 * Asks the backend's `GET /auth/session`; never sees a token. Register with
 * `provideSSOJet()` and use with `inject(SSOJetAuthService)`.
 */
export class SSOJetAuthService {
  private readonly config = inject(SSOJET_CONFIG, { optional: true })
  private readonly document = inject(DOCUMENT)
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID))
  /** The validated backend base URL. */
  readonly baseUrl: string
  /** The `logoutMethod` option: how `logout()` reaches the backend by default. */
  readonly logoutMethod: LogoutMethod

  private readonly session = signal<SessionResponse | null>(null)
  private readonly loading = signal(true)
  private readonly lastError = signal<SSOJetAngularError | null>(null)

  /** The signed-in user, or null. */
  readonly user: Signal<SSOJetUser | null> = computed(() => {
    const s = this.session()
    return s?.isAuthenticated ? s.user : null
  })
  readonly isAuthenticated: Signal<boolean> = computed(
    () => this.session()?.isAuthenticated === true,
  )
  /** True only until the first session check finishes. */
  readonly isLoading: Signal<boolean> = this.loading.asReadonly()
  /** The last session-check error, or null. */
  readonly error: Signal<SSOJetAngularError | null> = this.lastError.asReadonly()

  private inflight: Promise<void> | null = null
  private firstCheck: Promise<void> | null = null
  private lastCheckAt = 0
  private expiryTimer: ReturnType<typeof setTimeout> | undefined
  private destroyed = false

  constructor() {
    if (!this.config) {
      throw new SSOJetAngularError(
        'missing_provider',
        'SSOJetAuthService needs provideSSOJet() in your application providers',
      )
    }
    // A bad baseUrl is a programming error: fail loudly at startup rather than
    // navigate the window somewhere unexpected later.
    this.baseUrl = normalizeBaseUrl(this.config.baseUrl)
    this.logoutMethod = checkLogoutMethod(this.config.logoutMethod ?? 'get')

    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true
      clearTimeout(this.expiryTimer)
      this.removeListeners()
    })

    // During server-side rendering there is no browser cookie: do not ask.
    if (!this.isBrowser) return
    this.firstCheck = this.refresh()
    if (this.config.refetchOnWindowFocus !== false) this.addListeners()
  }

  /**
   * Resolves once the first session check is done (immediately on the server,
   * where nothing is checked). Guards wait on this.
   */
  whenReady(): Promise<void> {
    return this.firstCheck ?? Promise.resolve()
  }

  /** Ask the backend again who is signed in. Concurrent calls share one request. */
  refresh(): Promise<void> {
    if (!this.isBrowser) return Promise.resolve()
    if (this.inflight) return this.inflight
    this.lastCheckAt = Date.now()
    const impl = this.config?.fetch ?? globalThis.fetch.bind(globalThis)
    const p = fetchSession(this.baseUrl, impl)
      .then((session) => {
        if (this.destroyed) return
        this.session.set(session)
        this.lastError.set(null)
        this.loading.set(false)
        this.scheduleExpiryCheck(session)
      })
      .catch((err: unknown) => {
        if (this.destroyed || isAbort(err)) return
        const error =
          err instanceof SSOJetAngularError
            ? err
            : new SSOJetAngularError('network_error', 'Session check failed', { cause: err })
        // Keep what we last knew (no flicker on a transient failure); only the
        // first check falls back to signed out.
        if (this.session() === null) this.session.set({ isAuthenticated: false, user: null })
        this.lastError.set(error)
        this.loading.set(false)
      })
      .finally(() => {
        this.inflight = null
      })
    this.inflight = p
    return p
  }

  /** Send the browser to the backend's login route. */
  login(options: LoginOptions = {}): void {
    this.navigate(
      buildUrl(this.baseUrl, '/auth/login', {
        ...options.params,
        ...(options.connectionId === undefined ? {} : { connection_id: options.connectionId }),
        ...(options.loginHint === undefined ? {} : { login_hint: options.loginHint }),
        returnTo: safeReturnTo(options.returnTo, currentPath()),
      }),
    )
  }

  /**
   * Send the browser to the backend's logout route: a navigation, or with
   * `logoutMethod: 'post'` a form submission (nothing on the server). State is
   * left as it is: the navigation ends the session and leaves the page, and
   * clearing the user first would make a guard start a login that overrides
   * this logout.
   */
  logout(options: LogoutOptions = {}): void {
    const returnTo = safeReturnTo(options.returnTo, '/')
    if (pickLogoutMethod(options.method, this.logoutMethod) === 'get') {
      this.navigate(buildUrl(this.baseUrl, '/auth/logout', { returnTo }))
    } else if (this.isBrowser) postLogout(this.baseUrl, returnTo, this.document)
  }

  private navigate(url: string): void {
    const go = this.config?.onRedirect
    if (go) go(url)
    else this.document.defaultView?.location.assign(url)
  }

  private scheduleExpiryCheck(session: SessionResponse): void {
    clearTimeout(this.expiryTimer)
    if (!session.isAuthenticated || session.expiresAt === undefined) return
    const ms = Math.min(
      Math.max(session.expiresAt * 1000 - Date.now() + 1_000, 1_000),
      MAX_TIMER_MS,
    )
    this.expiryTimer = setTimeout(() => void this.refresh(), ms)
  }

  private readonly onFocus = () => {
    if (Date.now() - this.lastCheckAt >= FOCUS_THROTTLE_MS) void this.refresh()
  }
  private readonly onVisibility = () => {
    if (this.document.visibilityState === 'visible') this.onFocus()
  }
  private readonly onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) void this.refresh()
  }

  private addListeners(): void {
    const win = this.document.defaultView
    win?.addEventListener('focus', this.onFocus)
    this.document.addEventListener('visibilitychange', this.onVisibility)
    win?.addEventListener('pageshow', this.onPageShow)
  }

  private removeListeners(): void {
    const win = this.document.defaultView
    win?.removeEventListener('focus', this.onFocus)
    this.document.removeEventListener('visibilitychange', this.onVisibility)
    win?.removeEventListener('pageshow', this.onPageShow)
  }
}
