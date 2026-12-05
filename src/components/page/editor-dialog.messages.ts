import { defineMessages } from '@/i18n/messages'

export const messages = defineMessages({
  en: {
    description:
      'Changes are saved only when you choose Save. Closing keeps your meal draft in this tab.',
    close: 'Close editor',
    discardTitle: 'Discard changes?',
    discardDescription: 'Your unsaved changes will be lost.',
    discard: 'Discard changes',
    leaveTitle: 'Leave without saving?',
    leaveDescription: 'Your changes have not been saved.',
    leavePage: 'Leave page',
  },
  hu: {
    description:
      'A módosítások csak a Mentés gombbal mentődnek el. Ha bezárod, az étkezés piszkozata megmarad ezen a lapon.',
    close: 'Szerkesztő bezárása',
    discardTitle: 'Elveted a módosításokat?',
    discardDescription: 'A nem mentett módosítások elvesznek.',
    discard: 'Módosítások elvetése',
    leaveTitle: 'Kilépsz mentés nélkül?',
    leaveDescription: 'A módosításaid még nincsenek mentve.',
    leavePage: 'Oldal elhagyása',
  },
})
