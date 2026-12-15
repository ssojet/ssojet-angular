import { TestBed } from '@angular/core/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SSOJetAngularError, SSOJetAuthService } from '../src/index.js'
import { jsonResponse, queueFetch, SIGNED_OUT, setup, signedIn, USER, zoneless } from './helpers.js'

afterEach(() => vi.useRealTimers())

describe('SSOJetAuthService: session check', () => {
  it('asks /auth/session once, with cookies and no cache', async () => {
    const fetch = queueFetch(signedIn())
    const { auth } = setup({ fetch })
    const a = auth()
    expect(a.isLoading()).toBe(true)
    await a.whenReady()
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('/auth/session')
    expect(init).toMatchObject({ method: 'GET', credentials: 'include', cache: 'no-store' })
  })

  it('exposes the signed-in user as signals', async () => {
    const { auth } = setup({ fetch: queueFetch(signedIn()) })
    const a = auth()
    await a.whenReady()
    expect(a.isLoading()).toBe(false)
    expect(a.isAuthenticated()).toBe(true)
    expect(a.user()).toEqual(USER)
    expect(a.error()).toBeNull()
  })

  it('signed out', async () => {
    const { auth } = setup({ fetch: queueFetch(SIGNED_OUT) })
    const a = auth()
    await a.whenReady()
    expect(a.isAuthenticated()).toBe(false)
    expect(a.user()).toBeNull()
  })

  it('treats 401 and 403 as signed out, not as errors', async () => {
    for (const status of [401, 403]) {
      TestBed.resetTestingModule()
      const { auth } = setup({ fetch: queueFetch(jsonResponse({}, status)) })
      const a = auth()
      await a.whenReady()
      expect(a.isAuthenticated()).toBe(false)
      expect(a.error()).toBeNull()
    }
  })

  it.each([
    ['http_error', jsonResponse({}, 500)],
    ['network_error', new TypeError('Failed to fetch')],
    ['invalid_response', new Response('<!doctype html>', { status: 200 })],
    ['invalid_response', { isAuthenticated: true, user: { email: 'no-sub@x' } }],
    ['invalid_response', { isAuthenticated: 'yes' }],
  ])('reports %s and falls back to signed out', async (code, answer) => {
    const { auth } = setup({ fetch: queueFetch(answer) })
    const a = auth()
    await a.whenReady()
    expect(a.isAuthenticated()).toBe(false)
    expect(a.error()).toBeInstanceOf(SSOJetAngularError)
    expect(a.error()?.code).toBe(code)
  })

  it('keeps the last known user when a later check fails', async () => {
    const { auth } = setup({ fetch: queueFetch(signedIn(), new TypeError('offline')) })
    const a = auth()
    await a.whenReady()
    await a.refresh()
    expect(a.isAuthenticated()).toBe(true)
    expect(a.error()?.code).toBe('network_error')
  })

  it('shares one request between concurrent refreshes', async () => {
    const fetch = queueFetch(signedIn())
    const { auth } = setup({ fetch })
    const a = auth()
    await a.whenReady()
    await Promise.all([a.refresh(), a.refresh(), a.refresh()])
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('only keeps the documented user fields from the server', async () => {
    const { auth } = setup({
      fetch: queueFetch({
        isAuthenticated: true,
        user: { sub: 's', email: 'e@x', claims: { a: 1 }, accessToken: 'leaked?' },
      }),
    })
    const a = auth()
    await a.whenReady()
    expect(a.user()).toEqual({ sub: 's', email: 'e@x', claims: { a: 1 } })
  })
})

describe('SSOJetAuthService: configuration', () => {
  it.each([
    'javascript:alert(1)',
    '//evil.test',
    'https://user:pw@api.test',
    'https://api.test/?x=1',
    'api',
  ])('refuses the unsafe baseUrl %s at startup', (baseUrl) => {
    const { auth } = setup({ baseUrl, fetch: queueFetch(SIGNED_OUT) })
    expect(() => auth()).toThrow(/baseUrl/)
  })

  it('uses an absolute baseUrl for the session check', async () => {
    const fetch = queueFetch(SIGNED_OUT)
    const { auth } = setup({ baseUrl: 'https://api.example.com/', fetch })
    await auth().whenReady()
    expect(fetch.mock.calls[0]![0]).toBe('https://api.example.com/auth/session')
  })

  it('cannot be injected without provideSSOJet()', () => {
    TestBed.configureTestingModule({ providers: [zoneless()] })
    expect(() => TestBed.inject(SSOJetAuthService)).toThrow()
  })

  it('does not ask during server-side rendering', async () => {
    const fetch = queueFetch(signedIn())
    const { auth } = setup({ fetch }, [], 'server')
    const a = auth()
    await a.whenReady()
    await a.refresh()
    expect(fetch).not.toHaveBeenCalled()
    expect(a.isLoading()).toBe(true)
  })
})

describe('SSOJetAuthService: staying current', () => {
  it('re-checks on focus, at most every 5 seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const fetch = queueFetch(SIGNED_OUT)
    const { auth } = setup({ fetch })
    await auth().whenReady()
    window.dispatchEvent(new Event('focus'))
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5_000)
    window.dispatchEvent(new Event('focus'))
    await auth().refresh()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('re-checks when the page comes back from the back/forward cache', async () => {
    const fetch = queueFetch(SIGNED_OUT)
    const { auth } = setup({ fetch })
    await auth().whenReady()
    const e = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(e, 'persisted', { value: true })
    window.dispatchEvent(e)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not listen when refetchOnWindowFocus is false', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const fetch = queueFetch(SIGNED_OUT)
    const { auth } = setup({ fetch, refetchOnWindowFocus: false })
    await auth().whenReady()
    vi.advanceTimersByTime(60_000)
    window.dispatchEvent(new Event('focus'))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('re-checks when the session expires', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const fetch = queueFetch(signedIn(Math.floor(Date.now() / 1000) + 120), SIGNED_OUT)
    const { auth } = setup({ fetch })
    const a = auth()
    await a.whenReady()
    expect(a.isAuthenticated()).toBe(true)
    await vi.advanceTimersByTimeAsync(121_500)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(a.isAuthenticated()).toBe(false)
  })

  it('stops listening once the app is destroyed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const fetch = queueFetch(SIGNED_OUT)
    const { auth } = setup({ fetch })
    await auth().whenReady()
    TestBed.resetTestingModule()
    vi.advanceTimersByTime(60_000)
    window.dispatchEvent(new Event('focus'))
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('login and logout', () => {
  it('login goes to /auth/login with returnTo, connection_id and login_hint', async () => {
    const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT) })
    auth().login({
      returnTo: '/dashboard?tab=2',
      connectionId: 'conn_1',
      loginHint: 'ada@acme.test',
    })
    const url = new URL(redirects[0]!, 'http://app.test')
    expect(url.pathname).toBe('/auth/login')
    expect(url.searchParams.get('returnTo')).toBe('/dashboard?tab=2')
    expect(url.searchParams.get('connection_id')).toBe('conn_1')
    expect(url.searchParams.get('login_hint')).toBe('ada@acme.test')
  })

  it('keeps connection_id and login_hint from params when the options are not set', async () => {
    const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT) })
    auth().login({ params: { connection_id: 'p_conn', login_hint: 'p@acme.test' } })
    const url = new URL(redirects[0]!, 'http://app.test')
    expect(url.searchParams.get('connection_id')).toBe('p_conn')
    expect(url.searchParams.get('login_hint')).toBe('p@acme.test')
  })

  it.each(['https://evil.test', '//evil.test', '/\\evil.test', 'javascript:alert(1)', '/a\nb'])(
    'never sends an off-site returnTo (%s)',
    (returnTo) => {
      const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT) })
      auth().login({ returnTo })
      const rt = new URL(redirects[0]!, 'http://app.test').searchParams.get('returnTo')!
      expect(rt).toMatch(/^\/(?![/\\])/)
      expect(rt).not.toContain('evil')
    },
  )

  it('login and logout use an absolute baseUrl', async () => {
    const { auth, redirects } = setup({
      baseUrl: 'https://api.example.com',
      fetch: queueFetch(SIGNED_OUT),
    })
    auth().login({ returnTo: '/x' })
    auth().logout()
    expect(redirects[0]).toBe('https://api.example.com/auth/login?returnTo=%2Fx')
    expect(redirects[1]).toBe('https://api.example.com/auth/logout?returnTo=%2F')
  })

  it('logout keeps the state until the page leaves (no login race)', async () => {
    const { auth, redirects } = setup({ fetch: queueFetch(signedIn()) })
    const a = auth()
    await a.whenReady()
    a.logout({ returnTo: '/bye' })
    expect(redirects[0]).toBe('/auth/logout?returnTo=%2Fbye')
    expect(a.isAuthenticated()).toBe(true)
  })

  it('navigates the window when no onRedirect is given', async () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign, pathname: '/here', search: '', hash: '' },
    })
    try {
      const { auth } = setup({ fetch: queueFetch(SIGNED_OUT), onRedirect: undefined as never })
      TestBed.inject(SSOJetAuthService).login()
      expect(assign).toHaveBeenCalledWith('/auth/login?returnTo=%2Fhere')
      void auth
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })
})
