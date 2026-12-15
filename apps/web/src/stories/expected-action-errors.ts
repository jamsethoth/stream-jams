/**
 * Lets a story show an expected action error under `--failOnConsole`: drops only the shared
 * builder's `[reference] summary` console line for the given summaries. Use as a story `beforeEach`.
 */
export function allowActionErrorLogs(...summaries: readonly string[]): () => void {
  const reportError = console.error;
  console.error = (...args: unknown[]) => {
    const summary = typeof args[0] === "string" ? /^\[[A-Za-z0-9_-]+\] (.+)$/u.exec(args[0])?.[1] : undefined;
    if (summary === undefined || !summaries.includes(summary)) reportError(...args);
  };
  return () => { console.error = reportError; };
}
