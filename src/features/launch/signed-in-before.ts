/*
 * Whether someone has signed in on this device. It outlives sign-out, so
 * someone whose session ended is asked to sign in again instead of landing in
 * the demo, whose sample household reads as someone else's data.
 */

const STORAGE_KEY = 'calorie-counter:signed-in-before'

export function signedInBefore() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function rememberSignIn() {
  try {
    window.localStorage.setItem(STORAGE_KEY, 'true')
  } catch {
    // Without storage a later sign-out shows the demo, as before.
  }
}

/** For a deleted account: there is nothing left to sign in to. */
export function forgetSignIn() {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage that cannot be read holds no mark either.
  }
}
