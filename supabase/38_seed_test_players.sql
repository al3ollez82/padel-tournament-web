-- =====================================================================================================
-- 38_seed_test_players.sql  -  v26av. Run after 37_test_players_approval.sql. Safe to re-run (existing test players are kept).
-- Adds 32 hidden TEST PLAYERS (28 men, 4 women so Ladies tournaments can be tested). Only organizers can see or search them (Player Source:
-- Search Test Players); they are not counted in any player total, statistic, report or export.
--   username = firstname.lastname (for example ahmed.hassan)      default password = 123456
-- The first login of each account creates its Supabase Auth login from the password hash below (the same way old accounts are moved).
-- These are shared test credentials: use them on a test or demo setup. To remove the test players, run:  delete from public.players where is_test_player;
-- Generated from js/engine.js (TEST_PLAYER_NAMES), so the list matches the demo data.
-- =====================================================================================================
insert into public.players
  (id, username, "firstName", "lastName", gender, level, phone, address, "joinedOn", role, "preferredSide", email,
   is_jvt_resident, allow_players_create_match, is_test_player, is_approved, approval_status)
values
  ('tp_01', 'ahmed.hassan', 'Ahmed', 'Hassan', 'MALE', 'C_PLUS', '+971500001001', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'ahmed.hassan@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_02', 'omar.khalid', 'Omar', 'Khalid', 'MALE', 'C', '+971500001002', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'omar.khalid@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_03', 'ali.rahman', 'Ali', 'Rahman', 'MALE', 'D', '+971500001003', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'ali.rahman@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_04', 'mohammed.saleh', 'Mohammed', 'Saleh', 'MALE', 'BEGINNER', '+971500001004', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'mohammed.saleh@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_05', 'yusuf.karim', 'Yusuf', 'Karim', 'MALE', 'C_PLUS', '+971500001005', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'yusuf.karim@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_06', 'daniel.smith', 'Daniel', 'Smith', 'MALE', 'C', '+971500001006', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'daniel.smith@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_07', 'james.wilson', 'James', 'Wilson', 'MALE', 'D', '+971500001007', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'james.wilson@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_08', 'michael.brown', 'Michael', 'Brown', 'MALE', 'BEGINNER', '+971500001008', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'michael.brown@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_09', 'lucas.garcia', 'Lucas', 'Garcia', 'MALE', 'C_PLUS', '+971500001009', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'lucas.garcia@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_10', 'antonio.silva', 'Antonio', 'Silva', 'MALE', 'C', '+971500001010', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'antonio.silva@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_11', 'hamza.farouk', 'Hamza', 'Farouk', 'MALE', 'D', '+971500001011', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'hamza.farouk@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_12', 'ibrahim.nasser', 'Ibrahim', 'Nasser', 'MALE', 'BEGINNER', '+971500001012', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'ibrahim.nasser@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_13', 'tariq.aziz', 'Tariq', 'Aziz', 'MALE', 'C_PLUS', '+971500001013', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'tariq.aziz@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_14', 'samir.haddad', 'Samir', 'Haddad', 'MALE', 'C', '+971500001014', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'samir.haddad@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_15', 'khalil.mansour', 'Khalil', 'Mansour', 'MALE', 'D', '+971500001015', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'khalil.mansour@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_16', 'bilal.qureshi', 'Bilal', 'Qureshi', 'MALE', 'BEGINNER', '+971500001016', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'bilal.qureshi@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_17', 'rashid.khan', 'Rashid', 'Khan', 'MALE', 'C_PLUS', '+971500001017', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'rashid.khan@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_18', 'faisal.mahmoud', 'Faisal', 'Mahmoud', 'MALE', 'C', '+971500001018', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'faisal.mahmoud@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_19', 'noah.anderson', 'Noah', 'Anderson', 'MALE', 'D', '+971500001019', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'noah.anderson@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_20', 'ethan.clark', 'Ethan', 'Clark', 'MALE', 'BEGINNER', '+971500001020', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'ethan.clark@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_21', 'liam.turner', 'Liam', 'Turner', 'MALE', 'C_PLUS', '+971500001021', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'liam.turner@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_22', 'oliver.walker', 'Oliver', 'Walker', 'MALE', 'C', '+971500001022', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'oliver.walker@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_23', 'mateo.fernandez', 'Mateo', 'Fernandez', 'MALE', 'D', '+971500001023', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'mateo.fernandez@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_24', 'diego.martinez', 'Diego', 'Martinez', 'MALE', 'BEGINNER', '+971500001024', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'diego.martinez@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_25', 'pedro.costa', 'Pedro', 'Costa', 'MALE', 'C_PLUS', '+971500001025', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'pedro.costa@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_26', 'marco.rossi', 'Marco', 'Rossi', 'MALE', 'C', '+971500001026', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'marco.rossi@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_27', 'luca.bianchi', 'Luca', 'Bianchi', 'MALE', 'D', '+971500001027', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'luca.bianchi@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_28', 'pierre.dubois', 'Pierre', 'Dubois', 'MALE', 'BEGINNER', '+971500001028', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'pierre.dubois@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_29', 'fatima.noor', 'Fatima', 'Noor', 'FEMALE', 'C_PLUS', '+971500001029', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'fatima.noor@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_30', 'layla.haddad', 'Layla', 'Haddad', 'FEMALE', 'C', '+971500001030', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'BOTH', 'layla.haddad@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_31', 'sophie.martin', 'Sophie', 'Martin', 'FEMALE', 'D', '+971500001031', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'LEFT', 'sophie.martin@test.invalid', true, false, true, true, 'APPROVED'),
  ('tp_32', 'emma.davis', 'Emma', 'Davis', 'FEMALE', 'BEGINNER', '+971500001032', 'Test Player, Dubai', to_char(current_date, 'YYYY-MM-DD'), 'player', 'RIGHT', 'emma.davis@test.invalid', true, false, true, true, 'APPROVED')
on conflict (id) do nothing;

-- default password 123456 for every test player (legacy salted SHA-256, converted to a Supabase login at the first sign-in)
update public.players
   set salt = 'tp-' || id,
       "passwordHash" = encode(sha256(convert_to('tp-' || id || '|123456', 'UTF8')), 'hex')
 where is_test_player and "authId" is null;
