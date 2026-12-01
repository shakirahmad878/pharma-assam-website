-- ==============================================================================
-- Doctor SELECT RLS Policy — Strict Owner / Manager Isolation
-- Aligns SELECT with existing INSERT/UPDATE ownership rules on public.doctors.
-- Does NOT modify, delete, reassign, or reseed any existing doctor rows.
-- ==============================================================================

DROP POLICY IF EXISTS "doc_select_authenticated" ON public.doctors;

CREATE POLICY "doc_select_authenticated"
ON public.doctors
FOR SELECT
TO authenticated
USING (
  fn_is_manager_or_admin()
  OR fn_is_current_employee_ref(created_by_employee_id)
  OR fn_is_current_employee_ref(assigned_employee_id)
);
