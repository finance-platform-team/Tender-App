export type Theme = 'light' | 'dark'
const KEY = 'tender-app.theme'

export function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* storage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'dark') root.setAttribute('data-theme', 'dark')
  else root.removeAttribute('data-theme')
}

export function saveTheme(theme: Theme) {
  applyTheme(theme)
  try { localStorage.setItem(KEY, theme) } catch { /* storage unavailable */ }
}
