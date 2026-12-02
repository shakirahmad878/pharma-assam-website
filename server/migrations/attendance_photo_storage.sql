-- ==============================================================================
-- RepPulse Start Work Photo Storage & Sync Remediation Migration
-- Additive & non-destructive: preserves all existing attendance records &
-- legacy attendance-selfies bucket.
-- ==============================================================================

-- 1. Create private Supabase Storage bucket 'attendance-photos'
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'attendance-photos',
  'attendance-photos',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/jpg']
)
ON CONFLICT (id) DO NOTHING;

-- 2. Employee-scoped Storage RLS policies on storage.objects for 'attendance-photos'
-- Canonical path: attendance/{employee_id}/{attendance_id}/start-work.jpg
-- storage.foldername(name)[1] = 'attendance'
-- storage.foldername(name)[2] = employee_id
CREATE POLICY att_photos_select_owner_or_admin
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND (
      public.fn_is_manager_or_admin()
      OR (
        (storage.foldername(name))[1] = 'attendance'
        AND public.fn_is_current_employee_ref((storage.foldername(name))[2])
      )
    )
  );

CREATE POLICY att_photos_insert_owner
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'attendance-photos'
    AND (storage.foldername(name))[1] = 'attendance'
    AND public.fn_is_current_employee_ref((storage.foldername(name))[2])
  );

CREATE POLICY att_photos_update_owner
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND (storage.foldername(name))[1] = 'attendance'
    AND public.fn_is_current_employee_ref((storage.foldername(name))[2])
  )
  WITH CHECK (
    bucket_id = 'attendance-photos'
    AND (storage.foldername(name))[1] = 'attendance'
    AND public.fn_is_current_employee_ref((storage.foldername(name))[2])
  );

CREATE POLICY att_photos_delete_admin
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'attendance-photos'
    AND public.fn_is_manager_or_admin()
  );

-- 3. Additive photo-tracking columns on public.attendance
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS start_work_photo_path TEXT NULL,
  ADD COLUMN IF NOT EXISTS start_work_photo_status TEXT NULL,
  ADD COLUMN IF NOT EXISTS start_work_photo_uploaded_at TIMESTAMPTZ NULL;

-- Ensure CHECK constraint exists for start_work_photo_status
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.attendance'::regclass
       AND conname = 'attendance_start_work_photo_status_check'
  ) THEN
    ALTER TABLE public.attendance
      ADD CONSTRAINT attendance_start_work_photo_status_check
      CHECK (
        start_work_photo_status IS NULL
        OR start_work_photo_status IN ('PENDING_UPLOAD', 'UPLOADING', 'UPLOADED', 'FAILED')
      );
  END IF;
END $$;
