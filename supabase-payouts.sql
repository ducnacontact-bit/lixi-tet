-- Run once in Supabase SQL Editor before deploying the payout feature.
-- Adds a separate payment ledger; existing draws, unlocks and RPC stay intact.
begin;
create table if not exists lixi.payouts (
 draw_id integer primary key references lixi.draws(id) on delete restrict,
 bank text not null, account text not null, holder text not null,
 status text not null default 'pending' check(status in ('pending','paid')),
 reference text, created_at timestamptz not null default now(), paid_at timestamptz
);
revoke all on lixi.payouts from public, anon, authenticated;
create or replace function public.lixi_payout_api(op text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,lixi as $$
declare result jsonb;
begin
 case op
 when 'mine','list' then
  select coalesce(jsonb_agg(r order by r.id desc),'[]') into result from (
   select d.id,d.item_title,d.item_value,u.name,u.email,
    pay.bank,pay.account,pay.holder,pay.status,pay.reference,pay.paid_at
   from draws d left join payouts pay on pay.draw_id=d.id left join users u on u.id=d.user_id
   where d.type='lixi' and ((op='mine' and d.user_id=(p->>'user')::integer) or (op='list' and pay.draw_id is not null))
  ) r;
  return result;
 when 'submit' then
  if not exists(select 1 from draws where id=(p->>'id')::integer and user_id=(p->>'user')::integer and type='lixi') then return 'false'; end if;
  insert into payouts(draw_id,bank,account,holder) values((p->>'id')::integer,p->>'bank',p->>'account',p->>'holder') on conflict(draw_id) do nothing;
  return 'true';
 when 'paid' then
  update payouts set status='paid',reference=p->>'reference',paid_at=now() where draw_id=(p->>'id')::integer and status='pending';
  return to_jsonb(found);
 else raise exception 'Unknown payout operation';
 end case;
end $$;
revoke all on function public.lixi_payout_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.lixi_payout_api(text,jsonb) to service_role;
commit;
