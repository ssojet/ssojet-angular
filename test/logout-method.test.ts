import { DOCUMENT } from '@angular/common'
import { TestBed } from '@angular/core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SSOJetAngularError, SSOJetAuthService } from '../src/index.js'
import { queueFetch, SIGNED_OUT, setup, signedIn } from './helpers.js'

let submit: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  // jsdom does not navigate; record the submission instead.
  submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
})
afterEach(() => {
  submit.mockRestore()
  for (const f of Array.from(document.querySelectorAll('body > form'))) f.remove()
})

/** The one submitted form, as plain data. */
function submitted() {
  expect(submit).toHaveBeenCalledTimes(1)
  const form = submit.mock.contexts[0] as HTMLFormElement
  expect(form.isConnected).toBe(true)
  return {
    method: form.getAttribute('method'),
    action: form.getAttribute('action'),
    target: form.getAttribute('target'),
    hidden: form.hidden,
    fields: Array.from(form.elements).map((e) => {
      const i = e as HTMLInputElement
      return [i.type, i.name, i.value]
    }),
  }
}

describe('backward compatibility: the default is the GET logout of earlier releases', () => {
  it('logout() navigates with window.location.assign to the exact same URLs', () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign, pathname: '/p', search: '', hash: '' },
    })
    try {
      setup({
        baseUrl: 'https://api.example.com/v1',
        fetch: queueFetch(SIGNED_OUT),
        onRedirect: undefined as never,
      })
      const auth = TestBed.inject(SSOJetAuthService)
      auth.logout()
      auth.logout({ returnTo: '/bye?x=1#h' })
      auth.logout({ returnTo: 'https://evil.example' })
      expect(assign.mock.calls).toEqual([
        ['https://api.example.com/v1/auth/logout?returnTo=%2F'],
        ['https://api.example.com/v1/auth/logout?returnTo=%2Fbye%3Fx%3D1%23h'],
        ['https://api.example.com/v1/auth/logout?returnTo=%2F'],
      ])
      expect(submit).not.toHaveBeenCalled()
      expect(document.querySelectorAll('form')).toHaveLength(0)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  it('still goes through onRedirect, also with an explicit logoutMethod: get', () => {
    for (const logoutMethod of [undefined, 'get' as const]) {
      TestBed.resetTestingModule()
      const { auth, redirects } = setup({
        fetch: queueFetch(SIGNED_OUT),
        ...(logoutMethod ? { logoutMethod } : {}),
      })
      auth().logout({ returnTo: '/bye' })
      expect(redirects).toEqual(['/auth/logout?returnTo=%2Fbye'])
    }
    expect(submit).not.toHaveBeenCalled()
  })
})

describe("logoutMethod: 'post'", () => {
  it('logout() submits one hidden POST form to /auth/logout with returnTo', () => {
    const { auth, redirects } = setup({
      baseUrl: 'https://api.example.com',
      fetch: queueFetch(SIGNED_OUT),
      logoutMethod: 'post',
    })
    expect(auth().logoutMethod).toBe('post')
    auth().logout({ returnTo: '/bye?x=1' })
    expect(submitted()).toEqual({
      method: 'post',
      action: 'https://api.example.com/auth/logout',
      target: '_self',
      hidden: true,
      fields: [['hidden', 'returnTo', '/bye?x=1']],
    })
    expect(redirects).toEqual([])
  })

  it('defaults returnTo to / and refuses an off-site one, like the GET', () => {
    const { auth } = setup({ fetch: queueFetch(SIGNED_OUT), logoutMethod: 'post' })
    auth().logout({ returnTo: '//evil.example' })
    expect(submitted().fields).toEqual([['hidden', 'returnTo', '/']])
  })

  it('leaves the state as it is', async () => {
    const { auth } = setup({ fetch: queueFetch(signedIn()), logoutMethod: 'post' })
    const a = auth()
    await a.whenReady()
    a.logout()
    expect(submit).toHaveBeenCalledTimes(1)
    expect(a.isAuthenticated()).toBe(true)
  })

  it("uses Angular's DOCUMENT", () => {
    const doc = document.implementation.createHTMLDocument('injected')
    const { auth } = setup({ fetch: queueFetch(SIGNED_OUT), logoutMethod: 'post' }, [
      { provide: DOCUMENT, useValue: doc },
    ])
    auth().logout()
    expect(submit).toHaveBeenCalledTimes(1)
    expect((submit.mock.contexts[0] as HTMLFormElement).ownerDocument).toBe(doc)
    expect(document.querySelectorAll('form')).toHaveLength(0)
  })

  it('does nothing on the server, and does not navigate instead', () => {
    const { auth, redirects } = setup(
      { fetch: queueFetch(SIGNED_OUT), logoutMethod: 'post' },
      [],
      'server',
    )
    auth().logout()
    auth().logout({ method: 'post' })
    expect(submit).not.toHaveBeenCalled()
    expect(redirects).toEqual([])
  })
})

describe('per-call method', () => {
  it("logout({ method: 'post' }) overrides a 'get' config", () => {
    const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT) })
    auth().logout({ method: 'post', returnTo: '/x' })
    expect(submitted().fields).toEqual([['hidden', 'returnTo', '/x']])
    expect(redirects).toEqual([])
  })

  it("logout({ method: 'get' }) overrides a 'post' config", () => {
    const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT), logoutMethod: 'post' })
    auth().logout({ method: 'get' })
    expect(redirects).toEqual(['/auth/logout?returnTo=%2F'])
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('an invalid logoutMethod option fails loudly', () => {
  it('in the config', () => {
    const { auth } = setup({ fetch: queueFetch(SIGNED_OUT), logoutMethod: 'POST' as never })
    expect(() => auth()).toThrow(SSOJetAngularError)
  })
})

describe('backward compatibility: unknown per-call methods are ignored, as before', () => {
  it('logout({ method }) with another value navigates like a plain logout()', () => {
    const { auth, redirects } = setup({ fetch: queueFetch(SIGNED_OUT) })
    for (const method of ['POST', 'delete', '', null, 1]) {
      auth().logout({ method: method as never, returnTo: '/bye' })
    }
    expect(redirects).toEqual(Array(5).fill('/auth/logout?returnTo=%2Fbye'))
    expect(submit).not.toHaveBeenCalled()
  })
})

describe("unknown per-call methods with a 'post' config", () => {
  it('fall back to post', () => {
    const { auth } = setup({ fetch: queueFetch(SIGNED_OUT), logoutMethod: 'post' })
    auth().logout({ method: 'GET' as never })
    expect(submit).toHaveBeenCalledTimes(1)
  })
})
