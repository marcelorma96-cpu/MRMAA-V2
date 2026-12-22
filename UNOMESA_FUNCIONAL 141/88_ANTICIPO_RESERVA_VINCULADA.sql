begin;
set local lock_timeout = '5s';

create or replace function public.v2_sync_linked_reservation_deposit()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  quote public.v2_quotes%rowtype;
begin
  select * into strict quote from public.v2_quotes
    where id = new.quote_id and restaurant_id = new.restaurant_id and deleted_at is null
    for update;
  if new.deposit < 0 or coalesce(new.deposit,0) > quote.total then
    raise exception 'El anticipo debe estar entre cero y el total de la cotización.';
  end if;
  if coalesce(new.deposit,0) = 0 then new.payment_method := ''; end if;
  new.balance := quote.total - coalesce(new.deposit,0);
  new.total := quote.total;
  new.subtotal := quote.subtotal;
  new.discount_pct := quote.discount_pct;
  new.tip_pct := quote.tip_pct;
  if (quote.deposit,quote.payment_method,quote.balance) is distinct from
     (new.deposit,new.payment_method,new.balance) then
    update public.v2_quotes set deposit=new.deposit, payment_method=new.payment_method, balance=new.balance
      where id=new.quote_id and restaurant_id=new.restaurant_id and deleted_at is null;
    if not found then raise exception 'No se pudo guardar el anticipo en la cotización vinculada.'; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists v2_sync_linked_reservation_deposit on public.v2_reservations;
create trigger v2_sync_linked_reservation_deposit
before update of deposit,payment_method on public.v2_reservations
for each row when (new.quote_id is not null and new.deleted_at is null and
  (old.deposit is distinct from new.deposit or old.payment_method is distinct from new.payment_method))
execute function public.v2_sync_linked_reservation_deposit();
commit;
