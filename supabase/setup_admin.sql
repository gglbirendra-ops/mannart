-- ============================================================================
-- ONE-TIME ADMIN BOOTSTRAP (run in Supabase SQL Editor, browser only)
-- Run AFTER:
--   1. supabase/migrations/20260101000000_init_schema.sql
--   2. supabase/migrations/20260101000100_functions_triggers.sql
--   3. supabase/migrations/20260101000200_rls_policies.sql
--
-- DESIGNATED ADMINISTRATOR: gglbirendra@gmail.com
-- Sign up normally in the web app using that exact email address.
--
-- NO PASSWORD IS HARDCODED OR STORED HERE. The designated administrator signs
-- up through Supabase Auth with their own chosen password; handle_new_user()
-- (AFTER INSERT on auth.users) detects the matching email, promotes that
-- profile to role='admin', and locks the bootstrap row so no later signup can
-- ever be auto-promoted.
-- ============================================================================

do $$
declare
  v_email text := lower(trim('gglbirendra@gmail.com'));
begin
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'Invalid administrator email in setup_admin.sql';
  end if;

  if exists (select 1 from public.profiles where role = 'admin' and is_active = true) then
    raise notice 'An active admin already exists; bootstrap configuration was not modified.';
  else
    insert into public.app_config (key, value, locked, updated_at)
    values ('initial_admin_email', jsonb_build_object('email', v_email), true, now())
    on conflict (key) do update
      set value = excluded.value,
          locked = true,
          updated_at = now();

    raise notice 'Bootstrap configured for %. Now sign up with this email in the app.', v_email;
  end if;
end $$;

-- Confirmation query (should show locked = true and your email)
select key, value, locked, updated_at
  from public.app_config
 where key = 'initial_admin_email';

-- End of setup_admin.sql
