const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setup, a } = require('./helpers/event-area-database.cjs');
const { rpc, id, rid, other, floor, payload, snapshot } = require('./helpers/floor-database.cjs');

// Synthetic tenant/user fixtures. The migration bodies are real; the baseline
// membership/billing contracts are modeled and do not certify production RLS.
const actorA = id(101), actorB = id(102), readerA = id(103), operatorA = id(104);
const ownReservation = id(201), foreignReservation = id(202), foreignQuote = id(203);
const ownQuote = id(204), foreignClient = id(205), foreignTask = id(206);
const sel = () => floor([], { plan_revision: 2 });
const arr = (...ids) => `{${ids.join(',')}}`;

test('actual current RPCs isolate synthetic tenants A/B under authenticated and anonymous roles', async t => {
  const db = await setup();
  try {
    for (const filename of ['47_PERMISOS_EDITAR_PLANO.sql', '49_SEGUIMIENTO_EVENTOS.sql', '66_VINCULACION_REVISADA.sql']) {
      await db.exec(fs.readFileSync(filename, 'utf8'));
    }
    await db.exec(`
      create table audit_memberships(user_id uuid, restaurant_id uuid, role text);
      insert into audit_memberships values
        ('${actorA}','${rid}','administrador'), ('${actorB}','${other}','administrador'),
        ('${readerA}','${rid}','lectura'), ('${operatorA}','${rid}','operacion');
      create or replace function auth.uid() returns uuid language sql as
        $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create or replace function v2_session_alive() returns boolean language sql as
        $$select coalesce(nullif(current_setting('test.alive',true),''),'true')::boolean$$;
      create or replace function v2_can_read(p uuid) returns boolean language sql security definer set search_path='' as
        $$select exists(select 1 from public.audit_memberships where restaurant_id=p and user_id=auth.uid())$$;
      create or replace function v2_effective_membership(p uuid) returns jsonb language sql security definer set search_path='' as
        $$select jsonb_build_object('role',role,'status','activo') from public.audit_memberships where restaurant_id=p and user_id=auth.uid()$$;
      insert into v2_reservations(id,restaurant_id,client_name,event_date,event_time,guests,status)
        values ('${ownReservation}','${rid}','A reservation','2026-09-30','13:00',4,'confirmada'),
               ('${foreignReservation}','${other}','SECRET B reservation','2026-09-30','13:00',4,'confirmada');
      insert into v2_quotes(id,restaurant_id,client_name,event_date,event_time,guests)
        values ('${ownQuote}','${rid}','A quote','2026-09-30','14:00',4),
               ('${foreignQuote}','${other}','SECRET B quote','2026-09-30','14:00',4);
      insert into v2_clients(id,restaurant_id,name) values ('${foreignClient}','${other}','SECRET B client');
      insert into v2_event_tasks(id,restaurant_id,quote_id,title,notes)
        values ('${foreignTask}','${other}','${foreignQuote}','SECRET B task','SECRET B note');
    `);
    const become = async uid => {
      await db.exec('reset role');
      await db.query("select set_config('test.uid',$1,false)", [uid]);
      await db.exec('set role authenticated');
    };
    const privilegedSnapshot = async () => {
      await db.exec('reset role');
      const rows = await snapshot(db);
      const tasks = (await db.query('select * from v2_event_tasks order by id')).rows;
      await db.exec('set role authenticated');
      return { rows, tasks };
    };
    await become(actorA);

    await t.test('foreign restaurant IDs fail before any read or write', async () => {
      const calls = [
        ['v2_floor_read', [other,'2026-09-30']],
        ['v2_floor_form', [other,foreignReservation,null]],
        ['v2_floor_save_reservation', [other,foreignReservation,false,payload(),sel()]],
        ['v2_event_read', [other,'quote',foreignQuote]],
        ['v2_event_inbox', [other,0]],
        ['v2_event_area_labels', [other,'quote',arr(foreignQuote)]],
        ['v2_event_link_candidates', [other,arr(foreignQuote)]],
        ['v2_review_event_link', [other,foreignReservation,foreignQuote,null,false,false]],
      ];
      const before = await privilegedSnapshot();
      for (const [name,args] of calls) await assert.rejects(rpc(db,name,args), /(?:FLOOR|EVENT)_ACCESS/, name);
      assert.deepEqual(await privilegedSnapshot(), before);
    });

    await t.test('foreign object IDs cannot read or mutate through a permitted restaurant', async () => {
      const before = await privilegedSnapshot();
      await assert.rejects(rpc(db,'v2_floor_form',[rid,foreignReservation,null]),/FLOOR_RESERVATION/);
      await assert.rejects(rpc(db,'v2_floor_form',[rid,null,foreignQuote]),/FLOOR_QUOTE/);
      await assert.rejects(rpc(db,'v2_floor_save_reservation',[rid,foreignReservation,false,payload(),sel()]),/FLOOR_RESERVATION/);
      await assert.rejects(rpc(db,'v2_floor_save_reservation',[rid,id(220),true,payload({client_id:foreignClient}),sel()]),/FLOOR_RESERVATION/);
      await assert.rejects(rpc(db,'v2_floor_save_reservation',[rid,id(221),true,payload({area_ids:[id(33)]}),sel()]),/EVENT_AREAS/);
      await assert.rejects(rpc(db,'v2_event_read',[rid,'quote',foreignQuote]),/EVENT_NOT_FOUND/);
      await assert.rejects(rpc(db,'v2_event_save_task',[rid,'quote',ownQuote,foreignTask,0,{title:'Attack'}]),/EVENT_NOT_FOUND/);
      await assert.rejects(rpc(db,'v2_review_event_link',[rid,ownReservation,foreignQuote,null,false,false]),/EVENT_LINK_QUOTE/);
      assert.deepEqual(await rpc(db,'v2_event_link_candidates',[rid,arr(foreignQuote)]),[]);
      const labels = await rpc(db,'v2_event_area_labels',[rid,'quote',arr(foreignQuote)]);
      assert.ok(!JSON.stringify(labels).includes(foreignQuote));
      assert.ok(!JSON.stringify(await rpc(db,'v2_floor_read',[rid,'2026-09-30'])).includes('SECRET B'));
      assert.deepEqual(await privilegedSnapshot(),before);
    });

    await t.test('payload cannot switch tenant, identity, quote linkage, or deletion state', async () => {
      const created = await rpc(db,'v2_floor_save_reservation',[rid,id(222),true,payload({
        restaurant_id:other,id:foreignReservation,quote_id:foreignQuote,deleted_at:'2026-01-01',area_ids:[a],
      }),sel()]);
      assert.equal(created.id,id(222));
      const data = await privilegedSnapshot();
      const row = data.rows.reservations.find(x=>x.id===id(222));
      assert.equal(row.restaurant_id,rid); assert.equal(row.quote_id,null); assert.equal(row.deleted_at,null);
      assert.equal(data.rows.reservations.find(x=>x.id===foreignReservation).client_name,'SECRET B reservation');
    });

    await t.test('isolation works in the reverse direction for an actual second actor', async () => {
      await become(actorB);
      assert.ok(JSON.stringify(await rpc(db,'v2_floor_read',[other,'2026-09-30'])).includes('SECRET B reservation'));
      assert.ok(!JSON.stringify(await rpc(db,'v2_floor_read',[other,'2026-09-30'])).includes('A reservation'));
      await assert.rejects(rpc(db,'v2_floor_read',[rid,'2026-09-30']),/FLOOR_ACCESS/);
      await assert.rejects(rpc(db,'v2_event_read',[other,'quote',ownQuote]),/EVENT_NOT_FOUND/);
    });

    await t.test('reader and operator have distinct write privileges', async () => {
      await become(readerA);
      await rpc(db,'v2_floor_read',[rid,'2026-09-30']);
      await assert.rejects(rpc(db,'v2_floor_save_reservation',[rid,id(230),true,payload(),sel()]),/FLOOR_ACCESS/);
      await assert.rejects(rpc(db,'v2_event_add_steps',[rid,'quote',ownQuote,false]),/EVENT_ACCESS/);
      await become(operatorA);
      await rpc(db,'v2_event_save_task',[rid,'quote',ownQuote,id(231),0,{title:'Allowed operator task'}]);
      await assert.rejects(rpc(db,'v2_floor_save_layout',[rid,2,{areas:[],tables:[]}]),/FLOOR_ACCESS/);
    });

    await t.test('private helper and table ACLs block direct authenticated execution', async () => {
      for (const table of ['v2_floor_plans','v2_floor_seatings','v2_floor_quote_plans','v2_event_tasks']) {
        await assert.rejects(db.query(`select * from ${table}`),/permission denied/,table);
      }
      const privateNames = ['v2_floor_authorize','v2_floor_apply','v2_floor_selection','v2_event_context','v2_event_authorize','v2_event_area_payload','v2_event_floor_rooms','v2_event_link_place'];
      const acl = await db.query(`select proname,has_function_privilege('authenticated',oid,'EXECUTE') allowed from pg_proc where proname=any($1::text[])`,[privateNames]);
      assert.ok(acl.rows.length>=privateNames.length);
      assert.ok(acl.rows.every(row=>row.allowed===false),JSON.stringify(acl.rows));
      await assert.rejects(rpc(db,'v2_event_context',[rid,'quote',ownQuote]),/permission denied/);
    });

    await t.test('anonymous and revoked session calls fail', async () => {
      await db.exec('reset role; set role anon');
      await assert.rejects(rpc(db,'v2_floor_read',[rid,'2026-09-30']),/permission denied/);
      await assert.rejects(rpc(db,'v2_event_read',[rid,'quote',ownQuote]),/permission denied/);
      await become(actorA);
      await db.exec("set test.alive='false'");
      await assert.rejects(rpc(db,'v2_floor_read',[rid,'2026-09-30']),/FLOOR_ACCESS/);
      await assert.rejects(rpc(db,'v2_event_read',[rid,'quote',ownQuote]),/EVENT_ACCESS/);
    });
  } finally { await db.close(); }
});
