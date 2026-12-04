-- Pack each test order through Warehouse first. Packing assigns the Delivery Worker.
-- Use the Changes Preview database with -v preview_project=lms-changes-preview
-- and -v order_references=REF1,REF2[,REF3]. This script reads the assigned packages.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;

SELECT set_config('lms_fixture.project', :'preview_project', true) AS fixture_project,
       set_config('lms_fixture.order_references', :'order_references', true) AS fixture_references
\gset

DO $fixture$
DECLARE
    refs text[] := string_to_array(current_setting('lms_fixture.order_references'), ',');
    ref text;
BEGIN
    IF current_database() <> 'lms_changes_preview'
        OR current_setting('lms_fixture.project') <> 'lms-changes-preview' THEN
        RAISE EXCEPTION 'This fixture requires the Changes Preview database and project.';
    END IF;
    IF COALESCE(cardinality(refs), 0) NOT IN (2, 3)
        OR EXISTS (SELECT 1 FROM unnest(refs) AS input(ref) WHERE input.ref = '' OR input.ref <> btrim(input.ref))
        OR cardinality(refs) <> (SELECT count(DISTINCT input.ref) FROM unnest(refs) AS input(ref)) THEN
        RAISE EXCEPTION 'Supply two or three distinct, comma-separated order references.';
    END IF;

    FOREACH ref IN ARRAY refs LOOP
        IF NOT EXISTS (
            SELECT 1 FROM public.customer_order o
            JOIN public.delivery_package p USING (order_id)
            JOIN public.picking_task t USING (order_id)
            JOIN public.app_user u ON u.user_id = p.assigned_delivery_user_id
            WHERE o.order_reference = ref AND o.order_status = 'READY_FOR_PICKUP'
              AND t.task_status = 'PACKED' AND t.confirm_packing_time IS NOT NULL
              AND p.custody_status = 'WAREHOUSE' AND p.emptied_at IS NULL
              AND u.role = 'DELIVERY_WORKER' AND u.account_status = 'ACTIVE'
        ) THEN
            RAISE EXCEPTION 'Order % has no packed package assigned to an active Delivery Worker.', ref;
        END IF;
    END LOOP;
END;
$fixture$;

SELECT o.order_reference AS "orderReference", p.package_id AS "packageID",
       p.package_qr_code AS "packageCode", u.username AS "assignedDeliveryWorker"
FROM unnest(string_to_array(current_setting('lms_fixture.order_references'), ','))
    WITH ORDINALITY AS input(ref, position)
JOIN public.customer_order o ON o.order_reference = input.ref
JOIN public.delivery_package p USING (order_id)
JOIN public.app_user u ON u.user_id = p.assigned_delivery_user_id
ORDER BY input.position;

COMMIT;
