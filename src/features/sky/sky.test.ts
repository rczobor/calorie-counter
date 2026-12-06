import { afterEach, describe, expect, it, vi } from 'vitest'

import { SKY_STATUS_BAR, dayPart, skyAt, skyScript } from './sky'

describe('skyAt', () => {
  it('names the hour of the sky', () => {
    expect(skyAt(4.99).phase).toBe('night')
    expect(skyAt(5).phase).toBe('dawn')
    expect(skyAt(8).phase).toBe('day')
    expect(skyAt(17).phase).toBe('dusk')
    expect(skyAt(20).phase).toBe('night')
  })

  it('carries the sun from one end of its arc to the other by day', () => {
    expect(skyAt(5).progress).toBe(0)
    expect(skyAt(12.5).progress).toBe(0.5)
    expect(skyAt(19.99).progress).toBeLessThan(1)
  })

  it('carries the moon across midnight without starting over', () => {
    expect(skyAt(20).progress).toBe(0)
    expect(skyAt(23).progress).toBeLessThan(skyAt(1).progress)
    expect(skyAt(4.99).progress).toBeLessThan(1)
  })
})

describe('dayPart', () => {
  it('marks a meal by when it was logged', () => {
    expect(dayPart(7.83)).toBe('dawn')
    expect(dayPart(10.5)).toBe('morning')
    expect(dayPart(13)).toBe('midday')
    expect(dayPart(16)).toBe('afternoon')
    expect(dayPart(19.33)).toBe('dusk')
    expect(dayPart(20.75)).toBe('night')
    expect(dayPart(2)).toBe('night')
  })
})

describe('the sky script', () => {
  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
    document.head.innerHTML = ''
  })

  function run(time: string, theme: string) {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`2026-06-01T${time}:00`))
    document.head.innerHTML =
      '<meta name="theme-color" content="#174f98" media="(prefers-color-scheme: light)">'
    window.localStorage.setItem('theme', theme)
    // The script is source text, as the root document inlines it.
    new Function(skyScript)()
    return document
      .querySelector('meta[name="theme-color"]')
      ?.getAttribute('content')
  }

  it('sets the hour and paints the status bar before React runs', () => {
    expect(run('06:30', 'light')).toBe(SKY_STATUS_BAR.dawn.light)
    expect(document.documentElement.dataset.sky).toBe('dawn')
    expect(run('22:00', 'dark')).toBe(SKY_STATUS_BAR.night.dark)
    expect(document.documentElement.dataset.sky).toBe('night')
  })
})
