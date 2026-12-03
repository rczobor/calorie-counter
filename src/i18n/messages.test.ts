import { describe, expect, it } from 'vitest'
import { glossary } from './glossary'

// Every interface text table in the app and the backend.
const modules = import.meta.glob<Record<string, unknown>>(
  ['/src/**/*.messages.ts', '/convex/**/*.messages.ts'],
  { eager: true },
)

type Leaf = { path: string; en: string; hu: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Static strings at the same path in English and Hungarian. */
function leaves(en: unknown, hu: unknown, path: string): Leaf[] {
  if (typeof en === 'string' && typeof hu === 'string')
    return [{ path, en, hu }]
  if (!isRecord(en) || !isRecord(hu)) return []
  return Object.keys(en).flatMap((key) =>
    leaves(en[key], hu[key], `${path}.${key}`),
  )
}

const strings = Object.entries(modules).flatMap(([file, exports]) =>
  Object.entries(exports).flatMap(([name, value]) =>
    isRecord(value) && 'en' in value && 'hu' in value
      ? leaves(value.en, value.hu, `${file}:${name}`)
      : [],
  ),
)

const upperFirst = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)
const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1)
const terms = new Map(glossary)

/** The Hungarian term for an exact English label, cased like the label. */
function glossaryTerm(en: string) {
  const exact = terms.get(en)
  if (exact !== undefined) return exact
  const lower = terms.get(lowerFirst(en))
  if (lower !== undefined) return upperFirst(lower)
  const upper = terms.get(upperFirst(en))
  return upper === undefined ? undefined : lowerFirst(upper)
}

describe('interface text', () => {
  it('finds the message tables', () => {
    expect(strings.length).toBeGreaterThan(500)
  })

  it('uses Hungarian punctuation', () => {
    const problems = strings
      .filter(({ hu }) => hu.includes('...') || /"/.test(hu))
      .map(({ path, hu }) => `${path}: ${hu} (use … and „…”)`)
    expect(problems).toEqual([])
  })

  it('keeps the product name', () => {
    const problems = strings
      .filter(({ en }) => en.includes('Calorie Counter'))
      .filter(({ hu }) => !hu.includes('Calorie Counter'))
      .map(({ path }) => path)
    expect(problems).toEqual([])
  })

  it('names glossary terms the same way everywhere', () => {
    // The same English word meaning another glossary concept.
    const otherMeaning = new Set([
      // body weight in a list of missing inputs
      '/src/features/energy/goal-calculator.messages.ts:messages.missingWords.weight',
      // the administration section, not the member role
      '/src/routes/settings.messages.ts:messages.admin',
    ])
    const problems = strings.flatMap(({ path, en, hu }) => {
      const expected = glossaryTerm(en)
      if (expected === undefined || otherMeaning.has(path)) return []
      return hu === expected
        ? []
        : [`${path}: "${en}" is "${expected}", not "${hu}"`]
    })
    expect(problems).toEqual([])
  })
})
