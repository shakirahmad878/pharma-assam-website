-- ==============================================================================
-- RepPulse 15-Minute Background Location Telemetry Hardening Migration
-- Additive & non-destructive: preserves all existing location_telemetry rows.
-- ==============================================================================

-- 1. Add attendance_id column & performance index on public.location_telemetry
ALTER TABLE public.location_telemetry
  ADD COLUMN IF NOT EXISTS attendance_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_location_telemetry_emp_recorded_at
  ON public.location_telemetry (employee_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_location_telemetry_attendance_id
  ON public.location_telemetry (attendance_id)
  WHERE attendance_id IS NOT NULL;

-- 2. Harden RLS on public.location_telemetry (replace permissive {public} USING(true))
ALTER POLICY "Allow full access location_telemetry"
  ON public.location_telemetry
  TO authenticated
  USING (
    public.fn_is_manager_or_admin()
    OR public.fn_is_current_employee_ref(employee_id)
  )
  WITH CHECK (
    public.fn_is_current_employee_ref(employee_id)
  );
