const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('admin console restricts access, links practice across browsers and saves versioned notes without changing rankings', async () => {
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/schema.sql'), 'utf8'));
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/admin-console.sql'), 'utf8');
    await db.exec(migration);
    const admin = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', stranger = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await db.query('insert into blackhole.admin_users(user_id,display_name) values($1,$2)', [admin, '운영자']);
    await assert.rejects(db.query('select public.bh_admin_snapshot($1,$2)', [stranger, 'mugung-mujin-2026']), /ADMIN_FORBIDDEN/);
    const e = (await db.query('select id from blackhole.events limit 1')).rows[0].id;
    async function seed(employee, token, completed = true) {
      const c = (await db.query(`insert into blackhole.coins(event_id,token_hash,network_hash,employee_id,submitted_at,completed_at,score,sum_accuracy,max_combo,perfect_count)
        values($1,$2,$3,$4,case when $4::text is not null then clock_timestamp() end,case when $5 then clock_timestamp() end,24800,800,8,8) returning id`,
      [e, token.repeat(64), 'c'.repeat(64), employee, completed])).rows[0].id;
      if (completed) for (let stage = 1; stage <= 8; stage++) {
        const elapsed = (Math.PI - 1) * 2300 / (2 * Math.PI) + .08;
        await db.query(`insert into blackhole.stages(coin_id,stage,phase_offset,period_ms,elapsed_ms,accuracy,is_perfect,completed_at)
          values($1,$2,1,2300,$3,100,true,clock_timestamp())`, [c, stage, elapsed]);
      }
      return c;
    }
    const best = await seed('A123', 'a');
    await seed('A123', 'b'); await seed(null, 'a'); await seed(null, 'b', false); await seed('OTHER', 'b'); await seed('OTHER', 'a');
    await db.query(`insert into blackhole.best_scores(event_id,employee_id,coin_id,score,sum_accuracy,max_combo,perfect_count,achieved_at)
      values($1,'A123',$2,24800,800,8,8,clock_timestamp())`, [e, best]);
    const before = (await db.query('select to_jsonb(b) as data from blackhole.best_scores b')).rows;
    const snapshot = (await db.query('select public.bh_admin_snapshot($1,$2) data', [admin, 'mugung-mujin-2026'])).rows[0].data;
    assert.equal(snapshot.startedGames, 6); assert.equal(snapshot.participants, 2);
    assert.equal(snapshot.records[0].employee, 'A123'); assert.equal(snapshot.records[0].precisionSignal, true);
    assert.equal(snapshot.records[0].relatedStarts, 6); assert.equal(snapshot.records[0].deviceGroups, 2);
    assert.equal(snapshot.records[0].sharedBrowser, true);
    assert.equal(snapshot.records[0].otherSubmissions, 2); assert.equal(snapshot.records[0].otherSubmittedIds, 1);
    const detail = (await db.query('select public.bh_admin_detail($1,$2,$3) data', [admin, 'mugung-mujin-2026', 'A123'])).rows[0].data;
    assert.equal(detail.relatedStarts, 6); assert.equal(detail.ownSubmissions, 2); assert.equal(detail.otherSubmittedIds, 1);
    assert.equal(detail.otherSubmissions, 2); assert.equal(detail.otherRegistrations.length, 1); assert.equal(detail.otherRegistrations[0].registrations, 2);
    assert.equal(detail.history.length, 6); assert.equal(detail.history[0].stages.length, 8);
    assert.ok(!JSON.stringify(detail).includes('token_hash')); assert.ok(!JSON.stringify(detail).includes('a'.repeat(64)));
    await assert.rejects(db.query('select public.bh_admin_save_note($1,$2,$3,$4,$5,$6)', [admin, 'mugung-mujin-2026', 'A123', 'normal', '', 0]), /ADMIN_NOTE_REQUIRED/);
    const note = (await db.query('select public.bh_admin_save_note($1,$2,$3,$4,$5,$6) data', [admin, 'mugung-mujin-2026', 'A123', 'normal', '당사자 확인 및 연습 기록 검토 완료', 0])).rows[0].data;
    assert.equal(note.version, 1); assert.equal(note.rankingsChanged, false);
    await assert.rejects(db.query('select public.bh_admin_save_note($1,$2,$3,$4,$5,$6)', [admin, 'mugung-mujin-2026', 'A123', 'followup', '재확인 요청으로 변경', 0]), /ADMIN_NOTE_CONFLICT/);
    const after = (await db.query('select public.bh_admin_detail($1,$2,$3) data', [admin, 'mugung-mujin-2026', 'A123'])).rows[0].data;
    assert.equal(after.review.status, 'normal'); assert.equal(after.noteHistory.length, 1);
    assert.deepEqual((await db.query('select to_jsonb(b) as data from blackhole.best_scores b')).rows, before);
    await db.exec(migration);
    assert.equal((await db.query('select count(*)::int n from blackhole.admin_notes')).rows[0].n, 1);
    await db.query('update blackhole.admin_users set enabled=false where user_id=$1', [admin]);
    await assert.rejects(db.query('select public.bh_admin_identity($1)', [admin]), /ADMIN_FORBIDDEN/);
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/admin-other-registrations.sql'), 'utf8'));
    await assert.rejects(db.query('select public.bh_admin_identity($1)', [admin]), /ADMIN_FORBIDDEN/);
    assert.equal((await db.query('select count(*)::int n from blackhole.admin_notes')).rows[0].n, 1);
    assert.deepEqual((await db.query('select to_jsonb(b) as data from blackhole.best_scores b')).rows, before);
    assert.equal((await db.query("select has_function_privilege('anon','public.bh_admin_snapshot(uuid,text,text,text)','execute') allowed")).rows[0].allowed, false);
    await db.exec('set role service_role;');
    await assert.rejects(db.query('select * from blackhole.admin_notes'), /permission denied/);
    await db.exec('reset role;');
  } finally { await db.close(); }
});
