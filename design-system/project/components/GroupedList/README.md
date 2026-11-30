# GroupedList

The app's main layout unit: an iOS-style inset grouped list. White cells on the grey page with large corners, hairlines between rows that start at the content inset, and a small muted heading above.

It is a pattern made of utilities from the stylesheet, not a component:

- `inset-group`: the cell. `card` fill, `radius-xl` corners, clipped.
- `inset-rows`: hairlines between its children, starting 16px in. Set `--row-inset` on the list to line them up after a leading icon.
- `group-label`: the heading above, `footnote` medium in `muted-foreground`, aligned with the cells' text.
- `LIST_ROW_CLASS` (exported from the bundle): a tappable row. At least 48px tall, 16px leading inset, and a trailing chevron 14px from the edge.

## Rules

- Rows that open something end in a muted chevron. Rows that act in place do not.
- A destructive row is `destructive` text in the same row shape, set apart in its own group.
- In dark, cells are nearly solid slate over the night-sky page; inside sheets (`elevated`) they step up to grey.
