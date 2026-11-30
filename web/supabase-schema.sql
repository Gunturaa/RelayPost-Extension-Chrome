-- RelayPost License Tables (safe to run alongside other apps in the same Supabase project)
-- Uses dedicated "relaypost_" table prefix + RLS enabled (no public anon access).

create table if not exists public.relaypost_licenses (
  id uuid primary key default gen_random_uuid(),
  license_key text unique not null,
  plan text not null default 'pro',
  status text not null default 'active', -- 'active' or 'revoked'
  max_devices integer not null default 2,
  customer_email text,
  note text,
  expires_at timestamptz,                -- null = lifetime
  created_at timestamptz not null default now()
);

-- Aman dijalankan ulang pada database yang sudah ada:
alter table public.relaypost_licenses
  add column if not exists note text;

create table if not exists public.relaypost_license_devices (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.relaypost_licenses(id) on delete cascade,
  device_id text not null,
  last_seen_at timestamptz not null default now(),
  unique (license_id, device_id)
);

create index if not exists idx_relaypost_licenses_key
  on public.relaypost_licenses (license_key);

create index if not exists idx_relaypost_devices_license
  on public.relaypost_license_devices (license_id);

alter table public.relaypost_licenses enable row level security;
alter table public.relaypost_license_devices enable row level security;

-- Contoh insert kode lisensi PRO Bulanan (30 hari) & PRO Tahunan (365 hari):
insert into public.relaypost_licenses (license_key, plan, status, max_devices, customer_email, expires_at)
values
  ('RLY-PRO-BLN-DEMO', 'pro', 'active', 2, 'bulanan@example.com', now() + interval '30 days'),
  ('RLY-PRO-THN-DEMO', 'pro', 'active', 2, 'tahunan@example.com', now() + interval '365 days')
on conflict (license_key) do nothing;

-- ============================================================================
-- Facebook Page (& future WhatsApp Business) Lead Monitoring Inbox Tables
-- ============================================================================

create table if not exists public.relaypost_inbox_conversations (
  id uuid primary key default gen_random_uuid(),
  channel text not null,                 -- 'fb_dm', 'fb_comment', or 'whatsapp'
  external_id text unique not null,      -- e.g. 'fb_dm:<psid>' or 'fb_comment:<comment_id>'
  sender_id text,
  sender_name text,
  post_id text,
  post_url text,
  last_message text,
  last_direction text not null default 'inbound',
  status text not null default 'needs_reply', -- 'needs_reply', 'replied', 'closed'
  is_hot_lead boolean not null default false,
  unread_count integer not null default 1,
  last_inbound_at timestamptz not null default now(),
  last_outbound_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.relaypost_inbox_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.relaypost_inbox_conversations(id) on delete cascade,
  external_msg_id text unique,
  direction text not null,               -- 'inbound' or 'outbound'
  sender_name text,
  body text not null,
  raw_payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_relaypost_inbox_conv_status
  on public.relaypost_inbox_conversations (status, last_inbound_at desc);

create index if not exists idx_relaypost_inbox_msg_conv
  on public.relaypost_inbox_messages (conversation_id, created_at asc);

alter table public.relaypost_inbox_conversations enable row level security;
alter table public.relaypost_inbox_messages enable row level security;
