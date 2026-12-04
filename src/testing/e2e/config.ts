import { useSyncExternalStore } from 'react'

export const isE2eMockMode =
  import.meta.env.MODE === 'e2e' &&
  import.meta.env.VITE_E2E_MOCKS?.toLowerCase() === 'true'

const subscribeNoop = () => () => {}
const readSignedOut = () =>
  isE2eMockMode && localStorage.getItem('e2e-signed-out') === 'true'

/** `localStorage['e2e-signed-out'] = 'true'` shows the signed-out demo. */
export function useE2eSignedOut() {
  return useSyncExternalStore(subscribeNoop, readSignedOut, () => false)
}
