# Tabs

Section tabs, drawn as the app's one segmented control: a `muted` capsule track with the selected segment raised on `segment` by `segment-shadow`.

- Use it for two to five peer views of the same content (History's range, Cooking's sections).
- Segments fill the track when they fit. When they do not, they scroll inside it behind an edge fade; the page never scrolls sideways.
- Labels are 15px medium, semibold when selected. Keep them to one or two words.
- A toggle group that is not tabs uses the same look through `SegmentedTrack`, `SEGMENT_LIST_CLASS` and `SEGMENT_CLASS` with `aria-pressed`.

## You provide

`Tabs` with `value` and `onValueChange` (or `defaultValue`); inside it a `TabsList` of `TabsTrigger value` children and one `TabsContent value` per tab.
