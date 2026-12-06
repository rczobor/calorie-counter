// Its own module: every launch checks for an invitation link, and the
// invitation card need not load with it.
/** The `#invite=` token of a household invitation link, if this is one. */
export function readInvitationToken() {
  return typeof window === 'undefined'
    ? ''
    : (new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? '')
}
