-- Enforce profiles.active for every authenticated employee request.
-- Policy/function-only change: no employee, attendance, sales, or other business rows are modified.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity = true
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_policies p
      WHERE p.schemaname = 'public'
        AND p.tablename = t.relname
        AND p.policyname = 'active_account_required'
    ) THEN
      EXECUTE format(
        'CREATE POLICY active_account_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.is_active_employee()) OR (SELECT public.is_owner())) WITH CHECK ((SELECT public.is_active_employee()) OR (SELECT public.is_owner()))',
        t.relname
      );
    END IF;
  END LOOP;
END
$$;

-- Storage is a separate API and needs its own restrictive policy.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'active_account_required'
  ) THEN
    CREATE POLICY active_account_required
      ON storage.objects
      AS RESTRICTIVE
      FOR ALL
      TO authenticated
      USING ((SELECT public.is_active_employee()) OR (SELECT public.is_owner()))
      WITH CHECK ((SELECT public.is_active_employee()) OR (SELECT public.is_owner()));
  END IF;
END
$$;

-- This SECURITY DEFINER RPC bypasses table RLS, so it must enforce Active itself.
CREATE OR REPLACE FUNCTION public.mark_employee_deduction_notification_seen(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول';
  END IF;

  IF NOT public.is_active_employee() THEN
    RAISE EXCEPTION 'Your access to TEAMHUB is currently suspended.';
  END IF;

  UPDATE public.employee_deduction_notifications
  SET seen_at = COALESCE(seen_at, now())
  WHERE id = p_notification_id
    AND employee_id = auth.uid();
END;
$function$;
