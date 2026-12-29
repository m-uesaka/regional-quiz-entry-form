// The screens the three flows go through, addressed the way the people in
// those flows address them: by the labels, buttons and links the pages
// actually render, never by a CSS class or a test-only attribute.
//
// Paths are relative, so they resolve against `baseURL` — the `vite dev`
// server (see `playwright.config.ts`).

import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  ENTRY_STATUS_LABELS,
  isFreeTextFieldType,
  labelPlainText,
  type EntryStatus,
} from '@regional-quiz/shared';
import {
  extractVerificationUrl,
  verificationMailSubject,
  waitForMail,
} from './api';
import {
  formFieldDefsOf,
  PARTICIPANT_PASSWORD,
  REGION,
  uniqueEmail,
  type FormFieldDefFixture,
  staffLoginScope,
  type StaffFixture,
  type TournamentFixture,
} from './fixtures';
import {FRONTEND_URL} from './env';

/** A participant's own view of their entries. */
export const MYPAGE_PATH = '/mypage';

/** Matches `PARTICIPANT_LOGIN_PATH` in `apps/frontend/src/lib/server/participant-session.ts`. */
export const PARTICIPANT_LOGIN_PATH = '/mypage/login';

/** How long the Turnstile widget is given to produce its token. */
const TURNSTILE_TOKEN_TIMEOUT_MS = 20_000;

/** Matches `STAFF_LOGIN_PATH` in `apps/frontend/src/lib/server/staff-login.ts`. */
const STAFF_LOGIN_PATH = '/staff/login';

/** What a participant fills the entry form in with. */
export interface EntryFormInput {
  name?: string;
  furigana?: string;
  displayName?: string;
  email?: string;
  freeText?: string;
  /**
   * Answers to the tournament's custom fields, keyed by field key just as
   * `submitEntry()` in `./api.ts` keys them. Defaults to the tournament's
   * `defaultCustomFieldValues`, which satisfy its required fields.
   */
  customFieldValues?: Record<string, string | string[]>;
  /**
   * Whether the participant is logged in, in which case the form has no
   * address or password fields to fill (#117).
   */
  loggedIn?: boolean;
}

/** A participant the test created by filling the entry form in. */
export interface EntryFormParticipant {
  email: string;
  password: string;
  name: string;
  furigana: string;
  displayName: string;
}

/**
 * The entry form for one tournament.
 * @param tournament The tournament being entered.
 */
export function entryFormPath(tournament: TournamentFixture): string {
  return `/${REGION.slug}/${tournament.type}/entry`;
}

/**
 * The public entry list for one tournament.
 * @param tournament The tournament whose list is wanted.
 */
export function entryListPath(tournament: TournamentFixture): string {
  return `/${REGION.slug}/${tournament.type}/list`;
}

/**
 * The staff-only roster for one tournament.
 * @param tournament The tournament whose roster is wanted.
 */
export function staffEntriesPath(tournament: TournamentFixture): string {
  return `/staff/${REGION.slug}/${tournament.type}/entries`;
}

/**
 * Holds back every module the client bundle is assembled from, so that a
 * spec can drive the server-rendered page before it has hydrated.
 *
 * This is what pins down #90 — where hydration overwrote every field
 * rendered from a `value={...}` expression — rather than leaving it to
 * whether the machine happened to be slow. Under `vite dev` the bundle is
 * an unbundled module graph served over HTTP, so withholding those
 * responses withholds hydration.
 *
 * `page.goto()` has to be given `waitUntil: 'commit'` while the hold is on:
 * the page's module scripts are what `load` and `domcontentloaded` wait for.
 * @param page The page to hold the bundle back on.
 * @return Releases the held modules, letting the page hydrate.
 */
export async function holdClientBundle(page: Page): Promise<() => void> {
  let release = (): void => {};
  const released = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(/\.(js|ts|svelte)(\?|$)/, async (route, request) => {
    // Only this app's own modules are held. Turnstile's `api.js` is served
    // from Cloudflare and is no part of the client bundle: holding it would
    // leave the form with no token to submit, which is a different failure
    // from the one these specs are about.
    //
    // Compared against `FRONTEND_URL` rather than `page.url()`, which is
    // still `about:blank` for the requests of the very navigation this hold
    // is set up for.
    if (!request.url().startsWith(FRONTEND_URL)) {
      await route.continue();
      return;
    }
    await released;
    await route.continue();
  });
  return release;
}

/**
 * Types into one field and checks that what was typed stayed there.
 *
 * The check is also what would catch a return of #90, where hydrating the
 * server-rendered page overwrote every field rendered from a `value={...}`
 * expression: nothing here waits for the client bundle to take over, so
 * these forms are filled in exactly as fast as Playwright can drive them.
 * @param field The control to type into.
 * @param value The text to type.
 */
async function fillField(field: Locator, value: string): Promise<void> {
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

/**
 * Fills in every control of the entry form the page is already showing, as
 * a brand-new participant, without submitting it.
 *
 * Split out from `submitEntryForm()` so a spec can drive the form while the
 * client bundle is held back (`holdClientBundle()`) — nothing here waits for
 * hydration, so it works against the server's HTML just as well.
 * @param page The page to drive, already on the entry form.
 * @param tournament The tournament being entered.
 * @param input Fields the spec wants to pin down; anything left out gets a
 *     filler value.
 * @return The participant the form was filled in as.
 */
export async function fillEntryForm(
  page: Page,
  tournament: TournamentFixture,
  input: EntryFormInput = {},
): Promise<EntryFormParticipant> {
  const participant: EntryFormParticipant = {
    email: input.email ?? uniqueEmail('participant'),
    password: PARTICIPANT_PASSWORD,
    name: input.name ?? 'テスト太郎',
    furigana: input.furigana ?? 'てすとたろう',
    displayName: input.displayName ?? 'テスト太郎',
  };

  await fillField(page.getByLabel('氏名', {exact: true}), participant.name);
  await fillField(
    page.getByLabel('ふりがな', {exact: true}),
    participant.furigana,
  );
  await fillField(
    page.getByLabel('エントリーリスト掲載名', {exact: true}),
    participant.displayName,
  );
  if (!input.loggedIn) {
    await fillField(
      page.getByLabel('メールアドレス', {exact: true}),
      participant.email,
    );
    // Exact, or this would also match the confirmation field below it.
    await fillField(
      page.getByLabel('パスワード', {exact: true}),
      participant.password,
    );
    await fillField(
      page.getByLabel('パスワード(確認)', {exact: true}),
      participant.password,
    );
  }

  // Every one of them: an entry may claim several conditions, and the
  // specs assert that all of them come back out on the staff screens.
  const regulations = page.getByRole('group', {
    name: 'レギュレーションを選択してください',
  });
  for (const regulation of tournament.regulations) {
    await regulations.getByLabel(regulation.label, {exact: true}).check();
  }

  const answers =
    input.customFieldValues ?? tournament.defaultCustomFieldValues;
  for (const field of formFieldDefsOf(tournament)) {
    const answer = answers[field.fieldKey];
    // An optional field the spec didn't answer is simply left blank, the
    // same as a participant skipping it.
    if (answer !== undefined) {
      await answerCustomField(page, field, answer);
    }
  }

  if (input.freeText !== undefined) {
    await fillField(page.getByLabel('自由記述', {exact: true}), input.freeText);
  }

  await waitForTurnstileToken(page);

  return participant;
}

/**
 * Waits for the Turnstile widget to have put its token in the form.
 *
 * Addressed by the control's name rather than by anything visible, because
 * the widget has nothing to address: with the testing site key it solves
 * itself and the participant never touches it. The name is Cloudflare's, and
 * is what `apps/frontend`'s form actions read the token out of.
 *
 * Submitting before it lands would be refused by the API as a missing token,
 * intermittently and for reasons that have nothing to do with the flow under
 * test.
 * @param page The page holding the form.
 */
async function waitForTurnstileToken(page: Page): Promise<void> {
  await expect(
    page.locator('input[name="cf-turnstile-response"]'),
    // Longer than the default: this waits on a third-party script being
    // fetched and run, which on a cold CI runner is not instant.
  ).not.toHaveValue('', {timeout: TURNSTILE_TOKEN_TIMEOUT_MS});
}

/**
 * Waits for the notice an anonymous entry form turns into once submitted,
 * naming the address the mail went to. The notice reads as its heading,
 * which describes itself by the paragraph naming the address and takes
 * focus once the client bundle has hydrated the page.
 * @param page The page to drive.
 * @param email The address the form was submitted with.
 * @param options.hydrated Whether the page answering the submission is
 *     hydrated. A spec holding the client bundle back gets the server's
 *     HTML only, where nothing moves focus, so it passes `false`.
 */
export async function expectAnonymousEntryNotice(
  page: Page,
  email: string,
  {hydrated = true}: {hydrated?: boolean} = {},
): Promise<void> {
  const heading = page.getByRole('heading', {name: 'メールを送信しました'});
  if (hydrated) {
    await expect(heading).toBeFocused();
  }
  await expect(heading).toHaveAccessibleDescription(
    new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  );
}

/**
 * Opens the tournament's entry form, fills it in as a brand-new
 * participant and submits it.
 *
 * The entry is created `pending_verification`, so the form answers with the
 * "check your mail" notice rather than by navigating anywhere;
 * `openVerificationLink()` is what carries it on.
 * @param page The page to drive.
 * @param tournament The tournament being entered.
 * @param input Fields the spec wants to pin down; anything left out gets a
 *     filler value.
 */
export async function submitEntryForm(
  page: Page,
  tournament: TournamentFixture,
  input: EntryFormInput = {},
): Promise<EntryFormParticipant> {
  await page.goto(entryFormPath(tournament));
  await expect(
    page.getByRole('heading', {name: `${tournament.name} へのエントリー`}),
  ).toBeVisible();

  const participant = await fillEntryForm(page, tournament, input);

  await page.getByRole('button', {name: 'エントリーする'}).click();
  await expectAnonymousEntryNotice(page, participant.email);
  // The page answers before the entry is made (#117); the confirmation mail
  // is the last thing the background work does, so once it is in, the
  // account and the entry exist for whatever the spec does next.
  await waitForMail(
    page.request,
    participant.email,
    verificationMailSubject(tournament),
  );
  return participant;
}

/**
 * Answers one of a tournament's custom form fields.
 * @param page The page to drive.
 * @param field The field's seeded definition, which decides what control
 *     `DynamicFormField.svelte` rendered for it.
 * @param answer The answer to give.
 */
async function answerCustomField(
  page: Page,
  field: FormFieldDefFixture,
  answer: string | string[],
): Promise<void> {
  // Only a `checkbox` group offering options takes several answers; every
  // other control holds one.
  const options = Array.isArray(answer) ? answer : [answer];
  const isCheckboxGroup =
    field.fieldType === 'checkbox' && (field.options?.length ?? 0) > 0;
  if (!isCheckboxGroup && options.length !== 1) {
    throw new Error(
      `A ${field.fieldType} field holds one answer, but ${field.fieldKey} ` +
        `was given ${JSON.stringify(answer)}.`,
    );
  }

  // Not `exact` on the group's own label, because a required field's label
  // carries a trailing "*"; the options inside it are matched exactly.
  // Both are matched as the page names them: a label or option with an
  // `<a>` link in it is named by its text, not by the markup (#173).
  const label = labelPlainText(field.label);
  if (isFreeTextFieldType(field.fieldType)) {
    await fillField(page.getByLabel(label), options[0]);
    return;
  }
  switch (field.fieldType) {
    case 'radio':
      await page
        .getByRole('group', {name: label})
        .getByLabel(labelPlainText(options[0]), {exact: true})
        .check();
      return;
    case 'checkbox': {
      if (!isCheckboxGroup) {
        // A `checkbox` field with no options is a lone yes/no box labelled
        // by the field itself, not a group. No fixture seeds one, so how a
        // spec would say "check it" is left to whoever adds the first.
        throw new Error(
          `Answering the option-less checkbox ${field.fieldKey} is not ` +
            'implemented; no fixture seeds one.',
        );
      }
      const group = page.getByRole('group', {name: label});
      for (const option of options) {
        await group.getByLabel(labelPlainText(option), {exact: true}).check();
      }
      return;
    }
  }
}

/**
 * Waits for a participant's confirmation mail and opens the link in it, the
 * way following it out of a mail client -- or a mail scanner fetching it
 * first -- would. That alone confirms nothing (#190): the page only offers
 * the button `pressConfirmEntryButton()` presses.
 *
 * The link's origin is the `FRONTEND_URL` the backend was started with, so
 * it lands on the same `vite dev` server the rest of the flow is on.
 * @param page The page to open it in.
 * @param request An API context, used to read the mail stub.
 * @param tournament The tournament the entry was made to.
 * @param email The address the confirmation mail went to.
 * @return The link that was opened, so a spec can follow it a second time.
 */
export async function openVerificationLink(
  page: Page,
  request: APIRequestContext,
  tournament: TournamentFixture,
  email: string,
): Promise<string> {
  const mail = await waitForMail(
    request,
    email,
    verificationMailSubject(tournament),
  );
  const link = extractVerificationUrl(mail.html);
  await page.goto(link);
  return link;
}

/**
 * Presses the button `/verify` shows for the link it was opened with, which
 * is what spends the token and confirms the entry.
 * @param page A page on `/verify`, opened from a verification link.
 */
export async function pressConfirmEntryButton(page: Page): Promise<void> {
  await page.getByRole('button', {name: 'エントリーを確定する'}).click();
}

/**
 * Opens the participant's confirmation link and confirms the entry with it,
 * as the participant does.
 * @param page The page to open it in.
 * @param request An API context, used to read the mail stub.
 * @param tournament The tournament the entry was made to.
 * @param email The address the confirmation mail went to.
 * @return The link that was opened, so a spec can follow it a second time.
 */
export async function followVerificationLink(
  page: Page,
  request: APIRequestContext,
  tournament: TournamentFixture,
  email: string,
): Promise<string> {
  const link = await openVerificationLink(page, request, tournament, email);
  await pressConfirmEntryButton(page);
  return link;
}

/**
 * Signs a participant in and leaves them on mypage.
 *
 * Starts at `/mypage` rather than at the login form, because being bounced
 * there is how a participant reaches it: mypage is their own view, so an
 * anonymous visit is redirected rather than shown empty.
 * @param page The page to drive.
 * @param participant The participant to sign in as.
 */
export async function loginParticipantThroughForm(
  page: Page,
  participant: Pick<EntryFormParticipant, 'email' | 'password'>,
): Promise<void> {
  await page.goto(MYPAGE_PATH);
  await expect(page).toHaveURL(PARTICIPANT_LOGIN_PATH);

  await fillField(
    page.getByLabel('メールアドレス', {exact: true}),
    participant.email,
  );
  await fillField(
    page.getByLabel('パスワード', {exact: true}),
    participant.password,
  );
  await page.getByRole('button', {name: 'ログイン'}).click();
  await expect(page).toHaveURL(MYPAGE_PATH);
}

/**
 * Signs a staff member in from the login form the page is already showing.
 *
 * Where the login hands them next depends on the `redirectTo` the form was
 * reached with, so this only waits for the move off the form; the landing
 * page is the spec's assertion.
 * @param page The page to drive, already on the staff login form.
 * @param staff The staff account to sign in as.
 */
export async function loginStaffThroughForm(
  page: Page,
  staff: StaffFixture,
): Promise<void> {
  await expect(
    page.getByRole('heading', {name: 'スタッフログイン'}),
  ).toBeVisible();

  await fillField(page.getByLabel('メールアドレス'), staff.email);
  await page.getByLabel('区分').selectOption(staffLoginScope(staff));
  await fillField(page.getByLabel('パスワード'), staff.password);
  await page.getByRole('button', {name: 'ログイン'}).click();
  await page.waitForURL(url => !url.pathname.startsWith(STAFF_LOGIN_PATH));
}

/**
 * The status line mypage shows for an entry in `status`, read the way the
 * participant reads it: by its Japanese label, not the internal code (#304).
 *
 * Exact, because one label can contain another (`キャンセル` is a prefix of
 * `キャンセル待ち`).
 * @param page The page to look on, already on mypage.
 * @param status The status the entry is expected to be in.
 */
export function mypageEntryStatus(page: Page, status: EntryStatus): Locator {
  return page.getByText(`ステータス: ${ENTRY_STATUS_LABELS[status]}`, {
    exact: true,
  });
}

/**
 * Cancels the one entry mypage is showing, through its cancel page: follows
 * the link, types the name the entry was made under (the page's
 * confirmation), and presses the button. Waits for mypage to say the entry
 * was cancelled.
 * @param page The page to drive, already on mypage.
 * @param participant The participant whose entry it is; their `name` is
 *     what the cancel page asks to have typed.
 */
export async function cancelEntryThroughMypage(
  page: Page,
  participant: Pick<EntryFormParticipant, 'name'>,
): Promise<void> {
  await page
    .getByRole('link', {name: 'エントリーのキャンセル手続きへ'})
    .click();
  await expect(
    page.getByRole('heading', {name: 'エントリーのキャンセル'}),
  ).toBeVisible();
  await fillField(
    page.getByLabel(
      `確認のため、エントリー時の氏名「${participant.name}」を入力してください`,
    ),
    participant.name,
  );
  await page.getByRole('button', {name: 'エントリーをキャンセルする'}).click();
  await expect(page).toHaveURL(new RegExp(`^[^?]*${MYPAGE_PATH}\\?cancelled=`));
  await expect(page.getByRole('status')).toContainText(
    'のエントリーをキャンセルしました。',
  );
}

/**
 * Ends the participant's session from the button the mypage layout carries.
 * @param page The page to drive, on any screen under `/mypage`.
 */
export async function logoutParticipantThroughButton(
  page: Page,
): Promise<void> {
  await page.getByRole('button', {name: 'ログアウト'}).click();
  await expect(page).toHaveURL(PARTICIPANT_LOGIN_PATH);
}
