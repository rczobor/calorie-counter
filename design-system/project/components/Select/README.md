# Select

A picker for one choice from a short list. Closed, it is either a field (`variant="field"`, the default) or an outlined chip (`variant="chip"`) that sits beside buttons.

- Use the chip for a prefilled choice that filters or scopes the view (person, sort). Give it a leading `icon` that says what the choice is.
- Use the field inside forms, under a `Field` label.
- The open list is a `popover` surface with `radius-2xl` corners; the selected row carries a check.
- For long or searchable lists the app uses its searchable picker instead (not part of this bundle).

## You provide

`options` (`{ value, label, badge?, hint?, disabled? }`), `value` and `onValueChange`, an `ariaLabel`, and optionally `placeholder`, `variant`, `size` and `icon`.
