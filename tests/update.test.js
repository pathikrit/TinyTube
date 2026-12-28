import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import { reloadIfOutdated } from '../src/lib.js'

const page = src => `<head><script type="module" crossorigin src="${src}"></script></head>`
let reload, stored
const serve = html => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => html })))

beforeEach(() => {
  reload = vi.fn()
  stored = {}
  vi.stubGlobal('sessionStorage', { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v } })
  document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>'
})
afterEach(() => {
  document.head.innerHTML = ''
  vi.unstubAllGlobals()
})

it('reloads once when a new build is live, without looping on a stale copy', async () => {
  serve(page('/assets/index-new.js'))
  await reloadIfOutdated(() => true, reload)
  await reloadIfOutdated(() => true, reload)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('waits while a video or settings page is open', async () => {
  serve(page('/assets/index-new.js'))
  await reloadIfOutdated(() => false, reload)
  expect(reload).not.toHaveBeenCalled()
  await reloadIfOutdated(() => true, reload)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('stays put on the same build, a non-app page, or no network', async () => {
  serve(page('/assets/index-old.js'))
  await reloadIfOutdated(() => true, reload)
  serve('<h1>Wi-Fi login</h1>')
  await reloadIfOutdated(() => true, reload)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
  await reloadIfOutdated(() => true, reload)
  expect(reload).not.toHaveBeenCalled()
})
