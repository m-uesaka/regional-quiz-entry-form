import {describe, expect, it} from 'vitest';
import type {HttpError, Redirect} from '@sveltejs/kit';
import type {MypageEntryDetail} from '@regional-quiz/shared';
import {
  fakePlatform,
  TOKYO_SAIKYOI_LIST_KEY,
} from '../../../../../test-support/fake-platform';
import {fakeCookies} from '../../../../../test-support/fake-cookies';
import {
  fakeFetch,
  type RecordedRequest,
} from '../../../../../test-support/fake-fetch';
import {actions, load} from './+page.server';

const ENTRY: MypageEntryDetail = {
  id: '00000000-0000-0000-0000-000000000001',
  tournamentId: '00000000-0000-0000-0000-000000000002',
  name: '山田 太郎',
  furigana: 'やまだ たろう',
  displayName: '太郎',
  regulationLabels: ['一般の部'],
  freeText: '自由記述',
  customFieldValues: {t_shirt_size: 'M'},
  status: 'confirmed',
  waitlistPosition: null,
  tournament: {
    name: 'テスト大会',
    type: 'saikyoi',
    regionId: '00000000-0000-0000-0000-000000000003',
    regionSlug: 'tokyo',
    entriesPaused: false,
    entryOpensAt: '2020-01-01T00:00:00.000Z',
    entryClosesAt: '2099-01-01T00:00:00.000Z',
  },
  formFieldDefs: [],
};

const ENTRY_PATH = `/api/mypage/entries/${ENTRY.id}`;
const PAGE_URL = `http://localhost/mypage/entries/${ENTRY.id}/cancel`;

/**
 * Builds a fake `fetch` answering the entry-detail GET and the DELETE the
 * action makes.
 * @param options The statuses to answer with, and the entry the GET returns.
 * @param requests Collects the requests sent.
 */
function fakeApi(
  options: {
    entry?: MypageEntryDetail;
    detailStatus?: number;
    deleteStatus?: number;
  } = {},
  requests?: RecordedRequest[],
): typeof fetch {
  const deleteStatus = options.deleteStatus ?? 200;
  return fakeFetch(
    [
      {
        method: 'DELETE',
        url: ENTRY_PATH,
        status: deleteStatus,
        body: deleteStatus === 200 ? {ok: true} : {},
      },
      {
        method: 'GET',
        url: ENTRY_PATH,
        status: options.detailStatus ?? 200,
        body: options.entry ?? ENTRY,
      },
    ],
    requests,
  );
}

/** Builds the partial `RequestEvent` `load` needs, cast for test use. */
function buildLoadEvent(
  fetchImpl: typeof fetch,
  deleted: string[] = [],
  entryId: string = ENTRY.id,
): Parameters<typeof load>[0] {
  return {
    params: {entryId},
    fetch: fetchImpl,
    cookies: fakeCookies(deleted),
    url: new URL(PAGE_URL),
  } as Parameters<typeof load>[0];
}

/** Builds the partial `RequestEvent` the form action needs. */
function buildActionEvent(
  fetchImpl: typeof fetch,
  confirmName: string | null,
  options: {
    deleted?: string[];
    platform?: App.Platform;
    entryId?: string;
  } = {},
): Parameters<typeof actions.default>[0] {
  const formData = new FormData();
  if (confirmName !== null) {
    formData.set('confirmName', confirmName);
  }
  return {
    params: {entryId: options.entryId ?? ENTRY.id},
    fetch: fetchImpl,
    platform: options.platform,
    cookies: fakeCookies(options.deleted ?? []),
    url: new URL(PAGE_URL),
    request: {formData: async () => formData},
  } as Parameters<typeof actions.default>[0];
}

describe('cancel +page.server load', () => {
  it('returns only what the page shows of the entry', async () => {
    const result = await load(buildLoadEvent(fakeApi()));

    expect(result).toEqual({
      entry: {
        id: ENTRY.id,
        name: ENTRY.name,
        status: ENTRY.status,
        waitlistPosition: ENTRY.waitlistPosition,
        tournament: ENTRY.tournament,
      },
    });
  });

  it('still loads an already-cancelled entry, for the page to say so', async () => {
    const result = await load(
      buildLoadEvent(fakeApi({entry: {...ENTRY, status: 'cancelled'}})),
    );

    expect(result).toMatchObject({entry: {status: 'cancelled'}});
  });

  it('redirects to the login page when not logged in', async () => {
    const deleted: string[] = [];

    await expect(
      load(buildLoadEvent(fakeApi({detailStatus: 401}), deleted)),
    ).rejects.toMatchObject({
      status: 303,
      location: '/mypage/login',
    } satisfies Partial<Redirect>);
    expect(deleted).toEqual(['participant_session']);
  });

  it('throws 404 when the entry is not the participant’s own', async () => {
    await expect(
      load(buildLoadEvent(fakeApi({detailStatus: 404}))),
    ).rejects.toMatchObject({
      status: 404,
      body: {message: 'エントリーが見つかりません'},
    } satisfies Partial<HttpError>);
  });

  it('throws 404 without calling the API when the id is malformed', async () => {
    const requests: RecordedRequest[] = [];

    await expect(
      load(buildLoadEvent(fakeApi({}, requests), [], 'not-a-uuid')),
    ).rejects.toMatchObject({status: 404} satisfies Partial<HttpError>);
    expect(requests).toEqual([]);
  });

  it('throws 502 when the entry request fails', async () => {
    await expect(
      load(buildLoadEvent(fakeApi({detailStatus: 500}))),
    ).rejects.toMatchObject({status: 502} satisfies Partial<HttpError>);
  });
});

describe('cancel +page.server action', () => {
  it.each(['山田 太郎', '山田　太郎', '山田太郎', ' 山田太郎 '])(
    'cancels the entry when %j is typed, then reports it on mypage',
    async typed => {
      const requests: RecordedRequest[] = [];

      await expect(
        actions.default(buildActionEvent(fakeApi({}, requests), typed)),
      ).rejects.toMatchObject({
        status: 303,
        location: `/mypage?cancelled=${ENTRY.id}`,
      } satisfies Partial<Redirect>);
      expect(requests.map(({method}) => method)).toEqual(['GET', 'DELETE']);
    },
  );

  it.each([
    {what: 'another name', typed: '山田花子'},
    {what: 'part of the name', typed: '山田'},
    {what: 'nothing', typed: ''},
  ])(
    'refuses $what without cancelling, keeping what was typed',
    async ({typed}) => {
      const requests: RecordedRequest[] = [];

      const result = await actions.default(
        buildActionEvent(fakeApi({}, requests), typed),
      );

      expect(result).toMatchObject({
        status: 400,
        data: {
          confirmNameError:
            '氏名が一致しません。表示されている氏名を入力してください',
          confirmName: typed,
          expectedName: ENTRY.name,
        },
      });
      expect(requests.map(({method}) => method)).toEqual(['GET']);
    },
  );

  it('refuses a body without the field at all', async () => {
    const result = await actions.default(buildActionEvent(fakeApi(), null));

    expect(result).toMatchObject({status: 400});
  });

  it('checks the name the API holds, not one the client could send', async () => {
    // The entry's name changed since the page was rendered: the old one no
    // longer confirms anything.
    const result = await actions.default(
      buildActionEvent(
        fakeApi({entry: {...ENTRY, name: '鈴木一郎'}}),
        '山田太郎',
      ),
    );

    // And says which name it checked against: `load` doesn't re-run after
    // an enhanced `fail`, so the page would otherwise keep asking for the
    // old one.
    expect(result).toMatchObject({
      status: 400,
      data: {confirmName: '山田太郎', expectedName: '鈴木一郎'},
    });
  });

  it('drops the cached public list of the cancelled entry (#125)', async () => {
    const {platform, stored} = fakePlatform();
    stored.set(TOKYO_SAIKYOI_LIST_KEY, Response.json([]));

    await expect(
      actions.default(buildActionEvent(fakeApi(), '山田太郎', {platform})),
    ).rejects.toMatchObject({status: 303});

    expect(stored.has(TOKYO_SAIKYOI_LIST_KEY)).toBe(false);
  });

  it('keeps the cached list when the typed name is refused', async () => {
    const {platform, stored} = fakePlatform();
    stored.set(TOKYO_SAIKYOI_LIST_KEY, Response.json([]));

    await actions.default(buildActionEvent(fakeApi(), '山田花子', {platform}));

    expect(stored.has(TOKYO_SAIKYOI_LIST_KEY)).toBe(true);
  });

  it('keeps the cached list when the cancellation fails', async () => {
    const {platform, stored} = fakePlatform();
    stored.set(TOKYO_SAIKYOI_LIST_KEY, Response.json([]));

    await actions.default(
      buildActionEvent(fakeApi({deleteStatus: 500}), '山田太郎', {platform}),
    );

    expect(stored.has(TOKYO_SAIKYOI_LIST_KEY)).toBe(true);
  });

  it('still cancels when the cache cannot be reached', async () => {
    const {platform} = fakePlatform({failDelete: true});

    await expect(
      actions.default(buildActionEvent(fakeApi(), '山田太郎', {platform})),
    ).rejects.toMatchObject({status: 303});
  });

  it('redirects to the login page when the session is gone before the check', async () => {
    const deleted: string[] = [];

    await expect(
      actions.default(
        buildActionEvent(fakeApi({detailStatus: 401}), '山田太郎', {deleted}),
      ),
    ).rejects.toMatchObject({
      status: 303,
      location: '/mypage/login',
    } satisfies Partial<Redirect>);
    expect(deleted).toEqual(['participant_session']);
  });

  it('redirects to the login page when the session dies before the cancellation', async () => {
    const deleted: string[] = [];

    await expect(
      actions.default(
        buildActionEvent(fakeApi({deleteStatus: 401}), '山田太郎', {deleted}),
      ),
    ).rejects.toMatchObject({
      status: 303,
      location: '/mypage/login',
    } satisfies Partial<Redirect>);
    expect(deleted).toEqual(['participant_session']);
  });

  it('throws 404 when the entry cannot be read', async () => {
    await expect(
      actions.default(
        buildActionEvent(fakeApi({detailStatus: 404}), '山田太郎'),
      ),
    ).rejects.toMatchObject({status: 404} satisfies Partial<HttpError>);
  });

  it('fails with 404, keeping the typed name, when the entry is gone by the cancellation', async () => {
    const result = await actions.default(
      buildActionEvent(fakeApi({deleteStatus: 404}), '山田太郎'),
    );

    expect(result).toMatchObject({
      status: 404,
      data: {error: 'エントリーが見つかりません', confirmName: '山田太郎'},
    });
  });

  it('fails with 502, keeping the typed name, when the cancellation request fails', async () => {
    const result = await actions.default(
      buildActionEvent(fakeApi({deleteStatus: 500}), '山田太郎'),
    );

    expect(result).toMatchObject({
      status: 502,
      data: {confirmName: '山田太郎'},
    });
  });

  it('throws 502 when the entry request fails', async () => {
    await expect(
      actions.default(
        buildActionEvent(fakeApi({detailStatus: 500}), '山田太郎'),
      ),
    ).rejects.toMatchObject({status: 502} satisfies Partial<HttpError>);
  });

  it('asks the API again for an entry cancelled since the page loaded', async () => {
    // The API answers a repeated cancellation with success, so a second
    // submission (or another tab) lands on mypage like the first.
    const requests: RecordedRequest[] = [];

    await expect(
      actions.default(
        buildActionEvent(
          fakeApi({entry: {...ENTRY, status: 'cancelled'}}, requests),
          '山田太郎',
        ),
      ),
    ).rejects.toMatchObject({
      status: 303,
      location: `/mypage?cancelled=${ENTRY.id}`,
    } satisfies Partial<Redirect>);
    expect(requests.map(({method}) => method)).toEqual(['GET', 'DELETE']);
  });
});
