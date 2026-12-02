-- ==============================================================================
-- RepPulse Admin Announcements -> Employee Notification Center
-- Additive, non-destructive migration: public.notifications & public.notification_reads
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) > 0),
    message TEXT NOT NULL CHECK (char_length(btrim(message)) > 0),
    notification_type TEXT NOT NULL DEFAULT 'ANNOUNCEMENT',
    priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'IMPORTANT', 'URGENT')),
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    target_type TEXT NOT NULL DEFAULT 'ALL' CHECK (target_type IN ('ALL', 'EMPLOYEE', 'ROLE', 'TERRITORY', 'HEADQUARTER')),
    target_employee_id TEXT,
    target_role TEXT,
    target_territory TEXT,
    target_headquarter TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_active_sched
    ON public.notifications (is_active, scheduled_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_target
    ON public.notifications (target_type, target_employee_id, target_role);

CREATE TABLE IF NOT EXISTS public.notification_reads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id UUID NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL,
    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_notification_reads_notif_emp UNIQUE (notification_id, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_emp_notif
    ON public.notification_reads (employee_id, notification_id);

-- Strict Row-Level Security
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notif_select_targeted_or_admin" ON public.notifications;
CREATE POLICY "notif_select_targeted_or_admin"
ON public.notifications
FOR SELECT
TO authenticated
USING (
    fn_is_manager_or_admin()
    OR (
        is_active = TRUE
        AND scheduled_at <= NOW()
        AND (expires_at IS NULL OR expires_at > NOW())
        AND EXISTS (
            SELECT 1
            FROM public.employees e
            WHERE e.auth_user_id = auth.uid()
              AND e.is_active = TRUE
              AND (
                  target_type = 'ALL'
                  OR (target_type = 'EMPLOYEE' AND fn_is_current_employee_ref(target_employee_id))
                  OR (target_type = 'ROLE' AND UPPER(COALESCE(e.role, '')) = UPPER(COALESCE(target_role, '')))
                  OR (target_type = 'TERRITORY' AND LOWER(COALESCE(e.territory, '')) LIKE '%' || LOWER(COALESCE(target_territory, '')) || '%')
                  OR (target_type = 'HEADQUARTER' AND LOWER(COALESCE(e.headquarter, '')) LIKE '%' || LOWER(COALESCE(target_headquarter, '')) || '%')
              )
        )
    )
);

DROP POLICY IF EXISTS "notif_insert_admin_only" ON public.notifications;
CREATE POLICY "notif_insert_admin_only"
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (fn_is_manager_or_admin());

DROP POLICY IF EXISTS "notif_update_admin_only" ON public.notifications;
CREATE POLICY "notif_update_admin_only"
ON public.notifications
FOR UPDATE
TO authenticated
USING (fn_is_manager_or_admin())
WITH CHECK (fn_is_manager_or_admin());

DROP POLICY IF EXISTS "notif_delete_admin_only" ON public.notifications;
CREATE POLICY "notif_delete_admin_only"
ON public.notifications
FOR DELETE
TO authenticated
USING (fn_is_manager_or_admin());

DROP POLICY IF EXISTS "notif_reads_select_own" ON public.notification_reads;
CREATE POLICY "notif_reads_select_own"
ON public.notification_reads
FOR SELECT
TO authenticated
USING (fn_is_current_employee_ref(employee_id));

DROP POLICY IF EXISTS "notif_reads_insert_own" ON public.notification_reads;
CREATE POLICY "notif_reads_insert_own"
ON public.notification_reads
FOR INSERT
TO authenticated
WITH CHECK (fn_is_current_employee_ref(employee_id));

DROP POLICY IF EXISTS "notif_reads_update_own" ON public.notification_reads;
CREATE POLICY "notif_reads_update_own"
ON public.notification_reads
FOR UPDATE
TO authenticated
USING (fn_is_current_employee_ref(employee_id))
WITH CHECK (fn_is_current_employee_ref(employee_id));

-- Enable Realtime for notifications
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'notifications'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
END $$;
