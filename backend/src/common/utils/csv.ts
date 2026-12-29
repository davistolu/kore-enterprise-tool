export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | Date | null | undefined;
}

/** Spreadsheets run cells that start with these characters as formulas, so they are prefixed with an apostrophe. */
function cell(v: string | number | Date | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  let s = v instanceof Date ? v.toISOString() : v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => cell(c.header)), ...rows.map((r) => columns.map((c) => cell(c.value(r))))];
  // The byte order mark makes Excel read accented names correctly.
  return `\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`;
}
