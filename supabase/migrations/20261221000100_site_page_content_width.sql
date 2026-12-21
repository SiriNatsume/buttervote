alter table public.site_pages
  add column content_width text not null default 'regular',
  add constraint site_pages_content_width_check check (content_width in ('regular', 'wide'));

notify pgrst, 'reload schema';
