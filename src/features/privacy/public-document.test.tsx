// @vitest-environment node
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PrivacyNotice } from './privacy-notice'
import { Support } from './support'
import { Terms } from './terms'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

// The build prerenders these with no browser, so they read without JavaScript
// (docs/adr/0002-prerender-public-documents.md).
describe('public documents', () => {
  it.each([
    ['privacy notice', PrivacyNotice, 'Health data'],
    ['terms', Terms, 'They are not medical advice.'],
    ['support', Support, 'Disconnect an assistant'],
  ])('renders the %s and its contact on the server', (_, Page, text) => {
    const html = renderToStaticMarkup(<Page />)
    expect(html).toContain(text)
    expect(html).toContain('href="mailto:czobor94@gmail.com"')
  })

  // The browser's region picks the date format, so a formatted date here would
  // not match what the browser renders while hydrating.
  it.each([
    ['privacy notice', PrivacyNotice],
    ['terms', Terms],
  ])('keeps the %s date ISO on the server', (_, Page) => {
    expect(renderToStaticMarkup(<Page />)).toMatch(
      /Last updated \d{4}-\d{2}-\d{2}</,
    )
  })

  it('links support to the privacy notice and terms', () => {
    const html = renderToStaticMarkup(<Support />)
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('href="/terms"')
  })
})
