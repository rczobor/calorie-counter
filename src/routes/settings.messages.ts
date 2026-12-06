import { defineMessages } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    title: 'Settings',
    account: 'Account',
    signedIn: 'Signed in',
    notSignedIn: 'Not signed in',
    signIn: 'Sign in',
    setup: 'Setup',
    people: 'People & goals',
    weight: 'Weight',
    assistants: 'AI assistants',
    widget: 'Home Screen widget',
    device: 'This device',
    noWidgets: 'None',
    widgetCount: (count: number) =>
      `${count} ${count === 1 ? 'widget' : 'widgets'}`,
    household: 'Household',
    tips: 'Tips',
    foodAndMeals: 'Food and meals',
    archivedMeals: 'Archived meals',
    foodLibrary: 'Food library',
    cooking: 'Cooking',
    privacy: 'Privacy and support',
    privacyNotice: 'Privacy notice',
    support: 'Support',
    admin: 'Admin',
    usage: 'Usage',
    diagnostics: 'Diagnostics',
    recentStarts: 'Recent app starts',
    recentStartsHint:
      'Time from launch until each step finished on this device.',
    timings: (steps: {
      page: string
      app: string
      signIn: string
      data: string
    }) =>
      `Page ${steps.page} · App ${steps.app} · Sign-in ${steps.signIn} · Data ${steps.data} · `,
    // When Today first showed the device's copy of the last-seen day.
    fromDevice: (time: string) => `Shown from device ${time} · `,
    homeScreenApp: 'Home Screen app',
    browser: 'Browser',
    cachedFiles: ' · Cached files',
  },
  hu: {
    title: 'Beállítások',
    account: 'Fiók',
    signedIn: 'Bejelentkezve',
    notSignedIn: 'Nem vagy bejelentkezve',
    signIn: 'Belépés',
    setup: 'Általános',
    people: 'Személyek és célok',
    weight: 'Testsúly',
    assistants: 'AI-asszisztensek',
    widget: 'Kezdőképernyő-widget',
    device: 'Ez az eszköz',
    noWidgets: 'Nincs',
    widgetCount: (count: number) => `${count} widget`,
    household: 'Háztartás',
    tips: 'Tippek',
    foodAndMeals: 'Ételek és étkezések',
    archivedMeals: 'Archivált étkezések',
    foodLibrary: 'Ételtár',
    cooking: 'Főzés',
    privacy: 'Adatvédelem és segítség',
    privacyNotice: 'Adatvédelmi tájékoztató',
    support: 'Segítség',
    admin: 'Adminisztráció',
    usage: 'Használat',
    diagnostics: 'Diagnosztika',
    recentStarts: 'Legutóbbi indítások',
    recentStartsHint:
      'Az indítástól az egyes lépések befejezéséig eltelt idő ezen az eszközön.',
    timings: (steps: {
      page: string
      app: string
      signIn: string
      data: string
    }) =>
      `Oldal ${steps.page} · Alkalmazás ${steps.app} · Bejelentkezés ${steps.signIn} · Adatok ${steps.data} · `,
    fromDevice: (time: string) => `Eszközről megjelenítve ${time} · `,
    homeScreenApp: 'Kezdőképernyős alkalmazás',
    browser: 'Böngésző',
    cachedFiles: ' · Gyorsítótárazott fájlok',
  },
})
