create table profiles (
  id uuid primary key references auth.users,
  username text unique not null,
  created_at timestamptz default now()
);

create table posts (
  id bigint generated always as identity primary key,
  title text not null,
  body text,
  author_id uuid references profiles(id),
  created_at timestamptz default now()
);

alter table posts enable row level security;
create policy "Posts are public" on posts for select using (true);
