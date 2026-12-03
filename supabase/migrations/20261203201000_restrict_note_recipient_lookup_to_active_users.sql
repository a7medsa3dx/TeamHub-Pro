-- Only active signed-in employees may enumerate active note recipients.
CREATE OR REPLACE FUNCTION public.list_colleagues()
RETURNS TABLE(id uuid, full_name text, job_title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT p.id, p.full_name, p.job_title
  FROM public.profiles p
  WHERE p.active
    AND p.role <> 'owner'
    AND p.id <> (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.active
    )
  ORDER BY p.full_name;
$function$;
