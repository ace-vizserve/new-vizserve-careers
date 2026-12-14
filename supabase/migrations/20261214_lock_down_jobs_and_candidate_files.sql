-- ─────────────────────────────────────────────────────────────────────────
-- Lock down `jobs` writes and make candidate resumes / face images private.
--
-- RUN ORDER: deploy the app code from the same commit FIRST, then run this.
-- The new code opens resumes and faces through signed links
-- (/api/applications/<id>/resume and /face) and writes jobs through the
-- service role. The old code relies on the public bucket and on
-- `authenticated` write access, so running this before the deploy breaks
-- resume viewing and job editing.
--
-- Existing applications.resume_url / face_image_url values may still hold
-- full public URLs; the app extracts the object path from them, so no data
-- conversion is needed.
-- ─────────────────────────────────────────────────────────────────────────

begin;

-- ── 1. jobs: public read of active jobs (already applied by hand 2026-12-14,
--       recorded here so the repo matches the database) ─────────────────────
grant select on public.jobs to anon;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'jobs'
      and policyname = 'Public can read active jobs'
  ) then
    create policy "Public can read active jobs"
      on public.jobs for select to anon
      using (is_active = true);
  end if;
end $$;

-- ── 2. jobs: signed-in users may read but not write ─────────────────────────
-- Any account in this Supabase project could otherwise edit or wipe jobs
-- through the REST API with the public anon key. TRUNCATE also ignores RLS.
-- Admin job edits now go through the service role after the app's own
-- access check (app/api/admin/jobs/*).
revoke insert, update, delete, truncate, references, trigger
  on public.jobs from authenticated;

-- ── 3. candidate-resume bucket: private ─────────────────────────────────────
update storage.buckets set public = false where id = 'candidate-resume';

-- Reading and deleting files now happens only with the service role (signed
-- links are created server-side after an access check). These policies let
-- ANY signed-in account list, download or delete every resume.
drop policy if exists "Admin can read resumes"   on storage.objects;
drop policy if exists "Admin can delete resumes" on storage.objects;

-- Applicants still upload directly from the browser, but only into
-- `uploads/` (face thumbnails under `faces/` are written by the server).
-- Replace the two overlapping INSERT policies with one scoped policy.
drop policy if exists "Anyone can upload resume"   on storage.objects;
drop policy if exists "Allow anon resume uploads"  on storage.objects;

create policy "Applicants can upload resumes"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'candidate-resume'
    and (storage.foldername(name))[1] = 'uploads'
  );

commit;
