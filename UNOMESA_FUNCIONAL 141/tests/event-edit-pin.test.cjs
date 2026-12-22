const test = require('node:test');
const assert = require('node:assert/strict');
const {eventEdit, requiredPermissions, eventEditFromError} = require('./helpers/load-ts.cjs')('lib/event-edit-pin.ts');
const original = {id:'q',client_name:'Ana',client_id:'id-1',deposit:25,payment_method:'Efectivo',event_date:'2026-12-08'};
const patch = update => eventEdit('v2_quotes',original,{...original,...update},{phone:'555',email:''});

test('existing event edits request only the permissions that changed', () => {
  assert.deepEqual([...requiredPermissions(patch({client_name:'  Ana ',deposit:'25.00'}))],[]);
  assert.deepEqual([...requiredPermissions(patch({client_id:'id-2'}))],['client']);
  const all=patch({client_name:'Rosa',client_id:null,deposit:0,event_date:'2026-12-10'});
  assert.deepEqual([...requiredPermissions(all)],['client','date','deposit']);
  assert.equal(all.customer.phone,'555');
  assert.equal(all.after.payment_method,'');
  assert.equal(all.after.deposit,0);
  assert.deepEqual([...requiredPermissions(patch({payment_method:'Tarjeta'}))],['deposit']);
});
test('linked edits and legacy name challenges use the same authorization flow', () => {
  for(const [code,before,after,wanted] of [['UM001','Ana','Rosa','client'],['UM002',{event_date:null},{event_date:'2026-12-10'},'date']]){
    const result=eventEditFromError({code,details:JSON.stringify({entity:'v2_reservations',id:'r',before,after})});
    assert.deepEqual([...requiredPermissions(result)],[wanted]);
  }
  assert.equal(eventEditFromError({code:'42501',details:'{}'}),null);
});
test('time and guests compare canonical values and preserve null times',()=>{
 const data={...original,guests:8,event_time:'19:20:00'};
 const edit=values=>eventEdit('v2_reservations',data,{...data,...values},{phone:'',email:''});
 assert.deepEqual([...requiredPermissions(edit({guests:'8',event_time:'19:20'}))],[]);
 const changes=edit({guests:'11',event_time:'20:15'});
 assert.deepEqual([...requiredPermissions(changes)],['guests','time']);
 assert.equal(changes.after.guests,11);
 assert.equal(changes.after.event_time,'20:15:00');
 assert.equal(edit({event_time:''}).after.event_time,null);
});
test('disabled fields never enter the signer filter, PIN summary or authorization RPC',()=>{
 const {protectedEdit}=require('./helpers/load-ts.cjs')('lib/event-edit-pin.ts');
 const data={...original,area:"Salón",area_id:"a",area_ids:["a"]};
 const edit=values=>eventEdit("v2_reservations",data,{...data,...values},{phone:"",email:""});
 const both=edit({area:"Salón + Jardín",area_ids:["a","b"],event_date:"2026-12-31"});
 const protectedOnly=protectedEdit(both,["area"]);
 assert.deepEqual([...requiredPermissions(protectedOnly)],["area"]);
 assert.deepEqual(Object.keys(protectedOnly.before),["area","area_ids"]);
 assert.equal("event_date" in protectedOnly.after,false);
 assert.deepEqual([...requiredPermissions(protectedEdit(both,[]))],[]);
 assert.equal(protectedEdit(patch({client_name:"Luis",client_id:null,deposit:5}),["deposit"]).customer,undefined);
 assert.deepEqual([...requiredPermissions(edit({area_ids:[]}))],[]);
 assert.deepEqual([...requiredPermissions(edit({area_ids:["a","b"]}))],["area"]);
 assert.deepEqual([...requiredPermissions(edit({area:"",area_id:null,area_ids:[]}))],["area"]);
});
