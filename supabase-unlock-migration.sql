begin;

alter table lixi.draws
  add column if not exists unlocked boolean not null default false;

drop index if exists lixi.one_reward_user;
drop index if exists lixi.one_reward_device;

create index if not exists one_reward_user
  on lixi.draws(user_id)
  where type = 'lixi' and unlocked = false;

create index if not exists one_reward_device
  on lixi.draws(device_id)
  where type = 'lixi' and unlocked = false;

commit;
