import {afterAll, describe, expect, it} from 'bun:test';
import {SQL} from 'bun';
import {sign} from 'hono/jwt';
import {app} from '../index';
import {testBindings} from '../test-support/bindings';
import {
  DB_URL,
  isDbReachable,
  SUPABASE_SECRET_KEY,
  SUPABASE_URL,
} from '../test-support/db';

const SESSION_SECRET = 'test-session-secret';

const env = testBindings({
  SUPABASE_URL,
  SUPABASE_SECRET_KEY,
  SESSION_SECRET,
});

const ENTRY_ID = '11111111-1111-1111-1111-111111111111';

// Rejected by `requireParticipant()` before any database call, so these run
// unconditionally (including CI). Anything that needs a real session belongs
// in the integration block below instead: the middleware now checks the
// session against the participant's row, so a fabricated participant id is
// answered with 401 before validation is ever reached.
describe('mypage routes (request validation)', () => {
  it('rejects a request without a participant session with 401', async () => {
    const res = await app.request('/api/mypage/entries', {}, env);

    expect(res.status).toBe(401);
  });

  it('rejects a detail request without a participant session with 401', async () => {
    const res = await app.request(`/api/mypage/entries/${ENTRY_ID}`, {}, env);

    expect(res.status).toBe(401);
  });

  it('rejects a PATCH without a participant session with 401', async () => {
    const res = await app.request(
      `/api/mypage/entries/${ENTRY_ID}`,
      {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({}),
      },
      env,
    );

    expect(res.status).toBe(401);
  });

  it('rejects a DELETE without a participant session with 401', async () => {
    const res = await app.request(
      `/api/mypage/entries/${ENTRY_ID}`,
      {method: 'DELETE', headers: {origin: env.FRONTEND_URL}},
      env,
    );

    expect(res.status).toBe(401);
  });
});

describe.skipIf(!(await isDbReachable()))(
  'mypage routes (local Supabase integration)',
  () => {
    const sql = new SQL(DB_URL);
    const testRegionSlug = 'mypage-route-test-region';

    afterAll(async () => {
      await sql`delete from form_field_defs where tournament_id in (
        select id from tournaments where region_id in (
          select id from regions where slug like ${testRegionSlug + '%'}
        )
      )`;
      await sql`delete from entries where tournament_id in (
        select id from tournaments where region_id in (
          select id from regions where slug like ${testRegionSlug + '%'}
        )
      )`;
      // Every participant of this suite is `mypage-...@example.com`.
      await sql`delete from participants where email like 'mypage-%@example.com'`;
      await sql`delete from regulations where tournament_id in (
        select id from tournaments where region_id in (
          select id from regions where slug like ${testRegionSlug + '%'}
        )
      )`;
      await sql`delete from tournaments where region_id in (
        select id from regions where slug like ${testRegionSlug + '%'}
      )`;
      await sql`delete from regions where slug like ${testRegionSlug + '%'}`;
      await sql.close();
    });

    async function createRegion(
      suffix: string,
      allowsDualEntry = false,
    ): Promise<string> {
      const [region] = await sql`
        insert into regions (slug, name, allows_dual_entry)
        values (
          ${testRegionSlug + '-' + suffix}, 'テスト地域', ${allowsDualEntry}
        )
        returning id
      `;
      return region.id as string;
    }

    async function createTournament(
      regionId: string,
      type: 'saikyoi' | 'shinjinou',
      options: {
        entryOpensAt?: string;
        entryClosesAt?: string;
        entriesPaused?: boolean;
      } = {},
    ): Promise<string> {
      const [tournament] = await sql`
        insert into tournaments (
          region_id, type, name, entry_opens_at, entry_closes_at,
          entries_paused
        ) values (
          ${regionId}, ${type}, 'テスト大会',
          ${options.entryOpensAt ?? new Date(Date.now() - 86_400_000).toISOString()},
          ${options.entryClosesAt ?? new Date().toISOString()},
          ${options.entriesPaused ?? false}
        )
        returning id
      `;
      return tournament.id as string;
    }

    async function createRegulation(tournamentId: string): Promise<string> {
      const [regulation] = await sql`
        insert into regulations (tournament_id, label)
        values (${tournamentId}, 'テストレギュレーション')
        returning id
      `;
      return regulation.id as string;
    }

    /**
     * A participant whose address is verified: `requireParticipant()`
     * refuses any session of one that isn't (#189).
     */
    async function createParticipant(email: string): Promise<string> {
      const [participant] = await sql`
        insert into participants (
          email, password_hash, email_verified_at
        ) values (${email}, 'hash', now())
        returning id
      `;
      return participant.id as string;
    }

    /**
     * A session cookie for `participantId` carrying the
     * `password_changed_at` currently on their row: `requireParticipant()`
     * refuses a session that names any other value, which is how a password
     * reset cuts the sessions that predate it.
     */
    async function participantCookie(participantId: string): Promise<string> {
      const [participant] = await sql`
        select password_changed_at from participants where id = ${participantId}
      `;
      const token = await sign(
        {
          sub: participantId,
          pwdChangedAt: new Date(participant.password_changed_at).getTime(),
          exp: Math.floor(Date.now() / 1000) + 3600,
        },
        SESSION_SECRET,
      );
      return `participant_session=${token}`;
    }

    async function createEntry(
      participantId: string,
      tournamentId: string,
      regulationId: string,
    ): Promise<string> {
      const [entry] = await sql`
        insert into entries (
          participant_id, tournament_id, name, furigana, display_name, status
        ) values (
          ${participantId}, ${tournamentId}, '山田太郎', 'ヤマダタロウ', '太郎',
          'confirmed'
        )
        returning id
      `;
      await sql`
        insert into entry_regulations (entry_id, regulation_id, tournament_id)
        values (${entry.id}, ${regulationId}, ${tournamentId})
      `;
      return entry.id as string;
    }

    it("returns only the logged-in participant's entries", async () => {
      const regionId = await createRegion('own');
      const tournamentId = await createTournament(regionId, 'saikyoi');
      const regulationId = await createRegulation(tournamentId);
      const participantId = await createParticipant('mypage-own@example.com');
      const otherParticipantId = await createParticipant(
        'mypage-other@example.com',
      );
      await createEntry(participantId, tournamentId, regulationId);
      await createEntry(otherParticipantId, tournamentId, regulationId);

      const res = await app.request(
        '/api/mypage/entries',
        {headers: {cookie: await participantCookie(participantId)}},
        env,
      );
      const body = (await res.json()) as Array<{
        tournamentId: string;
        tournament: {regionSlug: string};
      }>;

      expect(res.status).toBe(200);
      expect(body).toHaveLength(1);
      expect(body[0].tournamentId).toBe(tournamentId);
      // Names the public list page whose cache a cancel drops (#125).
      expect(body[0].tournament.regionSlug).toBe(`${testRegionSlug}-own`);
    });

    it.each([true, false])(
      "carries the tournament's entries-paused flag (%p) on the list and the detail",
      async entriesPaused => {
        // Mypage tells a participant whether a cancelled entry can be made
        // again, which a paused tournament refuses within its period (0039).
        const regionId = await createRegion(`paused-${entriesPaused}`);
        const tournamentId = await createTournament(regionId, 'saikyoi', {
          entriesPaused,
        });
        const regulationId = await createRegulation(tournamentId);
        const participantId = await createParticipant(
          `mypage-paused-${entriesPaused}@example.com`,
        );
        const entryId = await createEntry(
          participantId,
          tournamentId,
          regulationId,
        );
        const headers = {cookie: await participantCookie(participantId)};

        const listRes = await app.request(
          '/api/mypage/entries',
          {headers},
          env,
        );
        const detailRes = await app.request(
          `/api/mypage/entries/${entryId}`,
          {headers},
          env,
        );
        type Body = {tournament: {entriesPaused: boolean}};
        const list = (await listRes.json()) as Body[];
        const detail = (await detailRes.json()) as Body;

        expect(listRes.status).toBe(200);
        expect(list.map(entry => entry.tournament.entriesPaused)).toEqual([
          entriesPaused,
        ]);
        expect(detailRes.status).toBe(200);
        expect(detail.tournament.entriesPaused).toBe(entriesPaused);
      },
    );

    it('returns entries for both saikyoi and shinjinou in the same region', async () => {
      // Only a dual-entry region can hold this shape at all: everywhere else
      // `check_entry_seat()` (migration 0041) refuses the second row.
      const regionId = await createRegion('both-types', true);
      const saikyoiId = await createTournament(regionId, 'saikyoi');
      const shinjinouId = await createTournament(regionId, 'shinjinou');
      const saikyoiRegulationId = await createRegulation(saikyoiId);
      const shinjinouRegulationId = await createRegulation(shinjinouId);
      const participantId = await createParticipant('mypage-both@example.com');
      await createEntry(participantId, saikyoiId, saikyoiRegulationId);
      await createEntry(participantId, shinjinouId, shinjinouRegulationId);

      const res = await app.request(
        '/api/mypage/entries',
        {headers: {cookie: await participantCookie(participantId)}},
        env,
      );
      const body = (await res.json()) as Array<{tournament: {type: string}}>;

      expect(res.status).toBe(200);
      expect(body.map(entry => entry.tournament.type).sort()).toEqual([
        'saikyoi',
        'shinjinou',
      ]);
    });

    const OPEN_PERIOD = {
      entryOpensAt: '2020-01-01T00:00:00Z',
      entryClosesAt: '2099-01-01T00:00:00Z',
    };

    const EDIT_PATCH = {
      name: '山田花子',
      furigana: 'ヤマダハナコ',
      displayName: '花子',
      freeText: '更新後の自由記述',
      customFieldValues: {t_shirt_size: 'L'},
    };

    /** Adds the `t_shirt_size` custom field `EDIT_PATCH` answers. */
    async function createFormFieldDef(tournamentId: string): Promise<void> {
      await sql`
        insert into form_field_defs (
          tournament_id, field_key, label, field_type, required, options,
          display_order
        ) values (
          ${tournamentId}, 't_shirt_size', 'Tシャツサイズ', 'radio', true,
          ${['S', 'M', 'L']}::jsonb, 0
        )
      `;
    }

    async function patchEntry(
      entryId: string,
      participantId: string,
    ): Promise<Response> {
      return app.request(
        `/api/mypage/entries/${entryId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            cookie: await participantCookie(participantId),
          },
          body: JSON.stringify(EDIT_PATCH),
        },
        env,
      );
    }

    it("returns an entry's detail with the tournament's form field defs", async () => {
      const regionId = await createRegion('detail');
      const tournamentId = await createTournament(
        regionId,
        'saikyoi',
        OPEN_PERIOD,
      );
      const regulationId = await createRegulation(tournamentId);
      const participantId = await createParticipant(
        'mypage-detail@example.com',
      );
      const entryId = await createEntry(
        participantId,
        tournamentId,
        regulationId,
      );
      await createFormFieldDef(tournamentId);

      const res = await app.request(
        `/api/mypage/entries/${entryId}`,
        {headers: {cookie: await participantCookie(participantId)}},
        env,
      );
      const body = (await res.json()) as Record<string, unknown>;

      expect(res.status).toBe(200);
      expect(body).toMatchObject({
        id: entryId,
        name: '山田太郎',
        regulationLabels: ['テストレギュレーション'],
        formFieldDefs: [
          {
            fieldKey: 't_shirt_size',
            label: 'Tシャツサイズ',
            fieldType: 'radio',
            required: true,
            options: ['S', 'M', 'L'],
            displayOrder: 0,
          },
        ],
      });
    });

    it("returns 404 for another participant's entry detail", async () => {
      const regionId = await createRegion('detail-other');
      const tournamentId = await createTournament(
        regionId,
        'saikyoi',
        OPEN_PERIOD,
      );
      const regulationId = await createRegulation(tournamentId);
      const ownerId = await createParticipant(
        'mypage-detail-owner@example.com',
      );
      const otherId = await createParticipant(
        'mypage-detail-intruder@example.com',
      );
      const entryId = await createEntry(ownerId, tournamentId, regulationId);

      const res = await app.request(
        `/api/mypage/entries/${entryId}`,
        {headers: {cookie: await participantCookie(otherId)}},
        env,
      );

      expect(res.status).toBe(404);
    });

    it('rejects a PATCH with an invalid body with 400', async () => {
      const participantId = await createParticipant(
        'mypage-patch-invalid@example.com',
      );

      const res = await app.request(
        `/api/mypage/entries/${ENTRY_ID}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            cookie: await participantCookie(participantId),
          },
          body: JSON.stringify({name: ''}),
        },
        env,
      );

      expect(res.status).toBe(400);
    });

    it('rejects a session issued before the password was reset with 401', async () => {
      const participantId = await createParticipant(
        'mypage-reset-cuts-session@example.com',
      );
      // The session is matched on the stamp to the millisecond. On a fast
      // database the row can be written and updated within one, which would
      // leave nothing to tell the two stamps apart, so this one is set well
      // before the reset below.
      await sql`
        update participants
          set password_changed_at = now() - interval '1 minute'
          where id = ${participantId}
      `;
      const cookie = await participantCookie(participantId);

      // The 401 below only means something for a session that worked.
      const before = await app.request(
        '/api/mypage/entries',
        {headers: {cookie}},
        env,
      );
      expect(before.status).toBe(200);

      // Exactly what `reset_participant_password` does to the row, minus the
      // token bookkeeping: the session was valid a moment ago and has to stop
      // working now, rather than a week from now when it expires.
      await sql`
        update participants
          set password_hash = 'new-hash', password_changed_at = now()
          where id = ${participantId}
      `;

      const res = await app.request(
        '/api/mypage/entries',
        {headers: {cookie}},
        env,
      );

      expect(res.status).toBe(401);
    });

    it('updates the entry within the entry period', async () => {
      const regionId = await createRegion('patch-open');
      const tournamentId = await createTournament(
        regionId,
        'saikyoi',
        OPEN_PERIOD,
      );
      const regulationId = await createRegulation(tournamentId);
      const participantId = await createParticipant('mypage-patch@example.com');
      const entryId = await createEntry(
        participantId,
        tournamentId,
        regulationId,
      );
      await createFormFieldDef(tournamentId);

      const res = await patchEntry(entryId, participantId);

      expect(res.status).toBe(200);
      const [row] = await sql`
        select name, display_name, free_text, custom_field_values
        from entries where id = ${entryId}
      `;
      expect(row.name).toBe('山田花子');
      expect(row.display_name).toBe('花子');
      expect(row.free_text).toBe('更新後の自由記述');
      expect(row.custom_field_values).toEqual({t_shirt_size: 'L'});
    });

    it('rejects an update outside the entry period with 403', async () => {
      const regionId = await createRegion('patch-closed');
      const tournamentId = await createTournament(regionId, 'saikyoi', {
        entryOpensAt: '2020-01-01T00:00:00Z',
        entryClosesAt: '2020-01-02T00:00:00Z',
      });
      const regulationId = await createRegulation(tournamentId);
      const participantId = await createParticipant(
        'mypage-patch-closed@example.com',
      );
      const entryId = await createEntry(
        participantId,
        tournamentId,
        regulationId,
      );

      const res = await patchEntry(entryId, participantId);

      expect(res.status).toBe(403);
      const [row] = await sql`
        select name from entries where id = ${entryId}
      `;
      expect(row.name).toBe('山田太郎');
    });

    async function deleteEntry(
      entryId: string,
      participantId: string,
    ): Promise<Response> {
      return app.request(
        `/api/mypage/entries/${entryId}`,
        {
          method: 'DELETE',
          headers: {
            cookie: await participantCookie(participantId),
            origin: env.FRONTEND_URL,
          },
        },
        env,
      );
    }

    it("cancels the participant's own entry", async () => {
      const regionId = await createRegion('delete');
      const tournamentId = await createTournament(
        regionId,
        'saikyoi',
        OPEN_PERIOD,
      );
      const regulationId = await createRegulation(tournamentId);
      const participantId = await createParticipant(
        'mypage-delete@example.com',
      );
      const entryId = await createEntry(
        participantId,
        tournamentId,
        regulationId,
      );

      const res = await deleteEntry(entryId, participantId);

      expect(res.status).toBe(200);
      const [row] = await sql`
        select status, cancelled_at from entries where id = ${entryId}
      `;
      expect(row.status).toBe('cancelled');
      expect(row.cancelled_at).not.toBeNull();
    });

    it("returns 404 when cancelling another participant's entry", async () => {
      const regionId = await createRegion('delete-other');
      const tournamentId = await createTournament(
        regionId,
        'saikyoi',
        OPEN_PERIOD,
      );
      const regulationId = await createRegulation(tournamentId);
      const ownerId = await createParticipant(
        'mypage-delete-owner@example.com',
      );
      const otherId = await createParticipant(
        'mypage-delete-intruder@example.com',
      );
      const entryId = await createEntry(ownerId, tournamentId, regulationId);

      const res = await deleteEntry(entryId, otherId);

      expect(res.status).toBe(404);
      const [row] = await sql`
        select status from entries where id = ${entryId}
      `;
      expect(row.status).toBe('confirmed');
    });
  },
);
