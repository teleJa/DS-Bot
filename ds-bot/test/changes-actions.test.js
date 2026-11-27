import assert from 'node:assert/strict'
import test from 'node:test'
import { changesActions } from '../src/client/changes-actions.js'
import { changesPatch } from '../src/shared/changes-patch.js'

const changes = { sessionId: 'member', seq: 13, turn: 2 }
const address = 'dsh-resource://changes-review/session/member/13/2'
function setup({ listed = true, column, onNavigate, retain } = {}) {
  const opened = [], sheets = []
  let current = 'group'
  const actions = changesActions({
    current: () => current, listed: () => listed, revision: () => 0,
    navigate(id) { opened.push(id); current = id; onNavigate?.(id) }, sidebar: () => column, retain,
    sheet(value) { assert.equal(current, 'group'); sheets.push(value) }, available: async () => true, notice: assert.fail,
  })
  return { actions, sheets, opened }
}

test('a deleted member opens its recorded change in the group and reads its historical file', async t => {
  const { actions, sheets, opened } = setup({ listed: false, column: { openResource: assert.fail } })
  await actions.openChanges(changes)
  assert.deepEqual(sheets, [changes]); assert.deepEqual(opened, [])
  const summary = { files: [{ display: 'draft-v1.md' }] }
  const diff = { kind: 'text', display: 'draft-v1.md', before: false, after: true, hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ['+draft'] }] }
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => { urls.push(url); return Response.json(url.includes('.summary') ? summary : diff) })
  assert.deepEqual(await actions.changesSummary(changes), summary)
  assert.match(changesPatch(await actions.changesDiff(changes, 0)), /\+draft/)
  assert.deepEqual(urls, ['api/changes.summary?sessionId=member&seq=13', 'api/changes.diff?sessionId=member&seq=13&index=0'])
  actions.closeChanges(); assert.deepEqual(sheets, [changes, null])
})

test('a window without a sidebar opens the group sheet without navigation', async () => {
  const { actions, sheets, opened } = setup()
  await actions.openChanges(changes)
  assert.deepEqual(sheets, [changes]); assert.deepEqual(opened, [])
})

test('an unmounted member column times out in the original group', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const column = { openResource: assert.fail, openResourceIn() {}, tabsIn: () => [] }
  const { actions, sheets, opened } = setup({ column })
  await actions.openChanges(changes)
  t.mock.timers.tick(5999); assert.deepEqual(sheets, [])
  t.mock.timers.tick(1); assert.deepEqual(sheets, [changes])
  column.tabsIn = () => [{ contentId: address }]
  t.mock.timers.tick(6000); assert.deepEqual(opened, ['member', 'group'])
})

test('a live member opens the review tab in its own session', async () => {
  const tabs = []
  const column = { openResource(contentId) { tabs.push({ contentId }) }, tabsIn: () => tabs }
  const { actions, opened, sheets } = setup({ column })
  await actions.openChanges(changes)
  assert.deepEqual(tabs, [{ contentId: address }]); assert.deepEqual(opened, ['member']); assert.deepEqual(sheets, [])
})

test('a never-opened member receives its first review tab only after its view adopts the sidebar', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const events = [], tabs = []
  let mounted = 'group'
  const column = {
    mounted: { getSnapshot: () => mounted },
    openResource(contentId) {
      assert.equal(mounted, 'member')
      events.push('open'); tabs.push({ contentId })
    },
    tabsIn: id => id === mounted ? tabs : [],
  }
  const { actions, opened, sheets } = setup({ column,
    retain() { events.push('retain'); return { ready: Promise.resolve(), release() { events.push('release') } } },
    onNavigate(id) { events.push('navigate'); setTimeout(() => { mounted = id; events.push('mount') }, 150) },
  })
  await actions.openChanges(changes)
  assert.deepEqual(events, ['retain', 'navigate'])
  t.mock.timers.tick(150); t.mock.timers.tick(100)
  assert.deepEqual(events, ['retain', 'navigate', 'mount', 'open', 'release'])
  assert.deepEqual(tabs, [{ contentId: address }]); assert.deepEqual(opened, ['member']); assert.deepEqual(sheets, [])
})
