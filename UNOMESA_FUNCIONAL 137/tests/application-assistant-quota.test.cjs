const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');

// Installed definition from the restaurant's Nov. 28 schema diagnostic.
const commercial = `CREATE OR REPLACE FUNCTION public.v2_ai_quota(p_restaurant uuid, p_user uuid, p_request uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m date := date_trunc('month',now() at time zone 'UTC')::date; n integer; previous public.v2_ai_requests%rowtype;
begin
 if not exists(select 1 from public.v2_members where restaurant_id=p_restaurant and user_id=p_user and status='activo' and role in ('administrador','admin','gerente','operacion','lectura'))
 or not public.v2_billing_can_write(p_restaurant) then raise exception 'AI_ACCESS' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_restaurant::text,18050));
 select coalesce(used,0) into n from public.v2_ai_usage where restaurant_id=p_restaurant and month=m;
 n:=coalesce(n,0);
 if p_request is not null then
  select * into previous from public.v2_ai_requests where restaurant_id=p_restaurant and request_id=p_request;
  if found then
   if previous.user_id<>p_user then raise exception 'AI_ACCESS' using errcode='42501'; end if;
   if previous.status='pending' and previous.created_at<now()-interval '45 seconds' then
    update public.v2_ai_requests set status='failed' where restaurant_id=p_restaurant and request_id=p_request;
    previous.status:='failed';
   end if;
   return jsonb_build_object('state',previous.status,'answer',previous.answer,'used',n,'limit',50,'resets_at',(m+interval '1 month')::date);
  end if;
  if n>=50 then return jsonb_build_object('state','limit','used',n,'limit',50,'resets_at',(m+interval '1 month')::date); end if;
  if exists(select 1 from public.v2_ai_requests where restaurant_id=p_restaurant and status='pending' and created_at>now()-interval '45 seconds') then
   return jsonb_build_object('state','busy','used',n,'limit',50,'resets_at',(m+interval '1 month')::date);
  end if;
  insert into public.v2_ai_usage(restaurant_id,month,used) values(p_restaurant,m,1)
   on conflict(restaurant_id,month) do update set used=public.v2_ai_usage.used+1 returning used into n;
  insert into public.v2_ai_requests(restaurant_id,request_id,user_id) values(p_restaurant,p_request,p_user);
 end if;
 return jsonb_build_object('state',case when p_request is null then 'ready' else 'reserved' end,'used',n,'limit',50,'resets_at',(m+interval '1 month')::date);
end $function$
`;

test('Sandbox uses the existing monthly AI counter and validates the owner, tenant and session before any write', async () => {
  const db = new PGlite();
  const tenant = '00000000-0000-4000-8000-000000000001', owner = '00000000-0000-4000-8000-000000000002';
  const other = '00000000-0000-4000-8000-000000000003', request = '00000000-0000-4000-8000-000000000004';
  const call = (rid, uid, req) => db.query('select public.v2_application_ai_quota($1,$2,$3) value', [rid, uid, req]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid', true), '')::uuid $$;
      create function public.v2_billing_can_write(uuid) returns boolean language sql as $$ select false $$;
      create table fixture_grants(restaurant_id uuid, owner_id uuid, session_id text);
      create function public.v2_apple_session_plan(uuid) returns text language sql stable as $$
        select 'basic' from public.fixture_grants where restaurant_id=$1 and owner_id=auth.uid() and session_id=current_setting('fixture.session', true)
      $$;
      create table v2_members(restaurant_id uuid,user_id uuid,status text,role text);
      create table v2_ai_requests(restaurant_id uuid,request_id uuid,user_id uuid,status text default 'pending',created_at timestamptz default now(),answer text,primary key(restaurant_id,request_id));
      create table v2_ai_usage(restaurant_id uuid,month date,used integer,primary key(restaurant_id,month));
    `);
    await db.exec(commercial);
    await db.exec('revoke all on function public.v2_ai_quota(uuid,uuid,uuid) from public,anon,authenticated; grant execute on function public.v2_ai_quota(uuid,uuid,uuid) to service_role');
    const migration = fs.readFileSync('83_ACCESO_TESTFLIGHT_POR_SESION.sql', 'utf8');
    const adapter = migration.match(/do \$application_ai\$[\s\S]*?\$application_ai\$;/i);
    assert.ok(adapter, 'AI quota adapter is included in SQL 83');
    await db.exec(adapter[0]);await db.exec(adapter[0]);
    await db.query("insert into fixture_grants values($1,$2,'right')", [tenant,owner]);
    await db.query("insert into v2_members values($1,$2,'activo','administrador'),($1,$3,'activo','administrador'),($3,$2,'activo','administrador')", [tenant,owner,other]);
    await db.query("insert into v2_ai_usage values($1,date_trunc('month', now() at time zone 'UTC')::date,49)", [tenant]);
    const acl=await db.query("select has_function_privilege('authenticated','v2_ai_quota(uuid,uuid,uuid)','execute') old, has_function_privilege('anon','v2_application_ai_quota(uuid,uuid,uuid)','execute') anon, has_function_privilege('service_role','v2_application_ai_quota(uuid,uuid,uuid)','execute') service");
    assert.deepEqual(acl.rows[0],{old:false,anon:false,service:false});
    await db.exec('set role authenticated');
    await db.query("select set_config('fixture.uid',$1,false),set_config('fixture.session','wrong',false)",[owner]);
    await assert.rejects(call(tenant,owner,request), /AI_ACCESS/);
    await db.query("select set_config('fixture.session','right',false)");
    await assert.rejects(call(tenant,other,request), /AI_ACCESS/);
    await assert.rejects(call(other,owner,request), /AI_ACCESS/);
    assert.equal((await call(tenant,owner,null)).rows[0].value.used,49);
    assert.equal((await call(tenant,owner,request)).rows[0].value.state,'reserved');
    assert.equal((await call(tenant,owner,request)).rows[0].value.state,'pending');
    assert.equal((await call(tenant,owner,other)).rows[0].value.state,'limit');
    assert.equal((await call(tenant,owner,null)).rows[0].value.used,50);
    await db.query("select set_config('fixture.uid',$1,false)", [other]);
    await assert.rejects(call(tenant,owner,request), /AI_ACCESS/);
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int n from v2_ai_requests')).rows[0].n,1);
  } finally { await db.close(); }
});
