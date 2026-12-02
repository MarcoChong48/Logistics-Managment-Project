-- Run through the lms-delivery-redesign-preview Compose database service only.
-- Provide -v preview_project=lms-delivery-redesign-preview and -v order_references=REF1,REF2[,REF3].
-- Pack each order via Warehouse without creating any pickup list before running this script.
\set ON_ERROR_STOP on
BEGIN;

SELECT set_config('lms_fixture.project', :'preview_project', true) AS fixture_project,
       set_config('lms_fixture.order_references', :'order_references', true) AS fixture_references
\gset

DO $fixture$
DECLARE
    refs text[] := string_to_array(current_setting('lms_fixture.order_references'), ',');
    ref text;
    warehouse_worker bigint;
    candidate record;
    accepted_payment bigint;
    package_ids bigint[] := ARRAY[]::bigint[];
    new_list bigint;
BEGIN
    IF current_database() <> 'lms_delivery_preview'
        OR current_setting('lms_fixture.project') <> 'lms-delivery-redesign-preview' THEN
        RAISE EXCEPTION 'This fixture requires the isolated Delivery preview database and project.';
    END IF;
    IF COALESCE(cardinality(refs), 0) NOT IN (2, 3)
        OR EXISTS (SELECT 1 FROM unnest(refs) AS input(ref) WHERE input.ref = '' OR input.ref <> btrim(input.ref))
        OR cardinality(refs) <> (SELECT count(DISTINCT input.ref) FROM unnest(refs) AS input(ref)) THEN
        RAISE EXCEPTION 'Supply two or three distinct, comma-separated order references.';
    END IF;

    -- Use the same lock as DeliveryCommands and take it before the package and order locks.
    PERFORM pg_advisory_xact_lock(62032601);
    SELECT user_id INTO warehouse_worker
    FROM public.app_user
    WHERE username = 'demo_picker' AND role = 'WAREHOUSE_WORKER' AND account_status = 'ACTIVE';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Create the active demo_picker Warehouse Worker through Admin first.';
    END IF;

    FOREACH ref IN ARRAY refs LOOP
        SELECT p.package_id, orders.order_id INTO candidate
        FROM public.delivery_package p
        JOIN public.customer_order orders USING (order_id)
        JOIN public.picking_task t ON t.order_id = orders.order_id
        WHERE orders.order_reference = ref AND orders.order_status = 'READY_FOR_PICKUP'
          AND t.task_status = 'PACKED' AND t.confirm_packing_time IS NOT NULL
          AND p.custody_status = 'WAREHOUSE' AND p.current_handler_user_id IS NULL
          AND p.delivery_hold_reason IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.delivery_return_receipt r WHERE r.package_id = p.package_id)
          AND EXISTS (SELECT 1 FROM public.order_delivery_detail d WHERE d.order_id = orders.order_id)
          AND NOT EXISTS (
              SELECT 1 FROM public.pickup_list_item i JOIN public.pickup_list l USING (pickup_list_id)
              WHERE i.package_id = p.package_id AND l.status <> 'CLOSED'
          )
        FOR UPDATE OF p, orders;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Order % has no packed package eligible for first pickup.', ref;
        END IF;

        -- Match FulfillmentEligibility.heldPayment and checkoutHoldsAllItems.
        PERFORM payment_id FROM public.payment WHERE order_id = candidate.order_id ORDER BY payment_id FOR UPDATE;
        SELECT min(payment_id) INTO accepted_payment
        FROM public.payment
        WHERE order_id = candidate.order_id
          AND NOT (payment_status = 'ENDED_UNPAID' AND accepted_at IS NULL)
        HAVING count(*) = 1
           AND bool_and(payment_status = 'ACCEPTED' AND accepted_at IS NOT NULL AND amount > 0);
        IF accepted_payment IS NULL
            OR EXISTS (SELECT 1 FROM public.refund WHERE payment_id = accepted_payment)
            OR NOT EXISTS (SELECT 1 FROM public.order_item WHERE order_id = candidate.order_id)
            OR EXISTS (
                SELECT 1 FROM public.order_item item
                WHERE item.order_id = candidate.order_id AND item.quantity <> (
                    SELECT COALESCE(sum(r.quantity), 0) FROM public.stock_reservation r
                    WHERE r.order_item_id = item.order_item_id AND r.payment_id = accepted_payment
                      AND r.status = 'HELD' AND r.released_at IS NULL AND r.consumed_at IS NULL
                )
            ) OR EXISTS (
                SELECT 1 FROM public.stock_reservation r JOIN public.order_item item USING (order_item_id)
                WHERE item.order_id = candidate.order_id AND r.status = 'HELD'
                  AND (r.payment_id IS DISTINCT FROM accepted_payment OR r.released_at IS NOT NULL OR r.consumed_at IS NOT NULL)
            ) THEN
            RAISE EXCEPTION 'Order % has no eligible accepted payment and complete held reservations.', ref;
        END IF;

        package_ids := array_append(package_ids, candidate.package_id);
    END LOOP;

    INSERT INTO public.pickup_list (list_qr_code, created_by_worker_id, status)
    VALUES ('PL-' || gen_random_uuid(), warehouse_worker, 'OPEN')
    RETURNING pickup_list_id INTO new_list;

    INSERT INTO public.pickup_list_item (pickup_list_id, package_id)
    SELECT new_list, package_id FROM unnest(package_ids) AS packages(package_id);

    PERFORM set_config('lms_fixture.created_list', new_list::text, true);
END;
$fixture$;

SELECT l.pickup_list_id, l.list_qr_code, o.order_reference, p.package_qr_code
FROM public.pickup_list l
JOIN public.pickup_list_item i USING (pickup_list_id)
JOIN public.delivery_package p USING (package_id)
JOIN public.customer_order o USING (order_id)
WHERE l.pickup_list_id = current_setting('lms_fixture.created_list')::bigint
ORDER BY p.package_id;

COMMIT;
