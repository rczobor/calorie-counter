# Card

A cell: a `card` surface on the page `background`, with `radius-xl` (18px) corners, 16px padding and no border or shadow in light. The contrast between the grey page and the white cell is the edge.

- Cards group one subject. Lists of rows use the grouped list instead.
- Titles are `headline`; descriptions are `subhead` in `muted-foreground`.
- Put at most one action in `CardAction`, as an outlined or ghost button.
- `size="sm"` tightens padding to 12px for dense desktop layouts.

## You provide

Compose `CardHeader` (`CardTitle`, `CardDescription`, optional `CardAction`), `CardContent` and an optional `CardFooter`.
