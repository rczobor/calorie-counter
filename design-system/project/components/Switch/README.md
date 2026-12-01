# Switch

An on/off setting that applies at once.

- On is an ink track (`foreground`, stepping down to `muted-foreground` in dark), not the tint. The tint is reserved for Log meal, filled saves, the selected tab and focus.
- Off is the `muted` fill inside an `input` outline, so off reads as empty rather than disabled.
- The thumb is white in every state and theme. Position carries the state.
- The touch target extends 8px beyond the track.

## You provide

`checked` and `onCheckedChange` (or `defaultChecked`), `size` (`default` 28px or `sm` 24px), and a label: a visible one beside it, or `aria-label`.
