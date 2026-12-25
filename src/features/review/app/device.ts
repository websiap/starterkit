/** The kind of device in words an admin knows (`Android · Chrome`), from the browser's user agent. Only this is sent, not the user agent. */
export function deviceName(userAgent: string): string {
  const system = /iPhone|iPad|iPod/.test(userAgent) ? 'iPhone/iPad' : /Android/.test(userAgent) ? 'Android' : /Windows/.test(userAgent) ? 'Windows' : /Mac OS X/.test(userAgent) ? 'Mac' : /Linux/.test(userAgent) ? 'Linux' : 'Perangkat lain'
  const browser = /SamsungBrowser/.test(userAgent) ? 'Samsung Internet' : /EdgA?\//.test(userAgent) ? 'Edge' : /OPR\/|Opera/.test(userAgent) ? 'Opera' : /Firefox|FxiOS/.test(userAgent) ? 'Firefox'
    : /Chrome|CriOS/.test(userAgent) ? 'Chrome' : /Safari/.test(userAgent) ? 'Safari' : 'peramban lain'
  return `${system} · ${browser}`
}
