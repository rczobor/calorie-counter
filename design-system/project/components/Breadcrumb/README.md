# Breadcrumb

The trail above a Settings sub-page on wider screens: muted links, chevron separators, and the current page in `foreground`.

On phones the trail collapses to a single back link to the parent page.

## You provide

`Breadcrumb` › `BreadcrumbList` › `BreadcrumbItem` children, each holding a `BreadcrumbLink` (pass `href`, or `render` for a router link) or the final `BreadcrumbPage`, with a `BreadcrumbSeparator` between items.
