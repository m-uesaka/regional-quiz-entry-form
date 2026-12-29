/**
 * @fileoverview The typed-name check guarding an entry's cancellation, in the
 * style of GitHub's "type the repository name to delete it": the
 * participant has to type the name they entered under before the cancel
 * button does anything. Shared by the cancel page, which enables its button
 * on a match, and its form action, which refuses a mismatch whatever the
 * page did -- so both read "a match" the same way.
 */

/**
 * Reduces a name to what the check compares: NFKC-normalised, so full- and
 * half-width forms of the same character agree, and with every whitespace
 * character removed, so 「山田太郎」 with a half-width space, a full-width
 * (U+3000) one, or none between the two names reads alike.
 * Where a participant put the space between family and given name is not
 * what the check is asking about.
 * @param value The text to normalise.
 * @return The normalised text.
 */
export function normalizeChallengeName(value: string): string {
  // NFKC already folds U+3000 (the ideographic space) into U+0020, and `\s`
  // covers it too, so the order of the two steps doesn't matter.
  return value.normalize('NFKC').replace(/\s/gu, '');
}

/**
 * Whether what was typed confirms the cancellation of an entry made under
 * `name`.
 * @param typed What the participant typed.
 * @param name The name the entry was made under, as the API answers it.
 * @return `true` when the two agree after `normalizeChallengeName`.
 */
export function matchesCancelChallenge(typed: string, name: string): boolean {
  return normalizeChallengeName(typed) === normalizeChallengeName(name);
}
