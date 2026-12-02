-- ==============================================================================
-- RepPulse Tour Plan MR Submission -> RSM Approval Workflow Migration
-- Additive & non-destructive: preserves all existing employees and tour_plans.
-- ==============================================================================

-- 1. Add reporting_manager_id to public.employees for explicit RSM -> MR hierarchy
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS reporting_manager_id TEXT NULL REFERENCES public.employees(id);

-- Populate existing MRs' reporting_manager_id to their Regional Manager (NLCL-0003) if unset
UPDATE public.employees
   SET reporting_manager_id = 'usr-nlcl-0003'
 WHERE UPPER(TRIM(COALESCE(role, ''))) = 'MEDICAL_REP'
   AND reporting_manager_id IS NULL
   AND EXISTS (SELECT 1 FROM public.employees mgr WHERE mgr.id = 'usr-nlcl-0003');

-- 2. Add review/rejection metadata columns to public.tour_plans
ALTER TABLE public.tour_plans
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

-- 3. Expand tour_plans_status_check to include REJECTED while preserving existing states
ALTER TABLE public.tour_plans
  DROP CONSTRAINT IF EXISTS tour_plans_status_check;

ALTER TABLE public.tour_plans
  ADD CONSTRAINT tour_plans_status_check
  CHECK (status = ANY (ARRAY['DRAFT'::text, 'SUBMITTED'::text, 'APPROVED'::text, 'REJECTED'::text, 'COMPLETED'::text, 'DEVIATED'::text]));

-- 4. Helper: verify if current authenticated user is the direct RSM of target employee, or upper admin
CREATE OR REPLACE FUNCTION public.fn_is_manager_of_employee(p_emp_ref TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_cur_emp_id TEXT;
  v_cur_role TEXT;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN TRUE;
  END IF;

  v_cur_emp_id := public.fn_current_employee_id();
  IF v_cur_emp_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT UPPER(TRIM(COALESCE(e.role::TEXT, '')))
    INTO v_cur_role
    FROM public.employees e
   WHERE e.id::TEXT = v_cur_emp_id
     AND e.is_active = TRUE
   LIMIT 1;

  IF v_cur_role IN ('SUPER_ADMIN', 'DIRECTOR', 'HR_MANAGER') THEN
    RETURN TRUE;
  END IF;

  IF v_cur_role = 'REGIONAL_MANAGER' THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.employees target
       WHERE target.is_active = TRUE
         AND target.reporting_manager_id = v_cur_emp_id
         AND (
           target.id::TEXT = p_emp_ref
           OR UPPER(TRIM(target.employee_code)) = UPPER(TRIM(p_emp_ref))
           OR ('usr-' || LOWER(TRIM(target.employee_code))) = LOWER(TRIM(p_emp_ref))
         )
    );
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_is_manager_of_employee(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_is_manager_of_employee(TEXT) TO authenticated;

-- 5. Enforce strict MR ownership + RSM approval RLS on public.tour_plans
DROP POLICY IF EXISTS tp_select_owner_or_manager ON public.tour_plans;
CREATE POLICY tp_select_owner_or_manager
  ON public.tour_plans
  FOR SELECT
  TO authenticated
  USING (
    public.fn_is_current_employee_ref(employee_id)
    OR public.fn_is_manager_of_employee(employee_id)
  );

DROP POLICY IF EXISTS tp_insert_owner_or_manager ON public.tour_plans;
CREATE POLICY tp_insert_owner_or_manager
  ON public.tour_plans
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      public.fn_is_current_employee_ref(employee_id)
      AND status IN ('DRAFT', 'SUBMITTED')
    )
    OR EXISTS (
      SELECT 1
        FROM public.employees e
       WHERE e.id::TEXT = public.fn_current_employee_id()
         AND UPPER(TRIM(COALESCE(e.role::TEXT, ''))) IN ('SUPER_ADMIN', 'DIRECTOR', 'HR_MANAGER')
    )
  );

DROP POLICY IF EXISTS tp_update_owner_or_manager ON public.tour_plans;
CREATE POLICY tp_update_owner_or_manager
  ON public.tour_plans
  FOR UPDATE
  TO authenticated
  USING (
    public.fn_is_manager_of_employee(employee_id)
    OR (
      public.fn_is_current_employee_ref(employee_id)
      AND status IN ('DRAFT', 'SUBMITTED', 'REJECTED')
    )
  )
  WITH CHECK (
    public.fn_is_manager_of_employee(employee_id)
    OR (
      public.fn_is_current_employee_ref(employee_id)
      AND status IN ('DRAFT', 'SUBMITTED')
    )
  );

-- 6. Update check_my_tour_plan_compliance() to distinguish APPROVED / SUBMITTED / REJECTED / DRAFT / NONE
CREATE OR REPLACE FUNCTION public.check_my_tour_plan_compliance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_emp_id TEXT;
  v_emp_code TEXT;
  v_emp_role TEXT;
  v_ist_date DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
  v_day INT := EXTRACT(DAY FROM v_ist_date)::int;
  v_cur_month INT := EXTRACT(MONTH FROM v_ist_date)::int;
  v_cur_year INT := EXTRACT(YEAR FROM v_ist_date)::int;
  v_target_month INT;
  v_target_year INT;
  v_has_approved BOOLEAN := FALSE;
  v_has_submitted BOOLEAN := FALSE;
  v_has_rejected BOOLEAN := FALSE;
  v_has_draft BOOLEAN := FALSE;
  v_rejection_reason TEXT := NULL;
  v_has_plan BOOLEAN := FALSE;
  v_plan_status TEXT := 'NONE';
  v_state TEXT := 'COMPLIANT';
  v_is_locked BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', FALSE,
      'state', 'UNVERIFIED',
      'is_locked', FALSE,
      'error', 'Authentication required'
    );
  END IF;

  SELECT e.id, UPPER(TRIM(e.employee_code)), UPPER(TRIM(COALESCE(e.role::TEXT, '')))
    INTO v_emp_id, v_emp_code, v_emp_role
  FROM public.employees e
  WHERE e.auth_user_id = v_uid
    AND e.is_active = TRUE
  LIMIT 1;

  IF v_emp_code IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', FALSE,
      'state', 'UNVERIFIED',
      'is_locked', FALSE,
      'error', 'Active employee record not found for authenticated user'
    );
  END IF;

  IF v_day >= 22 THEN
    IF v_cur_month = 12 THEN
      v_target_month := 1;
      v_target_year := v_cur_year + 1;
    ELSE
      v_target_month := v_cur_month + 1;
      v_target_year := v_cur_year;
    END IF;
  ELSE
    v_target_month := v_cur_month;
    v_target_year := v_cur_year;
  END IF;

  -- Upper-management / office-based roles are exempt from field Tour Plan compliance.
  IF v_emp_role IN ('DIRECTOR', 'SUPER_ADMIN', 'HR_MANAGER', 'REGIONAL_MANAGER') THEN
    RETURN jsonb_build_object(
      'authenticated', TRUE,
      'employee_code', v_emp_code,
      'role', v_emp_role,
      'exempt', TRUE,
      'server_date', to_char(v_ist_date, 'YYYY-MM-DD'),
      'server_day', v_day,
      'current_month', v_cur_month,
      'current_year', v_cur_year,
      'target_month', v_target_month,
      'target_year', v_target_year,
      'has_plan', TRUE,
      'plan_status', 'EXEMPT',
      'state', 'COMPLIANT',
      'is_locked', FALSE
    );
  END IF;

  SELECT
    COALESCE(BOOL_OR(tp.status IN ('APPROVED', 'COMPLETED', 'DEVIATED')), FALSE),
    COALESCE(BOOL_OR(tp.status = 'SUBMITTED'), FALSE),
    COALESCE(BOOL_OR(tp.status = 'REJECTED'), FALSE),
    COALESCE(BOOL_OR(tp.status = 'DRAFT'), FALSE),
    MAX(tp.rejection_reason) FILTER (WHERE tp.status = 'REJECTED' AND tp.rejection_reason IS NOT NULL)
  INTO v_has_approved, v_has_submitted, v_has_rejected, v_has_draft, v_rejection_reason
  FROM public.tour_plans tp
  WHERE (
    UPPER(TRIM(tp.employee_code)) = v_emp_code
    OR tp.employee_id = v_emp_id
    OR tp.employee_id = ('usr-' || LOWER(v_emp_code))
  )
    AND tp.year = v_target_year
    AND tp.month = v_target_month
    AND tp.city IS NOT NULL
    AND BTRIM(tp.city) <> ''
    AND tp.city <> 'No Plan Created';

  IF v_has_approved THEN
    v_has_plan := TRUE;
    v_plan_status := 'APPROVED';
    v_state := 'COMPLIANT';
    v_is_locked := FALSE;
  ELSIF v_has_submitted THEN
    v_has_plan := TRUE;
    v_plan_status := 'SUBMITTED';
    v_state := 'PENDING_APPROVAL';
    v_is_locked := (v_day <= 21 OR v_day >= 26);
  ELSIF v_has_rejected THEN
    v_has_plan := FALSE;
    v_plan_status := 'REJECTED';
    v_state := 'REJECTED';
    v_is_locked := (v_day <= 21 OR v_day >= 26);
  ELSE
    v_has_plan := FALSE;
    v_plan_status := CASE WHEN v_has_draft THEN 'DRAFT' ELSE 'NONE' END;
    IF v_day <= 21 THEN
      v_state := 'LOCKED';
      v_is_locked := TRUE;
    ELSIF v_day <= 23 THEN
      v_state := 'REMINDER';
      v_is_locked := FALSE;
    ELSIF v_day = 24 THEN
      v_state := 'WARNING';
      v_is_locked := FALSE;
    ELSIF v_day = 25 THEN
      v_state := 'FINAL_DEADLINE';
      v_is_locked := FALSE;
    ELSE
      v_state := 'OVERDUE';
      v_is_locked := TRUE;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'authenticated', TRUE,
    'employee_code', v_emp_code,
    'role', v_emp_role,
    'exempt', FALSE,
    'server_date', to_char(v_ist_date, 'YYYY-MM-DD'),
    'server_day', v_day,
    'current_month', v_cur_month,
    'current_year', v_cur_year,
    'target_month', v_target_month,
    'target_year', v_target_year,
    'has_plan', v_has_plan,
    'plan_status', v_plan_status,
    'rejection_reason', v_rejection_reason,
    'state', v_state,
    'is_locked', v_is_locked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_my_tour_plan_compliance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_my_tour_plan_compliance() TO authenticated;
