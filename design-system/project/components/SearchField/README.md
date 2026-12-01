# SearchField

The one search look, in the logging sheet and on every list page: a capsule with a leading magnifier and, once there is text, a muted clear button.

- The placeholder is the plain word "Search". The page already names what it lists.
- `label` is the accessible name ("Search foods"); it is not shown.
- Clearing returns focus to the field.

## You provide

`label`, `value` and `onValueChange`. It is always controlled.
