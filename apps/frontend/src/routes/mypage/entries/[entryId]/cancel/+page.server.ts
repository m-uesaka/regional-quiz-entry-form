import {error, fail, redirect, type Cookies} from '@sveltejs/kit';
import type {MypageEntryDetail} from '@regional-quiz/shared';
import {createApiClient} from '$lib/api';
import {matchesCancelChallenge} from '$lib/cancel-challenge';
import {readString} from '$lib/form-data';
import {dropCachedEntryList} from '$lib/server/entry-list-cache';
import {redirectToParticipantLogin} from '$lib/server/participant-session';
import {parseEntryId} from '$lib/server/route-id';
import type {Actions, PageServerLoad} from './$types';

/** What a typed name that doesn't confirm the cancellation is told. */
const CONFIRM_NAME_MISMATCH_MESSAGE =
  '氏名が一致しません。表示されている氏名を入力してください';

/**
 * Reads the participant's own entry, answering the failures the way the
 * edit page does: no session goes to the login form, and anything but a 404
 * is our failure.
 * @param api The client to read through.
 * @param entryId The entry, already checked by `parseEntryId`.
 * @param cookies The request's cookies, for the login redirect.
 * @param url The request's URL, for the login redirect.
 * @return The entry as the API answers it.
 */
async function fetchOwnEntry(
  api: ReturnType<typeof createApiClient>,
  entryId: string,
  cookies: Cookies,
  url: URL,
): Promise<MypageEntryDetail> {
  const res = await api.api.mypage.entries[':entryId'].$get({
    param: {entryId},
  });
  if (!res.ok) {
    if (res.status === 401) {
      // No session (or one the API no longer honours, or one that died
      // between the page load and the submission): the participant is sent
      // to the login form rather than shown an error they can do nothing
      // about.
      redirectToParticipantLogin(cookies, url);
    }
    if (res.status === 404) {
      error(404, 'エントリーが見つかりません');
    }
    error(502, 'エントリー情報の取得に失敗しました');
  }
  return res.json();
}

/**
 * Loads the entry the page asks about. Only what the page shows is handed
 * on: the detail also carries every answer the participant gave, none of
 * which this page needs in its HTML.
 *
 * An entry that is already cancelled still loads -- the page tells the
 * participant so in place of the form, with the way back to mypage, rather
 * than as a bare error page (the app has no `+error.svelte` of its own).
 */
export const load: PageServerLoad = async ({cookies, params, fetch, url}) => {
  const entryId = parseEntryId(params.entryId);
  const api = createApiClient(fetch);
  const {id, name, status, waitlistPosition, tournament} = await fetchOwnEntry(
    api,
    entryId,
    cookies,
    url,
  );
  return {entry: {id, name, status, waitlistPosition, tournament}};
};

export const actions = {
  default: async ({cookies, params, request, fetch, platform, url}) => {
    // The page's own form only posts to an id `load` accepted, but a post can
    // be sent to any URL.
    const entryId = parseEntryId(params.entryId);
    const api = createApiClient(fetch);

    // The name the typed answer is checked against, and the list whose
    // cached copy goes, both come from the API (which also re-checks
    // ownership) rather than from the form.
    const entry = await fetchOwnEntry(api, entryId, cookies, url);

    const formData = await request.formData();
    // Echoed back with every failure so the participant needn't type it
    // again.
    const confirmName = readString(formData, 'confirmName');
    // The page only enables its button on a match once it has hydrated;
    // before that (or with JS off) the button is live, so this is the check
    // that holds for everyone.
    if (!matchesCancelChallenge(confirmName, entry.name)) {
      return fail(400, {
        confirmNameError: CONFIRM_NAME_MISMATCH_MESSAGE,
        confirmName,
        // The name this check used. An enhanced `fail` doesn't re-run
        // `load`, so if the entry was renamed since the page loaded, the
        // page would otherwise keep asking for a name nothing can match.
        expectedName: entry.name,
      });
    }

    // An entry cancelled since the page loaded (another tab, a second
    // submission of this form) is not special-cased: the API answers a
    // repeated cancellation with success and promotes nobody, so the
    // participant lands on mypage seeing it cancelled, which is what they
    // asked for.
    const res = await api.api.mypage.entries[':entryId'].$delete({
      param: {entryId},
    });
    if (!res.ok) {
      if (res.status === 401) {
        // The session can die between the two calls this action makes.
        redirectToParticipantLogin(cookies, url);
      }
      if (res.status === 404) {
        return fail(404, {error: 'エントリーが見つかりません', confirmName});
      }
      return fail(502, {
        error:
          'エントリーのキャンセルに失敗しました。時間をおいてもう一度お試しください',
        confirmName,
      });
    }

    // The entry now reads キャンセル on its tournament's public list (and
    // may have promoted a waitlisted one), so the cached copy goes (#125).
    await dropCachedEntryList(platform, url.origin, entry.tournament);

    // mypage says what was cancelled and how to enter again; it only trusts
    // the id to pick one of the participant's own, already-cancelled
    // entries.
    redirect(303, `/mypage?cancelled=${entryId}`);
  },
} satisfies Actions;
