import {render, screen, within} from '@testing-library/svelte';
import {describe, expect, it} from 'vitest';
import {
  ENTRY_STATUS_LABELS,
  EntryStatusSchema,
  TOURNAMENT_TYPE_LABELS,
  type MypageEntry,
} from '@regional-quiz/shared';
import Page from './+page.svelte';

const OPEN_PERIOD = {
  entryOpensAt: '2020-01-01T00:00:00.000Z',
  entryClosesAt: '2099-01-01T00:00:00.000Z',
};

const ENTRIES: MypageEntry[] = [
  {
    id: '00000000-0000-0000-0000-000000000001',
    tournamentId: '00000000-0000-0000-0000-000000000002',
    status: 'confirmed',
    waitlistPosition: null,
    tournament: {
      name: 'テスト地域大会',
      type: 'saikyoi',
      regionId: '00000000-0000-0000-0000-000000000003',
      regionSlug: 'tokyo',
      entriesPaused: false,
      ...OPEN_PERIOD,
    },
  },
  {
    id: '00000000-0000-0000-0000-000000000004',
    tournamentId: '00000000-0000-0000-0000-000000000005',
    status: 'waitlisted',
    waitlistPosition: 2,
    tournament: {
      name: 'テスト地域大会',
      type: 'shinjinou',
      regionId: '00000000-0000-0000-0000-000000000003',
      regionSlug: 'tokyo',
      entriesPaused: false,
      ...OPEN_PERIOD,
    },
  },
];

const CLOSED_PERIOD = {
  entryOpensAt: '2020-01-01T00:00:00.000Z',
  entryClosesAt: '2020-01-02T00:00:00.000Z',
};

function renderPage(
  entries: MypageEntry[],
  cancelledEntry: MypageEntry | null = null,
) {
  render(Page, {
    props: {
      params: {},
      data: {loggedIn: true, entries, cancelledEntry},
      form: null,
    },
  });
}

const CANCEL_LINK_NAME = 'エントリーのキャンセル手続きへ';

describe('mypage +page.svelte', () => {
  it('shows an entry for both the saikyoi and shinjinou tournament in the region', () => {
    renderPage(ENTRIES);

    expect(screen.getByText(/最強位/)).toBeInTheDocument();
    expect(screen.getByText(/新人王/)).toBeInTheDocument();
  });

  it('names each tournament type with its shared label', () => {
    renderPage(ENTRIES);

    const headings = screen.getAllByRole('heading', {level: 2});
    expect(headings.map(heading => heading.textContent?.trim())).toEqual([
      `テスト地域大会(${TOURNAMENT_TYPE_LABELS.saikyoi})`,
      `テスト地域大会(${TOURNAMENT_TYPE_LABELS.shinjinou})`,
    ]);
  });

  it.each(EntryStatusSchema.options)(
    'shows the %s status by its Japanese label rather than its code',
    status => {
      renderPage([{...ENTRIES[0], status}]);

      expect(screen.getByText(ENTRY_STATUS_LABELS[status])).toBeInTheDocument();
      expect(
        screen.queryByText(status, {exact: false}),
      ).not.toBeInTheDocument();
    },
  );

  it('links each entry to its own edit page', () => {
    renderPage(ENTRIES);

    const links = screen.getAllByRole('link', {name: '編集する'});
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      `/mypage/entries/${ENTRIES[0].id}/edit`,
      `/mypage/entries/${ENTRIES[1].id}/edit`,
    ]);
  });

  it('offers no edit link once the entry period has closed', () => {
    renderPage([
      {
        ...ENTRIES[0],
        tournament: {
          ...ENTRIES[0].tournament,
          entryClosesAt: '2020-01-02T00:00:00.000Z',
        },
      },
    ]);

    expect(
      screen.queryByRole('link', {name: '編集する'}),
    ).not.toBeInTheDocument();
    expect(screen.getByText('編集期間は終了しました')).toBeInTheDocument();
  });

  it('offers no edit link for a cancelled entry', () => {
    renderPage([{...ENTRIES[0], status: 'cancelled'}]);

    expect(
      screen.queryByRole('link', {name: '編集する'}),
    ).not.toBeInTheDocument();
  });

  it('explains the cancellation rather than the entry period for a cancelled entry still within an open period', () => {
    renderPage([{...ENTRIES[0], status: 'cancelled'}]);

    expect(
      screen.getByText('キャンセル済みのエントリーは編集できません'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('編集期間は終了しました'),
    ).not.toBeInTheDocument();
  });

  it('links every entry that is not already cancelled to its own cancel page', () => {
    renderPage(ENTRIES);

    const links = screen.getAllByRole('link', {name: CANCEL_LINK_NAME});
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      `/mypage/entries/${ENTRIES[0].id}/cancel`,
      `/mypage/entries/${ENTRIES[1].id}/cancel`,
    ]);
  });

  it('cancels nothing from mypage itself', () => {
    renderPage(ENTRIES);

    // The cancellation happens on its own page, behind the typed name, so
    // nothing here can be pressed into cancelling.
    expect(
      screen.queryByRole('button', {name: /キャンセル/}),
    ).not.toBeInTheDocument();
    expect(document.querySelector('form')).toBeNull();
  });

  it('keeps the cancel link off the row the edit link is on', () => {
    renderPage([ENTRIES[0]]);

    const edit = screen.getByRole('link', {name: '編集する'});
    const cancel = screen.getByRole('link', {name: CANCEL_LINK_NAME});
    expect(edit.parentElement).not.toContain(cancel);
  });

  it('still offers cancelling once the entry period has closed', () => {
    renderPage([
      {...ENTRIES[0], tournament: {...ENTRIES[0].tournament, ...CLOSED_PERIOD}},
    ]);

    expect(
      screen.getByRole('link', {name: CANCEL_LINK_NAME}),
    ).toBeInTheDocument();
  });

  it('offers no cancel link for an already-cancelled entry', () => {
    renderPage([{...ENTRIES[0], status: 'cancelled'}]);

    expect(
      screen.queryByRole('link', {name: CANCEL_LINK_NAME}),
    ).not.toBeInTheDocument();
  });

  it('shows no outcome when nothing was just cancelled', () => {
    renderPage(ENTRIES);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says which entry was just cancelled and how to enter again', () => {
    const cancelled: MypageEntry = {...ENTRIES[0], status: 'cancelled'};
    renderPage([cancelled], cancelled);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(
      `テスト地域大会(${TOURNAMENT_TYPE_LABELS.saikyoi})のエントリーをキャンセルしました。`,
    );
    expect(status).toHaveTextContent('キャンセル待ちになります');
    expect(
      within(status).getByRole('link', {name: 'エントリーフォーム'}),
    ).toHaveAttribute('href', '/tokyo/saikyoi/entry');
  });

  it('offers no re-entry link while the tournament has paused taking entries', () => {
    const cancelled: MypageEntry = {
      ...ENTRIES[0],
      status: 'cancelled',
      tournament: {...ENTRIES[0].tournament, entriesPaused: true},
    };
    renderPage([cancelled], cancelled);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('のエントリーをキャンセルしました。');
    expect(status).toHaveTextContent(
      'この大会のエントリー受付は現在一時停止中のため、再エントリーできるのは受付が再開されてからです。',
    );
    expect(status).not.toHaveTextContent('申し込むこともできます');
    expect(within(status).queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers no re-entry once the entry period has closed', () => {
    const cancelled: MypageEntry = {
      ...ENTRIES[0],
      status: 'cancelled',
      tournament: {...ENTRIES[0].tournament, ...CLOSED_PERIOD},
    };
    renderPage([cancelled], cancelled);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('のエントリーをキャンセルしました。');
    expect(within(status).queryByRole('link')).not.toBeInTheDocument();
  });
});
