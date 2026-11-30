import type { ReactNode } from 'react'
import { defineMessages, rich } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    title: 'Support',
    contact: (email: ReactNode) =>
      rich(
        'Write to ',
        email,
        ' with any question or problem. Say roughly when it happened, which device or assistant you used, and what you saw.',
      ),
    neverSend: 'Never send passwords, sign-in codes or invitation links.',
    connectHeading: 'Connect ChatGPT or Claude',
    connect:
      'Sign in, open Settings, then AI assistants, and follow the setup steps. Approve a connection only if you started it.',
    saveHeading: 'Not sure a meal was saved?',
    save: 'Check the day in the app first. If the meal is missing, ask the assistant to retry the same save. Starting a new one could log the meal twice.',
    disconnectHeading: 'Disconnect an assistant',
    disconnect:
      'Open Settings, then AI assistants, and choose Disconnect. Recorded meals and cooking stay.',
    documents: 'Documents',
    privacyNotice: 'Privacy notice',
    terms: 'Terms of use',
  },
  hu: {
    title: 'Segítség',
    contact: (email: ReactNode) =>
      rich(
        'Kérdéseiddel és problémáiddal írj a következő címre: ',
        email,
        '. Írd meg, nagyjából mikor történt, melyik eszközt vagy asszisztenst használtad, és mit láttál.',
      ),
    neverSend:
      'Soha ne küldj jelszót, bejelentkezési kódot vagy meghívólinket.',
    connectHeading: 'A ChatGPT vagy a Claude csatlakoztatása',
    connect:
      'Jelentkezz be, nyisd meg a Beállítások, majd az AI-asszisztensek oldalt, és kövesd a lépéseket. Csak olyan kapcsolatot engedélyezz, amelyet te indítottál.',
    saveHeading: 'Nem tudod, hogy sikerült-e a mentés?',
    save: 'Először nézd meg a napot az alkalmazásban. Ha az étkezés hiányzik, kérd meg az asszisztenst, hogy próbálja újra ugyanazt a mentést. Egy új mentéssel kétszer is rögzítheti az étkezést.',
    disconnectHeading: 'Asszisztens leválasztása',
    disconnect:
      'Nyisd meg a Beállítások, majd az AI-asszisztensek oldalt, és válaszd a Leválasztás gombot. A rögzített étkezések és főzések megmaradnak.',
    documents: 'Dokumentumok',
    privacyNotice: 'Adatvédelmi tájékoztató',
    terms: 'Felhasználási feltételek',
  },
})
