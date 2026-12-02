-- Update 26ax-1 (design D): the Default theme is now the light "Mobile First" look, and the old black and gold
-- look stays as its own theme, 'black-gold'. Players and tournaments that use 'default' get the new look.
insert into public.themes (key, label, sort_order, config) values
  ('black-gold', 'Black & Gold', 2, '{"palette":{"black":"#0a0a0a","gold":"#d4af37"}}')
on conflict (key) do update set label = excluded.label, config = excluded.config, sort_order = excluded.sort_order;
update public.themes set config = '{"palette":{"canvas":"#f1efea","ink":"#121212","gold":"#f1c75b"}}'::jsonb where key = 'default';
update public.themes t set sort_order = v.o from (values ('default', 1), ('black-gold', 2), ('padel-pro', 3), ('ladies', 4), ('men', 5), ('halloween', 6), ('halloween-scary', 7), ('uae-national-day', 8)) as v(k, o) where t.key = v.k;
