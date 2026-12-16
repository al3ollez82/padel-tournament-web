-- Update 26ck-1: the Baseline design system (premium SaaS redesign, Phase 3).
-- Default becomes the Baseline light look; a new 'dark' theme is the same design at night.
-- Players and tournaments keep their saved theme keys; nothing is moved. Safe to run twice.
insert into public.themes (key, label, sort_order, config) values
  ('dark', 'Dark Theme', 2, '{"palette":{"midnight":"#0B1220","surface":"#111A2B","brand":"#3B82F6","signal":"#B7F34A"}}')
on conflict (key) do update set label = excluded.label, config = excluded.config, sort_order = excluded.sort_order;
update public.themes set label = 'Default Theme', config = '{"palette":{"midnight":"#0B1220","background":"#F5F7FA","brand":"#2563EB","signal":"#B7F34A"}}'::jsonb where key = 'default';
update public.themes t set sort_order = v.o from (values ('default', 1), ('dark', 2), ('light', 3), ('padel-pro', 4), ('ladies', 5), ('men', 6), ('halloween', 7), ('halloween-scary', 8), ('uae-national-day', 9)) as v(k, o) where t.key = v.k;
