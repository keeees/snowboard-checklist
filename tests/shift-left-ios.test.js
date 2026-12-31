import { execFileSync } from 'node:child_process'
import { test, expect } from 'vitest'

test('shift-left checks catch earlier iOS simulator failures before the simulator job', () => {
  const output = execFileSync(process.execPath, ['scripts/ci/shift-left-ios.mjs'], { encoding: 'utf8' })
  expect(output).toContain('pass blank-screen-reactivate')
  expect(output).not.toContain('fail ')
})
