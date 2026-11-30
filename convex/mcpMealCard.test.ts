import { describe, expect, it, vi } from 'vitest'
import {
  MEAL_CARD_URI,
  RETIRED_MEAL_CARD_URIS,
  mealCardHtml,
} from './mcpMealCard'

type Message = { id?: number; method?: string; params?: unknown }

function toolCalls(sent: Message[], name: string) {
  return sent.filter(
    ({ method, params }) =>
      method === 'tools/call' &&
      (params as { name?: string } | undefined)?.name === name,
  )
}

// Runs the card's script against its own parsed document and a stand-in
// window whose parent is the host, so each test gets a fresh, isolated card.
function openCard({ lang = '' }: { lang?: string } = {}) {
  const document = new DOMParser().parseFromString(mealCardHtml, 'text/html')
  document.documentElement.lang = lang
  const script = document.querySelector('script')!.textContent
  const sent: Message[] = []
  const listeners: Array<(event: { source: unknown; data: unknown }) => void> =
    []
  const window = {
    addEventListener: (_: string, listener: (typeof listeners)[number]) =>
      listeners.push(listener),
    parent: { postMessage: (message: Message) => sent.push(message) },
  }
  class ResizeObserver {
    observe() {}
  }
  new Function('window', 'document', 'ResizeObserver', script)(
    window,
    document,
    ResizeObserver,
  )
  const fromHost = (message: object) => {
    for (const listener of listeners)
      listener({ source: window.parent, data: { jsonrpc: '2.0', ...message } })
  }
  const card = () => document.getElementById('card')!
  return { document, sent, fromHost, card }
}

const preview = {
  input: { personId: 'p', eatenOn: '2026-11-26', name: 'Lunch', items: [] },
  totalCalories: 640.4,
  macros: { proteinG: 41.6, carbsG: 60.2, fatG: 18, coveredCalories: 640 },
  dailySummary: { consumedCalories: 900, goalKcal: 2100 },
  projectedDailySummary: {
    person: 'Anna',
    consumedCalories: 1540,
    goalKcal: 2100,
    remainingCalories: 560,
  },
  items: [
    { name: 'Chicken breast', calories: 248 },
    {
      name: '<img src=x onerror="window.hacked=1">',
      calories: 392.4,
      nutritionProvenance: { kind: 'estimate', source: 's', assumptions: 'a' },
      missingMacros: 'Add macros',
    },
  ],
}
const amounts = [
  { value: 150, unit: 'g' },
  { value: 120, unit: 'g' },
]
const juice = { name: 'Orange juice', calories: 110 }

describe('meal card', () => {
  it('has a new URI for each change, and the earlier ones stay served', () => {
    // Changing the card changes its URI: move the URI pinned here into
    // RETIRED_MEAL_CARD_URIS, then pin the new one.
    expect(MEAL_CARD_URI).toBe('ui://calorie-counter/meal-card-oa8e6.html')
    expect(RETIRED_MEAL_CARD_URIS).not.toContain(MEAL_CARD_URI)
  })

  it('names no http(s) URL: Claude web and desktop stopped showing the card when it did', () => {
    expect(mealCardHtml).not.toMatch(/https?:/)
  })

  it('joins the host, takes its theme and language, and shows the preview as text', async () => {
    const { document, sent, fromHost, card } = openCard()
    expect(card().textContent).toBe('Loading…')
    const initialize = sent.find(
      (message) => message.method === 'ui/initialize',
    )
    expect(initialize).toMatchObject({
      params: { protocolVersion: '2026-01-26' },
    })

    fromHost({
      id: initialize!.id,
      result: { hostContext: { theme: 'dark', locale: 'hu-HU' } },
    })
    await Promise.resolve()
    expect(sent.map((message) => message.method)).toContain(
      'ui/notifications/initialized',
    )
    expect(document.documentElement.dataset.theme).toBe('dark')

    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        content: [],
        structuredContent: { ...preview, items: [...preview.items, juice] },
        _meta: { amounts: [...amounts, { value: 250, unit: 'ml' }] },
      },
    })
    const rows = [...card().querySelectorAll('li')].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    )
    expect(card().querySelector('h1')!.textContent).toBe('Lunch')
    expect(card().querySelector('.subtitle')!.textContent).toBe(
      'Anna · nov. 26., csütörtök',
    )
    expect(rows).toEqual([
      ['Chicken breast', '150 g', '248'],
      [
        '<img src=x onerror="window.hacked=1">BecsültNincs makró',
        '120 g',
        '392',
      ],
      ['Orange juice', '250 ml', '110'],
    ])
    expect(card().querySelector('img')).toBeNull()
    expect(card().querySelector('.macros')!.textContent).toBe(
      'Fehérje 42 g · Szénhidrát 60 g · Zsír 18 g',
    )
    expect(card().querySelector('.day-line')!.textContent).toBe(
      '1540 / 2100 kcal',
    )
  })

  it('takes the language from <html lang> when the host sends no locale', async () => {
    const { sent, fromHost, card } = openCard({ lang: 'hu-HU' })
    expect(card().textContent).toBe('Betöltés…')
    fromHost({ id: sent[0].id, result: { hostContext: { theme: 'light' } } })
    await Promise.resolve()
    fromHost({
      method: 'ui/notifications/tool-result',
      params: { structuredContent: preview },
    })
    expect(card().querySelector('.remaining')!.textContent).toBe(
      '560 kcal maradt',
    )
  })

  it('says how far a preview goes over the goal, and when the preview failed', () => {
    const { fromHost, card } = openCard()
    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        structuredContent: {
          ...preview,
          projectedDailySummary: {
            ...preview.projectedDailySummary,
            consumedCalories: 2220,
            remainingCalories: -120,
          },
        },
      },
    })
    expect(card().querySelector('.remaining')!.textContent).toBe(
      '120 kcal over after this',
    )

    const refused = openCard()
    refused.fromHost({
      method: 'ui/notifications/tool-result',
      params: { isError: true, content: [{ type: 'text', text: 'No person' }] },
    })
    expect(refused.card().textContent).toBe('Something went wrong')
  })

  it("logs the preview itself with the preview's key when Save is tapped, and tells the assistant", async () => {
    const { sent, fromHost, card } = openCard()
    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        structuredContent: { ...preview, context: { householdId: 'h' } },
        _meta: { operationKey: 'preview-1' },
      },
    })
    const save = () => card().querySelector('button')!
    expect(save().querySelector('svg path')?.namespaceURI).toBe(
      'http://www.w3.org/2000/svg',
    )
    save().click()
    const [call] = toolCalls(sent, 'log_meal')
    expect(call.params).toEqual({
      name: 'log_meal',
      arguments: {
        householdId: 'h',
        input: preview.input,
        operationKey: 'preview-1',
      },
    })
    expect(save().disabled).toBe(true)
    expect(save().textContent).toBe('Saving…')
    // Claude asks before each chat message an app sends; a tool call it doesn't.
    expect(sent.some((sent) => sent.method === 'ui/message')).toBe(false)

    fromHost({
      id: call.id,
      result: {
        content: [],
        structuredContent: {
          mealId: 'meal-1',
          dailySummary: { consumedCalories: 1540.4, goalKcal: 2100 },
        },
      },
    })
    await Promise.resolve()
    // The button gives way to the day the save left, so the tap shows.
    expect(card().querySelector('button')).toBeNull()
    expect(card().querySelector('.saved')!.textContent).toBe(
      'Logged · 1540 of 2100 kcal',
    )
    const told = sent.find((sent) => sent.method === 'ui/update-model-context')
    expect(JSON.stringify(told?.params)).toMatch(/preview-1.*meal-1/)
  })

  it('says when a save failed and retries with the same key', async () => {
    const { sent, fromHost, card } = openCard({ lang: 'hu-HU' })
    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        structuredContent: { ...preview, context: { householdId: 'h' } },
        _meta: { operationKey: 'preview-1' },
      },
    })
    const save = () => card().querySelector('button')!
    const calls = () => toolCalls(sent, 'log_meal')
    save().click()
    fromHost({
      id: calls()[0].id,
      result: { isError: true, content: [{ type: 'text', text: 'No.' }] },
    })
    await Promise.resolve()
    expect(save().disabled).toBe(false)
    expect(card().querySelector('.save-error')!.textContent).toBe(
      'Nem sikerült menteni. Próbáld újra.',
    )

    save().click()
    expect(card().querySelector('.save-error')).toBeNull()
    fromHost({ id: calls()[1].id, error: { code: -32600, message: 'Refused' } })
    await Promise.resolve()
    expect(card().querySelector('.save-error')).not.toBeNull()
    expect(calls()[1].params).toEqual(calls()[0].params)
  })

  it('gives up on a host that never answers, and still takes its late answer', async () => {
    vi.useFakeTimers()
    try {
      const { sent, fromHost, card } = openCard()
      fromHost({
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: { ...preview, context: { householdId: 'h' } },
          _meta: { operationKey: 'preview-1' },
        },
      })
      card().querySelector('button')!.click()
      vi.advanceTimersByTime(15000)
      expect(card().querySelector('button')!.disabled).toBe(false)
      expect(card().querySelector('.save-error')).not.toBeNull()

      const [call] = toolCalls(sent, 'log_meal')
      fromHost({ id: call.id, result: { content: [] } })
      await Promise.resolve()
      expect(card().querySelector('.saved')!.textContent).toBe('Logged')
    } finally {
      vi.useRealTimers()
    }
  })

  describe('opened again', () => {
    function reopen() {
      const opened = openCard()
      opened.fromHost({
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: { ...preview, context: { householdId: 'h' } },
          _meta: { operationKey: 'preview-1' },
        },
      })
      const answer = async (structuredContent: object) => {
        opened.fromHost({
          id: toolCalls(opened.sent, 'get_preview_status').slice(-1)[0].id,
          result: { content: [], structuredContent },
        })
        await Promise.resolve()
      }
      return { ...opened, answer }
    }

    it.each([
      [
        {
          status: 'saved',
          dailySummary: { consumedCalories: 1540, goalKcal: 2100 },
        },
        'Logged · 1540 of 2100 kcal',
      ],
      [{ status: 'otherVersionSaved' }, 'Another version was logged'],
      [{ status: 'deleted' }, 'Logged, then deleted'],
    ])('replaces Save when the server says %j', async (status, text) => {
      const { sent, card, answer } = reopen()
      expect(toolCalls(sent, 'get_preview_status')[0].params).toEqual({
        name: 'get_preview_status',
        arguments: {
          householdId: 'h',
          operationKey: 'preview-1',
          input: preview.input,
        },
      })
      await answer(status)
      expect(card().querySelector('button')).toBeNull()
      expect(card().querySelector('.saved')!.textContent).toBe(text)
    })

    it.each([
      ['tool-result', { structuredContent: { status: 'unsaved' } }],
      ['tool-result', { isError: true, content: [] }],
      ['tool-cancelled', { reason: 'Timed out' }],
    ])(
      'keeps the preview when the host also reports its own call: %s %j',
      async (name, params) => {
        const { fromHost, card, answer } = reopen()
        fromHost({ method: `ui/notifications/${name}`, params })
        expect(card().querySelector('h1')!.textContent).toBe('Lunch')
        await answer({ status: 'saved' })
        expect(card().querySelector('.saved')!.textContent).toBe('Logged')
      },
    )

    it('keeps Save when the meal is unsaved or the check fails', async () => {
      const unsaved = reopen()
      await unsaved.answer({ status: 'unsaved' })
      expect(unsaved.card().querySelector('button')!.disabled).toBe(false)

      const refused = reopen()
      refused.fromHost({
        id: toolCalls(refused.sent, 'get_preview_status')[0].id,
        error: { code: -32601, message: 'Unknown tool' },
      })
      await Promise.resolve()
      expect(refused.card().querySelector('button')!.disabled).toBe(false)
    })

    it('explains a refused save when another version was logged, for good', async () => {
      vi.useFakeTimers()
      try {
        const { sent, fromHost, card, answer } = reopen()
        await answer({ status: 'unsaved' })
        card().querySelector('button')!.click()
        fromHost({
          id: toolCalls(sent, 'log_meal')[0].id,
          result: { isError: true, content: [] },
        })
        await Promise.resolve()
        await answer({ status: 'otherVersionSaved' })
        // The save's own timeout must not bring Save back.
        vi.advanceTimersByTime(15000)
        expect(card().querySelector('button')).toBeNull()
        expect(card().querySelector('.save-error')).toBeNull()
        expect(card().querySelector('.saved')!.textContent).toBe(
          'Another version was logged',
        )
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('offers no Save for a preview from before previews carried a key', () => {
    const { fromHost, card } = openCard()
    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        structuredContent: { ...preview, context: { householdId: 'h' } },
      },
    })
    expect(card().querySelector('.total')).not.toBeNull()
    expect(card().querySelector('button')).toBeNull()
  })
})
