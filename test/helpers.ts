import * as core from '@angular/core'
import { type EnvironmentProviders, PLATFORM_ID, type Provider } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { vi } from 'vitest'
import { provideSSOJet, SSOJetAuthService, type SSOJetConfig } from '../src/index.js'

/** Zoneless change detection: stable in Angular 20+, "experimental" in 19. */
export function zoneless(): EnvironmentProviders {
  const c = core as unknown as Record<string, () => EnvironmentProviders>
  const fn = c.provideZonelessChangeDetection ?? c.provideExperimentalZonelessChangeDetection
  if (!fn) throw new Error('This Angular version has no zoneless change detection')
  return fn()
}

export const USER = {
  sub: 'user-42',
  email: 'ada@acme.test',
  name: 'Ada Lovelace',
  claims: { tenant_id: 'acme' },
}

export function signedIn(expiresAt = Math.floor(Date.now() / 1000) + 3600) {
  return { isAuthenticated: true, user: USER, expiresAt }
}
export const SIGNED_OUT = { isAuthenticated: false, user: null }

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** A fetch that answers each call with the next queued result (the last one repeats). */
export function queueFetch(...answers: Array<unknown | Response | Error>) {
  let i = 0
  return vi.fn<typeof fetch>(async (_url, _init) => {
    const a = answers[Math.min(i++, answers.length - 1)]
    if (a instanceof Error) throw a
    if (a instanceof Response) return a.clone()
    return jsonResponse(a)
  })
}

export function setup(
  config: SSOJetConfig,
  extra: Array<Provider | EnvironmentProviders> = [],
  platform: 'browser' | 'server' = 'browser',
) {
  const redirects: string[] = []
  TestBed.configureTestingModule({
    providers: [
      zoneless(),
      provideSSOJet({ onRedirect: (u) => redirects.push(u), ...config }),
      ...(platform === 'server' ? [{ provide: PLATFORM_ID, useValue: 'server' }] : []),
      ...extra,
    ],
  })
  return { redirects, auth: () => TestBed.inject(SSOJetAuthService) }
}
