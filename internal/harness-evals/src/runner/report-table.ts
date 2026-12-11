/**
 * Rows as a terminal table, each column padded to its widest cell; the first row is the heading.
 *
 * Output shape: `HARNESS     OUTCOME\ngemini-cli  passed`
 */
export function renderAlignedTable (tableRows: readonly (readonly string[])[]): string {
  const columnWidths = tableRows[0].map((_heading, columnIndex) => Math.max(...tableRows.map((tableRow) => tableRow[columnIndex].length)));
  return tableRows
    .map((tableRow) => tableRow.map((cell, columnIndex) => cell.padEnd(columnWidths[columnIndex])).join("  ").trimEnd())
    .join("\n");
}
