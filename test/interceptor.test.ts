import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http'
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { describe, expect, it } from 'vitest'
import { ssojetCredentialsInterceptor } from '../src/index.js'
import { queueFetch, SIGNED_OUT, setup } from './helpers.js'

function client(baseUrl: string) {
  setup({ baseUrl, fetch: queueFetch(SIGNED_OUT) }, [
    provideHttpClient(withInterceptors([ssojetCredentialsInterceptor])),
    provideHttpClientTesting(),
  ])
  return { http: TestBed.inject(HttpClient), ctl: TestBed.inject(HttpTestingController) }
}

function credentialsFor(http: HttpClient, ctl: HttpTestingController, url: string): boolean {
  http.get(url).subscribe()
  const req = ctl.expectOne(url)
  req.flush({})
  return req.request.withCredentials
}

describe('ssojetCredentialsInterceptor', () => {
  it('sends cookies to the SSOJet backend origin only', () => {
    const { http, ctl } = client('https://api.example.com')
    expect(credentialsFor(http, ctl, 'https://api.example.com/orders')).toBe(true)
    expect(credentialsFor(http, ctl, 'https://other.example.com/orders')).toBe(false)
    expect(credentialsFor(http, ctl, 'https://api.example.com.evil.test/orders')).toBe(false)
    expect(credentialsFor(http, ctl, 'http://api.example.com/orders')).toBe(false)
    expect(credentialsFor(http, ctl, '/local')).toBe(false)
  })

  it('respects a path in baseUrl', () => {
    const { http, ctl } = client('https://example.com/api')
    expect(credentialsFor(http, ctl, 'https://example.com/api/orders')).toBe(true)
    expect(credentialsFor(http, ctl, 'https://example.com/api')).toBe(true)
    expect(credentialsFor(http, ctl, 'https://example.com/apix/orders')).toBe(false)
    expect(credentialsFor(http, ctl, 'https://example.com/other')).toBe(false)
  })

  it('does nothing for a same-origin backend', () => {
    const { http, ctl } = client('')
    expect(credentialsFor(http, ctl, 'https://anywhere.test/x')).toBe(false)
  })
})
