DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE username IS NULL OR btrim(username) = ''
  ) THEN
    RAISE EXCEPTION 'Cannot enforce usernames: profiles contains NULL or blank usernames';
  END IF;

  IF EXISTS (
    SELECT lower(btrim(username))
    FROM public.profiles
    GROUP BY lower(btrim(username))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce usernames: duplicate usernames exist case-insensitively';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.normalize_profile_username()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.username := lower(btrim(NEW.username));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_normalize_username ON public.profiles;
CREATE TRIGGER profiles_normalize_username
BEFORE INSERT OR UPDATE OF username ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.normalize_profile_username();

UPDATE public.profiles
SET username = lower(btrim(username))
WHERE username IS DISTINCT FROM lower(btrim(username));

ALTER TABLE public.profiles
ALTER COLUMN username SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_global_unique_idx
ON public.profiles (lower(btrim(username)));
