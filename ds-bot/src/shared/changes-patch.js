// Render the service's recorded hunks without re-reading or recomputing files.
export function changesPatch(diff) {
  if (diff.kind !== 'text') return ''
  const lines = [`--- ${diff.before ? `a/${diff.display}` : '/dev/null'}`, `+++ ${diff.after ? `b/${diff.display}` : '/dev/null'}`]
  for (const hunk of diff.hunks) {
    lines.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`)
    for (const line of hunk.lines) lines.push(line)
  }
  const patch = lines.join('\n')
  const fence = '`'.repeat((patch.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length + 1), 3))
  return `${fence}diff\n${patch}\n${fence}`
}
