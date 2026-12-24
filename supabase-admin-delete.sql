-- Run in Supabase SQL Editor to enable explicit history deletion.
-- Unlock remains a separate operation that preserves history.
begin;
create or replace function public.lixi_admin_delete_api(op text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,lixi as $$
declare n integer;
begin
 if op <> 'delete' then raise exception 'Unknown operation'; end if;
 lock table draws in share row exclusive mode;
 if p->>'all'='true' then
  if (select count(*) from draws) <> (p->>'count')::integer or
     (select max(id) from draws) is distinct from (p->>'latestId')::integer then
    return jsonb_build_object('deleted',0);
  end if;
  -- Supabase safe-update protection requires WHERE even for a confirmed clear.
  if to_regclass('lixi.payouts') is not null then
    delete from payouts where draw_id in (select id from draws where id <= (p->>'latestId')::integer);
  end if;
  delete from draws where id <= (p->>'latestId')::integer;
 else
  if to_regclass('lixi.payouts') is not null then delete from payouts where draw_id=(p->>'id')::integer; end if;
  delete from draws where id=(p->>'id')::integer;
 end if;
 get diagnostics n = row_count;
 return jsonb_build_object('deleted',n);
end $$;
revoke all on function public.lixi_admin_delete_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.lixi_admin_delete_api(text,jsonb) to service_role;
commit;
