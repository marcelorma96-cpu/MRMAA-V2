const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('linked reservation payments replace the quote payment atomically and only in its restaurant', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table v2_quotes(id int primary key,restaurant_id int,deleted_at timestamp,total numeric,subtotal numeric,discount_pct numeric,tip_pct numeric,deposit numeric,payment_method text,balance numeric);
      create table v2_reservations(like v2_quotes including all,quote_id int);
      insert into v2_quotes values(1,10,null,100,100,0,0,10,'cash',90);
      insert into v2_reservations select q.*,1 from v2_quotes q;
    `);
    const migration = fs.readFileSync(require('node:path').join(__dirname,'../88_ANTICIPO_RESERVA_VINCULADA.sql'),'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const payment = async table => (await db.query('select deposit,payment_method,balance from '+table+' where id=1')).rows[0];
    assert.equal((await payment('v2_quotes')).deposit,'10');
    for (const [amount, method] of [[25,'card'],[25,'cash'],[0,'']]) {
      await db.query('update v2_reservations set deposit=$1,payment_method=$2 where id=1',[amount,method]);
      const expected={deposit:String(amount),payment_method:method,balance:String(100-amount)};
      assert.deepEqual(await payment('v2_quotes'),expected);
      assert.deepEqual(await payment('v2_reservations'),expected);
    }
    await assert.rejects(db.exec('update v2_reservations set deposit=101'));
    assert.equal((await payment('v2_reservations')).deposit,'0');
    await db.exec('insert into v2_reservations(id,restaurant_id,quote_id) values(2,20,1),(3,10,null)');
    await assert.rejects(db.exec('update v2_reservations set deposit=20 where id=2'));
    await db.exec('update v2_reservations set deposit=20 where id=3');
    assert.equal((await payment('v2_quotes')).deposit,'0');
  } finally { await db.close(); }
});
