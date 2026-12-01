import { expect, it } from 'vitest'
import {
  checkPage,
  designSystemStylesheet,
  localTokensCss,
  parseTokens,
} from './design-system'

const CSS = `@import 'tailwindcss';
@import '@fontsource-variable/inter/opsz.css';

@custom-variant dark (&:is(.dark *));

:root {
  /* The page. */
  --background: oklch(0.96 0.01 286);
  --glass-shadow: oklch(0.17 0.004 286 / 10%);
  --segment-shadow:
    0 0 0 1px oklch(0 0 0 / 9%), 0 1px 2px oklch(0 0 0 / 8%);
  --radius: 1.125rem;
}

.dark {
  --background: oklch(
    0.15 0.03 262
  );
}

.dark .elevated {
  --background: oklch(0.23 0 286);
}

@theme {
  --font-sans: 'Inter Variable', sans-serif;
  --text-body: 1.0625rem;
  --text-body--line-height: 1.375rem;
  --text-body--letter-spacing: -0.011em;
  --text-display: 3.5rem;
  --text-display--line-height: 1;
  --text-display--font-weight: 700;
  --text-base: 1.0625rem;
  --text-base--line-height: 1.375rem;
  --text-lg: 1.25rem;
  --text-lg--line-height: 1.5625rem;
}

@theme inline {
  --color-background: var(--background);
  --radius-md: 0.625rem;
  --radius-xl: var(--radius);
}
`

const USAGE = Object.fromEntries(
  [
    'background',
    'glass-shadow',
    'segment-shadow',
    'radius',
    'radius-md',
    'radius-xl',
    'type:body',
    'type:display',
    'type:text-lg',
    ...[1, 2, 3, 4, 5, 6, 8].map((step) => `space-${step}`),
  ].map((name) => [name, `Where ${name} is used.`]),
)

it('reads tokens per theme and sorts them into families', () => {
  const tokens = parseTokens(CSS, USAGE)

  expect(tokens.color).toEqual([
    {
      name: 'background',
      value: { light: 'oklch(0.96 0.01 286)', dark: 'oklch(0.15 0.03 262)' },
      usage: 'Where background is used.',
    },
    // A colour named like a shadow stays a colour.
    {
      name: 'glass-shadow',
      value: 'oklch(0.17 0.004 286 / 10%)',
      usage: 'Where glass-shadow is used.',
    },
  ])
  expect(tokens.shadow.map((token) => token.value)).toEqual([
    '0 0 0 1px oklch(0 0 0 / 9%), 0 1px 2px oklch(0 0 0 / 8%)',
  ])
  // `var(--radius)` becomes its literal value, and the scale is ordered.
  expect(tokens.radius.map((token) => [token.name, token.value])).toEqual([
    ['radius-md', '0.625rem'],
    ['radius', '1.125rem'],
    ['radius-xl', '1.125rem'],
  ])
})

it('names the type scale and keeps only the Tailwind steps without a named equal', () => {
  const [named, between] = parseTokens(CSS, USAGE).typeGroups

  expect(named.styles).toMatchObject([
    {
      name: 'body',
      fontSize: '1.0625rem',
      lineHeight: '1.375rem',
      fontWeight: 400,
    },
    { name: 'display', lineHeight: 1, letterSpacing: '0em', fontWeight: 700 },
  ])
  // `base` equals `body`, so only `lg` is listed.
  expect(between.styles.map((style) => style.name)).toEqual(['text-lg'])
})

it('refuses a token without a usage note', () => {
  expect(() =>
    parseTokens(CSS, { ...USAGE, background: '', 'type:body': '' }),
  ).toThrow('design-system/usage.json has no note for: background, type:body')
})

it('refuses a token that only the dark theme sets', () => {
  const css = CSS.replace('.dark {', '.dark {\n  --night-only: oklch(0 0 0);')

  expect(() => parseTokens(css, USAGE)).toThrow(
    '--night-only is set only in .dark',
  )
})

it('hands the tokens to tokens.json and themes by attribute in the stylesheet', () => {
  const css = designSystemStylesheet(CSS, ['../../../src'])

  expect(css).not.toContain('--radius: 1.125rem')
  expect(css).not.toContain('fontsource')
  expect(css).not.toMatch(/\.dark\b/)
  expect(css).toContain("@import 'tailwindcss' source(none);")
  expect(css).toContain('@source "../../../src";')
  expect(css).toContain('@custom-variant dark (&:is([data-theme="dark"] *));')
  // Scoped overrides stay, re-keyed.
  expect(css).toContain('[data-theme="dark"] .elevated {')
  expect(css).toContain('--text-body: 1.0625rem')
})

it('writes the local stand-in for the compiled tokens', () => {
  const css = localTokensCss(parseTokens(CSS, USAGE), [])

  expect(css).toContain(
    ':root, [data-theme="light"] {\n  --background: oklch(0.96 0.01 286);',
  )
  expect(css).toContain(
    '[data-theme="dark"] {\n  --background: oklch(0.15 0.03 262);\n}',
  )
  expect(css).toContain('--space-4: 1rem;')
  expect(css).toContain("--font-sans: 'Inter Variable', sans-serif;")
})

it('wraps a preview body in a themed document that preloads the bundle', () => {
  const page = checkPage(
    '<!-- @dsCard group="Actions" height=88 -->\n<html><head><style>p{margin:0}</style></head><body><div id="root"></div></body></html>',
    'dark',
  )

  expect(page).toContain('<html lang="en" data-theme="dark">')
  expect(page).toContain('<style>p{margin:0}</style>')
  expect(page).toContain('<body><div id="root"></div></body>')
  expect(page.indexOf('react.production.min.js')).toBeLessThan(
    page.indexOf('components/bundle.js'),
  )
})
