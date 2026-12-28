// マイページ → キャンセル手続きページ → 氏名の入力による確認 → キャンセル
//
// `SHINJINOU` has no capacity, so the entries made here never take a seat
// another spec is counting on.

import {expect, test} from '@playwright/test';
import {SHINJINOU} from '../support/fixtures';
import {
  followVerificationLink,
  holdClientBundle,
  loginParticipantThroughForm,
  mypageEntryStatus,
  submitEntryForm,
} from '../support/ui';

/** The cancel page's field label for an entry made under `name`. */
function confirmNameLabel(name: string): string {
  return `確認のため、エントリー時の氏名「${name}」を入力してください`;
}

test('the cancel button only becomes pressable once the entry name is typed', async ({
  page,
  request,
}) => {
  const participant = await submitEntryForm(page, SHINJINOU, {
    name: '取消　太郎',
  });
  await followVerificationLink(page, request, SHINJINOU, participant.email);
  await loginParticipantThroughForm(page, participant);

  await page
    .getByRole('link', {name: 'エントリーのキャンセル手続きへ'})
    .click();
  const field = page.getByLabel(confirmNameLabel(participant.name));
  const button = page.getByRole('button', {name: 'エントリーをキャンセルする'});
  await expect(button).toBeDisabled();

  await field.fill('取消');
  await expect(button).toBeDisabled();

  // Backing out leaves the entry as it was.
  await page
    .getByRole('link', {name: 'キャンセルせずにマイページへ戻る'})
    .click();
  await expect(mypageEntryStatus(page, 'confirmed')).toBeVisible();

  // The space between the two names is not what the check asks about.
  await page
    .getByRole('link', {name: 'エントリーのキャンセル手続きへ'})
    .click();
  await field.fill('取消 太郎');
  await expect(button).toBeEnabled();
  await button.click();

  await expect(page.getByRole('status')).toContainText(
    'のエントリーをキャンセルしました。',
  );
  await expect(mypageEntryStatus(page, 'cancelled')).toBeVisible();
  await expect(
    page.getByRole('link', {name: 'エントリーのキャンセル手続きへ'}),
  ).toHaveCount(0);
});

test('without the client bundle, a wrong name is refused by the server', async ({
  page,
  request,
}) => {
  const participant = await submitEntryForm(page, SHINJINOU, {
    name: '無効太郎',
  });
  await followVerificationLink(page, request, SHINJINOU, participant.email);
  await loginParticipantThroughForm(page, participant);
  const cancelPath = await page
    .getByRole('link', {name: 'エントリーのキャンセル手続きへ'})
    .getAttribute('href');
  if (cancelPath === null) {
    throw new Error('the cancel link has no href');
  }

  // Held for the rest of the test: every submission below is the browser's
  // own, as it is before hydration on a slow phone (or with JS off).
  await holdClientBundle(page);
  await page.goto(cancelPath, {waitUntil: 'commit'});

  const field = page.getByLabel(confirmNameLabel(participant.name));
  const button = page.getByRole('button', {name: 'エントリーをキャンセルする'});
  // Pressable before hydration, or a visitor without JS could never cancel.
  await expect(button).toBeEnabled();
  await field.fill('別人花子');
  await button.click();

  await expect(page.getByRole('alert')).toHaveText(
    '氏名が一致しません。表示されている氏名を入力してください',
  );
  await expect(field).toHaveValue('別人花子');

  await field.fill(participant.name);
  await button.click();
  await expect(page.getByRole('status')).toContainText(
    'のエントリーをキャンセルしました。',
  );
  await expect(mypageEntryStatus(page, 'cancelled')).toBeVisible();
});
