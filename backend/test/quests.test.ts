import { describe, expect, it } from 'vitest';
import { claimQuest, leagueWeek, questsToday, setCampus } from '../src/quests.js';
import { freshDb, makeUser } from './helpers.js';

describe('quests and league', () => {
  it('lists quests with no progress and refuses to pay an unfinished one', async () => {
    const db = await freshDb();
    const userId = await makeUser(db);
    const q = await questsToday(db, userId);
    expect(q.length).toBe(4);
    expect(q.every((x) => !x.done && !x.claimed && x.progress === 0)).toBe(true);
    await expect(claimQuest(db, userId, 'steps3k')).rejects.toMatchObject({ code: 'ERR_QUEST_NOT_DONE' });
    await expect(claimQuest(db, userId, 'nope')).rejects.toMatchObject({ code: 'ERR_NO_QUEST' });
  });
  it('shows an empty league without error', async () => {
    const db = await freshDb();
    const userId = await makeUser(db);
    const l = await leagueWeek(db, userId);
    expect(l.rows).toEqual([]);
    expect(l.you).toBeNull();
  });
  it('pays a finished quest once and ranks the walker in the league', async () => {
    const db = await freshDb();
    const userId = await makeUser(db);
    await db.query(
      `INSERT INTO step_windows(user_id, start_ts, end_ts, raw_steps, validated_steps, recording_method, dominant_activity, valid)
       VALUES ($1, now() - interval '20 minutes', now() - interval '10 minutes', 3200, 3200, 'AUTOMATIC', 'WALKING', TRUE)`,
      [userId],
    );
    const q = await questsToday(db, userId);
    expect(q.find((x) => x.id === 'steps3k')).toMatchObject({ done: true, claimed: false });
    expect((await claimQuest(db, userId, 'steps3k')).claimed).toBe(true);
    expect((await claimQuest(db, userId, 'steps3k')).claimed).toBe(false);
    expect((await questsToday(db, userId)).find((x) => x.id === 'steps3k')?.claimed).toBe(true);
    const bal = await db.query(`SELECT balance FROM accounts WHERE kind = 'USER_WALLET' AND owner_id = $1`, [userId]);
    expect(Number(bal.rows[0].balance)).toBeCloseTo(0.5, 2);
    const l = await leagueWeek(db, userId);
    expect(l.you).toMatchObject({ rank: 1, steps: 3200 });
  });
  it('ranks campuses by this week\'s steps', async () => {
    const db = await freshDb();
    const a = await makeUser(db);
    const b = await makeUser(db);
    await setCampus(db, a, 'NSU');
    await setCampus(db, b, 'IUB');
    await expect(setCampus(db, a, 'Hogwarts')).rejects.toMatchObject({ code: 'ERR_BAD_CAMPUS' });
    for (const [u, n] of [[a, 4000], [b, 2500]] as const) {
      await db.query(
        `INSERT INTO step_windows(user_id, start_ts, end_ts, raw_steps, validated_steps, recording_method, dominant_activity, valid)
         VALUES ($1, now() - interval '20 minutes', now() - interval '10 minutes', $2, $2, 'AUTOMATIC', 'WALKING', TRUE)`, [u, n]);
    }
    const l = await leagueWeek(db, a);
    expect(l.campuses.map((c) => c.campus)).toEqual(['NSU', 'IUB']);
    expect(l.my_campus).toBe('NSU');
  });
});
