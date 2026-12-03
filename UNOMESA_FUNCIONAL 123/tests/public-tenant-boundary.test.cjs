const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {database,rpc,rid,other,id}=require('./helpers/floor-database.cjs');
const load=require('./helpers/load-ts.cjs');
const content={name:'Public B',channels:['email'],email:'public-b@example.test',menus:[],areas:[],pdfs:[],quotes:true};

test('public resources reject foreign existing IDs while anonymous pages expose only deliberately published content',async()=>{
 const db=await database();try{
  await db.exec('create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])');
  await db.exec(fs.readFileSync(path.join(__dirname,'../50_PAGINA_PUBLICA.sql'),'utf8'));
  const asset=id(801),request=id(802),quote=id(803),assetPath=`${other}/${asset}.pdf`;
  await db.query('insert into v2_quotes(id,restaurant_id,client_name)values($1,$2,$3)',[quote,other,'PRIVATE CUSTOMER B']);
  await db.query('insert into v2_public_pages(restaurant_id,slug,content,published)values($1,$2,$3,true)',[other,'public-b',JSON.stringify(content)]);
  await db.query('insert into v2_public_aliases(slug,restaurant_id)values($1,$2)',['public-b',other]);
  await db.query('insert into v2_public_assets(id,restaurant_id,path,name,size,ready)values($1,$2,$3,$4,100,true)',[asset,other,assetPath,'B public menu']);
  await db.query("insert into v2_public_requests(id,restaurant_id,name,phone,email,event_date,event_time,guests,menu,preference,quote_id)values($1,$2,'PRIVATE LEAD B','15555551234','private-b@example.test','2030-10-10','13:00',12,'advice','email',$3)",[request,other,quote]);
  const before=(await db.query('select to_jsonb(x) as row from v2_public_requests x where id=$1',[request])).rows[0].row;
  await db.exec('set role authenticated');
  await assert.rejects(rpc(db,'v2_public_settings',[other]),/PUBLIC_ACCESS/);
  await assert.rejects(rpc(db,'v2_public_inbox',[other,'all',null,null]),/PUBLIC_ACCESS/);
  await assert.rejects(rpc(db,'v2_public_asset_detach',[rid,asset]),/PUBLIC_IN_USE/);
  await assert.rejects(rpc(db,'v2_public_request_update',[rid,request,1,'archived']),/PUBLIC_STALE/);
  await assert.rejects(rpc(db,'v2_public_quote',[rid,request,{},[],null]),/PUBLIC_NOT_FOUND/);
  await assert.rejects(rpc(db,'v2_public_save',[rid,'public-a',{...content,pdfs:[{path:assetPath,name:'Foreign menu'}]},true,0]),/PUBLIC_INPUT/);
  await assert.rejects(db.query('select * from v2_public_requests'),/permission denied/);
  await db.exec('reset role;set role anon');
  assert.deepEqual(await rpc(db,'v2_public_page',['public-b']),{slug:'public-b',content});
  await assert.rejects(db.query('select * from v2_public_requests'),/permission denied/);
  await assert.rejects(rpc(db,'v2_public_settings',[other]),/permission denied/);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select to_jsonb(x) as row from v2_public_requests x where id=$1',[request])).rows[0].row,before);
  assert.equal((await db.query('select ready from v2_public_assets where id=$1',[asset])).rows[0].ready,true);
 }finally{await db.close()}
});

test('tenant file cleanup rejects malformed scope and traversal items before any cross-tenant delete',async()=>{
 const {removeTenantFiles}=load('lib/tenant-storage-cleanup.ts');
 for(const invalid of ['',rid+'/../'+other,'../'+other]){
  let calls=0;
  await assert.rejects(removeTenantFiles({storage:{from(){calls++;throw Error('must not reach storage')}}},invalid,Date.now()+5000),/CLEANUP_PAYLOAD/);
  assert.equal(calls,0);
 }
 for(const name of ['..','.',`../${other}/private.pdf`,`${other}/private.pdf`,'..\\private.pdf']){
  const deletions=[],prefixes=[];
  const admin={storage:{from(){return {list:async prefix=>{prefixes.push(prefix);return {data:[{id:'file',name}],error:null}},remove:async paths=>{deletions.push(...paths);return {error:null}}}}}};
  await assert.rejects(removeTenantFiles(admin,rid,Date.now()+5000),/STORAGE_PATH_INVALID/);
  assert.deepEqual(prefixes,[rid]);assert.deepEqual(deletions,[]);
 }
});
