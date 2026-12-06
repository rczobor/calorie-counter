import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Where popups render: the end of `<body>`, as a portal put them. Rendered
 * beside its trigger instead, an open popup is styled by its parent's child
 * selectors (`inset-rows`, `space-y-*`), and a sheet holding a form would
 * nest inside a form around its trigger. Null on the server, where no popup
 * is open.
 */
export const popupContainer =
  typeof document === 'undefined' ? null : document.body
