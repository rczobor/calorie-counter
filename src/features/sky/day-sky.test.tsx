import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DaySky, SkyClock, useStatusBarColors } from './day-sky'
import { SKY_STATUS_BAR } from './sky'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  const root = document.documentElement
  root.className = ''
  delete root.dataset.sky
  root.style.removeProperty('--sky-progress')
  document.head.innerHTML = ''
})

function at(time: string) {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date(time))
}

describe('SkyClock', () => {
  it('turns the sky as the hours pass while the app stays open', () => {
    at('2026-07-01T16:59:30')
    render(<SkyClock />)
    expect(document.documentElement.dataset.sky).toBe('day')

    act(() => vi.advanceTimersByTime(60_000))
    expect(document.documentElement.dataset.sky).toBe('dusk')
  })
})

describe('useStatusBarColors', () => {
  it("paints the bar with this hour's sky in the app's own theme", async () => {
    at('2026-07-01T22:00:00')
    document.documentElement.classList.add('dark')
    const early = document.createElement('meta')
    early.dataset.skyStatusBar = ''
    document.head.append(early)

    const { result } = renderHook(() => useStatusBarColors())
    const night = SKY_STATUS_BAR.night.dark
    expect(result.current).toEqual({ light: night, dark: night })
    // The sky script's early tag gives way once the theme is known.
    expect(document.querySelector('meta[data-sky-status-bar]')).toBeNull()

    // The theme class is watched by a MutationObserver, which reports after
    // the current task.
    await act(async () => document.documentElement.classList.remove('dark'))
    const light = SKY_STATUS_BAR.night.light
    expect(result.current).toEqual({ light, dark: light })
  })
})

describe('DaySky', () => {
  it('ends in a snowbank under clouds in winter', () => {
    at('2026-12-06T12:00:00')
    const { container } = render(<DaySky className="sky-today" />)
    const sky = container.querySelector('.day-sky.sky-today')
    expect(sky?.getAttribute('aria-hidden')).toBe('true')
    expect(sky?.querySelector('.winter-clouds')).not.toBeNull()
    expect(sky?.querySelector('path')?.getAttribute('d')).toMatch(/^M0 14/)
  })

  it('ends in a plain curved horizon out of season', () => {
    at('2026-07-01T12:00:00')
    const { container } = render(<DaySky />)
    expect(container.querySelector('.winter-clouds')).toBeNull()
    expect(container.querySelector('path')?.getAttribute('d')).toMatch(/^M0 30/)
  })
})
