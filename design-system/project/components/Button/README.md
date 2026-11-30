# Button

A capsule button on one height scale: 36px (`xs`, dense desktop), 40px (`sm`, secondary), 44px (the default touch target) and 50px (`lg`, a sheet's one filled action).

## When to use which

- `default`: the filled cranberry capsule. Reserve it for Log meal and for the one save on a sheet. One per view.
- `outline`: every other action, on the page and inside cells. A cell-coloured capsule with a hairline rim.
- `ghost`: quiet actions beside content, and icon buttons. It gets no fill when its menu is open.
- `destructive`: delete and discard. A tinted wash with `destructive` text, never a solid red.
- `link`: an inline text link.
- `size="chip"`: a prefilled choice that opens a picker (person, date, sort). Leading glyph, the value, then a chevron.

## Rules

- A disabled primary turns into a neutral grey fill (`disabled`) with a dim label. It never fades and never becomes an outline.
- A grey fill only ever means disabled, so do not use `secondary` or `muted` as a button fill.
- Labels are 15px medium. Only `lg` steps up to 17px semibold.
- Icons are lucide, sized by the button (16px in `xs`, `sm` and `chip`, 18px by default, 20px in `lg`). Icon-only buttons need an `aria-label`.

## You provide

The label and any icon as children, `variant`, `size`, and the usual button props (`onClick`, `disabled`, `type`).
