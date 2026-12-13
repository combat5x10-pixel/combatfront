// Node test reporter used by scripts/test.mjs: sums the durations of each
// file's top-level tests and writes one JSON object {file: milliseconds}.
export default async function* fileDurations(source) {
  const durations = {}
  for await (const event of source) {
    if ((event.type !== 'test:pass' && event.type !== 'test:fail') || event.data.nesting !== 0 || !event.data.file) continue
    durations[event.data.file] = (durations[event.data.file] ?? 0) + (event.data.details?.duration_ms ?? 0)
  }
  yield JSON.stringify(durations)
}
