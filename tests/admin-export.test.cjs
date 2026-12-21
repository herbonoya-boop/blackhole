const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const Report=require('../admin/export.js'),Xlsx=require('../admin/xlsx.js');
test('export RPC is administrator-only, paginates all raw games, includes unsubmitted records and preserves ranking ties',async()=>{
  const db=new PGlite();try{
    await db.exec('create role anon; create role authenticated; create role service_role;');
    for(const f of ['schema.sql','admin-console.sql','admin-export.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../supabase',f),'utf8'));
    const admin='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await db.query("insert into blackhole.admin_users(user_id,display_name) values($1,'Operator')",[admin]);
    const e=(await db.query('select * from blackhole.events limit 1')).rows[0];
    await db.query(`insert into blackhole.coins(event_id,token_hash,network_hash,employee_id,created_at,completed_at,submitted_at,score,sum_accuracy,max_combo,perfect_count)
      select $1,repeat('a',64),repeat('b',64),case when n=1 then 'A001' when n=2 then 'B002' end,
      '2026-12-04T00:00:00Z'::timestamptz+n*interval '1 second',case when n<=2 then '2026-12-04T00:05:00Z'::timestamptz end,
      case when n<=2 then '2026-12-04T00:06:00Z'::timestamptz end,case when n<=2 then 24800 end,case when n<=2 then 800 end,case when n<=2 then 8 end,case when n<=2 then 8 end
      from generate_series(1,205) n`,[e.id]);
    await db.query(`insert into blackhole.best_scores select event_id,employee_id,id,score,sum_accuracy,max_combo,perfect_count,submitted_at from blackhole.coins where employee_id is not null`);
    await db.exec(`insert into blackhole.stages(coin_id,stage,phase_offset,period_ms,elapsed_ms,accuracy,is_perfect,started_at,completed_at)
      select c.id,s,0,2400,.08,100,true,'2026-12-04T00:03:00Z','2026-12-04T00:04:00Z' from blackhole.coins c cross join generate_series(1,8) s where employee_id is not null`);
    const call=async(kind='meta',after=null,asOf=null,id=admin)=>(await db.query('select public.bh_admin_export($1,$2,$3,$4,$5) data',[id,e.slug,kind,after,asOf])).rows[0].data;
    await assert.rejects(call('meta',null,null,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),/ADMIN_FORBIDDEN/);
    const meta=await call();assert.equal(meta.startedGames,205);assert.equal(meta.participants,2);assert.equal(meta.stages,16);assert.equal(meta.submittedGames,2);
    const first=await call('games',null,meta.asOf);assert.equal(first.rows.length,200);assert.equal(first.hasMore,true);
    const last=await call('games',first.cursor,meta.asOf);assert.equal(last.rows.length,5);assert.equal(last.hasMore,false);
    assert.equal(new Set([...first.rows,...last.rows].map(g=>g.coinId)).size,205);
    assert.ok(!JSON.stringify(first).includes('token_hash'));assert.ok(!JSON.stringify(first).includes('a'.repeat(64)));
    const people=await call('people',null,meta.asOf);assert.deepEqual(people.rows.map(p=>p.rank).sort(),[1,2]);
    const sheets=Report.build(meta,people.rows,[...first.rows,...last.rows]);assert.equal([...sheets[1].rows()].length,2);assert.equal([...sheets[3].rows()].length,205);
    const before=(await db.query('select to_jsonb(b) data from blackhole.best_scores b')).rows;
    await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/admin-export.sql'),'utf8'));
    assert.deepEqual((await db.query('select to_jsonb(b) data from blackhole.best_scores b')).rows,before);
    await assert.rejects(call('games','not-uuid',meta.asOf),/INVALID_REQUEST/);
    await assert.rejects(call('games',first.cursor),/INVALID_REQUEST/);
    assert.equal((await db.query("select has_function_privilege('anon','public.bh_admin_export(uuid,text,text,text,timestamptz)','execute') allowed")).rows[0].allowed,false);
  }finally{await db.close();}
});
function fixture(){
  const games=[1,2,3].map(i=>({coinId:'g'+i,employee:'A001',browserGroup:'shared',completedAt:'2026-12-04T01:00:00Z',submittedAt:'2026-12-04T01:01:00Z',createdAt:`2026-12-04T00:0${i}:00Z`,score:24800,accuracy:100,combo:8,perfects:8,stages:Array.from({length:8},(_,j)=>({stage:j+1,completedAt:'done',accuracy:100,signedErrorMs:.08,periodMs:2400/(1+j*.035)}))}));
  games.push({...games[0],coinId:'g4',employee:'B002'}, {...games[0],coinId:'g5',employee:null,submittedAt:null});
  const people=[{employee:'B002',rank:2,coinId:'g4',score:24800,accuracy:100,combo:8,perfects:8,reviewStatus:'normal'}, {employee:'A001',rank:1,coinId:'g3',score:24800,accuracy:100,combo:8,perfects:8,reviewStatus:'unreviewed'}];
  return {games,people,meta:{startedGames:5,completedGames:5,submittedGames:4,participants:2,rankedPeople:2,browserGroups:1,stages:40,event:{title:'test',slug:'test'},asOf:'2026-12-21T00:00:00Z'}};
}
test('export grades use entire own history and distinguish shared-browser attempts from submissions',()=>{
  const {meta,people,games}=fixture(),sheets=Report.build(meta,people,games),top=[...sheets[1].rows()];
  const at=(row,header)=>row[sheets[1].headers.indexOf(header)];
  assert.equal(top[0][1],'A001');assert.equal(top[0][7],'심각');assert.equal(top[1][7],'양호');
  assert.equal(at(top[0],'사번 제출 횟수'),3);assert.equal(at(top[0],'연결 브라우저 시작 횟수'),5);assert.equal(at(top[0],'다른 사번 등록 횟수'),1);
  assert.equal([...sheets[4].rows()].length,40);
  assert.throws(()=>Report.build(meta,people,games.slice(1)),/집계/);
  assert.throws(()=>Report.build(meta,people,[...games,games[0]]),/중복/);
  assert.throws(()=>Report.build(meta,[people[0],people[0]],games),/중복/);
});
function entries(bytes){let offset=0;const result={};while(bytes.readUInt32LE(offset)===0x04034b50){const size=bytes.readUInt32LE(offset+18),nameLength=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),name=bytes.subarray(offset+30,offset+30+nameLength).toString(),start=offset+30+nameLength+extra,stored=bytes.subarray(start,start+size),content=bytes.readUInt16LE(offset+8)===8?require('node:zlib').inflateRawSync(stored):stored;assert.equal(Xlsx.crc32(content),bytes.readUInt32LE(offset+14));result[name]=content.toString();offset=start+size;}assert.equal(bytes.readUInt32LE(offset),0x02014b50);return result;}
test('XLSX is a real CRC-checked OOXML package with numeric cells, literal identifiers and no formula injection',async()=>{
  const blob=await Xlsx.create([{name:'테스트',headers:['사번','점수','메모'],*rows(){yield ['00123',24800,'=HYPERLINK("bad")'];yield ['A<&',0,'한글\x01'];}}]);
  const zip=entries(Buffer.from(await blob.arrayBuffer())),sheet=zip['xl/worksheets/sheet1.xml'];
  assert.match(sheet,/<v>24800<\/v>/);assert.match(sheet,/00123/);assert.match(sheet,/t="inlineStr"/);assert.match(sheet,/A&lt;&amp;/);assert.ok(!sheet.includes('<f>'));assert.ok(!sheet.includes('\x01'));assert.match(zip['xl/workbook.xml'],/테스트/);
  assert.match(sheet,/state="frozen"/);assert.match(sheet,/autoFilter ref="A1:C3"/);
});
test('XLSX generation can be cancelled before delivering a partial file',async()=>{
  await assert.rejects(Xlsx.create([{name:'test',headers:['x'],*rows(){yield [1];}}],()=>{},()=>true),/취소/);
});
