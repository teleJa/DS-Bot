async function readChanges(kind, { sessionId, seq }, index, signal) {
  const query = new URLSearchParams({ sessionId, seq: String(seq) })
  if (index !== undefined) query.set('index', String(index))
  const response = await fetch(`api/changes.${kind}?${query}`, { signal })
  if (!response.ok) throw new Error(response.status === 404 ? 'These changes are no longer available' : `HTTP ${response.status}`)
  return response.json()
}

export function changesActions({ current, listed, navigate, revision, sidebar, retain, available, sheet, notice }) {
  let timer
  let timeout
  let reference
  let generation = 0
  function cancel() {
    clearInterval(timer)
    clearTimeout(timeout)
    reference?.release()
    reference = undefined
    generation++
  }
  async function openChanges(changes) {
    if (!changes?.sessionId || typeof changes.sessionId !== 'string' || !Number.isInteger(changes.seq) || !Number.isInteger(changes.turn)) return
    cancel()
    const request = generation
    const from = current()
    const navigation = revision()
    const { sessionId } = changes
    const canOpen = () => listed(sessionId) && typeof sidebar()?.openResource === 'function'
    if (!from || !canOpen()) { sheet(changes); return }
    let navigating = false
    const fallback = () => {
      if (generation !== request) return
      cancel()
      const main = current()
      if (revision() !== navigation || (main && main !== from && main !== sessionId)) return
      if (navigating) navigate(from)
      sheet(changes)
    }
    timeout = setTimeout(fallback, 6000)
    let exists = false
    try { exists = await available(changes) } catch { /* the host no longer serves this turn */ }
    if (request !== generation) return
    if (revision() !== navigation || current() !== from) { cancel(); return }
    if (!canOpen()) { fallback(); return }
    if (!exists) { cancel(); notice(); return }
    if (from !== sessionId && retain) {
      try {
        reference = retain(sessionId)
        reference?.ready.catch(fallback)
      } catch { fallback(); return }
    }
    const address = `dsh-resource://changes-review/session/${encodeURIComponent(sessionId)}/${changes.seq}/${changes.turn}`
    // The member's first sidebar store is adopted when its view mounts.
    if (from !== sessionId) {
      navigating = true
      try { navigate(sessionId) } catch { fallback(); return }
    }
    const attempt = () => {
      const main = current()
      if (revision() !== navigation || (main && main !== from && main !== sessionId)) { cancel(); return }
      if (!canOpen()) { fallback(); return }
      const column = sidebar()
      if (main !== sessionId || (column.mounted && column.mounted.getSnapshot() !== sessionId)) return
      try {
        column.openResource(address)
        if (!navigating || column.tabsIn(sessionId).some(tab => tab.contentId === address)) cancel()
      } catch { /* The sidebar can name a session before its store is adopted. */ }
    }
    timer = setInterval(attempt, 100)
    attempt()
  }
  return {
    cancel, openChanges,
    closeChanges: () => { cancel(); sheet(null) },
    changesSummary: (changes, signal) => readChanges('summary', changes, undefined, signal),
    changesDiff: (changes, index, signal) => readChanges('diff', changes, index, signal),
  }
}
