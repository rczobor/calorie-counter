// Props of the components in window.CalorieCounter, written from the app's
// sources (src/components). The artifact shows these as documentation.
import type { ComponentProps, ReactElement, ReactNode } from 'react'

export interface ButtonProps extends ComponentProps<'button'> {
  /** `default` is the filled cranberry capsule; use it once per view. */
  variant?: 'default' | 'outline' | 'ghost' | 'destructive' | 'link'
  /** Heights: xs 36, sm and chip 40, default 44, lg 50. `icon*` sizes are square. */
  size?:
    | 'default'
    | 'xs'
    | 'sm'
    | 'chip'
    | 'lg'
    | 'icon'
    | 'icon-xs'
    | 'icon-sm'
    | 'icon-lg'
}
export function Button(props: ButtonProps): ReactElement
/** The class of an outlined chip, for non-Button triggers. */
export const chipClass: string

export type InputProps = ComponentProps<'input'>
export function Input(props: InputProps): ReactElement

export type TextareaProps = ComponentProps<'textarea'>
export function Textarea(props: TextareaProps): ReactElement

export type LabelProps = ComponentProps<'label'>
export function Label(props: LabelProps): ReactElement

export interface FieldProps {
  label: string
  /** The control's id, for native inputs. */
  htmlFor?: string
  /** One muted sentence under the control. */
  hint?: ReactNode
  className?: string
  children: ReactNode
}
export function Field(props: FieldProps): ReactElement

export interface UnitInputProps extends ComponentProps<'input'> {
  /** Shown inside the field right after the digits: "kcal", "g". */
  unit: string
}
export function UnitInput(props: UnitInputProps): ReactElement

export interface SearchFieldProps extends Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'aria-label'
> {
  /** The accessible name, such as "Search foods". Not shown. */
  label: string
  value: string
  onValueChange: (value: string) => void
}
export function SearchField(props: SearchFieldProps): ReactElement

export interface SelectOption<Value extends string = string> {
  value: Value
  label: string
  /** A status capsule after the label in the open list. */
  badge?: ReactNode
  /** The same status as quiet text in the closed trigger. */
  hint?: string
  disabled?: boolean
}
export interface SelectProps<Value extends string = string> {
  options: SelectOption<Value>[]
  value?: Value | null
  onValueChange?: (value: Value | null) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
  size?: 'sm' | 'default'
  /** `chip`: a prefilled choice shown as an outline capsule beside buttons. */
  variant?: 'field' | 'chip'
  /** A leading glyph that says what the choice is. */
  icon?: ReactNode
  disabled?: boolean
}
export function Select<Value extends string = string>(
  props: SelectProps<Value>,
): ReactElement

export interface SwitchProps {
  checked?: boolean
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: boolean
  /** default 28px tall, sm 24px. */
  size?: 'sm' | 'default'
  className?: string
  /** The name when no visible label sits beside it. */
  'aria-label'?: string
  'aria-labelledby'?: string
}
export function Switch(props: SwitchProps): ReactElement

export interface TabsProps {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  className?: string
  children: ReactNode
}
export function Tabs(props: TabsProps): ReactElement
/** The segmented track; `className` styles the track. */
export function TabsList(props: {
  className?: string
  children: ReactNode
}): ReactElement
export function TabsTrigger(props: {
  value: string
  disabled?: boolean
  className?: string
  children: ReactNode
}): ReactElement
export function TabsContent(props: {
  value: string
  className?: string
  children: ReactNode
}): ReactElement

/** The segmented control's track, for toggle groups that are not tabs. */
export function SegmentedTrack(props: {
  className?: string
  children: ReactNode
}): ReactElement
export const SEGMENT_LIST_CLASS: string
export const SEGMENT_CLASS: string

export type BreadcrumbProps = ComponentProps<'nav'>
export function Breadcrumb(props: BreadcrumbProps): ReactElement
export function BreadcrumbList(props: ComponentProps<'ol'>): ReactElement
export function BreadcrumbItem(props: ComponentProps<'li'>): ReactElement
export function BreadcrumbLink(
  props: ComponentProps<'a'> & { render?: ReactNode },
): ReactElement
export function BreadcrumbPage(props: ComponentProps<'span'>): ReactElement
export function BreadcrumbSeparator(props: ComponentProps<'li'>): ReactElement
export function BreadcrumbEllipsis(props: ComponentProps<'span'>): ReactElement

export interface CardProps extends ComponentProps<'div'> {
  /** sm tightens padding to 12px. */
  size?: 'default' | 'sm'
}
export function Card(props: CardProps): ReactElement
export function CardHeader(props: ComponentProps<'div'>): ReactElement
export function CardTitle(props: ComponentProps<'div'>): ReactElement
export function CardDescription(props: ComponentProps<'div'>): ReactElement
export function CardAction(props: ComponentProps<'div'>): ReactElement
export function CardContent(props: ComponentProps<'div'>): ReactElement
export function CardFooter(props: ComponentProps<'div'>): ReactElement

export interface StatusBadgeProps {
  status: 'Active' | 'Archived' | 'You' | 'Unsaved'
  className?: string
}
export function StatusBadge(props: StatusBadgeProps): ReactElement

export interface EmptyStateProps {
  title: string
  /** One muted sentence. */
  children: ReactNode
  example?: ReactNode
  /** Outlined buttons first, then ghost ones. */
  action?: ReactNode
}
export function EmptyState(props: EmptyStateProps): ReactElement

export type SkeletonProps = ComponentProps<'div'>
export function Skeleton(props: SkeletonProps): ReactElement

export type SpinnerProps = ComponentProps<'svg'>
export function Spinner(props: SpinnerProps): ReactElement

export interface ValueProps {
  value: ReactNode
  /** Default "kcal"; pass null for none. */
  unit?: ReactNode
  size?: 'row' | 'nested' | 'child' | 'headline' | 'stat' | 'display'
  className?: string
}
export function Value(props: ValueProps): ReactElement

export interface BalanceProps {
  /** Goal minus logged: negative is over. */
  remaining: number
  className?: string
}
export function Balance(props: BalanceProps): ReactElement

export interface NutritionProvenance {
  kind: 'estimate' | 'provided'
  source: string
  assumptions: string
}
export interface EstimateNoticeProps {
  /** With none it renders nothing. */
  provenance?: NutritionProvenance
}
export function EstimateNotice(props: EstimateNoticeProps): ReactElement | null
/** The notice as an inline icon that opens a popover, for dense lists. */
export function EstimateNoticeIcon(
  props: EstimateNoticeProps,
): ReactElement | null

/** A tappable row in an inset grouped list (`inset-group inset-rows`). */
export const LIST_ROW_CLASS: string

/** The lucide icons the previews use, plus the app's circled ≈ glyph. */
export const icons: Record<
  | 'Plus'
  | 'ChevronDown'
  | 'ChevronRight'
  | 'Calendar'
  | 'User'
  | 'Trash2'
  | 'Search'
  | 'X'
  | 'Info'
  | 'Check'
  | 'ArrowUpDown'
  | 'MoreHorizontal'
  | 'Pencil'
  | 'Archive'
  | 'EstimateGlyph',
  (props: ComponentProps<'svg'>) => ReactElement
>
