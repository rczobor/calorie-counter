import { afterEach, describe, expect, it, vi } from 'vitest'

import { SKY_STATUS_BAR, dayPart, skyAt, skyScript } from './sky'

describe('skyAt', () => {
  it('names the hour of the sky', () => {
    expect(skyAt(4.99)).toBe('night')
    expect(skyAt(5)).toBe('dawn')
    expect(skyAt(8)).toBe('day')
    expect(skyAt(17)).toBe('dusk')
    expect(skyAt(20)).toBe('night')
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
    document.documentElement.className = ''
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
    expect(run('06:30', 'light')).toBe(SKY_STATUS_BAR.light.dawn)
    expect(document.documentElement.dataset.sky).toBe('dawn')
    expect(run('22:00', 'light')).toBe(SKY_STATUS_BAR.light.night)
    expect(document.documentElement.dataset.sky).toBe('night')
  })

  it("paints the dark theme's status bar as night at any hour", () => {
    expect(run('12:00', 'dark')).toBe(SKY_STATUS_BAR.dark)
  })

  it("paints the status bar in the overcast sky's grey while it snows", () => {
    document.documentElement.classList.add('winter')
    expect(run('12:00', 'light')).toBe(SKY_STATUS_BAR.winter.day)
    expect(run('12:00', 'dark')).toBe(SKY_STATUS_BAR.dark)
  })
})
