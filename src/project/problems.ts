/** Older builds stored repair history in the warnings array. Keep it in the file, out of Fix. */
export function activeWarnings(warnings: string[] = [], logs: { level: string; message: string }[] = []): string[] {
  return [...new Set([
    ...warnings.filter((w) => !/^(Fixed before the first run|Reviewed and fixed): /.test(w)),
    ...logs.filter((l) => l.level !== 'log').map((l) => l.message),
  ].filter(Boolean))];
}
