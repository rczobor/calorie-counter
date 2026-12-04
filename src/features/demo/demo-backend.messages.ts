import { defineMessages } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    householdName: 'Sample household',
    label: 'Demo',
    description: 'nothing is saved',
    mealNotSaved: 'your meal isn’t saved',
    signIn: 'Sign in',
    signUp: 'Sign up',
  },
  hu: {
    householdName: 'Minta háztartás',
    label: 'Demó',
    description: 'nincs mentés',
    mealNotSaved: 'ez elvész',
    // Shorter than Bejelentkezés, so the status fits one line at 390px.
    signIn: 'Belépés',
    signUp: 'Regisztráció',
  },
})
