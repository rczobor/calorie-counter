# Field

A visible label above a control, with an optional hint under it. The label, the field's own text and the hint all start at the 16px content inset.

`UnitInput` (exported beside it) is a number field that shows its unit inside the field, right after the digits ("2150 kcal"), never pinned to the far edge.

- Every field gets a visible label. Placeholders are not labels.
- Hints are one `footnote` sentence in `muted-foreground`.
- Whole numbers stay ungrouped: `2150 kcal`, not `2,150`.

## You provide

`Field`: `label`, the control as children, `htmlFor` matching the control's `id` for native inputs, and optionally `hint`.
`UnitInput`: `unit` plus Input props. Keep it controlled (`value` and `onChange`), since the unit's position follows the value.
