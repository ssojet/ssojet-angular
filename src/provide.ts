import {
  type EnvironmentProviders,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core'
import { SSOJetAuthService } from './auth.service.js'
import { SSOJET_CONFIG, type SSOJetConfig } from './config.js'

/**
 * Registers SSOJet. The first session check starts as the app boots.
 *
 * ```ts
 * bootstrapApplication(AppComponent, { providers: [provideSSOJet()] })
 * ```
 */
export function provideSSOJet(config: SSOJetConfig = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: SSOJET_CONFIG, useValue: config },
    { provide: SSOJetAuthService, useFactory: () => new SSOJetAuthService() },
    // Create the service at startup so the check runs before the first route.
    // Do not block bootstrap on it: the app renders and shows its loading state.
    provideAppInitializer(() => {
      inject(SSOJetAuthService)
    }),
  ])
}
