import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

describe('bundle manifest', () => {
  const pkg = JSON.parse(read('package.json'))

  it('declares the host, client, locale, icon, and bundle entries', () => {
    assert.equal(pkg.name, 'dsh-history-budget')
    assert.equal(pkg.version, '0.1.0')
    assert.equal(pkg.license, 'MIT')
    assert.equal(pkg.type, 'module')
    assert.equal(pkg.main, './index.js')
    assert.equal(pkg.exports['.'], './index.js')
    assert.equal(pkg.exports['./client'], './client/client.js')
    assert.equal(pkg.exports['./package.json'], './package.json')
    assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
    assert.equal(pkg.exports['./icon'], './icon.svg')
    assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
    assert.equal(pkg.dsh.client.platform, 'web')
    assert.equal(pkg.dsh.client.immediately, true)
    assert.equal(pkg.scripts.test, 'node --test test/*.test.mjs')
    assert.equal(pkg.engines.dsh, '^0.3.0-rc.2')
  })

  it('ships every file its exports and manifest point at', () => {
    for (const path of [
      'index.js',
      'client/client.js',
      'cordis.patch.yml',
      'locale/en.json',
      'icon.svg',
      'README.md',
      'LICENSE',
    ]) {
      assert.equal(existsSync(join(root, path)), true, path)
    }
    for (const path of pkg.files) {
      if (path.includes('*')) continue
      assert.equal(existsSync(join(root, path)), true, path)
    }
  })

  it('declares the bundle row the client package is mounted under', () => {
    const patch = read('cordis.patch.yml')
    assert.match(patch, /id:\s*history-budget/)
    assert.match(patch, /name:\s*'dsh-history-budget'/)
  })

  it('carries localized plugin metadata and a valid original icon', () => {
    const metadata = JSON.parse(read('locale/en.json'))
    assert.equal(typeof metadata.meta.title, 'string')
    assert.equal(typeof metadata.meta.description, 'string')
    assert.ok(metadata.meta.title.length > 0)
    assert.match(metadata.meta.title, /^[A-Z]/)
    const icon = read('icon.svg')
    assert.match(icon, /^<svg\b/)
    assert.match(icon, /<\/svg>\s*$/)
    assert.doesNotMatch(icon, /<script/i)
    assert.doesNotMatch(icon, /href=/i)
    assert.doesNotMatch(icon, /<text/i)
  })

  it('documents the behavior, the turn-jump exception, and the limitations', () => {
    const readme = read('README.md')
    assert.match(readme, /50 messages/)
    assert.match(readme, /Load earlier/)
    assert.match(readme, /turn jump/i)
    assert.match(readme, /Limitations/i)
    assert.match(readme, /dsh-history-budget/)
    assert.match(readme, /reconnect/i)
  })
})
