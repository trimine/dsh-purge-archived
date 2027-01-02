import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
function harness(fetchImpl = async () => ({ ok: true, json: async () => ({ ok: true, entries: [] }) })) {
  let api, plugin, cursor = 0
  const state = [], effects = [], handlers = new Map(), timers = new Map()
  let timerId = 0
  const document = { activeElement: null }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    Fragment: 'fragment',
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
    },
    useRef(initial) { const i = cursor++; return state[i] ??= { current: initial } },
    useEffect(fn) { effects.push(fn) },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  }
  const locale = { getLocale: () => ({ active: 'zh' }), subscribe: () => () => {}, bind: () => key => key, register: () => () => {} }
  const sandbox = {
    AbortController, document, console,
    navigator: { language: 'en', clipboard: { writeText: async () => {} } },
    fetch: fetchImpl,
    setTimeout: fn => { timers.set(++timerId, fn); return timerId },
    clearTimeout: id => timers.delete(id),
    window: {
      addEventListener: (key, fn) => handlers.set(key, fn),
      removeEventListener: key => handlers.delete(key),
      __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => React) } },
    },
    expose: value => { api = value },
  }
  vm.runInNewContext(source.replace(/    return \{\r?\n      inject:/, '    expose({ postJson, requestPurge, retryIds, copy, setPending, store, PurgeDialog, PurgePage, CopyButton, prepareMenu, describeFailure, selectableRow, stateLabel });\n    return {\n      inject:'), sandbox)
  const slots = new Map()
  plugin.apply({ locale, effect: () => {}, slots: {
    inject: (_name, register) => register(),
    register: (options, component) => slots.set(options.name, { options, component }),
  } })
  return { api, slots, effects, handlers, timers, state, document, render: (component, props = {}) => { cursor = 0; return component(props) } }
}
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...tree.children.flatMap(nodes)]

test('HTTP failure preserves the safe-delete refusal code', async () => {
  const h = harness(async () => ({ ok: false, status: 409, json: async () => ({ ok: false, code: 'UNSUPPORTED_SAFE_DELETE' }) }))
  assert.equal((await h.api.requestPurge(['a'])).code, 'UNSUPPORTED_SAFE_DELETE')
})

test('menu confirmation checks capability and never posts delete when disabled', async () => {
  const calls = []
  const h = harness(async url => {
    calls.push(url)
    return { ok: true, json: async () => ({ ok: true, deletionAvailable: false, entries: [] }) }
  })
  h.api.setPending({ ids: ['a'] })
  const tree = h.render(h.api.PurgeDialog)
  h.effects[0]()
  await nodes(tree).filter(n => n.type === 'button').at(-1).props.onClick()
  assert.deepEqual(calls, ['/dsh-purge-archived/scan'])
  const updated = h.render(h.api.PurgeDialog)
  assert.ok(nodes(updated).some(n => n.props.role === 'alert' && n.children.some(c => typeof c === 'string' && c.includes('不支持删除'))))
})

test('scan disabled capability disables page deletion controls and displays explanation', async () => {
  const h = harness(async () => ({ ok: true, json: async () => ({ ok: true, deletionAvailable: false, entries: [{ sessionId: 'a', logFound: false }] }) }))
  h.render(h.api.PurgePage)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  const tree = h.render(h.api.PurgePage)
  assert.ok(nodes(tree).some(n => n.props.role === 'status' && n.children[0].includes('不支持删除')))
  const controls = nodes(tree).filter(n => n.type === 'button' && n.children.some(c => typeof c === 'string' && /删除所选|清理无日志条目/.test(c)))
  assert.equal(controls.length, 2)
  assert.ok(controls.every(n => n.props.disabled))
})

test('locale comes from DSH, not browser language', () => {
  assert.equal(harness().api.copy('cancel'), '取消')
})

test('POST contract includes JSON and abort signal; HTTP errors cannot become success', async () => {
  let captured
  const h = harness(async (url, options) => {
    captured = { url, options }
    return { ok: false, status: 403, json: async () => ({ ok: true }) }
  })
  const result = await h.api.requestPurge(['a'])
  assert.equal(captured.url, '/dsh-purge-archived/delete')
  assert.equal(captured.options.method, 'POST')
  assert.deepEqual(JSON.parse(captured.options.body), { sessionIds: ['a'] })
  assert.ok(captured.options.signal)
  assert.equal(result.code, 'HTTP_403')
  assert.equal(h.timers.size, 0)
})

test('batch limit rejects more than 500 without a network call', async () => {
  let calls = 0
  const h = harness(async () => { calls++; return { ok: true, json: async () => ({ ok: true }) } })
  assert.equal((await h.api.requestPurge(Array(501).fill('id'))).code, 'INVALID_BATCH')
  assert.equal(calls, 0)
  await h.api.requestPurge(Array.from({ length: 500 }, (_, i) => String(i)))
  assert.equal(calls, 1)
})

test('partial retry excludes successful IDs and never imports unrelated IDs', () => {
  const { api } = harness()
  assert.deepEqual(Array.from(api.retryIds(['a', 'b', 'c'], { results: [
    { sessionId: 'a', ok: true }, { sessionId: 'b', ok: false }, { sessionId: 'other', ok: false },
  ] })), ['b', 'c'])
})

test('requests abort on external cancellation and timeout and release timers', async () => {
  const h = harness((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  }))
  const controller = new AbortController()
  const pending = h.api.postJson('/scan', {}, controller.signal)
  controller.abort()
  assert.equal((await pending).code, 'ABORTED')
  const timeout = h.api.postJson('/scan', {})
  for (const callback of h.timers.values()) callback()
  assert.equal((await timeout).code, 'TIMEOUT')
  assert.equal(h.timers.size, 0)
})

test('dialog synchronously locks duplicate clicks and Escape while busy; retry sends only failure', async () => {
  const calls = []
  let resolve
  const h = harness((_url, options) => {
    calls.push(JSON.parse(options.body))
    return new Promise(done => { resolve = done })
  })
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['a', 'b'], title: '', dangling: false })
  let tree = h.render(h.api.PurgeDialog)
  const cleanup = h.effects[0]()
  const confirm = nodes(tree).filter(n => n.type === 'button').at(-1).props.onClick
  const first = confirm()
  await confirm()
  h.handlers.get('keydown')({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
  assert.ok(h.api.store.pending)
  assert.equal(calls.length, 1)
  resolve({ ok: true, json: async () => ({ ok: false, results: [{ sessionId: 'a', ok: true }, { sessionId: 'b', ok: false, code: 'SESSION_LIVE' }] }) })
  await first
  tree = h.render(h.api.PurgeDialog)
  const retry = nodes(tree).filter(n => n.type === 'button').at(-1).props.onClick()
  assert.deepEqual(calls[1], { sessionIds: ['b'] })
  resolve({ ok: true, json: async () => ({ ok: true, results: [{ sessionId: 'b', ok: true }] }) })
  await retry
  assert.equal(h.api.store.pending, null)
  cleanup()
})

test('dialog wraps focus and restores its connected opener on disposal', () => {
  const h = harness()
  let restored = 0, focused = ''
  h.document.activeElement = { isConnected: true, focus: () => restored++ }
  h.api.setPending({ ids: ['a'] })
  const tree = h.render(h.api.PurgeDialog)
  const dialog = nodes(tree).find(n => n.props.role === 'dialog')
  const first = { focus: () => { focused = 'first' } }, last = { focus: () => { focused = 'last' } }
  dialog.props.ref.current = { contains: value => value === first || value === last, querySelectorAll: () => [first, last] }
  const cleanup = h.effects[0]()
  h.document.activeElement = last
  h.handlers.get('keydown')({ key: 'Tab', preventDefault() {} })
  assert.equal(focused, 'first')
  h.document.activeElement = first
  h.handlers.get('keydown')({ key: 'Tab', shiftKey: true, preventDefault() {} })
  assert.equal(focused, 'last')
  cleanup()
  assert.equal(restored, 1)
})

test('page excludes live entries, caps selection and copies raw file paths', async () => {
  const entries = Array.from({ length: 502 }, (_, i) => ({ sessionId: String(i), archived: true, live: i === 0, logFound: false }))
  entries[1].files = [{ path: 'C:\\logs\\session.jsonl', bytes: 1024 }]
  const h = harness(async () => ({ ok: true, json: async () => ({ ok: true, deletionAvailable: true, entries }) }))
  h.render(h.api.PurgePage)
  const cleanup = h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  let tree = h.render(h.api.PurgePage)
  assert.equal(nodes(tree).find(n => n.type === 'input' && n.props.type === 'checkbox').props.disabled, true)
  const select = nodes(tree).find(n => n.type === 'button' && n.children.includes('全选'))
  assert.ok(select.children.includes('（最多 500 条）'))
  select.props.onClick()
  tree = h.render(h.api.PurgePage)
  assert.equal(nodes(tree).filter(n => n.type === 'input' && n.props.type === 'checkbox' && n.props.checked).length, 500)
  nodes(tree).filter(n => n.props.className === 'dsh-pa-chevron')[1].props.onClick()
  tree = h.render(h.api.PurgePage)
  const copy = nodes(tree).find(n => n.type === h.api.CopyButton && n.props.value === entries[1].files[0].path)
  assert.ok(copy)
  assert.equal(copy.props.value.includes('KB'), false)
  cleanup()
})

const archivedRow = (sessionId, fields = {}) => ({
  sessionId, archived: true, live: false, resident: false, logFound: true, ...fields,
})
const response = payload => ({ ok: true, json: async () => payload })
const pageData = entries => ({ ok: true, deletionAvailable: true, deferAvailable: true, entries })

test('only verified rows are selectable and idle is distinct from running', () => {
  const { api } = harness()
  const data = pageData([])
  const idle = archivedRow('idle', { resident: true })
  assert.equal(api.selectableRow(idle, data), true)
  assert.equal(api.selectableRow(idle, { deferAvailable: false }), false)
  assert.equal(api.stateLabel(idle), '空闲 · 已加载')
  for (const fields of [{ live: true }, { archived: false }, { pending: true }, { problem: 'bad' }, { logFound: undefined }]) {
    assert.equal(api.selectableRow(archivedRow('x', fields), data), false)
  }
  assert.equal(api.stateLabel({ live: true, activity: ['job'] }), '有后台任务')
  assert.match(api.describeFailure({ code: 'LOCK_UNAVAILABLE', message: 'invalid log' }), /invalid log/)
  assert.doesNotMatch(api.describeFailure({ code: 'SESSION_IN_USE' }), /运行中/)
})

test('an unmaterialized log is restart-only, not a dangling entry or workspace deletion', async () => {
  const row = archivedRow('lazy', { logFound: undefined, resident: true, unmaterialized: true,
    inWorkspaces: 1, workspaceMemberCount: 1, header: { cwd: 'C:\\work' } })
  const calls = []
  const h = harness(async (url, options) => {
    calls.push(JSON.parse(options.body))
    if (url.endsWith('/scan')) return response(pageData([row]))
    return response({ ok: true, results: [{ sessionId: 'lazy', ok: true, reason: 'deferred' }] })
  })
  assert.equal(h.api.selectableRow(row, pageData([])), true)
  assert.equal(h.api.selectableRow({ ...row, resident: false }, pageData([])), false)
  assert.equal(h.api.selectableRow(row, { deferAvailable: false }), false)
  assert.match(h.api.stateLabel(row), /未写入磁盘/)
  await h.api.prepareMenu('lazy', 'lazy')
  const dialog = nodes(h.render(h.api.PurgeDialog))
  assert.match(dialog.find(n => n.props.id === 'dsh-pa-dialog-description').children[0], /先保存日志.*重启.*工作区文件会保留/)
  assert.ok(!dialog.some(n => n.type === 'input' && n.props.type === 'checkbox'))
  await dialog.find(n => n.type === 'button' && n.children.includes('下次启动时删除')).props.onClick()
  assert.deepEqual(calls, [{}, { sessionIds: ['lazy'], restartIds: ['lazy'] }])
})

test('a batch distinguishes unsaved chats from missing logs and immediate deletions', () => {
  const h = harness()
  h.api.setPending({ ids: ['a', 'b', 'c'], rows: [archivedRow('a'),
    archivedRow('b', { resident: true, unmaterialized: true, logFound: undefined }), archivedRow('c', { logFound: false })] })
  const dialog = nodes(h.render(h.api.PurgeDialog))
  assert.match(dialog.find(n => n.props.id === 'dsh-pa-dialog-description').children[0], /立即删除 1 个.*重启时删除 1 个.*1 个尚未写入磁盘.*1 个无日志条目/)
})

test('single menu requires explicit confirmation and only requests restart for the chosen idle row', async () => {
  const calls = []
  const h = harness(async (url, options) => {
    calls.push([url, JSON.parse(options.body)])
    if (url.endsWith('/scan')) return response(pageData([archivedRow('other'), archivedRow('x', { resident: true })]))
    return response({ ok: true, results: [{ sessionId: 'x', ok: true, reason: 'deferred' }] })
  })
  await h.api.prepareMenu('x', '准备清理')
  assert.equal(calls.length, 1)
  const tree = h.render(h.api.PurgeDialog)
  const button = nodes(tree).find(node => node.type === 'button' && node.children.includes('下次启动时删除'))
  assert.ok(button)
  await button.props.onClick()
  assert.deepEqual(calls[1], ['/dsh-purge-archived/delete', { sessionIds: ['x'], restartIds: ['x'] }])
  assert.match(h.api.store.pending.blocked, /已删除 0 个，待重启删除 1 个/)
  assert.equal(nodes(h.render(h.api.PurgeDialog)).filter(node => node.type === 'button').length, 1)
})

test('active schedule menu explains what to do and does not offer deletion', async () => {
  const h = harness(async () => response(pageData([archivedRow('x', { live: true, activity: ['schedule'] })])))
  await h.api.prepareMenu('x', 'x')
  assert.match(h.api.store.pending.blocked, /暂停或取消/)
  assert.equal(nodes(h.render(h.api.PurgeDialog)).filter(node => node.type === 'button').length, 1)
})

test('a mixed batch reports both results and retains successful counts across partial retry', async () => {
  const calls = []
  const h = harness(async (_, options) => {
    calls.push(JSON.parse(options.body))
    return calls.length === 1 ? response({ ok: false, results: [
      { sessionId: 'a', ok: true, reason: 'archived' },
      { sessionId: 'b', ok: true, reason: 'deferred' },
      { sessionId: 'c', ok: false, code: 'CLEANUP_FAILED' },
    ] }) : response({ ok: true, results: [{ sessionId: 'c', ok: true, reason: 'dangling' }] })
  })
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['a', 'b', 'c'], rows: [archivedRow('a'), archivedRow('b', { resident: true }), archivedRow('c', { logFound: false })] })
  const render = () => nodes(h.render(h.api.PurgeDialog))
  const confirm = () => render().filter(node => node.type === 'button').at(-1).props.onClick()
  assert.ok(render().some(node => node.children.includes('立即删除 1 份日志，重启时删除 1 份日志。另有 1 个无日志条目，仅清理登记记录。')))
  assert.ok(render().some(node => node.children.includes('确认删除')))
  assert.ok(!render().some(node => node.type === 'input'))
  await confirm()
  assert.deepEqual(calls[0], { sessionIds: ['a', 'b', 'c'], restartIds: ['b'], missingIds: ['c'] })
  assert.match(render().find(node => node.props.role === 'status').children[0], /已删除 1 个，待重启删除 1 个，失败或未确认 1 个/)
  await confirm()
  assert.deepEqual(calls[1], { sessionIds: ['c'], missingIds: ['c'] })
  assert.match(h.api.store.pending.blocked, /已删除 2 个，待重启删除 1 个，失败或未确认 0 个/)
})

test('pending rows offer undo without sending a deletion request', async () => {
  const calls = []
  const h = harness(async (url, options) => {
    calls.push([url, JSON.parse(options.body)])
    return response(pageData([archivedRow('x', { pending: true })]))
  })
  h.render(h.api.PurgePage)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  const page = nodes(h.render(h.api.PurgePage))
  assert.equal(page.find(node => node.type === 'input' && node.props.type === 'checkbox').props.disabled, true)
  const undo = page.find(node => node.children.includes('撤销')).props.onClick()
  assert.ok(nodes(h.render(h.api.PurgePage)).some(n => n.type === 'progress' && n.props['aria-label'] === '正在撤销…'))
  await undo
  assert.deepEqual(calls[1], ['/dsh-purge-archived/cancel', { sessionId: 'x' }])
})

test('slots pair the panel with main and expose a menu action only for archived rows', async () => {
  const h = harness(async () => response(pageData([archivedRow('x')])))
  assert.equal(h.slots.get('sidebar.panellist').options.id, h.slots.get('main').options.key)
  assert.equal(h.slots.get('main').component, h.api.PurgePage)
  assert.equal(h.slots.get('shell.overlay').component, h.api.PurgeDialog)
  const menu = h.slots.get('sidebar.workspaces.session.menu.item').component
  let open = true
  const props = { useWorkspaces: selector => selector({ archivedSessionIds: ['x'] }),
    useMenuOpenState: () => [open, value => { open = value }] }
  assert.equal(h.render(menu, { ...props, sessionId: 'other' }), null)
  const item = nodes(h.render(menu, { ...props, sessionId: 'x' })).find(n => n.props.role === 'menuitem')
  item.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(open, false)
  assert.equal(h.api.store.pending.rows[0].sessionId, 'x')
})

test('the archived action coexists with DSH native Delete and follows its availability', () => {
  const h = harness()
  const menu = h.slots.get('sidebar.workspaces.session.menu.item').component
  const snapshot = { archivedSessionIds: ['a'], capabilities: { sessionDelete: true }, deletingSessionIds: [] }
  const render = state => h.render(menu, { sessionId: 'a', useWorkspaces: selector => selector(state) })
  assert.ok(nodes(render(snapshot)).some(n => n.children.includes('归档清理选项…')))
  assert.equal(render({ ...snapshot, deletingSessionIds: ['a'] }), null)
  assert.equal(render({ ...snapshot, capabilities: { sessionDelete: false } }), null)
  assert.ok(nodes(render({ archivedSessionIds: ['a'] })).some(n => n.children.includes('永久删除…')))
})

test('native deletion removes a selection from the page before the archive list catches up', async () => {
  const data = pageData([archivedRow('a', { logFound: false }), archivedRow('b', { sizeBytes: 10 })])
  const h = harness(async () => response(data))
  const snapshot = { archivedSessionIds: ['a', 'b'], capabilities: { sessionDelete: true }, deletingSessionIds: [] }
  const page = () => nodes(h.render(h.api.PurgePage, { useWorkspaces: selector => selector(snapshot) }))
  page()
  const cleanup = h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  page().find(n => n.children.includes('全选')).props.onClick()
  assert.ok(page().some(n => n.children.includes('删除所选（2）')))
  snapshot.deletingSessionIds = ['a']
  const updated = page()
  assert.deepEqual(updated.filter(n => n.props.className === 'dsh-pa-row-id').map(n => n.children[0]), ['b'])
  assert.equal(updated.find(n => n.children.includes('清理无日志条目（0）')).props.disabled, true)
  assert.match(updated.find(n => n.props.className === 'dsh-pa-summary').children[0], /已归档 1 个.*无效条目 0 个/)
  updated.find(n => n.children.includes('删除所选（1）')).props.onClick()
  assert.deepEqual([...h.api.store.pending.ids], ['b'])
  cleanup()
})

test('native deletion frees a batch slot and its failure does not restore old selections', async () => {
  const entries = Array.from({ length: 501 }, (_, i) => archivedRow(String(i)))
  const h = harness(async () => response(pageData(entries)))
  const snapshot = { archivedSessionIds: entries.map(row => row.sessionId), deletingSessionIds: [] }
  const page = () => nodes(h.render(h.api.PurgePage, { useWorkspaces: selector => selector(snapshot) }))
  page()
  const cleanup = h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  page().find(n => n.children.includes('全选')).props.onClick()
  snapshot.deletingSessionIds = ['0', '1']
  const updated = page()
  assert.ok(updated.some(n => n.children.includes('删除所选（498）')))
  updated.find(n => n.props['aria-label'] === '500').props.onChange()
  assert.ok(page().some(n => n.children.includes('删除所选（499）')))
  snapshot.deletingSessionIds = ['2']
  page()
  h.effects.at(-1)()
  snapshot.deletingSessionIds = []
  const recovered = page()
  assert.ok(recovered.some(n => n.children.includes('删除所选（498）')))
  for (const id of ['0', '1', '2']) assert.equal(recovered.find(n => n.props['aria-label'] === id).props.checked, false)
  cleanup()
})

test('an open confirmation never submits a batch overlapping native deletion', () => {
  const h = harness()
  const snapshot = { archivedSessionIds: ['a', 'b'], capabilities: { sessionDelete: true }, deletingSessionIds: ['other'] }
  h.api.setPending({ ids: ['a', 'b'], rows: [archivedRow('a'), archivedRow('b')] })
  const render = () => nodes(h.render(h.api.PurgeDialog, { useWorkspaces: selector => selector(snapshot) }))
  assert.equal(render().filter(n => n.type === 'button').length, 2)
  snapshot.deletingSessionIds = ['b']
  const blocked = render()
  assert.match(blocked.find(n => n.props.id === 'dsh-pa-dialog-description').children[0], /DSH.*删除.*重新核对/)
  assert.deepEqual(blocked.filter(n => n.type === 'button').map(n => n.children[0]), ['关闭'])
  h.effects.at(-2)()
  snapshot.deletingSessionIds = []
  assert.deepEqual(render().filter(n => n.type === 'button').map(n => n.children[0]), ['关闭'])
})

const workRow = archivedRow('x', { inWorkspaces: 1, workspaceMemberCount: 1, header: { cwd: 'C:\\work' } })
const review = { ok: true, token: 'one-use', preview: {
  path: 'C:\\work', name: 'work', files: 4, directories: 1, bytes: 10, git: true,
} }
function workDialog(calls, outcome, row = workRow, plan = review) {
  const h = harness(async (url, options) => {
    calls.push([url, JSON.parse(options.body)])
    return response(url.endsWith('/workspace-preview') ? plan : outcome)
  })
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['x'], rows: [row] })
  const render = () => nodes(h.render(h.api.PurgeDialog))
  const input = () => render().find(n => n.type === 'input')
  const buttons = () => render().filter(n => n.type === 'button')
  const confirm = () => buttons().at(-1).props.onClick()
  const change = value => input().props.onChange({ target: { checked: value, value } })
  return { h, render, buttons, input, confirm, change }
}

test('history review is accessible without archives; confirmation sends only the review token', async () => {
  const calls = []
  const h = harness(async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push([url, body])
    if (url.endsWith('/scan')) return response(pageData([]))
    if (body.action === 'preview') return response({ ok: true, skipped: 0, search: 'ready', token: 'ticket',
      rows: [{ id: 'gone', cache: true, pin: false, workspaces: 1 }] })
    return response({ ok: true, cleaned: 1, skipped: 0, failed: 0, search: 'synced' })
  })
  h.render(h.api.PurgePage)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  const check = nodes(h.render(h.api.PurgePage)).find(n => n.children.includes('检查已删除对话残留'))
  assert.equal(check.props.disabled, false)
  await check.props.onClick()
  assert.equal(calls.length, 2)
  h.state.length = 0
  const tree = nodes(h.render(h.api.PurgeDialog))
  assert.ok(tree.some(n => n.children.includes('gone')))
  assert.ok(!tree.some(n => n.type === 'input'))
  await tree.find(n => n.children.includes('清理已核对的残留')).props.onClick()
  assert.deepEqual(calls.slice(1), [['/dsh-purge-archived/history', { action: 'preview' }],
    ['/dsh-purge-archived/history', { action: 'clean', token: 'ticket' }]])
  assert.match(h.api.store.pending.blocked, /已清理 1 条.*已同步/)
  assert.equal(nodes(h.render(h.api.PurgeDialog)).filter(n => n.type === 'button').length, 1)
})

test('index failure after a successful deletion only offers to close', async () => {
  const d = workDialog([], { ok: true, search: 'failed', results: [{ ok: true, sessionId: 'x', reason: 'archived' }] })
  await d.confirm()
  assert.match(d.h.api.store.pending.blocked, /已删除 1 个.*搜索索引未能同步/)
  assert.equal(d.buttons().length, 1)
})

test('workspace cleanup defaults off and never applies to an unregistered or missing chat', async () => {
  const calls = []
  const d = workDialog(calls, { ok: true, results: [{ sessionId: 'x', ok: true }] })
  assert.equal(d.input().props.checked, false)
  await d.confirm()
  assert.deepEqual(calls, [['/dsh-purge-archived/delete', { sessionIds: ['x'] }]])
  for (const patch of [{ inWorkspaces: 0 }, { logFound: false }, { header: undefined },
    { workspaceMemberCount: 2 }, { workspaceMemberCount: undefined }]) {
    assert.equal(workDialog([], {}, { ...workRow, ...patch }).input(), undefined)
  }
})

test('back and cancel discard the file preview without a delete request', async () => {
  const calls = []
  const d = workDialog(calls)
  d.change(true)
  await d.confirm()
  assert.ok(d.render().some(n => n.children.includes(review.preview.path)))
  assert.ok(d.render().some(n => n.props.role === 'alert' && n.children[0].includes('.git')))
  d.change('work')
  d.buttons()[0].props.onClick()
  assert.equal(d.input().props.type, 'checkbox')
  d.buttons()[0].props.onClick()
  assert.equal(d.h.api.store.pending, null)
  assert.deepEqual(calls, [['/dsh-purge-archived/workspace-preview', { sessionId: 'x', restart: false }]])
})

for (const resident of [false, true]) {
  test(`workspace deletion requires an exact typed name and an explicit second action (resident=${resident})`, async () => {
    const calls = []
    const result = resident ? { reason: 'deferred', pendingWorkspace: true } : { reason: 'archived', workspaceCleared: review.preview }
    const d = workDialog(calls, { ok: true, results: [{ sessionId: 'x', ok: true, ...result }] }, { ...workRow, resident })
    d.change(true)
    await d.confirm()
    assert.equal(d.buttons().at(-1).props.disabled, true)
    d.change('work ')
    await d.confirm()
    assert.equal(calls.length, 1)
    d.change('work')
    assert.equal(d.buttons().at(-1).props.disabled, false)
    await d.confirm()
    assert.deepEqual(calls[1], ['/dsh-purge-archived/delete', { sessionIds: ['x'], ...(resident && { restartIds: ['x'] }),
      workspace: { name: 'work', token: 'one-use' } }])
    assert.equal(d.buttons().length, 1)
    assert.match(d.h.api.store.pending.blocked, resident ? /对话和文件待重启删除/ : /已删除对话并清空/)
  })
}

for (const resident of [false, true]) {
  test(`remove workspace is opt-in, reviewed and bound to the last chat (resident=${resident})`, async () => {
    const calls = []
    const plan = { ...review, preview: { ...review.preview, removeWorkspace: true } }
    const result = resident ? { reason: 'deferred', pendingRemoval: true } : { workspaceRemoved: true }
    const d = workDialog(calls, { ok: true, results: [{ sessionId: 'x', ok: true, ...result }] }, { ...workRow, resident }, plan)
    d.change(true)
    const remove = d.render().filter(n => n.type === 'input')[1]
    assert.equal(remove.props.checked, false)
    remove.props.onChange({ target: { checked: true } })
    await d.confirm()
    assert.equal(calls[0][1].removeWorkspace, true)
    assert.ok(d.render().some(n => n.children.includes('删除整个工作区和全部文件？')))
    assert.equal(d.buttons().at(-1).props.disabled, true)
    d.change('work')
    await d.confirm()
    assert.deepEqual(calls[1][1].workspace, { token: 'one-use', name: 'work', removeWorkspace: true })
    assert.match(d.h.api.store.pending.blocked, resident ? /整个工作区待重启删除/ : /移除工作区登记/)
  })
}

test('the dialog refuses a preview for the wrong scope', async () => {
  const calls = []
  const d = workDialog(calls)
  d.change(true)
  d.render().filter(n => n.type === 'input')[1].props.onChange({ target: { checked: true } })
  await d.confirm()
  assert.ok(d.render().some(n => n.props.role === 'alert'))
  assert.ok(!d.render().some(n => n.props.type === 'text'))
  assert.equal(calls.length, 1)
})

test('an uncertain or changed result cannot be resubmitted from the stale dialog', async () => {
  for (const outcome of [{ ok: false, code: 'TIMEOUT' }, { ok: false, results: [{ sessionId: 'x', ok: false, code: 'SESSION_CHANGED' }] }]) {
    const calls = []
    const d = workDialog(calls, outcome)
    await d.confirm()
    assert.equal(d.buttons().length, 1)
    assert.match(d.h.api.store.pending.blocked, /核对刷新后的列表/)
  }
})

test('closing dialog while preparing aborts the in-flight scan request', async () => {
  let aborted = false
  const h = harness((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')) }, { once: true })
  }))
  const preparing = h.api.prepareMenu('x', 'title')
  assert.equal(h.api.store.pending.preparing, true)
  h.api.setPending(null)
  await preparing
  assert.equal(aborted, true)
  assert.equal(h.api.store.pending, null)
})

test('search unavailable does not keep routine deletion dialog open, and single idle chat omits 0-now text', async () => {
  const d = workDialog([], { ok: true, search: 'unavailable', results: [{ ok: true, sessionId: 'x', reason: 'archived' }] })
  await d.confirm()
  assert.equal(d.h.api.store.pending, null)

  const h = harness()
  h.api.setPending({ ids: ['x'], rows: [archivedRow('x', { resident: true })] })
  const tree = nodes(h.render(h.api.PurgeDialog))
  const notice = tree.find(n => n.props.className === 'dsh-pa-notice')?.children?.[0] ?? ''
  assert.match(notice, /下次启动 DSH 时删除 1 个/)
  assert.doesNotMatch(notice, /立即删除 0 个/)
})

test('CLEANUP_INCOMPLETE with workspaceRemoved informs user that workspace was deleted', () => {
  const { api } = harness()
  const text = api.describeFailure({ code: 'CLEANUP_INCOMPLETE', workspaceRemoved: true, warnings: ['cache'] })
  assert.match(text, /移除工作区登记/)
  assert.match(text, /cache/)
})

test('index-only history sync completion omits zero-cleaned counts', async () => {
  const h = harness(async (_url, options) => {
    const body = JSON.parse(options.body)
    if (body.action === 'preview') return response({ ok: true, skipped: 0, search: 'ready', token: 'idx-only', rows: [] })
    return response({ ok: true, cleaned: 0, skipped: 0, failed: 0, search: 'synced' })
  })
  h.api.setPending({ ids: [], history: true, plan: { token: 'idx-only', rows: [], skipped: 0, search: 'ready' } })
  const tree = nodes(h.render(h.api.PurgeDialog))
  await tree.filter(n => n.type === 'button').at(-1).props.onClick()
  assert.equal(h.api.store.pending.blocked, 'DSH 已同步搜索索引。')
})

test('page displays workspace tags, filters by query/status, sorts by size, and reacts to workspace archive updates', async () => {
  let scanCount = 0
  const entries = [
    archivedRow('s1', { title: 'Alpha chat', workspaceTitles: ['Workspace A'], sizeBytes: 100, updatedAt: 200 }),
    archivedRow('s2', { title: 'Beta chat', workspaceTitles: ['Workspace B'], sizeBytes: 5000, updatedAt: 100, resident: true }),
  ]
  const h = harness(async () => { scanCount++; return response(pageData(entries)) })
  let archivedIds = ['s1', 's2']
  const useWorkspaces = selector => selector({ archivedSessionIds: archivedIds })
  h.render(h.api.PurgePage, { useWorkspaces })
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  let tree = nodes(h.render(h.api.PurgePage, { useWorkspaces }))
  assert.ok(tree.some(n => n.props.className === 'dsh-pa-ws-tag' && n.children.includes('Workspace A')))
  // Sort by size puts s2 (5000 B) before s1 (100 B).
  const selects = tree.filter(n => n.type === 'select')
  selects[1].props.onChange({ target: { value: 'size' } })
  tree = nodes(h.render(h.api.PurgePage, { useWorkspaces }))
  const idsBySize = tree.filter(n => n.props.className === 'dsh-pa-row-id').map(n => n.children[0])
  assert.deepEqual(idsBySize, ['s2', 's1'])
  // Filter by status = resident shows only s2.
  selects[0].props.onChange({ target: { value: 'resident' } })
  tree = nodes(h.render(h.api.PurgePage, { useWorkspaces }))
  assert.deepEqual(tree.filter(n => n.props.className === 'dsh-pa-row-id').map(n => n.children[0]), ['s2'])
  // Search for unmatched query shows empty filter state with reset button.
  tree.find(n => n.type === 'input' && n.props.type === 'search').props.onChange({ target: { value: 'nomatch' } })
  tree = nodes(h.render(h.api.PurgePage, { useWorkspaces }))
  assert.ok(tree.some(n => n.children.includes('重置筛选')))
  // External archive set change triggers reload effect.
  archivedIds = ['s1']
  h.effects.length = 0
  const tokenBefore = h.state[5]
  h.render(h.api.PurgePage, { useWorkspaces })
  h.effects[2]()
  assert.equal(h.state[5], tokenBefore + 1)
  assert.equal(scanCount, 1)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(scanCount, 2)
})

test('filtered selections stay visible in the count and cannot open a hidden deletion batch', async () => {
  const rows = [archivedRow('a', { title: 'Alpha', sizeBytes: 1024 }),
    archivedRow('b', { title: 'Beta', sizeBytes: 2048, resident: true })]
  const calls = []
  const h = harness(async url => { calls.push(url); return response(pageData(rows)) })
  const page = () => nodes(h.render(h.api.PurgePage))
  const button = label => page().find(n => n.type === 'button' && n.children.includes(label))
  page()
  const cleanup = h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  button('全选').props.onClick()
  assert.ok(page().some(n => n.children.includes('已选日志共 3.0 KB')))
  assert.equal(page().filter(n => n.props['data-selected']).length, 2)
  page().find(n => n.props.type === 'search').props.onChange({ target: { value: 'Alpha' } })
  assert.equal(button('删除所选（2）').props.disabled, true)
  button('删除所选（2）').props.onClick()
  assert.equal(h.api.store.pending, null)
  assert.ok(page().some(n => n.props.role === 'status' && /1 条已选对话被筛选隐藏/.test(n.children[0])))
  button('重置筛选').props.onClick()
  assert.equal(button('删除所选（2）').props.disabled, false)
  button('删除所选（2）').props.onClick()
  assert.deepEqual([...h.api.store.pending.ids], ['a', 'b'])
  assert.deepEqual(calls, ['/dsh-purge-archived/scan'])
  cleanup()
})

test('missing-log cleanup targets visible eligible rows only, not hidden, busy or unsaved chats', async () => {
  const rows = [archivedRow('a', { title: 'Alpha', logFound: false }),
    archivedRow('b', { title: 'Beta', logFound: false }),
    archivedRow('c', { title: 'Alpha busy', logFound: false, live: true }),
    archivedRow('d', { title: 'Alpha idle', logFound: undefined, resident: true, unmaterialized: true })]
  const h = harness(async () => response(pageData(rows)))
  const page = () => nodes(h.render(h.api.PurgePage))
  page()
  const cleanup = h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(page().some(n => n.children.includes('清理无日志条目（2）')))
  page().find(n => n.props.type === 'search').props.onChange({ target: { value: 'Alpha' } })
  const filtered = page()
  assert.ok(filtered.some(n => n.children.includes('空闲 · 未写入磁盘')))
  filtered.find(n => n.children.includes('清理无日志条目（1）')).props.onClick()
  assert.deepEqual([...h.api.store.pending.ids], ['a'])
  cleanup()
})

test('review shows each chat and its action, then omits completed chats from a retry', async () => {
  const rows = [archivedRow('a', { title: 'Alpha' }), archivedRow('b', { title: 'Beta', resident: true }),
    archivedRow('c', { title: 'Gamma', logFound: false })]
  const h = harness(async () => response({ ok: false, results: [
    { sessionId: 'a', ok: true }, { sessionId: 'b', ok: false, code: 'SESSION_IN_USE' },
    { sessionId: 'c', ok: false, code: 'SESSION_IN_USE' },
  ] }))
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['a', 'b', 'c'], rows })
  const dialog = () => nodes(h.render(h.api.PurgeDialog))
  const actions = () => dialog().filter(n => n.type === 'li').map(n => nodes(n)
    .filter(child => ['strong', 'span', 'code'].includes(child.type)).map(child => child.children[0]))
  assert.deepEqual(actions(), [['Alpha', '立即删除', 'a'], ['Beta', '下次启动时删除', 'b'], ['Gamma', '仅清理登记', 'c']])
  await dialog().find(n => n.children.includes('确认删除')).props.onClick()
  assert.deepEqual(actions(), [['Beta', '下次启动时删除', 'b'], ['Gamma', '仅清理登记', 'c']])
})

test('a single missing log identifies the workspace, confirms records only, and announces completion', async () => {
  const h = harness(async () => response({ ok: true, results: [{ ok: true, sessionId: 'gone', reason: 'dangling' }] }))
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['gone'], rows: [archivedRow('gone', { title: 'Untitled', workspaceTitles: ['Project A'], logFound: false })] })
  const dialog = nodes(h.render(h.api.PurgeDialog))
  const identity = dialog.find(n => n.props.id === 'dsh-pa-identity')
  assert.ok(identity.children.includes('Project A'))
  assert.ok(nodes(identity).some(n => n.type === 'code' && n.children.includes('gone')))
  assert.ok(!dialog.some(n => n.children.includes('永久删除')))
  await dialog.find(n => n.children.includes('清理登记记录')).props.onClick()
  assert.equal(h.api.store.pending, null)
  h.effects.length = 0
  const receipt = nodes(h.render(h.api.PurgeDialog))
  assert.ok(receipt.some(n => n.props.role === 'status' && n.children.includes('已清理 1 条归档记录。')))
  const cleanup = h.effects[1]()
  assert.equal(h.timers.size, 1)
  cleanup()
  assert.equal(h.timers.size, 0)
})

test('changing the empty workspace clears the previous full removal opt-in', async () => {
  const h = harness()
  h.api.setPending({ ids: [], emptyWorkspaces: true, workspaces: [
    { id: 'one', eligible: true, canRemove: true }, { id: 'two', eligible: true, canRemove: true },
  ] })
  const dialog = () => nodes(h.render(h.api.PurgeDialog))
  const remove = () => dialog().find(n => n.props.type === 'checkbox')
  dialog()
  const cleanup = h.effects[0]()
  remove().props.onChange({ target: { checked: true } })
  assert.equal(remove().props.checked, true)
  dialog().filter(n => n.props.type === 'radio')[1].props.onChange()
  assert.equal(dialog().filter(n => n.props.type === 'radio')[1].props.checked, true)
  assert.equal(remove().props.checked, false)
  cleanup()
})

test('returning Back from workspace preview restores focus to cancel button', async () => {
  const d = workDialog([])
  let cancelFocused = 0
  d.change(true)
  await d.confirm()
  const previewTree = d.render()
  const cancelBtn = previewTree.find(n => n.type === 'button' && n.children.includes('上一步'))
  cancelBtn.props.ref.current = { focus: () => { cancelFocused++ } }
  d.h.effects.at(-1)()
  cancelBtn.props.onClick()
  d.h.effects.length = 0
  d.render()
  d.h.effects.at(-1)()
  assert.equal(cancelFocused, 1)
})

test('session context menu includes separator and trash icon for archived rows', () => {
  const h = harness()
  const menu = h.slots.get('sidebar.workspaces.session.menu.item').component
  const props = { useWorkspaces: selector => selector({ archivedSessionIds: ['x'] }), useMenuOpenState: () => [true, () => {}] }
  const tree = nodes(h.render(menu, { ...props, sessionId: 'x' }))
  assert.ok(tree.some(n => n.props.role === 'separator'))
  assert.ok(tree.some(n => n.props.role === 'menuitem' && nodes(n).some(c => c.type === 'svg')))
})

test('empty workspaces flow lists, previews, requires typed folder name, and removes workspace', async () => {
  const calls = []
  const h = harness(async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push({ url, body })
    if (url === '/dsh-purge-archived/scan') return response(pageData([]))
    if (url === '/dsh-purge-archived/empty-workspaces') {
      if (body.action === 'list') {
        return response({
          ok: true,
          workspaces: [
            { id: 'ws-bad', title: 'Residue WS', path: '/tmp/bad', name: 'bad', eligible: false, canRemove: false, code: 'WORKSPACE_RESIDUE' },
            { id: 'ws-1', title: 'Old Project', path: '/tmp/old-project', name: 'old-project', eligible: true, canRemove: true },
          ],
        })
      }
      if (body.action === 'preview') {
        return response({
          ok: true,
          token: 'ew-tok',
          preview: {
            id: 'ws-1', title: 'Old Project', path: '/tmp/old-project', name: 'old-project',
            files: 3, directories: 1, bytes: 120, git: false,
            ...(body.removeWorkspace ? { removeWorkspace: true } : {}),
          },
        })
      }
      if (body.action === 'clean') {
        return response({ ok: true, workspaceRemoved: body.removeWorkspace === true })
      }
    }
    throw new Error(`unexpected ${url}`)
  })
  h.render(h.api.PurgePage)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  const pageTree = nodes(h.render(h.api.PurgePage))
  const openBtn = pageTree.find(n => n.type === 'button' && n.children.includes('清理空工作区'))
  assert.ok(openBtn)
  assert.equal(openBtn.props.disabled, false)
  await openBtn.props.onClick()
  assert.equal(h.api.store.pending.emptyWorkspaces, true)
  assert.equal(h.api.store.pending.workspaces.length, 2)

  h.effects.length = 0
  h.render(h.api.PurgeDialog)
  h.effects[0]()
  let dialogTree = nodes(h.render(h.api.PurgeDialog))
  assert.ok(dialogTree.some(n => n.children.some(c => typeof c === 'string' && c.includes('检查已删除对话残留'))))
  const removeBox = dialogTree.find(n => n.type === 'input' && n.props.type === 'checkbox')
  assert.ok(removeBox)
  removeBox.props.onChange({ target: { checked: true } })
  dialogTree = nodes(h.render(h.api.PurgeDialog))
  const reviewBtn = dialogTree.filter(n => n.type === 'button').at(-1)
  assert.ok(reviewBtn.children.includes('核对文件范围'))
  await reviewBtn.props.onClick()

  dialogTree = nodes(h.render(h.api.PurgeDialog))
  const nameInput = dialogTree.find(n => n.type === 'input' && n.props.className === 'dsh-pa-name')
  assert.ok(nameInput)
  assert.equal(dialogTree.filter(n => n.type === 'button').at(-1).props.disabled, true)
  nameInput.props.onChange({ target: { value: 'old-project' } })
  dialogTree = nodes(h.render(h.api.PurgeDialog))
  const confirmBtn = dialogTree.filter(n => n.type === 'button').at(-1)
  assert.equal(confirmBtn.props.disabled, false)
  assert.ok(confirmBtn.children.includes('删除工作区'))
  await confirmBtn.props.onClick()

  const cleanCall = calls.find(c => c.body.action === 'clean')
  assert.deepEqual(cleanCall.body, {
    action: 'clean', workspaceId: 'ws-1', token: 'ew-tok', name: 'old-project', removeWorkspace: true,
  })
  assert.equal(h.api.store.pending.blocked, '已删除工作区目录及其全部文件，并移除工作区登记。')
})

test('empty workspaces shows empty notice when none are found', async () => {
  const h = harness(async (url, options) => {
    const body = JSON.parse(options.body)
    if (url === '/dsh-purge-archived/scan') return response(pageData([]))
    if (url === '/dsh-purge-archived/empty-workspaces' && body.action === 'list') {
      return response({ ok: true, workspaces: [] })
    }
    throw new Error(`unexpected ${url}`)
  })
  h.render(h.api.PurgePage)
  h.effects[0]()
  await new Promise(resolve => setImmediate(resolve))
  const pageTree = nodes(h.render(h.api.PurgePage))
  await pageTree.find(n => n.type === 'button' && n.children.includes('清理空工作区')).props.onClick()
  assert.equal(h.api.store.pending.blocked, '未发现无对话的空工作区。')
})

test('WORKSPACE_SHARED detail messages distinguish workspaces, orphan subagents, own subagents, and sessions', () => {
  const { api } = harness()
  assert.match(
    api.describeFailure({ code: 'WORKSPACE_SHARED', detail: { kind: 'workspaces', count: 1, workspaces: [{ id: 'w2', title: 'Alpha' }] } }),
    /Alpha.*目录重叠/,
  )
  assert.match(
    api.describeFailure({ code: 'WORKSPACE_SHARED', detail: { kind: 'orphan-subagents', orphanCount: 2 } }),
    /2 条.*孤立子代理.*检查已删除对话残留/,
  )
  assert.match(
    api.describeFailure({ code: 'WORKSPACE_SHARED', detail: { kind: 'own-subagents', ownSubagentCount: 3 } }),
    /3 条子代理.*清理空工作区/,
  )
  assert.match(
    api.describeFailure({ code: 'WORKSPACE_SHARED', detail: { kind: 'subagents', orphanCount: 2, ownSubagentCount: 1 } }),
    /2 条.*1 条/,
  )
  assert.match(
    api.describeFailure({ code: 'WORKSPACE_SHARED', detail: { kind: 'sessions', otherCount: 2, orphanCount: 1 } }, undefined, true),
    /2 条.*1 条/,
  )
})

test('orphan-subagents workspace preview failure offers one-click jump to history cleanup and displays orphan logs cleanly', async () => {
  const calls = []
  const h = harness(async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push([url, body])
    if (url.endsWith('/workspace-preview')) {
      return response({
        ok: false, code: 'WORKSPACE_SHARED',
        detail: { kind: 'orphan-subagents', orphanCount: 2, orphanIds: ['sub-1', 'sub-2'] },
      }, 409)
    }
    if (url.endsWith('/history') && body.action === 'preview') {
      return response({
        ok: true, token: 'orph-tok', search: 'disabled', skipped: 0, more: false,
        rows: [],
        orphans: [
          { id: 'd856e13a-c0bb-400f-904f-a3d98d700a32', origin: 'subagent', parentSession: 'session-parent', sizeBytes: 2048 },
          { id: 'ff39664b-18f1-483d-849e-b268d45c4989', origin: 'subagent', parentSession: 'session-parent', sizeBytes: 1024 },
        ],
      })
    }
    if (url.endsWith('/history') && body.action === 'clean') {
      return response({ ok: true, cleaned: 2, skipped: 0, failed: 0, search: 'disabled' })
    }
    throw new Error(`unexpected ${url}`)
  })
  h.api.store.deletionAvailable = true
  h.api.setPending({ ids: ['x'], rows: [workRow] })
  let tree = nodes(h.render(h.api.PurgeDialog))
  tree.find(n => n.type === 'input').props.onChange({ target: { checked: true } })
  tree = nodes(h.render(h.api.PurgeDialog))
  await tree.filter(n => n.type === 'button').at(-1).props.onClick()

  tree = nodes(h.render(h.api.PurgeDialog))
  const errNode = tree.find(n => n.props.className === 'dsh-pa-error')
  assert.match(errNode.children[0], /2 条.*孤立子代理/)
  const jumpBtn = tree.find(n => n.type === 'button' && n.props.className === 'dsh-pa-inline-btn')
  assert.ok(jumpBtn && jumpBtn.children.includes('检查已删除对话残留'))
  jumpBtn.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(h.api.store.pending.history, true)

  h.state.length = 0
  tree = nodes(h.render(h.api.PurgeDialog))
  const desc = tree.find(n => n.props.id === 'dsh-pa-dialog-description')
  assert.match(desc.children[0], /发现 2 条父对话已删除的孤立子代理/)
  assert.doesNotMatch(desc.children[0], /确认缺失的对话 0 条/)
  assert.ok(tree.some(n => n.children.some(c => typeof c === 'string' && c.includes('d856e13a-c0bb-400f-904f-a3d98d700a32'))))
  const cleanBtn = tree.filter(n => n.type === 'button').at(-1)
  assert.ok(cleanBtn.children.includes('清理已核对的残留'))
  await cleanBtn.props.onClick()
  assert.match(h.api.store.pending.blocked, /已清理 2 条/)
})
