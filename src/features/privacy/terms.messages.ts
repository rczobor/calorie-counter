import type { ReactNode } from 'react'
import { defineMessages, rich } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    title: 'Terms of use',
    updated: (date: string) => `Last updated ${date}`,
    intro: (name: string) =>
      `These terms apply when you use Calorie Counter, which is run by ${name}. The app is free.`,
    accountHeading: 'Your account and household',
    account: [
      'Keep your sign-in to yourself, and approve only assistant connections you started.',
      'Members of a household can see and change its records. Share invitation links only with people you want in it.',
      'Add details about someone else only with their permission.',
    ],
    nutritionHeading: 'Nutrition and health',
    nutrition:
      'Calories, macros, goals and suggestions are estimates and can be wrong. Check them before you save. They are not medical advice.',
    assistantsHeading: 'AI assistants',
    assistants:
      'An assistant you connect acts with your account’s permissions. It can make mistakes, so review what it is about to save. Its provider’s own terms apply to it.',
    useHeading: 'Fair use',
    use: 'Do not try to get into data that is not yours, disrupt the app or use it to break the law. An account that does can be blocked.',
    contentHeading: 'Your data',
    content:
      'What you enter stays yours. It is used only as the privacy notice describes. You can stop and delete your account in Settings at any time.',
    availabilityHeading: 'Availability',
    availability:
      'The app is provided as is, without a promise that it is always available or free of errors, and it may change or end. Nothing in these terms limits rights the law gives you.',
    contactHeading: 'Changes and contact',
    contact: (email: ReactNode) =>
      rich(
        'If these terms change, the date above changes too. Write to ',
        email,
        ' with any question.',
      ),
  },
  hu: {
    title: 'Felhasználási feltételek',
    updated: (date: string) => `Utolsó módosítás: ${date}`,
    intro: (name: string) =>
      `Ezek a feltételek a Calorie Counter használatára vonatkoznak. Üzemeltető: ${name}. Az alkalmazás ingyenes.`,
    accountHeading: 'A fiókod és a háztartásod',
    account: [
      'A bejelentkezési adataidat ne add ki másnak, és csak olyan asszisztenskapcsolatot engedélyezz, amelyet te indítottál.',
      'A háztartás tagjai láthatják és módosíthatják a háztartás adatait. Meghívólinket csak annak küldj, akit fel szeretnél venni.',
      'Más személy adatait csak az engedélyével add meg.',
    ],
    nutritionHeading: 'Táplálkozás és egészség',
    nutrition:
      'A kalóriák, a makrók, a célok és a javaslatok becslések, és tévesek is lehetnek. Mentés előtt ellenőrizd őket. Nem minősülnek orvosi tanácsnak.',
    assistantsHeading: 'AI-asszisztensek',
    assistants:
      'A csatlakoztatott asszisztens a fiókod jogosultságaival működik. Hibázhat, ezért nézd át, mit készül menteni. Rá a szolgáltatója saját feltételei is vonatkoznak.',
    useHeading: 'Rendeltetésszerű használat',
    use: 'Ne próbálj hozzáférni mások adataihoz, ne zavard az alkalmazás működését, és ne használd jogsértésre. Az ezt megszegő fiók letiltható.',
    contentHeading: 'Az adataid',
    content:
      'Amit megadsz, a tiéd marad. Csak az adatvédelmi tájékoztatóban leírt módon használjuk. A használatot bármikor abbahagyhatod, és a fiókodat a Beállításokban törölheted.',
    availabilityHeading: 'Elérhetőség',
    availability:
      'Az alkalmazás úgy használható, ahogy van: nem garantáljuk, hogy mindig elérhető és hibátlan, és meg is változhat vagy megszűnhet. Ezek a feltételek nem korlátozzák a törvény által biztosított jogaidat.',
    contactHeading: 'Változások és kapcsolat',
    contact: (email: ReactNode) =>
      rich(
        'Ha ezek a feltételek megváltoznak, a fenti dátum is változik. Kérdéseiddel írj a következő címre: ',
        email,
        '.',
      ),
  },
})
