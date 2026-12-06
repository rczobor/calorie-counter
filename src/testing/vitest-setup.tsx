import { vi } from 'vitest'

// NumberFlow's custom element only registers in a real browser, so under
// jsdom it renders server markup and throws on the next value change. Tests
// see the formatted figure as plain text instead; the browser suites run the
// real element.
vi.mock('@number-flow/react', () => ({
  default: ({
    value,
    prefix = '',
    locales,
    format,
  }: {
    value: number
    prefix?: string
    locales?: Intl.LocalesArgument
    format?: Intl.NumberFormatOptions
  }) => (
    <span data-number-flow="">
      {prefix}
      {new Intl.NumberFormat(locales, format).format(value)}
    </span>
  ),
}))

// jsdom has no layout, so it leaves scrollIntoView out; the step flows call
// it. Convex suites run without a DOM at all.
if (typeof Element !== 'undefined')
  Element.prototype.scrollIntoView ??= () => {}

// ui-sdk popups open in the browser's top layer, which jsdom lacks. These
// stubs only let a popup render; the browser suites cover the real thing.
if (typeof HTMLElement !== 'undefined') {
  HTMLElement.prototype.showPopover ??= function () {}
  HTMLElement.prototype.hidePopover ??= function () {}
  Element.prototype.getAnimations ??= () => []
  document.head.append(
    Object.assign(document.createElement('style'), {
      textContent: '[popover] { display: block !important }',
    }),
  )
}
