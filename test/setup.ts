// Test components are compiled just in time; the library itself needs no compiler.
import '@angular/compiler'
import { getTestBed } from '@angular/core/testing'
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing'
import { afterEach } from 'vitest'

getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting(), {
  teardown: { destroyAfterEach: true },
})

afterEach(() => {
  getTestBed().resetTestingModule()
  sessionStorage.clear()
})
