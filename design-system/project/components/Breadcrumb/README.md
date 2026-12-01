# Breadcrumb

The trail above a Settings sub-page on wider screens: muted links, chevron separators, and the current page in `foreground`.

These parts show every item at every width. On phones the app shows only the parent level, as a 44px back link with a left chevron. That collapse is the app's own composition and is not in the bundle, so hide the other items and separators yourself below tablet width.

## You provide

`Breadcrumb` › `BreadcrumbList` › `BreadcrumbItem` children, each holding a `BreadcrumbLink` (pass `href`, or `render` for a router link) or the final `BreadcrumbPage`, with a `BreadcrumbSeparator` between items.
