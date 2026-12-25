-- Run before deploying the admin payout-list delete button.
-- Soft deletion preserves payment status and prevents duplicate claims.
begin;
alter table lixi.payouts add column if not exists archived boolean not null default false;
create or replace function public.lixi_payout_admin_api(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,lixi as $$
declare result jsonb;
begin
 case op
 when 'list' then
  select coalesce(jsonb_agg(r order by r.id desc),'[]') into result from (
   select d.id,d.item_title,d.item_value,u.name,u.email,pay.bank,pay.account,pay.holder,pay.status,pay.reference,pay.paid_at
   from payouts pay join draws d on d.id=pay.draw_id left join users u on u.id=d.user_id
   where d.type='lixi' and not pay.archived
  ) r;
  return result;
 when 'archive' then
  update payouts set archived=true where draw_id=(p->>'id')::integer and not archived;
  return to_jsonb(found);
 else raise exception 'Unknown admin payout operation';
 end case;
end $$;
revoke all on function public.lixi_payout_admin_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.lixi_payout_admin_api(text,jsonb) to service_role;
commit;

-- Make the new RPC visible to the REST API immediately after commit.
notify pgrst, 'reload schema';
select to_regprocedure('public.lixi_payout_admin_api(text,jsonb)') as installed_function;
