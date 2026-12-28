import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [{
    name: 'check-on-save',
    configureServer(server) {
      const paths = ['docs', 'scripts', 'tests', 'e2e', 'playwright.config.js', 'tsconfig.json', 'package.json', 'package-lock.json']
      server.watcher.add(paths.map(path => resolve(path)))
      let timer
      let running = false
      let pending = false
      function check() {
        if (running) {
          pending = true
          return
        }
        running = true
        pending = false
        const env = { ...process.env, SNOWPACK_WATCH: '1' }
        delete env.NODE_ENV
        const child = spawn('npm', ['run', 'check'], {
          stdio: 'inherit', env
        })
        child.on('close', code => {
          running = false
          if (code !== 0) server.config.logger.error('自动检查失败，请查看上方的测试结果。')
          if (pending) check()
        })
      }
      server.watcher.on('all', (event, file) => {
        if (!['change', 'add', 'unlink'].includes(event) || file.includes('node_modules')) return
        clearTimeout(timer)
        timer = setTimeout(check, 500)
      })
    }
  }]
})
