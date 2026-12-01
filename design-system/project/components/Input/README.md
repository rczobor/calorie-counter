# Input

A single-line text field: a 44px capsule on the `field` fill with the `input` border, which alone marks a place to type.

- Text is 17px on phones (so iOS does not zoom) and 15px from `md` up, in tabular figures.
- Focus swaps the border to `ring` and adds a 25% ring. `aria-invalid` turns the border and ring `destructive`.
- Number fields hide the browser's spinner. For a number with a unit use `UnitInput` (see Field).
- Always pair it with a visible label through `Field`, or give it an `aria-label`.

## You provide

Native input props: `type`, `value` and `onChange` (or `defaultValue`), `placeholder`, `disabled`, `aria-invalid`.
