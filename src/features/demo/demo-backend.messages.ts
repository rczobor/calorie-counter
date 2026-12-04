import { defineMessages } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    householdName: 'Sample household',
    label: 'Demo',
    description: 'nothing is saved',
    mealNotKept: 'your meal isn’t kept',
    signIn: 'Sign in',
    signUp: 'Sign up',
  },
  hu: {
    householdName: 'Minta háztartás',
    label: 'Demó',
    description: 'nem mentjük',
    mealNotKept: 'ez elvész',
    // Shorter than Bejelentkezés, so the status fits one line at 390px.
    signIn: 'Belépés',
    signUp: 'Regisztráció',
  },
})
