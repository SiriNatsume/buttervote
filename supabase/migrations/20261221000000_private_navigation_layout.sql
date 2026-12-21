-- The raw navigation layout can contain labels and references to pages that
-- later become private. Public navigation resolves visible targets server-side.
alter policy "Anyone can read site settings" on public.site_settings
  using (key <> 'site_navigation_layout');
