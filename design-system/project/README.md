Calorie Counter looks like a native iOS app: a grey grouped page with white cells, capsule controls, one cranberry tint and Inter throughout. Light is a cool grey family; dark is a slate-blue night with slate cells. Build with the tokens and components here and it will match the app.

## Content fundamentals

- Write in sentence case, everywhere: "Log meal", "People & goals", "Add to your device". The product name "Calorie Counter" is never translated or restyled.
- The interface is English and Hungarian. Hungarian addresses the person informally (te), and uses nouns on buttons: "Mentés", "Mégse", "Törlés".
- Use the app's words for its things, always the same one: a **meal** holds **foods**; you **log** a meal; a **batch** is a cooking session; the balance is **kcal left**, **kcal over** or **Goal reached**; uncertain nutrition is **Estimated**.
- Buttons are short verbs: "Save", "Cancel", "Delete", "Edit", "Add". In-flight labels end in an ellipsis character: "Saving…", "Loading…".
- Calories are whole kcal and whole numbers are never grouped: `2150 kcal`, not `2,150`. Decimals follow the language: `82.4` in English, `82,4` in Hungarian.
- A figure is a semibold number followed by a smaller muted unit: `320 kcal`, `82.4 g`, `165 kcal/100 g`. Use the `Value` component for it.
- Dates read "Sun, Nov 8" in English and "nov. 8., vasárnap" in Hungarian.
- Empty states say what belongs there and offer the action that adds it: a title ("No meals logged."), one muted sentence, an outlined button. No illustrations.
- Search fields say only "Search". The page already names what it lists.

## Visual foundations

### Colour

- The page is `background`; content sits on `card` cells. In light that is white on grey with no border or shadow: the contrast is the edge.
- Text is `foreground`. Secondary text (units, hints, captions, placeholders) is `muted-foreground`.
- `primary`, the cranberry tint, is reserved for four things: Log meal, a filled save, the selected tab, and focus. White `primary-foreground` goes on it. Do not spend it on decoration, links or status.
- In dark, tinted text and outlines use the lighter cranberry in `ring`; the fill stays the deep `primary`.
- Every other action is an outlined capsule: `control` fill with a `control-edge` rim. Text fields use `field` with the stronger `input` border, which alone marks a place to type.
- A grey fill means disabled, and nothing else. A disabled primary is `disabled` with a `disabled-foreground` label.
- Nutrition state has its own pair, kept clear of the tint: `left` (pine) for calories left, `over` (plum) for calories over, each with a `-surface` pill and a `-bar` colour. Progress bars sit on `track`.
- `caution` (ochre) marks estimates only, as text. `destructive` marks delete and errors, as text or a light wash.
- State is never colour alone. A balance carries an arrow, a sign and words; an estimate has its own glyph.
- Charts take `chart-1` to `chart-5` in order.

### Type

- One family, Inter Variable (`font-sans`), with its optical-size axis: large sizes pick up the Display cut on their own.
- Use the iOS scale by name: `caption` 12, `footnote` 13, `subhead` 15, `callout` 16, `body` 17, `headline` 17 semibold, `title` 22 bold, `large-title` 34 bold, `display` 56 bold. In app code these are the `type-*` utilities (`type-subhead`).
- `body` is the default. Controls (buttons, segments, field labels) are `subhead` set medium. Only a sheet's one filled action steps up to `headline`.
- Tracking tightens as size grows and is already in each style; 13px and under stay at normal tracking.
- Numbers in columns and figures use tabular numerals.
- Weight carries hierarchy before size does: semibold figures and titles, medium controls, regular text.

### Shape

- Buttons, chips, single-line fields, search, badges, switches and segmented tracks are full capsules.
- Everything else is on one radius scale: `radius-sm` badges, `radius-md` menu rows, `radius-lg` notes, `radius-xl` cells, cards and textareas, `radius-2xl` menus and dialogs, `radius-3xl` the sheet.
- Controls share one height scale: 36px dense, 40px secondary, 44px default (the touch target), 50px for a sheet's primary action.

### Spacing and layout

- The content inset is `space-4` (16px). Cell text, field text, labels and group headings all start on it.
- Lists are inset grouped lists: an `inset-group` cell, `inset-rows` hairlines that start at the content inset, and a `group-label` heading above. See the GroupedList card.
- Rows are at least 48px tall. Rows that open something end in a muted chevron.
- Separate groups by `space-6`; stack blocks inside a cell by `space-3`.
- Phones get a bottom sheet with a grabber and `radius-3xl` top corners; from tablet width up the same content is a centred dialog.

### Surfaces and elevation

- Cells have no shadow. Shadows are for things that float: menus, popovers, dialogs and the sheet.
- The selected segment of a segmented control is raised by `segment-shadow` on `segment`.
- Floating bars use the `glass` utility: `glass` fill, `glass-edge` rim, `glass-highlight` light on the rim, softly blurred over content. The current tab is a `glass-bubble`. In Chromium browsers the rim also bends what is behind it. It turns opaque when the person asks for reduced transparency.
- In dark, sheets and dialogs sit one level up: add the `elevated` class and the page turns grey with lighter cells. `recessed` is the opposite, a quiet well inside a cell.
- `border` hairlines are decorative. A control's boundary is `input` or `control-edge`, never `border` alone.

### Motion and states

- Pressing a button dims it to 70% opacity. Hover on an outlined capsule or a row is `accent`.
- Focus is a `ring` halo: 3px at 40% around buttons and switches, the border plus 25% around fields, and an inset 2px outline on rows and segments (their container clips anything outside).
- Menus and dialogs fade and scale in over 100ms. The sheet slides over 450ms on `cubic-bezier(0.32, 0.72, 0, 1)` and follows the finger.
- Loading placeholders fade in after a 160ms beat, so a quick load shows nothing.
- Under reduced motion the sheet stops sliding, loading placeholders stop pulsing and the seasonal scenery holds still. The short fades stay, and the spinner keeps turning.

### Seasonal dress

From November 20 to the end of February the app adds winter scenery (snow, a night sky on Today, string lights and a tree around Christmas). It is decoration behind the content and leaves these tokens and components unchanged. Do not reproduce it unless asked.

## Iconography

- Icons are [lucide](https://lucide.dev) line icons, in the surrounding text colour.
- Size them to the control: 16px in small buttons and chips, 18px in default buttons, 20px in large ones; 16px chevrons at the end of rows, in `muted-foreground`.
- Icon-only buttons always carry an accessible name.
- The one custom glyph is the circled ≈ for estimates (`icons.EstimateGlyph`), drawn to match lucide's Info so the two differ in shape, not weight.
- The app mark is a white flame on a cranberry rounded square (`assets/Logos`). It is an app icon, not an inline logo: do not place it inside the interface.

## Using the components

- The bundle is the app's own React components, compiled as they ship. They need React 19, which this system carries in `components/lib`.
- Dark mode here follows `data-theme="dark"` on the root element. (The app itself sets a `dark` class; the bundled stylesheet was compiled to the attribute.)
- `components/bundle.css` holds the utility classes the app uses, including `inset-group`, `inset-rows`, `group-label`, `glass`, `elevated` and the `type-*` scale. It is a compiled stylesheet, not all of Tailwind, so style new layout with the tokens rather than assuming a utility exists.
- `CalorieCounter.icons` holds the lucide icons the previews use. Load lucide yourself for others.
- Component text such as "kcal left" follows the browser language (English or Hungarian).

## Not synced

- The dark `elevated` overrides, the night-sky page gradient and the seasonal colours live only in `components/bundle.css`; they reuse token names per scope, so they are not separate tokens.
- The `glass` utility's shadow is a composite of `glass-*` colours and is not a shadow token.
- Spacing tokens are the Tailwind steps the layouts use most (base unit 0.25rem); the app has no named spacing variables.
- Components not built yet: AlertDialog, DropdownMenu, Popover, Calendar, DatePicker, SearchablePicker, Chart, the toaster, Sheet and its footer, Disclosure, RecordList, ListToolbar, PageShell, the page loading and error states, and the Header and tab bar.
- Components were built from source with the app's own Vite and Tailwind setup, without the React Compiler.
