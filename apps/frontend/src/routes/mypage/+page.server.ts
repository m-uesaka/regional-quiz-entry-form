import {error, redirect} from '@sveltejs/kit';
import {createApiClient} from '$lib/api';
import {
  clearParticipantSession,
  PARTICIPANT_LOGIN_PATH,
  redirectToParticipantLogin,
} from '$lib/server/participant-session';
import type {Actions, PageServerLoad} from './$types';

export const load: PageServerLoad = async ({cookies, fetch, url}) => {
  const api = createApiClient(fetch);
  const res = await api.api.mypage.entries.$get();
  if (!res.ok) {
    if (res.status === 401) {
      // No session (or one the API no longer honours): the participant is
      // sent to the login form rather than shown an error they can do
      // nothing about.
      redirectToParticipantLogin(cookies, url);
    }
    throw error(502, 'マイページ情報の取得に失敗しました');
  }

  const entries = await res.json();
  // The cancel page lands here with `?cancelled=<entryId>` to have the
  // outcome said. The id is only trusted to pick one of the
  // participant's own entries that really is cancelled, so an unknown,
  // malformed or stale one shows nothing rather than an error.
  const cancelledId = url.searchParams.get('cancelled');
  const cancelledEntry =
    entries.find(
      entry => entry.id === cancelledId && entry.status === 'cancelled',
    ) ?? null;

  return {entries, cancelledEntry};
};

export const actions = {
  logout: async ({cookies, fetch, url}) => {
    const api = createApiClient(fetch);
    // The endpoint cannot fail on the backend's own terms -- it only writes
    // a header -- but reaching it can, and in two ways: an error status, or
    // no response at all. `handleFetch` throws outright on an unset or
    // malformed `BACKEND_URL` (see `backendOrigin()` in
    // `$lib/server/backend-fetch`), and an unreachable Worker rejects the
    // `fetch`. Left uncaught, that would surface a 500 to someone who asked
    // to be logged out and leave the session standing -- the one outcome
    // not worth reporting back.
    const res = await api.api.auth.participant.logout.$post().catch(() => null);
    // On success the deletion `Set-Cookie` the API answered with is already
    // on its way to the browser: `handleFetch` in `src/hooks.server.ts`
    // moves it into SvelteKit's cookie jar as the call comes back. Only the
    // case where nothing came back needs handling here. The JWT stays
    // signed either way (see
    // `apps/backend/src/routes/participant-auth.ts`).
    if (!res?.ok) {
      clearParticipantSession(cookies, url);
    }
    redirect(303, PARTICIPANT_LOGIN_PATH);
  },
} satisfies Actions;
