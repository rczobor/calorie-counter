# Value

A figure as the app shows it everywhere: a semibold tabular number, then a smaller muted unit ("kcal", "g", "kcal/100 g"). It never wraps, so a value column stays one line.

`Balance` (exported beside it) states a balance against a goal: pine (`left`) with a down arrow for kcal left, plum (`over`) with an up arrow and a plus sign for kcal over, and a check with "Goal reached" at zero.

- Sizes: `row` (list rows), `nested`, `child` (a food under an opened meal), `headline`, `stat` (totals) and `display` (the day's one lead figure).
- Calories are whole kcal and whole numbers stay ungrouped (`2150 kcal`).
- `Value` shows `value` as given and formats nothing. For a decimal, pass a string already formatted for the language (`82.4` in English, `82,4` in Hungarian).
- State is never colour alone: the arrow, the sign and the words carry it too.

## You provide

`Value`: `value`, and optionally `unit` (default `kcal`; pass `null` for none) and `size`.
`Balance`: `remaining`, the goal minus what is logged. Negative means over.
