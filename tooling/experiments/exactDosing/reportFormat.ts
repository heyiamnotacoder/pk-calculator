/** Markdown formatting for the experiment tables printed by run.ts. */
export const fmt = (x: number | null | undefined, digits = 3) =>
  x === null || x === undefined || !Number.isFinite(x)
    ? '—'
    : Number(x.toPrecision(digits)).toString();
export const pct = (x: number | null | undefined) =>
  x === null || x === undefined || !Number.isFinite(x)
    ? '—'
    : `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
const row = (cells: readonly (string | number)[]) => `| ${cells.join(' | ')} |`;
export const table = (header: readonly string[], rows: readonly (readonly (string | number)[])[]) =>
  [row(header), row(header.map(() => '---')), ...rows.map(row)].join('\n');

export function section(title: string, body: string) {
  console.log(`\n### ${title}\n\n${body}`);
}
