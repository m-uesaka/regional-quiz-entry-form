import {render, screen} from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import {describe, expect, it} from 'vitest';
import {TOURNAMENT_TYPE_LABELS} from '@regional-quiz/shared';
import Page from './+page.svelte';

type PageData = Parameters<typeof Page>[1]['data'];
type ActionResult = Parameters<typeof Page>[1]['form'];
type Entry = PageData['entry'];

const ENTRY: Entry = {
  id: '00000000-0000-0000-0000-000000000001',
  name: '山田 太郎',
  status: 'confirmed',
  waitlistPosition: null,
  tournament: {
    name: 'テスト大会',
    type: 'saikyoi',
    regionId: '00000000-0000-0000-0000-000000000003',
    regionSlug: 'tokyo',
    entryOpensAt: '2020-01-01T00:00:00.000Z',
    entryClosesAt: '2099-01-01T00:00:00.000Z',
  },
};

const CLOSED_TOURNAMENT = {
  ...ENTRY.tournament,
  entryClosesAt: '2020-01-02T00:00:00.000Z',
};

const LABEL = '確認のため、エントリー時の氏名「山田 太郎」を入力してください';

function renderPage(entry: Entry = ENTRY, form: ActionResult = null) {
  render(Page, {
    props: {params: {entryId: entry.id}, data: {loggedIn: true, entry}, form},
  });
}

function cancelButton(): HTMLElement {
  return screen.getByRole('button', {name: 'エントリーをキャンセルする'});
}

describe('cancel +page.svelte', () => {
  it('names the entry being cancelled', () => {
    renderPage();

    expect(screen.getByRole('heading', {level: 2})).toHaveTextContent(
      `テスト大会(${TOURNAMENT_TYPE_LABELS.saikyoi})`,
    );
  });

  it('says that cancelling cannot be undone and re-entering may be waitlisted', () => {
    renderPage();

    expect(
      screen.getByText(
        'キャンセルすると、マイページから元に戻すことはできません。',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/キャンセル待ちの方にすぐ繰り上がる/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/定員に達している場合は、キャンセル待ちになります/),
    ).toBeInTheDocument();
  });

  it('says re-entering is impossible once the entry period has closed', () => {
    renderPage({...ENTRY, tournament: CLOSED_TOURNAMENT});

    expect(
      screen.getByText(/再びエントリーすることはできません/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/改めて申し込む必要があります/),
    ).not.toBeInTheDocument();
  });

  it('tells a waitlisted participant they lose their place in the queue', () => {
    renderPage({...ENTRY, status: 'waitlisted', waitlistPosition: 3});

    expect(
      screen.getByText('キャンセル待ちの順番(3番目)は失われます。'),
    ).toBeInTheDocument();
  });

  it('shows the exact name to type in the field label', () => {
    renderPage();

    expect(screen.getByLabelText(LABEL)).toHaveAttribute('name', 'confirmName');
  });

  it('keeps the cancel button disabled until the typed name matches', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(cancelButton()).toBeDisabled();
    await user.type(screen.getByLabelText(LABEL), '山田');
    expect(cancelButton()).toBeDisabled();
    await user.type(screen.getByLabelText(LABEL), '太郎');
    expect(cancelButton()).toBeEnabled();
  });

  it('accepts the name typed with a full-width space', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(LABEL), '山田　太郎');

    expect(cancelButton()).toBeEnabled();
  });

  it('does not focus the cancel button', () => {
    renderPage();

    expect(cancelButton()).not.toHaveFocus();
  });

  it('offers the way back to mypage without cancelling', () => {
    renderPage();

    expect(
      screen.getByRole('link', {name: 'キャンセルせずにマイページへ戻る'}),
    ).toHaveAttribute('href', '/mypage');
  });

  it('shows a refused name under the field, keeping what was typed', () => {
    renderPage(ENTRY, {
      confirmNameError:
        '氏名が一致しません。表示されている氏名を入力してください',
      confirmName: '山田花子',
    });

    const field = screen.getByLabelText(LABEL);
    expect(field).toHaveValue('山田花子');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('氏名が一致しません');
  });

  it('drops the refusal once the typed name matches', async () => {
    const user = userEvent.setup();
    renderPage(ENTRY, {
      confirmNameError:
        '氏名が一致しません。表示されている氏名を入力してください',
      confirmName: '山田',
    });

    await user.type(screen.getByLabelText(LABEL), '太郎');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error a failed cancellation came back with', () => {
    renderPage(ENTRY, {
      error:
        'エントリーのキャンセルに失敗しました。時間をおいてもう一度お試しください',
      confirmName: '山田太郎',
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'エントリーのキャンセルに失敗しました',
    );
    expect(screen.getByLabelText(LABEL)).toHaveValue('山田太郎');
  });

  it('offers no form for an already-cancelled entry', () => {
    renderPage({...ENTRY, status: 'cancelled'});

    expect(
      screen.getByText('このエントリーはすでにキャンセルされています。'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', {name: 'マイページへ戻る'}),
    ).toHaveAttribute('href', '/mypage');
  });
});
