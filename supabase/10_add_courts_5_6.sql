-- Adds Court 5 and Court 6 (v26o). Safe to run twice. Change the surface text if needed.
insert into public.courts (id, name, surface, "isActive") values
  ('c5', 'Court 5', 'Outdoor panoramic', true),
  ('c6', 'Court 6', 'Outdoor panoramic', true)
on conflict (id) do nothing;
