// Shared helpers for the project metrics: static preview server, mock proxy, Playwright browser.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

export async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
    server.on('error', reject)
  })
}

async function waitForUrl(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error('Timed out waiting for ' + url)
}

export async function startServers({ proxy = true } = {}) {
  const port = await freePort()
  const preview = spawn('npx', ['vite', 'preview', '--base=/snowboard-checklist/', '--host', '127.0.0.1', '--strictPort', '--port', String(port)], { cwd: repoRoot, stdio: 'ignore' })
  const baseURL = 'http://127.0.0.1:' + port + '/snowboard-checklist/'
  await waitForUrl(baseURL)
  let proxyProc = null
  let proxyURL = null
  if (proxy) {
    const proxyPort = await freePort()
    proxyProc = spawn(process.execPath, ['apps/proxy/server.mjs'], { cwd: repoRoot, stdio: 'ignore', env: { ...process.env, AI_PROVIDER: 'mock', PROXY_PORT: String(proxyPort), OPENAI_API_KEY: '' } })
    proxyURL = 'http://127.0.0.1:' + proxyPort
    await waitForUrl(proxyURL + '/health')
  }
  return {
    baseURL,
    proxyURL,
    async stop() {
      preview.kill()
      proxyProc?.kill()
    }
  }
}

export async function launchBrowser() {
  const { launchIsolatedBrowser } = await import('../browser-isolation.mjs')
  return await launchIsolatedBrowser('chromium')
}

export function round(value, digits = 3) {
  const f = 10 ** digits
  return Math.round(value * f) / f
}

export const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
