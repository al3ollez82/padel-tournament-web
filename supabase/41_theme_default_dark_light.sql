-- Update 26ay-1: black and gold (the Concept A look) is the Default theme again, on the design D layout.
-- The light look from 26ax becomes its own theme, 'light'. The short-lived 'black-gold' theme is folded into Default.
-- Safe to run whether or not 40_theme_black_gold.sql was run, and safe to run twice.
insert into public.themes (key, label, sort_order, config) values
  ('light', 'Light Theme', 2, '{"palette":{"canvas":"#f1efea","ink":"#121212","gold":"#f1c75b"}}')
on conflict (key) do update set label = excluded.label, config = excluded.config, sort_order = excluded.sort_order;
update public.themes set label = 'Default Theme', config = '{"palette":{"black":"#0b0b0c","gold":"#d4af5f"}}'::jsonb where key = 'default';
update public.players set "preferredTheme" = 'default' where "preferredTheme" = 'black-gold';
update public.tournaments set theme = 'default' where theme = 'black-gold';
update public.settings set value = 'default' where id = 'defaultTheme' and value = 'black-gold';
delete from public.themes where key = 'black-gold';
update public.themes t set sort_order = v.o from (values ('default', 1), ('light', 2), ('padel-pro', 3), ('ladies', 4), ('men', 5), ('halloween', 6), ('halloween-scary', 7), ('uae-national-day', 8)) as v(k, o) where t.key = v.k;
