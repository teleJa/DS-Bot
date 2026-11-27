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
    const fallback = () => {
      if (generation !== request) return
      cancel()
      if (revision() === navigation && current() === from) sheet(changes)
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
    // Prepare the tab in its owning session. Switching first would strand the
    // reader outside the group if the member's column never becomes ready.
    const attempt = () => {
      if (revision() !== navigation || current() !== from) { cancel(); return }
      const column = sidebar()
      if (!canOpen()) { fallback(); return }
      try {
        if (from === sessionId) column.openResource(address)
        else {
          column.openResourceIn(sessionId, address)
          if (!column.tabsIn(sessionId).some(tab => tab.contentId === address)) return
          navigate(sessionId)
        }
        cancel()
        return
      } catch { /* The session's column may still be mounting. */ }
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
