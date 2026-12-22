const fs=require('node:fs');

async function installBranchSchema(db){
  const original=fs.readFileSync('56_MULTISUCURSAL.sql','utf8');
  const updated=fs.readFileSync('57_SUCURSALES_PAPELERA.sql','utf8');
  await db.exec(original.slice(original.indexOf('create table if not exists public.v2_branch_jobs('),original.indexOf('do $$ declare t text;')));
  await db.exec('alter table public.v2_restaurants alter column owner_id drop not null;');
  function body(sql,name){
    const start=sql.indexOf('create or replace function public.'+name+'(');
    const end=sql.indexOf('end $$;',start);
    if(start<0||end<0)throw new Error('Branch fixture missing '+name);
    return sql.slice(start,end+'end $$;'.length);
  }
  for(const [sql,name] of [[original,'v2_branch_authorize'],[original,'v2_branch_copy_step'],[updated,'v2_branch_create'],[updated,'v2_branch_list']])await db.exec(body(sql,name));
}
module.exports={installBranchSchema};
