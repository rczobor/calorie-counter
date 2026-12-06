// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { getFunctionName } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUsageData } from '@/testing/e2e/usage-scenario'
import { toLocalDateString } from '@/lib/nutrition'
import { UsageDashboard } from './usage-dashboard'

const { results, subscribed, queried } = vi.hoisted(() => ({
  results: new Map<string, unknown>(),
  subscribed: new Set<string>(),
  queried: [] as string[],
}))
vi.mock('@/components/page/settings-breadcrumbs', () => ({
  SettingsBreadcrumbs: () => null,
}))
vi.mock('convex/react', () => {
  const client = {
    query: (reference: Parameters<typeof getFunctionName>[0]) => {
      queried.push(getFunctionName(reference))
      return Promise.resolve(results.get(getFunctionName(reference)))
    },
  }
  return {
    useQuery: (
      reference: Parameters<typeof getFunctionName>[0],
      args: unknown,
    ) => {
      if (args === 'skip') return undefined
      subscribed.add(getFunctionName(reference))
      return results.get(getFunctionName(reference))
    },
    useConvex: () => client,
  }
})

const today = toLocalDateString(Date.now())

afterEach(() => {
  cleanup()
  results.clear()
  subscribed.clear()
  queried.length = 0
})

async function renderLoaded() {
  const view = render(<UsageDashboard />)
  await screen.findByRole('heading', { name: 'How people log' })
  return view
}

describe('usage dashboard', () => {
  it('groups accounts by how they log, most at risk first', async () => {
    results.set('admin:isSuperAdmin', true)
    results.set('admin:engagement', createUsageData(today))
    await renderLoaded()

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent)
    expect(headings).toEqual([
      'Slipping 1',
      'Active 2',
      'New 1',
      'Lapsed 1',
      'Never started 1',
      'How people log',
      'Foods',
      'Features used',
      'Finished days',
    ])
    const active = screen.getByRole('region', { name: 'Active 2' })
    expect(within(active).getByText('Alex')).toBeTruthy()
    expect(
      within(active).getByText(
        /^27 of 28 days · 26 the 4 weeks before · Last logged .+ · 69% by assistant · 2 households$/,
      ),
    ).toBeTruthy()
    expect(
      screen.getByText(
        '1 account hasn’t accepted the privacy notice yet, so it is left out.',
      ),
    ).toBeTruthy()
    const never = screen.getByRole('region', { name: 'Never started 1' })
    expect(within(never).getByText('Unnamed account')).toBeTruthy()
    expect(within(never).getByText(/^Joined /)).toBeTruthy()
  })

  it('shows logging channels and food sources as shares', async () => {
    results.set('admin:isSuperAdmin', true)
    results.set('admin:engagement', createUsageData(today))
    await renderLoaded()

    const how = screen.getByRole('region', { name: 'How people log' })
    const figure = (region: HTMLElement, label: string) =>
      within(region).getByText(label).nextElementSibling?.textContent
    expect(figure(how, 'Meals logged')).toBe('185')
    expect(figure(how, 'By an AI assistant')).toBe('35%')
    expect(figure(how, 'Before this was recorded')).toBe('4%')
    const foods = screen.getByRole('region', { name: 'Foods' })
    expect(figure(foods, 'From the food library')).toBe('35%')
    expect(figure(how, 'Entered on a later day')).toBe('21%')
    expect(figure(foods, 'Calories without macros')).toBe('22%')
    expect(figure(foods, 'Reused by the assistant')).toBe('40%')
    const features = screen.getByRole('region', { name: 'Features used' })
    // Out of the six accounts on the page.
    expect(figure(features, 'Weigh-ins')).toBe('3 of 6')
    const days = screen.getByRole('region', { name: 'Finished days' })
    expect(figure(days, 'Within 10% of the goal')).toBe('43%')
  })

  it('says when its figures cover only part of the data', async () => {
    results.set('admin:isSuperAdmin', true)
    const data = createUsageData(today)
    results.set('admin:engagement', {
      ...data,
      partial: true,
      accounts: data.accounts.map((account) =>
        account.name === 'Noor' ? { ...account, partial: true } : account,
      ),
    })
    await renderLoaded()
    expect(screen.getByRole('note').textContent).toContain(
      'some figures cover only part of it',
    )
    expect(screen.getByText(/· counts incomplete$/)).toBeTruthy()
  })

  it('looks like a missing page to everyone else', () => {
    results.set('admin:isSuperAdmin', false)
    results.set('admin:engagement', createUsageData(today))
    render(<UsageDashboard />)
    expect(screen.getByText('This page isn’t available.')).toBeTruthy()
    expect(screen.queryByText('Alex')).toBeNull()
  })

  // It reads every account's recent meals; live, it would read them again
  // whenever anyone logs a meal.
  it('reads the figures once instead of following them live', async () => {
    results.set('admin:isSuperAdmin', true)
    results.set('admin:engagement', createUsageData(today))
    const view = await renderLoaded()
    view.rerender(<UsageDashboard />)
    expect(queried).toEqual(['admin:engagement'])
    expect(subscribed.has('admin:engagement')).toBe(false)
  })

  it('waits for access before loading', () => {
    render(<UsageDashboard />)
    expect(screen.getByRole('status', { name: 'Loading usage…' })).toBeTruthy()
  })
})
