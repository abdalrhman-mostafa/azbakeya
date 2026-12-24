-- A shop asking for a plan.
--
-- The plans page used to send that shop to the register form, which recorded nothing: the shop
-- created an account, stayed on the free ceiling, and the request lived in nobody's inbox. This
-- table is the request itself, so it survives a lost email and the console can see what came in.
--
-- One open request per contact number: a shop that asks twice is the same ask, not two rows to
-- work through. The partial unique index is what enforces that; the write updates the open row.
create table if not exists ads.plan_requests (
    id          uuid primary key default gen_random_uuid(),
    shop_name   text not null,
    contact     text not null,
    plan_code   text,
    note        text,
    status      text not null default 'OPEN',
    user_id     uuid references auth.users (id) on delete set null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    constraint plan_requests_status_check check (status in ('OPEN', 'HANDLED', 'DECLINED'))
);

comment on table ads.plan_requests is
    'A shop asking for a plan, as it asked: the name it gave, how to reach it and which tier.';

create unique index if not exists plan_requests_open_contact_idx
    on ads.plan_requests (lower(contact)) where status = 'OPEN';

create index if not exists plan_requests_status_idx
    on ads.plan_requests (status, created_at desc);
