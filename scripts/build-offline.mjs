import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'

const files = ['index.html', ...(await readdir('dist/assets')).sort().map(name => 'assets/' + name)]
const [index, worker] = await Promise.all([readFile('dist/index.html', 'utf8'), readFile('scripts/offline.js', 'utf8')])
const version = createHash('sha256').update(index).update(worker).update(JSON.stringify(files)).digest('hex')
const header = 'const version = ' + JSON.stringify(version) + '\nconst files = ' + JSON.stringify(files) + '\n'
const page = index.replace('</head>', '  <meta name="offline-version" content="' + version + '">\n</head>')
await Promise.all([writeFile('dist/index.html', page), writeFile('dist/sw.js', header + worker)])
