-- Add receiving-QR uploads without changing existing payout RPCs.
begin;
alter table lixi.payouts add column if not exists qr_image text;
create or replace function public.lixi_payout_qr_api(op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,lixi as $$
declare result jsonb;
begin
 case op
 when 'submitQr' then
  if not exists(select 1 from draws where id=(p->>'id')::integer and user_id=(p->>'user')::integer and type='lixi') then return 'false'; end if;
  if length(p->>'image') > 1400000 then raise exception 'QR image too large'; end if;
  insert into payouts(draw_id,bank,account,holder,qr_image) values((p->>'id')::integer,'QR_UPLOAD','',p->>'holder',p->>'image') on conflict(draw_id) do nothing;
  return 'true';
 when 'getQr' then
  select jsonb_build_object('qr_image',qr_image) into result from payouts where draw_id=(p->>'id')::integer;
  return result;
 else raise exception 'Unknown QR operation';
 end case;
end $$;
revoke all on function public.lixi_payout_qr_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.lixi_payout_qr_api(text,jsonb) to service_role;
commit;
