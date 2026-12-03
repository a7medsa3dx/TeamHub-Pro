-- Allow the owner dashboard to read notes shared with selected employees.
-- Recipient visibility remains enforced by private.can_see_note and RLS.
CREATE OR REPLACE FUNCTION private.can_see_note(p_note uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.employee_daily_notes n
    WHERE n.id = p_note
      AND (
        n.employee_id = (SELECT auth.uid())
        OR (n.is_shared AND public.is_owner())
        OR (n.share_scope = 'selected' AND public.is_owner())
        OR (
          n.share_all
          AND EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.active
          )
        )
        OR EXISTS (
          SELECT 1
          FROM public.employee_note_audience a
          WHERE a.note_id = n.id
            AND a.user_id = (SELECT auth.uid())
        )
      )
  );
$function$;
