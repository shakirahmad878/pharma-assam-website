-- ==============================================================================
-- Additive Server-Side Tour Plan Compliance RPC
-- Non-destructive: creates/replaces only public.check_my_tour_plan_compliance()
-- Does NOT alter or delete any existing tables, rows, or RLS policies.
-- ==============================================================================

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
  v_has_plan BOOLEAN := FALSE;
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

  -- Business rule:
  --   22nd-31st -> target is NEXT month (Dec -> Jan rollover)
  --   1st-21st  -> target is CURRENT month (which was due by 25th of previous month)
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
      'state', 'COMPLIANT',
      'is_locked', FALSE
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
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
      AND tp.city <> 'No Plan Created'
  ) INTO v_has_plan;

  IF v_has_plan THEN
    v_state := 'COMPLIANT';
    v_is_locked := FALSE;
  ELSIF v_day <= 21 THEN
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
    v_is_locked := FALSE;
  END IF;

  RETURN jsonb_build_object(
    'authenticated', TRUE,
    'employee_code', v_emp_code,
    'server_date', to_char(v_ist_date, 'YYYY-MM-DD'),
    'server_day', v_day,
    'current_month', v_cur_month,
    'current_year', v_cur_year,
    'target_month', v_target_month,
    'target_year', v_target_year,
    'has_plan', v_has_plan,
    'state', v_state,
    'is_locked', v_is_locked
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_my_tour_plan_compliance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_my_tour_plan_compliance() TO authenticated;
