import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxStatus,
} from '@ui-sdk/react/combobox'
import { Check, LoaderCircle, Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Input } from '@/components/ui/input'
import { useMessages } from '@/i18n/messages'
import { cn, popupContainer } from '@/lib/utils'
import { messages } from './searchable-picker.messages'

const DEFAULT_RESULT_LIMIT = 40

export type SearchableOption = {
  value: string
  label: string
  keywords?: string
}

export type SearchablePickerProps = {
  options: SearchableOption[]
  value: string
  onValueChange: (value: string) => void
  placeholder?: string
  emptyMessage?: string
  ariaLabel?: string
  className?: string
  searchValue?: string
  onSearchValueChange?: (value: string) => void
  loading?: boolean
  loadingMessage?: string
  resultLimit?: number
}

function normalizeResultLimit(resultLimit: number) {
  if (!Number.isFinite(resultLimit)) {
    return DEFAULT_RESULT_LIMIT
  }

  return Math.max(0, Math.floor(resultLimit))
}

export function SearchablePicker({
  options,
  value,
  onValueChange,
  placeholder,
  emptyMessage,
  ariaLabel,
  className,
  searchValue,
  onSearchValueChange,
  loading = false,
  loadingMessage,
  resultLimit = DEFAULT_RESULT_LIMIT,
}: SearchablePickerProps) {
  const t = useMessages(messages)
  const placeholderText = placeholder ?? t.placeholder
  const [internalSearchValue, setInternalSearchValue] = useState('')
  const [open, setOpen] = useState(false)
  const isSearchControlled = searchValue !== undefined
  const currentSearchValue = isSearchControlled
    ? searchValue
    : internalSearchValue
  const selected = options.find((option) => option.value === value) ?? null
  const normalizedResultLimit = normalizeResultLimit(resultLimit)

  const visibleOptions = useMemo(() => {
    if (loading && !isSearchControlled) {
      return []
    }

    if (isSearchControlled) {
      return options.slice(0, normalizedResultLimit)
    }

    const needle = currentSearchValue.trim().toLowerCase()
    const matches = needle
      ? options.filter((option) => {
          const haystack =
            `${option.label} ${option.keywords ?? ''}`.toLowerCase()
          return haystack.includes(needle)
        })
      : options

    return matches.slice(0, normalizedResultLimit)
  }, [
    currentSearchValue,
    isSearchControlled,
    loading,
    normalizedResultLimit,
    options,
  ])

  const updateSearchValue = (nextValue: string) => {
    if (!isSearchControlled) {
      setInternalSearchValue(nextValue)
    }
    onSearchValueChange?.(nextValue)
  }

  return (
    <Combobox<SearchableOption>
      // The options are already narrowed and capped above, or by the server.
      filter={false}
      open={open}
      onOpenChange={setOpen}
      value={selected}
      onValueChange={(nextOption, details) => {
        // Emptying the search text is not a request to drop the selection.
        if (!nextOption) {
          details.cancel()
          return
        }

        onValueChange(nextOption.value)
      }}
      query={currentSearchValue}
      onQueryChange={(nextValue, details) => {
        // Typing, or closing with nothing selected, which empties the field.
        if (details.reason === 'input-change' || nextValue === '') {
          updateSearchValue(nextValue)
          return
        }

        // Everything else asks to show the selected label in the field. The
        // selection has its own line below, so the field stays a search box:
        // empty after a choice, untouched otherwise. Refusing has to be said,
        // or ui-sdk warns that a controlled query did not follow.
        details.cancel()
        if (details.reason === 'item-press') {
          updateSearchValue('')
        }
      }}
      itemToLabel={(option) => option.label}
      itemToValue={(option) => option.value}
      autoHighlight
      loop={false}
    >
      <div className={cn('w-full min-w-0 space-y-2', className)}>
        <div className="relative">
          {loading ? (
            <LoaderCircle
              aria-hidden="true"
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin"
            />
          ) : (
            <Search
              aria-hidden="true"
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
          )}
          <ComboboxInput
            render={<Input />}
            aria-label={ariaLabel ?? placeholderText}
            aria-busy={loading}
            placeholder={placeholderText}
            className="pl-9"
            // ui-sdk opens on a press, a key or typing, not when Tab lands here.
            onFocus={() => setOpen(true)}
          />
        </div>

        {selected ? (
          <div
            aria-live="polite"
            className="flex items-start gap-1.5 rounded-lg bg-muted px-3 py-2 text-xs text-foreground"
          >
            <Check className="mt-px size-4 shrink-0 text-foreground" />
            <span className="min-w-0 wrap-break-word">
              {t.selected}{' '}
              <span className="font-medium" title={selected.label}>
                {selected.label}
              </span>
            </span>
          </div>
        ) : null}
      </div>

      <ComboboxContent
        container={popupContainer}
        align="start"
        side="bottom"
        sideOffset={4}
        className="elevated w-(--anchor-width) min-w-40 rounded-2xl border-0 bg-popover p-0 text-popover-foreground shadow-[0_12px_40px_-8px_oklch(0_0_0/0.25),0_2px_6px_-1px_oklch(0_0_0/0.1)] ring-1 ring-foreground/10 outline-hidden"
      >
        <ComboboxStatus className="text-muted-foreground px-3 py-2 text-sm">
          {loading ? (loadingMessage ?? t.loading) : null}
        </ComboboxStatus>
        <ComboboxEmpty className="text-muted-foreground px-3 py-2 text-sm">
          {loading ? null : (emptyMessage ?? t.empty)}
        </ComboboxEmpty>
        <ComboboxList className="max-h-64 overflow-y-auto p-1.5">
          {visibleOptions.map((option) => (
            <ComboboxItem
              key={option.value}
              value={option}
              label={option.label}
              className="relative flex min-h-11 w-full cursor-default items-center justify-between rounded-md px-3 py-2 text-left text-base outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-selected:font-medium md:min-h-10 md:text-sm"
            >
              <span className="pr-2 wrap-break-word">{option.label}</span>
              <ComboboxItemIndicator className="shrink-0">
                <Check className="size-4 text-foreground" />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
