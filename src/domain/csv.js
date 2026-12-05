// Descarga de CSV (con BOM para que Excel respete tildes). Solo genera un archivo local.
const esc = (v) => {
  if (v == null) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (headers, rows) => [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n')
export function downloadCsv(filename, headers, rows) {
  const blob = new Blob(['\uFEFF' + toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' })
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename })
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
