import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Snowfall, cardLedges } from './snowfall'

// jsdom has no canvas, so a stand-in 2D context records what is drawn.
const drawImage = vi.fn()
let frames: FrameRequestCallback[] = []
const cancelAnimationFrame = vi.fn()

beforeEach(() => {
  drawImage.mockClear()
  cancelAnimationFrame.mockClear()
  frames = []
  const context = new Proxy(
    { drawImage },
    {
      get: (target, key) =>
        key in target
          ? target[key as keyof typeof target]
          : key === 'createRadialGradient'
            ? () => ({ addColorStop: () => {} })
            : () => {},
      set: () => true,
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  )
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame)
  // The page clock starts at 0, as at the start of a launch.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function settleLaunch() {
  act(() => {
    vi.advanceTimersByTime(3000)
  })
}

function runFrame(time: number) {
  const next = frames.shift()
  next?.(time)
  return Boolean(next)
}

describe('Snowfall', () => {
  it('waits for the launch to settle before it starts', () => {
    render(<Snowfall dark />)
    act(() => {
      vi.advanceTimersByTime(2999)
    })
    expect(frames).toHaveLength(0)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(frames).toHaveLength(1)
  })

  it('starts at once when turned on after the launch', () => {
    settleLaunch()
    render(<Snowfall dark />)
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(frames).toHaveLength(1)
  })

  it('keeps falling until it unmounts', () => {
    const { unmount } = render(<Snowfall dark />)
    settleLaunch()
    expect(runFrame(1000)).toBe(true)
    expect(drawImage).toHaveBeenCalled()
    // Each frame asks for the next one.
    expect(runFrame(1016)).toBe(true)
    expect(frames).toHaveLength(1)
    unmount()
    expect(cancelAnimationFrame).toHaveBeenCalled()
  })

  it('stills when reduced motion is turned on while it falls', () => {
    const query = Object.assign(new EventTarget(), { matches: false })
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => query),
    )
    render(<Snowfall dark={false} />)
    settleLaunch()
    expect(runFrame(1000)).toBe(true)
    expect(frames).toHaveLength(1)

    query.matches = true
    act(() => {
      query.dispatchEvent(new Event('change'))
    })
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(cancelAnimationFrame).toHaveBeenCalled()
    // One still frame from the restarted scene, then nothing more.
    frames = frames.slice(-1)
    drawImage.mockClear()
    expect(runFrame(2000)).toBe(true)
    expect(drawImage).toHaveBeenCalled()
    expect(frames).toHaveLength(0)
  })
})

describe('cardLedges', () => {
  it('lets snow rest only on cells that draw a surface', () => {
    document.body.innerHTML = `
      <div class="inset-group" style="background-color: rgb(30, 40, 60)"></div>
      <div class="inset-group" style="background: none"></div>`
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(16, 200, 358, 120),
    )
    expect(cardLedges()).toEqual([{ left: 16, right: 374, top: 200 }])
  })
})
