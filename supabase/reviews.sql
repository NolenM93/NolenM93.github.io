-- Client reviews for https://nolenm93.github.io
-- Run this in the Supabase SQL editor for the reviews project.
-- Visitors may insert a pending review and may read only approved rows.
-- Approve a review in Table Editor by setting approved = true.
-- Never put the service role key in this repository or on the website.

create extension if not exists pgcrypto;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  business text not null,
  website text,
  rating smallint not null,
  review_text text not null,
  consent_public boolean not null default false,
  approved boolean not null default false,
  constraint reviews_name_len check (char_length(btrim(name)) between 2 and 80),
  constraint reviews_business_len check (char_length(btrim(business)) between 2 and 120),
  constraint reviews_website_len check (website is null or char_length(website) <= 200),
  constraint reviews_rating_range check (rating between 1 and 5),
  constraint reviews_text_len check (char_length(btrim(review_text)) between 20 and 1200),
  constraint reviews_consent_true check (consent_public = true)
);

create index if not exists reviews_approved_created_idx
  on public.reviews (approved, created_at desc);

alter table public.reviews enable row level security;

revoke all on table public.reviews from anon, authenticated, public;

grant select (id, created_at, name, business, website, rating, review_text, approved)
  on table public.reviews to anon;
grant insert (name, business, website, rating, review_text, consent_public)
  on table public.reviews to anon;

drop policy if exists "anon_select_approved_reviews" on public.reviews;
create policy "anon_select_approved_reviews"
  on public.reviews
  for select
  to anon
  using (approved = true);

drop policy if exists "anon_insert_pending_reviews" on public.reviews;
create policy "anon_insert_pending_reviews"
  on public.reviews
  for insert
  to anon
  with check (
    approved = false
    and consent_public = true
  );

create or replace function public.force_review_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.approved := false;
  new.created_at := now();
  new.name := btrim(new.name);
  new.business := btrim(new.business);
  new.review_text := btrim(new.review_text);
  if new.website is not null then
    new.website := nullif(btrim(new.website), '');
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_force_pending on public.reviews;
create trigger reviews_force_pending
  before insert on public.reviews
  for each row
  execute procedure public.force_review_pending();
