import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScrollHint } from './scroll-hint'

/** Tells the hint whether its target is in sight, as a browser would. */
let tell: (inSight: boolean) => void = () => {}

/** An observer the test speaks for: jsdom lays nothing out. */
class Observer {
  constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
    tell = (inSight) => act(() => callback([{ isIntersecting: inSight }]))
  }
  observe = vi.fn()
  disconnect = vi.fn()
}

/** The targets on the page, taken away after each test. */
const targets: HTMLElement[] = []

afterEach(() => {
  vi.unstubAllGlobals()
  targets.splice(0).forEach((element) => element.remove())
})

/** A target with a field to type in, after a button. */
function target(): HTMLElement {
  const element = document.createElement('li')
  element.innerHTML = '<button>Remove</button><input aria-label="Name" />'
  document.body.append(element)
  targets.push(element)
  return element
}

describe('ScrollHint', () => {
  it('shows nothing while it does not know, nor when the target is in sight', () => {
    vi.stubGlobal('IntersectionObserver', Observer)
    const onDone = vi.fn()
    render(<ScrollHint target={target()} label="Set up Codex 1 below" onDone={onDone} />)
    expect(screen.queryByRole('button', { name: /Set up/ })).not.toBeInTheDocument()

    tell(true)

    expect(onDone).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Set up/ })).not.toBeInTheDocument()
  })

  it('points down while the target is out of sight, and takes the user to its field', async () => {
    vi.stubGlobal('IntersectionObserver', Observer)
    const onDone = vi.fn()
    const row = target()
    render(<ScrollHint target={row} label="Set up Codex 1 below" onDone={onDone} />)

    tell(false)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Set up Codex 1 below' }))

    expect(row.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    expect(row.querySelector('input')).toHaveFocus()
    expect(onDone).toHaveBeenCalled()
  })

  it('is done when the user comes to the target on their own', () => {
    vi.stubGlobal('IntersectionObserver', Observer)
    const onDone = vi.fn()
    render(<ScrollHint target={target()} label="Set up Codex 1 below" onDone={onDone} />)
    tell(false)
    expect(screen.getByRole('button', { name: 'Set up Codex 1 below' })).toBeInTheDocument()

    tell(true)

    expect(onDone).toHaveBeenCalled()
  })

  it('shows nothing without a target', () => {
    render(<ScrollHint target={null} label="Set up Codex 1 below" onDone={vi.fn()} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
