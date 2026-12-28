import {describe, expect, it} from 'vitest';
import {
  matchesCancelChallenge,
  normalizeChallengeName,
} from './cancel-challenge';

describe('normalizeChallengeName', () => {
  it('removes half- and full-width spaces, tabs and newlines', () => {
    expect(normalizeChallengeName(' 山田 \u3000太郎\t\n')).toBe('山田太郎');
  });

  it('folds full-width alphanumerics into their half-width forms', () => {
    expect(normalizeChallengeName('ＹＡＭＡＤＡ　１')).toBe('YAMADA1');
  });

  it('folds half-width katakana into full-width katakana', () => {
    expect(normalizeChallengeName('ﾔﾏﾀﾞ')).toBe('ヤマダ');
  });
});

describe('matchesCancelChallenge', () => {
  it.each(['山田 太郎', '山田　太郎', '山田太郎', ' 山田太郎 '])(
    'accepts %j for 山田 太郎',
    typed => {
      expect(matchesCancelChallenge(typed, '山田 太郎')).toBe(true);
    },
  );

  it('accepts the name typed without a space it was entered with', () => {
    expect(matchesCancelChallenge('山田太郎', '山田　太郎')).toBe(true);
  });

  it('refuses a different name', () => {
    expect(matchesCancelChallenge('山田花子', '山田太郎')).toBe(false);
  });

  it('refuses a partial name', () => {
    expect(matchesCancelChallenge('山田', '山田太郎')).toBe(false);
  });

  it('refuses an empty answer', () => {
    expect(matchesCancelChallenge('', '山田太郎')).toBe(false);
    expect(matchesCancelChallenge('　', '山田太郎')).toBe(false);
  });

  it('tells hiragana and katakana apart, as NFKC does', () => {
    expect(matchesCancelChallenge('やまだ', 'ヤマダ')).toBe(false);
  });

  it('tells letter case apart, as NFKC does', () => {
    expect(matchesCancelChallenge('yamada', 'Yamada')).toBe(false);
  });
});
