// Customers type their own names and addresses, so a cell starting like a formula is neutralised
// before a spreadsheet can run it. Plain numbers and phone numbers are left as they are.
function cell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s.]+$/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Browser only. The BOM makes Excel read Hindi text correctly; leave it out ({ bom: false }) for a file another system reads. */
export function downloadCsv(filename: string, headers: string[], rows: unknown[][], options: { bom?: boolean } = {}): void {
  const content = (options.bom === false ? "" : "\uFEFF") + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
