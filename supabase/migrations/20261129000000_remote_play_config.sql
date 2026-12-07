-- Supabase / PostgreSQL schema for Remote Play (Frontend Profiles + Backend Tables & Enum Presets)

create table if not exists public.remote_play_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  controller_overlay jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.remote_play_profiles enable row level security;

drop policy if exists "Users can read own remote play profile" on public.remote_play_profiles;
create policy "Users can read own remote play profile"
  on public.remote_play_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own remote play profile" on public.remote_play_profiles;
create policy "Users can insert own remote play profile"
  on public.remote_play_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own remote play profile" on public.remote_play_profiles;
create policy "Users can update own remote play profile"
  on public.remote_play_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Backend core tables
create table if not exists public.t_user (
  id varchar(50) primary key,
  username varchar(50) not null unique,
  email varchar(100) not null unique,
  avatar_url varchar(500),
  password_hash varchar(256) not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz,
  last_login_at timestamptz,
  is_active boolean not null default true
);

create table if not exists public.t_playstation_device (
  id text primary key,
  uuid uuid not null,
  host_id text not null,
  host_name text not null,
  host_type text,
  mac_address text,
  ip_address text,
  system_version text,
  discover_protocol_version text,
  ap_bssid text,
  is_registered boolean,
  rp_key text,
  rp_key_type text,
  regist_key text,
  regist_data jsonb,
  notes text,
  last_play_date timestamptz,
  last_seen_at timestamptz,
  status text
);

create table if not exists public.t_user_device (
  id varchar(50) primary key,
  user_id varchar(50) not null references public.t_user(id) on delete cascade,
  device_id varchar(50) not null references public.t_playstation_device(id) on delete cascade,
  device_name varchar(200),
  device_type varchar(50),
  is_default boolean not null default false,
  is_active boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz,
  unique (user_id, device_id)
);

create table if not exists public.t_device_config (
  id varchar(50) primary key,
  device_id varchar(50) not null references public.t_playstation_device(id) on delete cascade,
  user_id text not null,
  config_key varchar(100) not null,
  config_value text,
  config_json jsonb,
  config_type varchar(50),
  description varchar(500),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz,
  unique (user_id, device_id, config_key)
);

create table if not exists public.t_settings (
  id varchar(50) primary key,
  key varchar(100) not null unique,
  value text,
  value_json jsonb,
  category varchar(50),
  description varchar(500),
  is_encrypted boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz
);

create table if not exists public.t_base_log (
  id varchar(50) primary key,
  level varchar(20) not null,
  message text not null,
  exception text,
  source varchar(200),
  category varchar(100),
  user_id varchar(50),
  device_id varchar(50),
  ip_address varchar(50),
  request_path varchar(500),
  properties jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.t_base_enum (
  id varchar(50) primary key,
  enum_type varchar(100) not null,
  enum_key varchar(100) not null,
  enum_value varchar(500) not null,
  enum_code varchar(50),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  description varchar(500),
  parent_id varchar(50),
  extra_json text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz,
  unique (enum_type, enum_key)
);

insert into public.t_base_enum (id, enum_type, enum_key, enum_value, enum_code, sort_order, is_active, description)
values
  ('streamtype-h264', 'StreamType', 'H264', '1', 'H264', 1, true, 'H.264 Video Stream'),
  ('streamtype-hevc', 'StreamType', 'HEVC', '2', 'HEVC', 2, true, 'HEVC/H.265 Video Stream'),
  ('streamtype-hevc-hdr', 'StreamType', 'HEVC_HDR', '3', 'HEVC_HDR', 3, true, 'HEVC/H.265 HDR Video Stream'),
  ('quality-default', 'Quality', 'DEFAULT', '0', 'DEFAULT', 0, true, 'Auto (Match resolution)'),
  ('quality-very-low', 'Quality', 'VERY_LOW', '2000', 'VERY_LOW', 1, true, '2 Mbps'),
  ('quality-low', 'Quality', 'LOW', '4000', 'LOW', 2, true, '4 Mbps'),
  ('quality-medium', 'Quality', 'MEDIUM', '6000', 'MEDIUM', 3, true, '6 Mbps'),
  ('quality-high', 'Quality', 'HIGH', '10000', 'HIGH', 4, true, '10 Mbps'),
  ('quality-very-high', 'Quality', 'VERY_HIGH', '15000', 'VERY_HIGH', 5, true, '15 Mbps (1080p Recommended)'),
  ('quality-ultra-20m', 'Quality', 'ULTRA_20M', '20000', 'ULTRA_20M', 6, true, '20 Mbps'),
  ('quality-ultra-30m', 'Quality', 'ULTRA_30M', '30000', 'ULTRA_30M', 7, true, '30 Mbps'),
  ('quality-ultra-50m', 'Quality', 'ULTRA_50M', '50000', 'ULTRA_50M', 9, true, '50 Mbps'),
  ('fps-low', 'FPS', 'LOW', '30', '30FPS', 1, true, '30 FPS'),
  ('fps-high', 'FPS', 'HIGH', '60', '60FPS', 2, true, '60 FPS'),
  ('resolution-360p', 'ResolutionPreset', '360p', '{"width":640,"height":360,"bitrate":2000}', 'RES_360P', 1, true, '360p'),
  ('resolution-540p', 'ResolutionPreset', '540p', '{"width":960,"height":540,"bitrate":6000}', 'RES_540P', 2, true, '540p'),
  ('resolution-720p', 'ResolutionPreset', '720p', '{"width":1280,"height":720,"bitrate":10000}', 'RES_720P', 3, true, '720p'),
  ('resolution-1080p', 'ResolutionPreset', '1080p', '{"width":1920,"height":1080,"bitrate":15000}', 'RES_1080P', 4, true, '1080p')
on conflict (id) do nothing;
