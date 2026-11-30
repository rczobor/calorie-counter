# EstimateNotice

A note under a food that says where its nutrition came from. An estimate is marked "Estimated" in `caution` with a circled ≈; a supplied source is a quiet "Nutrition source" note with an info glyph.

- Only estimates take the caution colour. A supplied source is a note, not a warning.
- The two differ in glyph shape as well as colour, so neither relies on the amber alone.
- It opens on tap to show the source and its assumptions.
- `EstimateNoticeIcon` is the same notice as an icon that sits inline after a name in dense lists and opens a popover.

## You provide

`provenance`: `{ kind: 'estimate' | 'provided', source, assumptions }`. With none it renders nothing.
