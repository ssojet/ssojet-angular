import { Component, inject } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { describe, expect, it } from 'vitest'
import {
  AUTO_LOGIN_KEY,
  isLoginLoopDetected,
  SSOJetAuthService,
  ssojetAuthGuard,
} from '../src/index.js'
import { jsonResponse, queueFetch, SIGNED_OUT, setup, signedIn } from './helpers.js'

@Component({ selector: 'app-dashboard', standalone: true, template: '<h1>Hello {{ name() }}</h1>' })
class DashboardComponent {
  private readonly auth = inject(SSOJetAuthService)
  name = () => this.auth.user()?.name
}

@Component({ selector: 'app-home', standalone: true, template: '<p>home</p>' })
class HomeComponent {}

const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'dashboard', component: DashboardComponent, canActivate: [ssojetAuthGuard] },
]

async function open(
  url: string,
  answer: unknown,
  platform: 'browser' | 'server' = 'browser',
  config: { fallbackUrl?: string } = {},
  routeList = routes,
) {
  const ctx = setup({ fetch: queueFetch(answer), ...config }, [provideRouter(routeList)], platform)
  const harness = await RouterTestingHarness.create()
  await harness.navigateByUrl(url).catch(() => null)
  return { ...ctx, harness, router: TestBed.inject(Router) }
}

describe('ssojetAuthGuard', () => {
  it('lets a signed-in user in and the page shows the user', async () => {
    const { harness, redirects, router } = await open('/dashboard', signedIn())
    expect(router.url).toBe('/dashboard')
    harness.detectChanges()
    expect(harness.routeNativeElement?.textContent).toContain('Hello Ada Lovelace')
    expect(redirects).toEqual([])
  })

  it('sends a signed-out user to login and back to the same page', async () => {
    const { redirects, router } = await open('/dashboard?tab=2', SIGNED_OUT)
    expect(router.url).not.toContain('dashboard')
    expect(redirects).toEqual([`/auth/login?returnTo=${encodeURIComponent('/dashboard?tab=2')}`])
  })

  it('stops after one redirect when login is not sticking', async () => {
    sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now()))
    const { redirects, router, harness } = await open('/dashboard', SIGNED_OUT)
    expect(redirects).toEqual([])
    expect(isLoginLoopDetected()).toBe(true)
    // Lands on the public fallback page, not a blank screen.
    expect(router.url).toBe('/')
    harness.detectChanges()
    expect(harness.routeNativeElement?.textContent).toContain('home')
  })

  it('redirects again once the loop window has passed', async () => {
    sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 31_000))
    const { redirects } = await open('/dashboard', SIGNED_OUT)
    expect(redirects).toHaveLength(1)
  })

  it('does not redirect when the session check failed', async () => {
    const { redirects, router } = await open('/dashboard', jsonResponse({}, 500))
    expect(redirects).toEqual([])
    expect(router.url).toBe('/')
  })

  it('uses a configured fallbackUrl', async () => {
    const withHelp = [...routes, { path: 'help', component: HomeComponent }]
    const { router } = await open(
      '/dashboard',
      jsonResponse({}, 500),
      'browser',
      { fallbackUrl: '/help' },
      withHelp,
    )
    expect(router.url).toBe('/help')
  })

  it('never redirects a guarded fallback page to itself', async () => {
    const guardedHome = [{ path: '', component: HomeComponent, canActivate: [ssojetAuthGuard] }]
    const { router, redirects } = await open('/', jsonResponse({}, 500), 'browser', {}, guardedHome)
    expect(redirects).toEqual([])
    expect(router.navigated).toBe(true)
  })

  it('ignores an off-site fallbackUrl', async () => {
    const { router } = await open('/dashboard', jsonResponse({}, 500), 'browser', {
      fallbackUrl: 'https://evil.test',
    })
    expect(router.url).toBe('/')
  })

  it('clears the loop marker after a successful login', async () => {
    sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now()))
    await open('/dashboard', signedIn())
    expect(sessionStorage.getItem(AUTO_LOGIN_KEY)).toBeNull()
  })

  it('renders nothing protected during server-side rendering', async () => {
    const { redirects, router } = await open('/dashboard', signedIn(), 'server')
    expect(router.url).not.toContain('dashboard')
    expect(redirects).toEqual([])
  })
})
