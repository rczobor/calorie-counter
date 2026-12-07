import { useEffect, useId, useRef, useState } from 'react'

// How far in from the rim the glass bends what is behind it, how far it moves
// it at the rim itself, and the light blur left over the bent picture.
const BEZEL = 20
const SHIFT = 8
const BLUR = 4

type Slab = { width: number; height: number; radius: number }

/** The picture a displacement filter reads: red moves the backdrop sideways
 * and green vertically, mid grey leaves it alone. Each edge pulls its rim
 * inwards, and a blurred grey slab clears the middle, so the bend fades out
 * BEZEL pixels in. */
function displacementMap({ width, height, radius }: Slab) {
  const cap = Math.max(radius, BEZEL) / width
  const inset = BEZEL / 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<linearGradient id="x">
<stop offset="0" stop-color="#f00"/><stop offset="${cap}" stop-color="#800000"/>
<stop offset="${1 - cap}" stop-color="#800000"/><stop offset="1" stop-color="#000"/>
</linearGradient>
<linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="#0f0"/><stop offset="1" stop-color="#000"/></linearGradient>
<filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${BEZEL / 4}"/></filter>
<rect width="100%" height="100%" fill="url(#x)"/>
<rect width="100%" height="100%" fill="url(#y)" style="mix-blend-mode:screen"/>
<rect x="${inset}" y="${inset}" width="${width - BEZEL}" height="${height - BEZEL}" rx="${Math.max(radius - inset, 0)}" fill="#808000" filter="url(#soft)"/>
</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** Only Chromium runs an SVG filter over a backdrop. Other browsers accept
 * the same CSS without drawing it, so the check is for the browser: only
 * Chromium has `userAgentData`. */
function bendsBackdrop() {
  return (
    'userAgentData' in navigator && CSS.supports('backdrop-filter', 'url(#a)')
  )
}

/** Put inside a `glass` surface to make its rim bend what is behind it, like
 * thick glass. Does nothing where the browser cannot; the surface then keeps
 * its plain blur. */
export function Refraction() {
  const id = useId()
  const svg = useRef<SVGSVGElement>(null)
  const [slab, setSlab] = useState<Slab>()

  useEffect(() => {
    const glass = svg.current?.parentElement
    if (!glass || !bendsBackdrop()) return
    const observer = new ResizeObserver(() => {
      const width = glass.offsetWidth
      const height = glass.offsetHeight
      // `rounded-full` computes to a huge radius; a pill's is half its height.
      const radius = Math.min(
        parseFloat(getComputedStyle(glass).borderTopLeftRadius) || 0,
        width / 2,
        height / 2,
      )
      setSlab({ width, height, radius })
    })
    observer.observe(glass)
    glass.style.setProperty('--glass-lens', `url(#${id}) blur(${BLUR}px)`)
    return () => {
      observer.disconnect()
      glass.style.removeProperty('--glass-lens')
    }
  }, [id])

  return (
    <svg ref={svg} aria-hidden="true" className="absolute size-0">
      {slab ? (
        <filter
          id={id}
          x="0"
          y="0"
          width={slab.width}
          height={slab.height}
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={displacementMap(slab)}
            width={slab.width}
            height={slab.height}
            result="map"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={SHIFT * 2}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      ) : null}
    </svg>
  )
}
