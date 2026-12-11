const fs = require('node:fs');

// Only empty tables and the isolated database's authenticated identity are
// provisioned here. The floor RPC, date/area validation, paid-write guard
// and tenant policies are the functions used by the deployed application.
async function installSessionReservations(db) {
  const schema = fs.readFileSync('43_PLANO_MESAS.sql', 'utf8');
  const areas = fs.readFileSync('61_RESERVAS_VARIAS_AREAS.sql', 'utf8');
  const permissions = fs.readFileSync('47_PERMISOS_EDITAR_PLANO.sql', 'utf8');
  const installed = require('../fixtures/billing-diagnostic-2026-11-28.json').definitions;
  function definition(sql, name) {
    const start = sql.indexOf('create or replace function public.' + name + '(');
    const end = sql.indexOf('end $$;', start);
    if (start < 0 || end < 0) throw Error('Missing reservation RPC ' + name);
    return sql.slice(start, end + 'end $$;'.length);
  }
  await db.exec(`
    alter table v2_clients add column deleted_at timestamptz;
    create table v2_reservation_areas(id uuid primary key, restaurant_id uuid references v2_restaurants,name text);
    create table v2_reservations(
      id uuid primary key, restaurant_id uuid references v2_restaurants, client_id uuid references v2_clients,
      client_name text, phone text, event_date date, event_time time, guests int, area text, area_id uuid,
      area_ids uuid[] default '{}', area_duration_minutes integer default 180, quote_id uuid, menu text,
      deposit numeric, payment_method text, notes text, status text, subtotal numeric, discount_pct numeric,
      tip_pct numeric, total numeric, balance numeric, deleted_at timestamptz
    );
    alter table v2_reservations enable row level security;
    create function v2_can_read(target_restaurant uuid) returns boolean language sql stable security definer set search_path='' as $$
      select target_restaurant in (select public.v2_accessible_restaurants(array['administrador','admin','gerente','operacion','lectura']));
    $$;
  `);
  await db.exec(installed.v2_session_alive);
  await db.exec(installed.v2_effective_membership);
  await db.exec(schema.slice(schema.indexOf('create table if not exists public.v2_floor_plans'),schema.indexOf('create or replace function public.v2_floor_authorize')));
  await db.exec('alter table v2_floor_seatings add column whole_area_ids text[] default array[]::text[]');
  await db.exec(definition(permissions,'v2_floor_authorize'));
  for (const name of ['v2_event_area_payload','v2_floor_apply','v2_floor_save_reservation']) {
    await db.exec(definition(areas,name));
  }
  await db.exec(`revoke all on function public.v2_floor_save_reservation(uuid,uuid,boolean,jsonb,jsonb) from public;
    grant execute on function public.v2_floor_save_reservation(uuid,uuid,boolean,jsonb,jsonb) to authenticated;`);
}
module.exports = {installSessionReservations};
