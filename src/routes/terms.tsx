import { createFileRoute } from '@tanstack/react-router'
import { Terms } from '@/features/privacy/terms'

// Public text, prerendered so it reads without JavaScript
// (docs/adr/0002-prerender-public-documents.md).
export const Route = createFileRoute('/terms')({
  component: Terms,
})
