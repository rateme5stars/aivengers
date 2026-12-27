import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

/** A colour of the app's theme as red, green and blue: the terminal takes no other way to write one. */
function themeColor(name: string, alpha = 1): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return '#888888'
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  context.fillRect(0, 0, 1, 1)
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

/** The colours of the terminal, from the theme of the app as it is now. */
function readTheme(): ITheme {
  return {
    background: themeColor('--background'),
    foreground: themeColor('--foreground'),
    cursor: themeColor('--foreground'),
    cursorAccent: themeColor('--background'),
    selectionBackground: themeColor('--primary', 0.3)
  }
}

/**
 * One terminal of the session on screen: what its shell wrote so far, then
 * what it writes, and what the user types goes to the shell. It fills its
 * box, and tells the shell the size it shows.
 */
export function TerminalView({
  session,
  terminal
}: {
  /** The id of the session the terminal is of. */
  session: string
  /** The id of the terminal. */
  terminal: string
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const place = box.current
    if (place === null) return
    const screen = new Xterm({
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: readTheme()
    })
    const fit = new FitAddon()
    screen.loadAddon(fit)
    screen.open(place)

    const fitToBox = (): void => {
      // A box that is not laid out has no size to fit.
      if (place.offsetWidth === 0 || place.offsetHeight === 0) return
      fit.fit()
      void window.api.resizeTerminal(session, terminal, screen.cols, screen.rows).catch(() => {})
    }
    const sizes = new ResizeObserver(fitToBox)
    sizes.observe(place)

    // What the shell wrote before this view: the main process answers in the order it
    // sends, so what comes before the answer is in the answer already.
    let caughtUp = false
    const stopListening = window.api.onTerminal((ofSession, id, event) => {
      if (ofSession !== session || id !== terminal || event.kind !== 'data') return
      if (caughtUp) screen.write(event.text)
    })
    void window.api
      .readTerminalOutput(session, terminal)
      .then((written) => screen.write(written))
      .catch(() => {})
      .finally(() => {
        caughtUp = true
      })

    const typed = screen.onData((text) => {
      void window.api.writeToTerminal(session, terminal, text).catch(() => {})
    })
    // The terminal follows the theme of the app when it changes.
    const themes = new MutationObserver(() => (screen.options.theme = readTheme()))
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    fitToBox()
    screen.focus()
    return () => {
      themes.disconnect()
      sizes.disconnect()
      stopListening()
      typed.dispose()
      screen.dispose()
    }
  }, [session, terminal])

  return <div ref={box} className="min-h-0 min-w-0 flex-1 overflow-hidden px-3 py-2" />
}
