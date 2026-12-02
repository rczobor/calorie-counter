const STORAGE_KEY = 'calorie-counter:today-macros'
const CLASS = 'today-macros'

/**
 * Whether the last day this device showed on Today had a macros card. While
 * the next day (or the next launch) loads, Today and its placeholder keep the
 * card's place for it, so the weight row and the meals do not drop when it
 * arrives. A day that turns out different still moves once.
 */
export function rememberMacrosCard(shown: boolean) {
  document.documentElement.classList.toggle(CLASS, shown)
  try {
    if (shown) localStorage.setItem(STORAGE_KEY, '1')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Without storage, only this launch remembers.
  }
}

/**
 * Sets the class before the first paint, as the season script does, so the
 * prerendered placeholder already has the room. It runs once and removes
 * itself.
 */
export const macrosMemoryScript = `try{localStorage.getItem(${JSON.stringify(STORAGE_KEY)})&&document.documentElement.classList.add(${JSON.stringify(CLASS)})}catch(e){}`

/** Shown only while the remembered day had a card (`today-macros` on <html>). */
export const MACROS_PLACEHOLDER_CLASS = 'hidden [.today-macros_&]:block'
