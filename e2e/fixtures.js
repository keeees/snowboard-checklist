import { test as base, expect } from '@playwright/test'
import { launchIsolatedBrowser, assertNoBrowserSurvivors } from '../scripts/browser-isolation.mjs'

export const test = base.extend({
  browser: [async ({ browserName, _browserOptions, connectOptions }, use) => {
    if (connectOptions) throw new Error('Remote browser connections are not allowed by the local browser isolation checks')
    const browser = await launchIsolatedBrowser(browserName, _browserOptions)
    try {
      await use(browser)
    } finally {
      await browser.close()
    }
    assertNoBrowserSurvivors()
  }, { scope: 'worker', timeout: 0 }]
})

export { expect }
