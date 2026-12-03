-- Make the campaign summary obey the caller's table privileges and RLS.
CREATE OR REPLACE VIEW public.campaign_summary
WITH (security_invoker = true)
AS
SELECT
  c.id AS campaign_id,
  c.title,
  c.status,
  c.starts_on,
  c.ends_on,
  (SELECT count(*)::integer FROM public.daily_reports r WHERE r.campaign_id = c.id) AS reports_count,
  (SELECT COALESCE(sum(r.total_messages), 0)::integer FROM public.daily_reports r WHERE r.campaign_id = c.id) AS total_messages,
  (SELECT COALESCE(sum(r.interested), 0)::integer FROM public.daily_reports r WHERE r.campaign_id = c.id) AS interested,
  (SELECT COALESCE(sum(r.no_reply), 0)::integer FROM public.daily_reports r WHERE r.campaign_id = c.id) AS no_reply,
  (SELECT COALESCE(sum(r.not_interested), 0)::integer FROM public.daily_reports r WHERE r.campaign_id = c.id) AS not_interested,
  (SELECT count(*)::integer FROM public.employee_customers e WHERE e.campaign_id = c.id) AS customers_registered,
  c.archived_at
FROM public.ad_campaigns c
WHERE public.is_owner();
