const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const shop = uuid(1), otherShop = uuid(2), admin = uuid(3), manager = uuid(4);
const android = 'Mozilla/5.0 (Linux; Android 14; SM-T220 Build/UP1A.231005.007; wv) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36 UnoMesa-Android/1.0.15';
const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 UnoMesa-iOS/1.0';
const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36 Edg/145.0.0.0';
const migrate = (db, file) => db.exec(readFileSync(file, 'utf8'));
const migration = '90_DISPOSITIVO_ELIMINACION_RESERVACIONES.sql';

// Model the pre-existing reservation tables and entry points. Both the signed deletion RPC
// and its device/audit triggers and read APIs below come from the actual migrations.
async function setup(db) {
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.actor',true),'')::uuid $$;
    create table v2_members(restaurant_id uuid, user_id uuid, status text, role text);
    create table v2_reservations(id uuid primary key,restaurant_id uuid,client_name text,event_date date,event_time time,status text,deleted_at timestamptz);
    create table v2_audit_log(id bigserial primary key,restaurant_id uuid,record_id uuid,table_name text,action text,changed_at timestamptz default now(),changed_by uuid,actor_name text,actor_role text,old_data jsonb,new_data jsonb);
    create function v2_mfa_session_allowed() returns boolean language sql stable as $$select true$$;
    create function v2_has_role(uuid,text[]) returns boolean language sql stable as $$
      select exists(select 1 from public.v2_members m where m.restaurant_id=$1 and m.user_id=auth.uid() and m.status='activo' and m.role=any($2)) $$;
    create function v2_can_read(uuid) returns boolean language sql stable as $$select public.v2_has_role($1,array['administrador','gerente'])$$;
    create function v2_soft_delete(text, uuid) returns void language sql as $$
      update public.v2_reservations set deleted_at=now() where id=$2 and deleted_at is null $$;
    create function v2_purge_record(text, uuid) returns void language sql as $$
      delete from public.v2_reservations where id=$2 and deleted_at<=now()-interval '365 days' $$;
    create function v2_trash_page(uuid,text,integer,integer) returns table(row_data jsonb,total_count bigint) language sql stable as $$
      select jsonb_build_object('entity','reservaciones','id',r.id,'deleted_at',r.deleted_at),count(*) over()
      from public.v2_reservations r where r.restaurant_id=$1 and r.deleted_at is not null
      and public.v2_has_role($1,array['administrador']) order by r.deleted_at desc limit $4 offset $3 $$;
    create function fixture_audit() returns trigger language plpgsql security definer as $$
    begin
      insert into v2_audit_log(restaurant_id,record_id,table_name,action,changed_by,actor_name,actor_role,old_data,new_data)
      values(old.restaurant_id,old.id,'v2_reservations',case when tg_op='DELETE' then 'eliminado_definitivamente' else 'enviado_papelera' end,
        auth.uid(),'Test account','gerente',to_jsonb(old),to_jsonb(new));
      return null;
    end $$;
    create trigger fixture_audit after update or delete on v2_reservations for each row execute function fixture_audit();
    grant usage on schema auth to authenticated;
    grant select on v2_members,v2_reservations,v2_audit_log to authenticated;
    grant update,delete on v2_reservations to authenticated;
    alter table v2_reservations enable row level security;
    create policy fixture_reservations on v2_reservations to authenticated using (v2_can_read(restaurant_id));
    alter table v2_audit_log enable row level security;
    create policy fixture_history on v2_audit_log for select to authenticated using (v2_has_role(restaurant_id,array['administrador']));
    insert into v2_members values('${shop}','${admin}','activo','administrador'),('${shop}','${manager}','activo','gerente');
  `);
  await migrate(db, '89_PROTECCION_ELIMINAR_RESERVACIONES.sql');
}

test('reservation device is captured per request and remains attached to the correct trash and history event', async () => {
  const db = new PGlite();
  try {
    await setup(db);
    const [legacy, tablet, phone, unknown, foreign, extra] = [11,12,13,14,15,16].map(uuid);
    for (const id of [legacy, tablet, phone, unknown, foreign, extra]) {
      await db.query('insert into v2_reservations(id,restaurant_id,client_name) values($1,$2,$3)',
        [id,id===foreign?otherShop:shop,'Test reservation '+id.slice(-2)]);
    }
    const set = (k,v) => db.query('select set_config($1,$2,false)',[k,v]);
    const headers = ua => set('request.headers', JSON.stringify({ 'user-agent':ua, 'x-forwarded-for':'192.0.2.1' }));
    const sign = (record,name,reason,permanent=false) => db.query(
      'select v2_delete_reservations_with_reason($1,$2,$3,$4,$5)', [shop,[record],name,reason,permanent]);
    const history = async (restaurant=shop) => (await db.query("select v2_security_history($1,'',1) as h",[restaurant])).rows[0].h.rows;
    const trash = async (restaurant=shop) => (await db.query("select * from v2_trash_page_with_deletion_details($1,'',0,50)",[restaurant])).rows.map(r=>r.row_data);
    const forRecord = (rows,id) => rows.find(r=>r.entity_id===id || r.id===id);
    const snapshot = async id => (await db.query('select to_jsonb(a) as row from v2_audit_log a where record_id=$1 order by id',[id])).rows.map(r=>r.row);

    await set('test.actor',admin);
    await db.exec('set role authenticated');
    await headers(iPhone);
    await sign(legacy,'Legacy','Original reason');
    const legacyRows = await snapshot(legacy);
    // Age this synthetic trash entry without emitting a second event.
    await db.exec('reset role; alter table v2_reservations disable trigger fixture_audit');
    await db.query("update v2_reservations set deleted_at=now()-interval '366 days' where id=$1",[legacy]);
    await db.query('update v2_audit_log set changed_at=(select deleted_at from v2_reservations where id=$1) where record_id=$1',[legacy]);
    await db.exec('alter table v2_reservations enable trigger fixture_audit');
    const beforeInstall = await snapshot(legacy);
    await migrate(db, migration);
    await migrate(db, migration);
    const afterInstall = await snapshot(legacy);
    assert.equal(afterInstall[0].deletion_device,null);
    const {deletion_device: omitted,...existing} = afterInstall[0];
    assert.deepEqual(existing,beforeInstall[0]);

    await db.exec('set role authenticated');
    await set('test.actor',manager);
    await headers(android);
    await sign(tablet,'  Ana  ','Duplicated');
    await assert.rejects(sign(foreign,'Ana','Wrong restaurant'));
    await assert.rejects(history(),/restringido/);
    assert.deepEqual(await trash(),[]);
    await set('test.actor',admin);
    await headers(iPhone);
    await sign(phone,'Bea','Client request');
    await headers('');
    await sign(unknown,'Ana','Another request');
    await headers('unknown-agent/1.0');
    await sign(extra,'Ana','Unrecognized device');

    const inTrash = await trash(), audit = await history();
    assert.deepEqual(await trash(otherShop),[]);
    await assert.rejects(history(otherShop),/restringido/);
    for (const rows of [inTrash,audit]) {
      const tab = forRecord(rows,tablet), ios = forRecord(rows,phone);
      assert.equal(tab.deletion_device,'UnoMesa App · Android · Samsung SM-T220');
      assert.equal(tab.deletion_name,'Ana');
      assert.equal(tab.deletion_reason,'Duplicated');
      assert.equal(ios.deletion_device,'UnoMesa App · iPhone');
      assert.equal(forRecord(rows,legacy).deletion_device??null,null);
      assert.equal(forRecord(rows,unknown).deletion_device??null,null);
      assert.equal(forRecord(rows,extra).deletion_device??null,null);
      assert(!JSON.stringify(rows).includes('192.0.2.1'));
      assert(!JSON.stringify(rows).includes('Mozilla/5.0'));
    }

    await headers(edge);
    await sign(legacy,'Clara','Retention complete',true);
    assert.equal(forRecord(await trash(),legacy),undefined);
    const purged = (await history()).filter(r=>r.entity_id===legacy);
    assert.deepEqual(purged.map(r=>[r.action,r.deletion_device??null,r.deletion_reason]),[
      ['eliminado_definitivamente','Edge · Windows','Retention complete'],
      ['enviado_papelera',null,legacyRows[0].deletion_reason]
    ]);
  } finally {
    await db.close();
  }
});

test('personal PIN policy on a shared login, deposit, bulk, purge, audit, rate limiting and revocation', async () => {
  const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await setup(db);
    await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;
      create table public.v2_restaurants(id uuid primary key);
      insert into v2_restaurants values('${shop}'),('${otherShop}');
      alter table v2_reservations add column deposit numeric not null default 0;`);
    await migrate(db, migration);
    const root = uuid(7), lead = uuid(8);
    const [unpaid,paid,first,second,legacy,old,away,rotated] = [15,16,17,18,19,20,21,22].map(uuid);
    for (const id of [unpaid,paid,first,second,legacy,old,away,rotated]) {
      await db.query("insert into v2_reservations(id,restaurant_id,client_name,deposit,deleted_at) values($1,$2,'Fixture',$3,$4)",
        [id,id===away?otherShop:shop,id===paid?250:0,id===old?'2020-01-01':null]);
    }
    for (let i=0;i<2;i++) await migrate(db,'91_PIN_ELIMINAR_RESERVACIONES.sql');
    const as = async u => { await db.exec('reset role'); await db.query("select set_config('test.actor',$1,false)",[u]); await db.exec('set role authenticated'); };
    const value = async (sql,args) => (await db.query(sql,args)).rows[0].v;
    const settings = r => value('select v2_reservation_pin_options($1) v',[r]);
    const config = (op,id=null,name=null,adminPin=null,secret=null,r=shop) =>
      value('select v2_manage_reservation_pin($1,$2,$3,$4,$5,$6) v',[r,op,id,name,adminPin,secret]);
    const exec = (ids,signer,pin,reason='Duplicada',purge=false) =>
      value('select v2_delete_reservations_with_pin($1,$2,$3,$4,$5,$6) v',[shop,ids,signer,pin,reason,purge]);
    const direct = (ids) => value('select v2_delete_reservations_with_reason($1,$2,$3,$4,false) v',[shop,ids,'Nombre ingresado','Duplicada']);
    const prompt = ids => value('select v2_reservation_pin_prompt($1,$2,false) v',[shop,ids]);
    const gone = async id=>(await db.query('select deleted_at is not null as v from v2_reservations where id=$1',[id])).rows[0]?.v;
    await as(admin);
    assert.equal((await settings(shop)).enabled,false);
    await direct([legacy]);
    assert.equal(await config('enable'),'need_admin');
    assert.equal(await config('add',null,'Marta',true,'006193'),'ok');
    assert.equal(await config('add',null,'Ana',false,'756781'),'ok');
    assert.equal(await config('add',null,'marta',false,'941079'),'duplicate_name');
    assert.equal(await config('add',null,'Otra',false,'006193'),'duplicate_pin');
    assert.equal(await config('add',null,'Otra',false,'123'),'format');
    const opt=await settings(shop), a=opt.signers.find(p=>p.name==='Marta').id, m=opt.signers.find(p=>p.name==='Ana').id;
    assert.deepEqual(Object.keys(opt.signers[0]).sort(),['admin','id','name']);
    await assert.rejects(db.query('select pin_hash from unomesa_pin.signers'));
    assert.equal(await config('enable'),'ok');
    assert.equal(await config('remove',a),'need_admin');
    await as(manager);
    await assert.rejects(config('disable')); await assert.rejects(settings(otherShop)); await assert.rejects(direct([unpaid]),/PIN/);
    const summary=await prompt([paid]);assert.equal(summary.admin_required,true);assert.equal(Number(summary.deposit),250);
    assert.equal((await prompt([unpaid])).admin_required,false);
    assert.equal(await exec([paid],m,'756781'),'admin_required');assert.equal(await gone(paid),false);
    assert.equal(await exec([first,second],m,'756781'),'admin_required');
    assert.equal(await exec([unpaid,away],a,'006193'),'refresh');
    assert.equal(await exec([unpaid],root,'123456'),'refresh');
    for(let i=1;i<=5;i++) assert.equal(await exec([unpaid],m,'999999'),i<5?'invalid_pin':'locked');
    assert.equal(await exec([unpaid],m,'756781'),'locked'); assert.equal(await gone(unpaid),false);
    await as(admin);
    assert.equal(await config('reset',m,null,null,'385019'),'ok');
    await as(manager);
    assert.equal(await exec([unpaid],m,'756781'),'invalid_pin');
    await assert.rejects(exec([unpaid],m,'385019','   '));assert.equal(await gone(unpaid),false);
    assert.equal(await exec([unpaid],m,'385019'),'ok');
    assert.equal(await exec([paid],a,'006193'),'ok');
    assert.equal(await exec([first,second],a,'006193'),'ok');
    await assert.rejects(exec([old],a,'006193','Archivo',true));
    await as(admin);
    assert.equal(await exec([old],m,'385019','Archivo',true),'admin_required');
    assert.equal(await exec([old],a,'006193','Archivo',true),'ok');
    const hist=(await value("select v2_security_history($1,'',1) v",[shop])).rows;
    assert.equal(hist.find(x=>x.entity_id===unpaid).deletion_name,'Ana');
    assert.equal(hist.find(x=>x.entity_id===paid).changed_by,manager);
    assert.equal(hist.find(x=>x.entity_id===paid).deletion_name,'Marta');
    assert.equal(hist.find(x=>x.entity_id===paid).deletion_pin_verified,true);
    assert.equal(hist.find(x=>x.entity_id===old).deletion_reason,'Archivo');
    assert.equal(hist.find(x=>x.entity_id===legacy).deletion_pin_verified,false);
    const trash=(await db.query("select row_data from v2_trash_page_with_deletion_details($1,'',0,100)",[shop])).rows;
    assert.equal(trash.find(x=>x.row_data.id===paid).row_data.deletion_pin_verified,true);
    assert.equal(await config('remove',m),'ok');
    assert.equal(await exec([rotated],m,'385019'),'refresh');
    assert.equal(await config('disable'),'ok');
    await direct([rotated]);
  } finally { await db.close(); }
});

test('four-digit deletion PINs support leading zeros and preserve existing six-digit authorizers until reset', async () => {
  const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  const nextMigration = '92_PIN_PERSONAL_4_DIGITOS.sql';
  const scalar = async (sql, args) => (await db.query(sql, args)).rows[0].result;
  const configure = (op, id, name, adminPin, secret) =>
    scalar('select v2_manage_reservation_pin($1,$2,$3,$4,$5,$6) result', [shop,op,id,name,adminPin,secret]);
  const options = () => scalar('select v2_reservation_pin_options($1) result', [shop]);
  const remove = (id, signer, pin) =>
    scalar('select v2_delete_reservations_with_pin($1,$2,$3,$4,$5,false) result', [shop,[id],signer,pin,'Duplicada']);
  try {
    await setup(db);
    await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;
      create table public.v2_restaurants(id uuid primary key);
      insert into v2_restaurants values('${shop}');
      alter table v2_reservations add column deposit numeric default 0;`);
    for (const id of [70,71,72,73].map(uuid)) {
      await db.query('insert into v2_reservations(id,restaurant_id,client_name) values($1,$2,$3)', [id,shop,'Fixture']);
    }
    await migrate(db, migration);
    await migrate(db, '91_PIN_ELIMINAR_RESERVACIONES.sql');
    await db.query("select set_config('test.actor',$1,false)", [admin]);
    await db.exec('set role authenticated');
    assert.equal(await configure('add',null,'Legacy',true,'006193'),'ok');
    assert.equal(await configure('enable',null,null,null,null),'ok');
    await db.exec('reset role');
    await migrate(db, nextMigration);
    await db.exec('set role authenticated');
    const [legacy] = (await options()).signers;
    assert.equal(legacy.digits,6);
    assert.equal(await remove(uuid(70),legacy.id,'0061'),'invalid_pin');
    assert.equal(await remove(uuid(70),legacy.id,'006193'),'ok');
    for (const pin of ['102','12345','123456','12a4']) {
      assert.equal(await configure('add',null,'New',false,pin),'format');
      assert.equal(await configure('reset',legacy.id,null,null,pin),'format');
    }
    assert.equal(await configure('add',null,'New',false,'0047'),'ok');
    assert.equal(await configure('add',null,'Duplicate',false,'0047'),'duplicate_pin');
    await db.exec('reset role');
    await migrate(db, nextMigration);
    await db.exec('set role authenticated');
    const current = (await options()).signers.find(person => person.name === 'New');
    assert.equal(current.digits,4);
    assert.equal(await remove(uuid(71),current.id,'0047'),'ok');
    for (let attempt=1; attempt<=5; attempt++) {
      assert.equal(await remove(uuid(72),current.id,'6464'),attempt===5?'locked':'invalid_pin');
    }
    assert.equal(await remove(uuid(72),current.id,'0047'),'locked');
    assert.equal(await configure('reset',legacy.id,null,null,'0058'),'ok');
    assert.equal((await options()).signers.find(person=>person.id===legacy.id).digits,4);
    assert.equal(await remove(uuid(73),legacy.id,'006193'),'invalid_pin');
    assert.equal(await remove(uuid(73),legacy.id,'0058'),'ok');
  } finally { await db.close(); }
});

for (const editPermissions of [false,true]) test('saved event approvals bind session, linked records and history, SQL '+(editPermissions?'95':'93'), async () => {
  const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  const quote=uuid(101), reservation=uuid(102), elsewhere=uuid(103);
  const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0].v;
  const beginSession = async (user, session) => {
    await db.exec('reset role');
    await db.query("select set_config('test.actor',$1,false),set_config('request.jwt.claims',$2,false)",[user,JSON.stringify({session_id:session})]);
    await db.exec('set role authenticated');
  };
  const config = (op,name,isAdmin,pin) => one('select v2_manage_reservation_pin($1,$2,null,$3,$4,$5) v',[shop,op,name,isAdmin,pin]);
  const approve = (entity,id,before,after,signer,pin) =>
    one('select v2_authorize_event_name($1,$2,$3,$4,$5,$6,$7) v',[shop,entity,id,before,after,signer,pin]);
  try {
    await setup(db);
    await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;
      create table public.v2_restaurants(id uuid primary key);
      insert into v2_restaurants values('${shop}'),('${otherShop}');
      alter table public.v2_reservations add column deposit numeric default 0, add column quote_id uuid;
      create table public.v2_quotes(id uuid primary key, restaurant_id uuid not null,client_name text,deleted_at timestamptz);
      create function public.v2_floor_authorize(uuid,text) returns void language plpgsql as $$
        begin if not public.v2_has_role($1,array['administrador','gerente','operacion']) or $2<>'operate' then raise insufficient_privilege; end if; end $$;
      drop trigger fixture_audit on public.v2_reservations;
      create function fixture_name_audit() returns trigger language plpgsql security definer as $$
        begin
          insert into v2_audit_log(restaurant_id,record_id,table_name,action,changed_by,old_data,new_data)
          values(new.restaurant_id,new.id,tg_table_name,'modificado',auth.uid(),to_jsonb(old),to_jsonb(new));
          return new;
        end $$;
      create trigger fixture_name_audit after update on v2_reservations for each row execute function fixture_name_audit();
      create trigger fixture_name_audit after update on v2_quotes for each row execute function fixture_name_audit();
      create function fixture_linked_names() returns trigger language plpgsql as $$
        begin
          if tg_table_name='v2_quotes' then
            update v2_reservations set client_name=new.client_name where quote_id=new.id and restaurant_id=new.restaurant_id and client_name is distinct from new.client_name;
          else
            update v2_quotes set client_name=new.client_name where id=new.quote_id and restaurant_id=new.restaurant_id and client_name is distinct from new.client_name;
          end if;
          return new;
        end $$;
      create trigger fixture_mirror after update of client_name on v2_quotes for each row execute function fixture_linked_names();
      create trigger fixture_mirror after update of client_name on v2_reservations for each row execute function fixture_linked_names();
      grant insert,update,select on v2_quotes to authenticated;
      insert into v2_quotes(id,restaurant_id,client_name) values('${quote}','${shop}','Original'),('${elsewhere}','${otherShop}','Privado');
      insert into v2_reservations(id,restaurant_id,quote_id,client_name) values('${reservation}','${shop}','${quote}','Original');
    `);
    await migrate(db,migration);
    for (const file of ['91_PIN_ELIMINAR_RESERVACIONES.sql','92_PIN_PERSONAL_4_DIGITOS.sql','93_PIN_CAMBIO_NOMBRE_EVENTO.sql','93_PIN_CAMBIO_NOMBRE_EVENTO.sql']) await migrate(db,file);
    if (editPermissions) {
      await db.exec(`alter table v2_reservations add column client_id uuid, add column payment_method text, add column total numeric, add column balance numeric,
          add column subtotal numeric, add column tip_pct numeric, add column discount_pct numeric;
        alter table v2_quotes add column client_id uuid, add column payment_method text, add column deposit numeric default 0, add column event_date date,
          add column total numeric default 500, add column balance numeric default 500, add column subtotal numeric, add column tip_pct numeric, add column discount_pct numeric;
        create function public.v2_find_or_create_client(p_restaurant_id uuid,p_name text,p_phone text,p_email text) returns uuid language sql as $$select gen_random_uuid()$$;`);
      await migrate(db,'88_ANTICIPO_RESERVA_VINCULADA.sql');
      await migrate(db,'94_PERMISOS_GERENTE_ELIMINAR_RESERVACIONES.sql');
      await migrate(db,'95_PIN_EDICION_DE_EVENTOS.sql');
      await migrate(db,'95_PIN_EDICION_DE_EVENTOS.sql');
    }
    await beginSession(admin,'A');
    await db.query('update v2_quotes set client_name=$1 where id=$2',['Libre',quote]);
    assert.equal(await config('add','Marta',true,'0047'),'ok');
    assert.equal(await config('enable',null,null,null),'ok');
    const options=await one('select v2_event_name_pin_options($1) v',[shop]);
    const signer=options.signers[0].id;
    assert.equal(options.enabled,true);
    assert.equal(options.signers[0].digits,4);
    await db.query('insert into v2_quotes(id,restaurant_id,client_name) values($1,$2,$3)',[uuid(104),shop,'Nueva']);
    const moveDate = () => db.query('update v2_reservations set event_date=$1 where id=$2',['2026-12-07',reservation]);
    if (editPermissions) {
      await assert.rejects(moveDate(), err => err.code === 'UM002');
      const saveRights = (id,name,rights,pin) => one("select v2_save_person_pin_permissions($1,$2,$3,false,$4,$5,false,true) v",[shop,id,name,pin,rights]);
      const approveEdit = (id,pin,before,after,customer=null) => one("select v2_authorize_event_edit($1,'v2_reservations',$2,$3,$4,$5,$6,$7) v",
        [shop,reservation,JSON.stringify(before),JSON.stringify(after),id,pin,customer&&JSON.stringify(customer)]);
      const before = {event_date:null,deposit:0}, after = {event_date:'2026-12-07',deposit:50};
      const write = () => db.query("update v2_reservations set event_date=$1,deposit=$2 where id=$3",[after.event_date,50,reservation]);
      assert.equal(await saveRights(null,'Rosa',['date'],'7891'),'ok');
      const people = (await one('select v2_event_name_pin_options($1) v',[shop])).signers;
      const rosa = people.find(person=>person.name==='Rosa');
      assert.deepEqual(rosa.edit_rights,['date']);
      assert.deepEqual(people.find(person=>person.id===signer).edit_rights,['client','date','deposit']);
      assert.equal((await approveEdit(rosa.id,'7891',before,after)).code,'edit_not_allowed');
      assert.equal(await approve('v2_quotes',quote,'Libre','Otro',rosa.id,'7891'),'edit_not_allowed');
      assert.equal(await saveRights(rosa.id,null,['date','deposit'],null),'ok');
      assert.equal((await approveEdit(rosa.id,'0000',before,after)).code,'invalid_pin');
      assert.equal((await approveEdit(rosa.id,'7891',before,after)).code,'ok');
      await assert.rejects(moveDate(), err => err.code === 'UM002'); // Only the exact combined change was approved.
      await write(); await write(); // A no-op save asks for no PIN.
      const logs=(await one("select v2_security_history($1,'',1) v",[shop])).rows;
      for(const id of [reservation,quote]) assert.ok(logs.some(r=>r.entity_id===id && r.rename_authorizer_name==='Rosa' && Number(r.new_data?.deposit)===50));
      assert.equal((await approveEdit(rosa.id,'7891',before,after)).code,'refresh');
      assert.equal((await approveEdit(rosa.id,'7891',{deposit:50},{deposit:0})).code,'ok');
      assert.equal(await saveRights(rosa.id,null,['date'],null),'ok');
      await assert.rejects(db.query('update v2_reservations set deposit=0 where id=$1',[reservation]),err=>err.code==='UM002');
      await beginSession(manager,'C');
      await assert.rejects(saveRights(rosa.id,null,['client','deposit','date'],null));
      await beginSession(admin,'A');
      const newClient = await approveEdit(signer,'0047',{client_id:null},{client_id:null},{phone:'',email:''});
      assert.equal(newClient.code,'ok');
      await db.query('update v2_reservations set client_id=$1 where id=$2',[newClient.client_id,reservation]);
    } else await moveDate();
    const renameQuote = name => db.query('update v2_quotes set client_name=$1 where id=$2',[name,quote]);
    const renameReservation = name => db.query('update v2_reservations set client_name=$1 where id=$2',[name,reservation]);
    const needsPin = err => err.code === 'UM001';
    await assert.rejects(renameQuote('Nuevo'),needsPin);
    await assert.rejects(renameReservation('Nuevo'),needsPin);
    assert.equal(await approve('v2_quotes',elsewhere,'Privado','Nuevo',signer,'0047'),'refresh');
    assert.equal(await approve('v2_quotes',quote,'Original','Nuevo',signer,'0047'),'refresh');
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0000'),'invalid_pin');
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0047'),'ok');
    await beginSession(admin,'B');
    await assert.rejects(renameQuote('Nuevo'),needsPin);
    await beginSession(admin,'A');
    await assert.rejects(renameQuote('Otro'),needsPin);
    await assert.rejects(renameReservation('Nuevo'),needsPin);
    await db.exec('begin');
    await renameQuote('Nuevo');
    await db.exec('rollback');
    await renameQuote('Nuevo');
    assert.equal(await one('select client_name v from v2_reservations where id=$1',[reservation]),'Nuevo');
    let history=(await one("select v2_security_history($1,'',1) v",[shop])).rows.filter(r=>r.new_data?.client_name==='Nuevo');
    assert.equal(history.length,2);
    assert.ok(history.every(r=>r.rename_authorizer_name==='Marta'&&r.old_data.client_name==='Libre'&&r.changed_by===admin));
    await beginSession(manager,'C');
    assert.equal(await approve('v2_reservations',reservation,'Nuevo','Libre',signer,'0047'),'ok');
    await renameReservation('Libre');
    assert.equal(await one('select client_name v from v2_quotes where id=$1',[quote]),'Libre');
    await beginSession(admin,'A');
    await assert.rejects(renameQuote('Nuevo'),needsPin); // Previous authorization was consumed.
    await assert.rejects(db.query('select * from unomesa_pin.rename_receipts'));
    await assert.rejects(one('select v2_event_name_pin_options($1) v',[otherShop]));
    await db.exec('reset role');
    assert.equal(Number(await one('select count(*) v from unomesa_pin.rename_receipts')),0);
    await beginSession(admin,'A');
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0047'),'ok');
    await db.exec("reset role; update unomesa_pin.rename_receipts set expires_at=now()-interval '1 second'; set role authenticated");
    await assert.rejects(renameQuote('Nuevo'),needsPin);
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0047'),'ok');
    assert.equal(await config('disable',null,null,null),'ok');
    assert.equal(await config('enable',null,null,null),'ok');
    await assert.rejects(renameQuote('Nuevo'),needsPin);
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0047'),'ok');
    assert.equal(await one("select v2_manage_reservation_pin($1,'reset',$2,null,null,$3) v",[shop,signer,'0071']),'ok');
    await assert.rejects(renameQuote('Nuevo'),needsPin);
    for (let attempt=1;attempt<=5;attempt++) assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0000'),attempt<5?'invalid_pin':'locked');
    assert.equal(await approve('v2_quotes',quote,'Libre','Nuevo',signer,'0071'),'locked');
    assert.equal(await one('select v2_delete_reservations_with_pin($1,$2,$3,$4,$5,false) v',[shop,[reservation],signer,'0071','Duplicada']),'locked');
  } finally { await db.close(); }
});

test('manager deletion permissions follow the current deposit and remain independent per signer and restaurant', async () => {
  const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  const scalar = async (sql,args=[]) => (await db.query(sql,args)).rows[0].v;
  const as = async actor => {
    await db.exec('reset role');
    await db.query("select set_config('test.actor',$1,false)",[actor]);
    await db.exec('set role authenticated');
  };
  const config = (op,name,isAdmin,pin) => scalar('select v2_manage_reservation_pin($1,$2,null,$3,$4,$5) v',[shop,op,name,isAdmin,pin]);
  const permissions = (id,unpaid,paid,name=null,pin=null,r=shop) =>
    scalar('select v2_save_manager_deletion_permissions($1,$2,$3,$4,$5,$6) v',[r,id,unpaid,paid,name,pin]);
  const options = () => scalar('select v2_reservation_pin_options($1) v',[shop]);
  const prompt = (ids,purge=false) => scalar('select v2_reservation_pin_prompt($1,$2,$3) v',[shop,ids,purge]);
  const remove = (ids,signer,pin,purge=false) => scalar('select v2_delete_reservations_with_pin($1,$2,$3,$4,$5,$6) v',[shop,ids,signer,pin,'Duplicada',purge]);
  const names = async (ids,purge) => (await prompt(ids,purge)).signers.map(s=>s.name).sort();
  const sql94 = '94_PERMISOS_GERENTE_ELIMINAR_RESERVACIONES.sql';
  try {
    await setup(db);
    await db.exec(`create schema extensions; create extension pgcrypto with schema extensions;
      create table public.v2_restaurants(id uuid primary key);
      insert into v2_restaurants values('${shop}'),('${otherShop}');
      create table public.v2_quotes(id uuid primary key,restaurant_id uuid,client_name text,deleted_at timestamptz);
      alter table v2_reservations add column deposit numeric, add column quote_id uuid;`);
    const [without,withDeposit,mixedA,mixedB,purge,withBoth,withoutBoth,changing,afterEdit] = [111,112,113,114,115,116,117,118,119].map(uuid);
    for (const [id,amount] of [[without,null],[withDeposit,100],[mixedA,0],[mixedB,2],[purge,0],[withBoth,1],[withoutBoth,0],[changing,0],[afterEdit,25]]) {
      await db.query("insert into v2_reservations(id,restaurant_id,client_name,deposit,deleted_at) values($1,$2,'Fixture',$3,$4)",
        [id,shop,amount,id===purge?'2020-01-01':null]);
    }
    for (const file of [migration,'91_PIN_ELIMINAR_RESERVACIONES.sql','92_PIN_PERSONAL_4_DIGITOS.sql','93_PIN_CAMBIO_NOMBRE_EVENTO.sql']) await migrate(db,file);
    await as(admin);
    assert.equal(await config('add','Admin',true,'0001'),'ok');
    assert.equal(await config('add','Legacy',false,'0002'),'ok');
    assert.equal(await config('enable',null,null,null),'ok');
    await db.exec('reset role');
    await migrate(db,sql94);
    await as(admin);
    const legacy=(await options()).signers.find(s=>s.name==='Legacy');
    assert.equal(legacy.delete_without_deposit,true);
    assert.equal(legacy.delete_with_deposit,false);
    assert.equal(await permissions(null,false,true,'Paid','0003'),'ok');
    assert.equal(await permissions(null,true,true,'Both','0004'),'ok');
    assert.equal(await permissions(null,false,false,'Neither','0005'),'ok');
    assert.equal(await permissions(null,false,true,'Bad','123'),'format');
    assert.equal(await permissions(null,false,true,'Dup','0001'),'duplicate_pin');
    await db.exec('reset role');
    await migrate(db,sql94);
    await as(admin);
    const roster=(await options()).signers;
    const id=name=>roster.find(s=>s.name===name).id;
    assert.equal(roster.length,5);
    assert.equal(await permissions(id('Admin'),false,false),'refresh');
    assert.equal(await permissions(legacy.id,null,true),'refresh');
    await assert.rejects(permissions(legacy.id,true,true,null,null,otherShop));
    await as(manager);
    await assert.rejects(permissions(legacy.id,true,true),e=>e.code==='42501');
    assert.deepEqual(await names([without]),['Admin','Both','Legacy']);
    assert.deepEqual(await names([withDeposit]),['Admin','Both','Paid']);
    assert.deepEqual(await names([mixedA,mixedB]),['Admin']);
    assert.equal((await prompt([mixedA,mixedB])).admin_required,true);
    assert.equal(await remove([mixedA,mixedB],id('Both'),'0004'),'admin_required');
    assert.equal(await remove([withDeposit],legacy.id,'0002'),'deletion_not_allowed');
    assert.equal(await remove([without],id('Paid'),'0003'),'deletion_not_allowed');
    assert.equal(await remove([without],id('Neither'),'0005'),'deletion_not_allowed');
    assert.equal(await remove([withDeposit],id('Neither'),'0005'),'deletion_not_allowed');
    assert.equal(await remove([without],legacy.id,'0002'),'ok');
    assert.equal(await remove([withDeposit],id('Paid'),'0003'),'ok');
    assert.equal(await remove([withBoth],id('Both'),'0004'),'ok');
    assert.equal(await remove([withoutBoth],id('Both'),'0004'),'ok');
    assert.ok((await names([changing])).includes('Legacy'));
    // A staff member records an advance while a deletion dialog is open.
    await db.exec('reset role; alter table v2_reservations disable trigger fixture_audit');
    await db.query('update v2_reservations set deposit=75 where id=$1',[changing]);
    await db.exec('alter table v2_reservations enable trigger fixture_audit');
    await as(manager);
    assert.equal(await remove([changing],legacy.id,'0002'),'deletion_not_allowed');
    assert.equal(await scalar('select deleted_at is null v from v2_reservations where id=$1',[changing]),true);
    await as(admin);
    assert.deepEqual(await names([purge],true),['Admin']);
    assert.equal(await remove([purge],id('Both'),'0004',true),'admin_required');
    assert.equal(await permissions(legacy.id,false,true),'ok');
    assert.equal(await permissions(id('Paid'),false,false),'ok');
    await as(manager);
    assert.equal(await remove([afterEdit],id('Paid'),'0003'),'deletion_not_allowed');
    assert.equal(await remove([mixedA],legacy.id,'0002'),'deletion_not_allowed');
    assert.equal(await remove([afterEdit],legacy.id,'0002'),'ok');
    await as(admin);
    const event=await scalar("select to_jsonb(a) v from v2_audit_log a where record_id=$1 and action='enviado_papelera'",[afterEdit]);
    assert.equal(event.deletion_authorizer_id,legacy.id);
    assert.equal(event.deletion_name,'Legacy');
    assert.equal(event.deletion_reason,'Duplicada');
    assert.equal(event.changed_by,manager);
  } finally { await db.close(); }
});
