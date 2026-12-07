const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('one-time setup grants only the explicitly selected Auth user and preserves existing game functions', async () => {
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key,email text);');
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/schema.sql'), 'utf8'));
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await db.query('insert into auth.users values($1,$2),($3,$4)', [id, 'herbonoya@gmail.com', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'other@example.com']);
    const before = (await db.query("select pg_get_functiondef('public.bh_nickname(uuid,text,text)'::regprocedure) def")).rows[0].def;
    const setup = fs.readFileSync(path.join(__dirname, '../supabase/admin-console-setup.sql'), 'utf8');
    await db.exec(setup); await db.exec(setup);
    const admins = (await db.query('select user_id,enabled from blackhole.admin_users')).rows;
    assert.deepEqual(admins, [{ user_id: id, enabled: true }]);
    assert.equal((await db.query("select pg_get_functiondef('public.bh_nickname(uuid,text,text)'::regprocedure) def")).rows[0].def, before);
    assert.equal((await db.query('select count(*)::int n from blackhole.best_scores')).rows[0].n, 0);
  } finally { await db.close(); }
});
