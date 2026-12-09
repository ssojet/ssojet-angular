# @ssojet/angular

Official [SSOJet](https://ssojet.com) SDK for Angular. Add enterprise SSO (SAML and OIDC through your customers' identity providers) to an Angular app with signals, a route guard and an HTTP interceptor.

- **Angular 19, 20, 21 and 22**, standalone and zoneless friendly, SSR safe
- **No token in the browser.** Your backend runs the login and keeps the session in an encrypted, `httpOnly` cookie; Angular only asks it who is signed in
- About 4 kB gzipped, no runtime dependencies

```
Browser (@ssojet/angular)  ──cookie──▶  Your backend (@ssojet/nestjs or @ssojet/hono)  ──▶  SSOJet
```

## You need a backend

`@ssojet/angular` talks to four routes your backend serves: `/auth/login`, `/auth/callback`, `/auth/logout` and `/auth/session`. Use one of:

- [`@ssojet/nestjs`](https://github.com/ssojet/ssojet-nestjs) for NestJS
- [`@ssojet/hono`](https://github.com/ssojet/ssojet-hono) for Hono

The [Angular example](https://github.com/ssojet/ssojet-angular-example) is a complete app with a NestJS backend.

## Install

```bash
npm install @ssojet/angular
```

## Quick start

```ts
// main.ts
import { provideHttpClient } from '@angular/common/http'
import { bootstrapApplication } from '@angular/platform-browser'
import { provideRouter } from '@angular/router'
import { provideSSOJet } from '@ssojet/angular'

bootstrapApplication(App, {
  providers: [provideRouter(routes), provideHttpClient(), provideSSOJet()],
})
```

```ts
// app.ts
import { Component, inject } from '@angular/core'
import { SSOJetAuthService } from '@ssojet/angular'

@Component({
  selector: 'app-root',
  template: `
    @if (auth.isLoading()) {
      <span>Checking session…</span>
    } @else if (auth.isAuthenticated()) {
      <span>{{ auth.user()?.email }}</span>
      <button (click)="auth.logout()">Log out</button>
    } @else {
      <button (click)="auth.login()">Log in with SSO</button>
    }
  `,
})
export class App {
  protected readonly auth = inject(SSOJetAuthService)
}
```

```ts
// routes.ts
import { ssojetAuthGuard } from '@ssojet/angular'

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'dashboard', component: Dashboard, canActivate: [ssojetAuthGuard] },
]
```

In development, proxy `/auth` and `/api` to your backend (`ng serve --proxy-config proxy.conf.json`), so the browser sees one origin.

## SSOJetAuthService

| Member | |
|---|---|
| `user()` | Signal: the signed-in user (`sub`, `email`, `name`, `claims`) or `null` |
| `isAuthenticated()` | Signal |
| `isLoading()` | Signal: true until the first session check finishes |
| `error()` | Signal: the last check's `SSOJetAngularError`, or `null` |
| `login(options?)` | Go to login. `returnTo`, `connectionId`, `loginHint`, `params` |
| `logout(options?)` | Go to logout. `returnTo` |
| `refresh()` | Ask the backend again |

The session is checked when the app starts, again when the tab regains focus, when the page comes back from the back/forward cache, and when the session's tokens expire.

### Send users to their company's identity provider

```ts
auth.login({ loginHint: 'ada@acme.com' })   // routed by the email domain
auth.login({ connectionId: 'conn_123' })    // straight to one connection
```

## ssojetAuthGuard

Lets signed-in users through; sends everyone else to login and back to the page they asked for. It never sends anyone to login:

- after a **failed session check** (backend down or misconfigured), and
- **twice within 30 seconds** (the browser is refusing the session cookie: it would loop).

In both cases the user lands on `fallbackUrl` (default `/`, set it in `provideSSOJet`), where you can explain:

```ts
@if (auth.error(); as e) { <p>Could not reach the API ({{ e.code }}).</p> }
@if (loginLoop) { <p>Sign-in did not complete. Your browser may be blocking cookies.</p> }

loginLoop = isLoginLoopDetected()
```

Client-side guards decide what to **show**. Your backend must still protect its data: use `SSOJetAuthGuard` in NestJS or `requiresAuth()` in Hono on every API route.

## Backend on another origin

```ts
provideSSOJet({ baseUrl: 'https://api.example.com' })
provideHttpClient(withInterceptors([ssojetCredentialsInterceptor]))
```

The interceptor sends cookies only to that exact origin (and path, if `baseUrl` has one). On the backend, allow that one origin with credentials, and keep both on the same registrable domain: the session cookie is `SameSite=Lax`.

## Options

| Option | Default | |
|---|---|---|
| `baseUrl` | `''` | Same origin, a path such as `/api`, or an `http(s)` URL. Anything else (`javascript:`, `//host`) is refused at startup |
| `refetchOnWindowFocus` | `true` | |
| `fallbackUrl` | `/` | Where the guard sends users it cannot send to login. Must be a public route |
| `onRedirect` | `location.assign` | Custom navigation, e.g. for tests |
| `fetch` | global `fetch` | |

## Errors

`error()` holds an `SSOJetAngularError` whose `code` is:

| Code | Meaning |
|---|---|
| `network_error` | The request did not reach the backend (offline, CORS, DNS) |
| `http_error` | The backend answered with an unexpected status (`status` has it) |
| `invalid_response` | The backend answered, but not with the session contract (often: `baseUrl` points at the Angular dev server) |
| `invalid_config` | An option is unusable |

401 and 403 from `/auth/session` mean "signed out", not an error.

## Server-side rendering

On the server there is no browser cookie, so nothing is checked: `isLoading()` stays `true` and `ssojetAuthGuard` renders nothing for protected routes. The browser takes over after hydration.

## Security

- No access, refresh or ID token is ever in the browser, in storage, or in this package's state.
- `returnTo` is limited to a path on your app; the backend checks again.
- The session response is validated strictly, field by field.
- The package never touches `document.cookie`, `localStorage`, `innerHTML` or the console; CI fails the build if it does.

Found a vulnerability? Report it privately from this repository's **Security** tab ("Report a vulnerability") rather than opening an issue.

## License

MIT
