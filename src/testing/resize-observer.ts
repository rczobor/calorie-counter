// Imported by tests that open a sheet: ui-sdk's drawer watches its sheet's
// size. jsdom has no ResizeObserver and the chart tests rely on that, since
// recharts keeps a chart's initial size without one and measures zero with
// one, so this is not part of the shared setup.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
