-- Reference for Part 5.9 of BACKEND_CHANGES_FOR_CODEX.md: how an Admin's status change brings the whole order in line.
--
-- Do not ship these functions. The backend does the same in Java, inside one transaction and under the locks of 5.1.
-- Not in here: the role and reason checks, the audit row and the notices (6.5 and Part 8).
-- To try it, load it into a scratch database that has files 01, 03, 04, 06, 07, 08 and 09:
--     SELECT change_status(order_id, new_status, worker_id, admin_id, reason);   SELECT sentence FROM effect ORDER BY n;
--     SELECT check_order(order_id);   -- fails when a part of the order does not fit its status

CREATE TABLE effect (n BIGSERIAL PRIMARY KEY, sentence TEXT NOT NULL);

CREATE FUNCTION say(sentence TEXT) RETURNS VOID LANGUAGE sql AS $$ INSERT INTO effect (sentence) VALUES ($1) $$;

CREATE FUNCTION username_of(id BIGINT) RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT username::text FROM app_user WHERE user_id = $1 $$;

-- "1 unit goes", "3 units go"
CREATE FUNCTION say_units(n BIGINT, one TEXT, many TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF n > 0 THEN PERFORM say(CASE WHEN n = 1 THEN '1 unit ' || one ELSE n || ' units ' || many END); END IF;
END $$;


-- ===== 1. PAYMENT =====

-- The payment that counts: accepted, above 0 and without a refund.
CREATE FUNCTION counting_payment(o BIGINT) RETURNS BIGINT LANGUAGE sql STABLE AS $$
    SELECT payment_id FROM payment
    WHERE order_id = $1 AND payment_status = 'ACCEPTED' AND accepted_at IS NOT NULL AND amount > 0
      AND NOT EXISTS (SELECT 1 FROM refund WHERE refund.payment_id = payment.payment_id)
    ORDER BY accepted_at DESC, payment_id DESC LIMIT 1 $$;

CREATE FUNCTION set_payment(o BIGINT, must_be_paid BOOLEAN, adm BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE p payment%ROWTYPE; recorded BOOLEAN := FALSE; refunded NUMERIC := 0; had_refund BOOLEAN; goes_on BOOLEAN;
BEGIN
    -- closePendingEntry
    UPDATE payment SET ended_at = GREATEST(created_at, clock_timestamp())
    WHERE order_id = o AND payment_status = 'PENDING' AND ended_at IS NULL AND accepted_at IS NULL;
    IF FOUND THEN PERFORM say('The open payment attempt ends. Money that still arrives is refunded.'); END IF;

    SELECT COUNT(*) > 0, COALESCE(bool_or(refund_status IN ('REQUESTED', 'PENDING')), FALSE) INTO had_refund, goes_on
    FROM refund JOIN payment USING (payment_id) WHERE order_id = o;
    IF must_be_paid AND counting_payment(o) IS NULL THEN
        INSERT INTO payment (order_id, amount, payment_status, created_at, accepted_at, ended_at, recorded_by_user_id)
        SELECT order_id, total_amount, 'ACCEPTED', clock_timestamp(), clock_timestamp(), clock_timestamp(), adm
        FROM customer_order WHERE order_id = o;
        PERFORM say('The order goes on as paid, recorded by an Admin. No money moves.');
    ELSIF NOT must_be_paid THEN
        -- Every payment that counts goes, the newest first: a client can have paid twice.
        LOOP
            SELECT * INTO p FROM payment WHERE payment_id = counting_payment(o);
            EXIT WHEN NOT FOUND;
            IF p.recorded_by_user_id IS NOT NULL THEN
                UPDATE payment SET payment_status = 'ENDED_UNPAID', accepted_at = NULL WHERE payment_id = p.payment_id;
                recorded := TRUE;
            ELSE
                -- adminRequestFullRefundPlaceholder for the newest, recordClientCancellationRefunds for the others
                INSERT INTO refund (payment_id, amount, refund_status) VALUES (p.payment_id, p.amount, 'REQUESTED');
                refunded := refunded + p.amount;
            END IF;
        END LOOP;
        IF refunded > 0 THEN
            PERFORM say('The client is refunded HKD ' || to_char(refunded, 'FM999,999,990.00') || ' in full.');
        END IF;
        IF recorded THEN
            PERFORM say(CASE WHEN refunded > 0 THEN 'A payment that an Admin had recorded is not refunded online.'
                ELSE 'An Admin had recorded the payment, so there is nothing to refund online.' END);
        ELSIF refunded = 0 AND NOT had_refund THEN
            PERFORM say('Nothing was paid, so there is nothing to refund.');
        END IF;
    END IF;
    IF goes_on THEN PERFORM say('The refund that was requested earlier goes on.'); END IF;
END $$;


-- ===== 2. THE ORDER'S UNITS =====

-- One stock change with its movement. Physical stock never goes below 0.
CREATE FUNCTION move_stock(product BIGINT, o BIGINT, kind TEXT, n INTEGER, physical INTEGER, reserved INTEGER, actor BIGINT,
    reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE before_count INTEGER; after_count INTEGER;
BEGIN
    SELECT physical_stock INTO before_count FROM inventory WHERE product_id = product FOR UPDATE;
    after_count := GREATEST(0, before_count + physical);
    UPDATE inventory SET physical_stock = after_count, reserved_stock = reserved_stock + reserved, updated_at = now()
    WHERE product_id = product;
    INSERT INTO stock_movement (product_id, order_id, actor_user_id, movement_type, quantity_delta, reserved_delta, units,
        physical_before, physical_after, reason_code, event_time)
    VALUES (product, o, actor, kind, after_count - before_count, reserved, n, before_count, after_count, reason,
        clock_timestamp());
END $$;

-- HELD: in the warehouse and kept for this order. FREE: in the warehouse, for any order. OUT: with Delivery or the client.
CREATE FUNCTION set_units(o BIGINT, target TEXT, actor BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE line RECORD; held INTEGER; gone INTEGER; missing INTEGER; pay BIGINT := counting_payment(o);
    n_back BIGINT := 0; n_held BIGINT := 0; n_free BIGINT := 0; n_left BIGINT := 0;
BEGIN
    FOR line IN SELECT * FROM order_item WHERE order_id = o ORDER BY product_id LOOP
        SELECT COALESCE(SUM(CASE WHEN status = 'HELD' THEN quantity END), 0),
               COALESCE(SUM(CASE WHEN status = 'CONSUMED' THEN quantity END), 0)
        INTO held, gone FROM stock_reservation WHERE order_item_id = line.order_item_id;
        missing := line.quantity - held - gone;

        IF target = 'OUT' THEN
            IF held > 0 THEN
                UPDATE stock_reservation SET status = 'CONSUMED', consumed_at = clock_timestamp()
                WHERE order_item_id = line.order_item_id AND status = 'HELD';
                PERFORM move_stock(line.product_id, o, 'PICKUP', held, -held, -held, actor, NULL);
            END IF;
            IF missing > 0 THEN
                INSERT INTO stock_reservation (order_item_id, payment_id, quantity, status, reserved_at, consumed_at)
                SELECT line.order_item_id, pay, missing, 'CONSUMED', moment, moment FROM clock_timestamp() AS moment;
                PERFORM move_stock(line.product_id, o, 'PICKUP', missing, -missing, 0, actor, NULL);
            END IF;
            n_left := n_left + held + missing;

        ELSIF target = 'HELD' THEN
            IF gone > 0 THEN
                UPDATE stock_reservation SET status = 'HELD', consumed_at = NULL
                WHERE order_item_id = line.order_item_id AND status = 'CONSUMED';
                PERFORM move_stock(line.product_id, o, 'PUT_BACK', gone, gone, gone, actor, NULL);
            END IF;
            IF missing > 0 THEN
                INSERT INTO stock_reservation (order_item_id, quantity, status, reserved_at)
                VALUES (line.order_item_id, missing, 'HELD', clock_timestamp());
                PERFORM move_stock(line.product_id, o, 'RESERVE', NULL, 0, missing, actor, NULL);
            END IF;
            UPDATE stock_reservation SET payment_id = pay WHERE order_item_id = line.order_item_id AND status = 'HELD';
            n_back := n_back + gone;
            n_held := n_held + gone + missing;

        ELSE -- FREE
            IF gone > 0 THEN PERFORM move_stock(line.product_id, o, 'PUT_BACK', gone, gone, 0, actor, NULL); END IF;
            IF held > 0 THEN PERFORM move_stock(line.product_id, o, 'RESERVATION_RELEASED', NULL, 0, -held, actor, NULL); END IF;
            UPDATE stock_reservation SET status = 'RELEASED', released_at = clock_timestamp(), consumed_at = NULL
            WHERE order_item_id = line.order_item_id AND status IN ('HELD', 'CONSUMED');
            n_back := n_back + gone;
            n_free := n_free + gone + held;
        END IF;
    END LOOP;

    PERFORM say_units(n_back, 'counts as back in the warehouse.', 'count as back in the warehouse.');
    PERFORM say_units(n_held, 'is held for this order.', 'are held for this order.');
    PERFORM say_units(n_free, 'is free for other orders again.', 'are free for other orders again.');
    PERFORM say_units(n_left, 'leaves the warehouse.', 'leave the warehouse.');
    IF n_held > 0 THEN
        PERFORM say(sku || ' then has a shortfall of ' || reserved_stock - physical_stock || '.')
        FROM order_item JOIN inventory USING (product_id) JOIN product USING (product_id)
        WHERE order_id = o AND reserved_stock > physical_stock ORDER BY sku;
    END IF;
END $$;


-- ===== 3. PICKING TASK =====

CREATE FUNCTION set_task(o BIGINT, target TEXT, worker BIGINT, adm BIGINT, why TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE t picking_task%ROWTYPE; holder BIGINT; line RECORD;
BEGIN
    SELECT * INTO t FROM picking_task WHERE order_id = o FOR UPDATE;
    IF t.picking_task_id IS NULL AND target IN ('OPEN', 'RESET', 'CLOSED') THEN RETURN; END IF;
    IF t.picking_task_id IS NULL THEN
        INSERT INTO picking_task (order_id, task_status) VALUES (o, 'PENDING') RETURNING * INTO t;
    END IF;

    SELECT worker_user_id INTO holder FROM picking_assignment_history
    WHERE picking_task_id = t.picking_task_id AND ended_at IS NULL;
    IF holder IS NOT NULL AND (target <> 'WITH_WORKER' OR holder <> worker) THEN
        UPDATE picking_assignment_history SET ended_at = clock_timestamp()
        WHERE picking_task_id = t.picking_task_id AND ended_at IS NULL;
        PERFORM say('The picking task is taken off ' || username_of(holder) || '.');
        holder := NULL;
    END IF;

    IF target IN ('OPEN', 'RESET') THEN
        -- Nothing is picked: one reversal for every accepted scan that has none.
        INSERT INTO picking_scan_history (picking_task_id, order_item_id, worker_user_id, scanned_identifier, scan_time, result,
            reason, original_scan_id)
        SELECT picking_task_id, order_item_id, adm, scanned_identifier, clock_timestamp(), 'REVERSED', 'Reset by an Admin.', scan_id
        FROM picking_scan_history scan
        WHERE picking_task_id = t.picking_task_id AND result = 'ACCEPTED'
          AND NOT EXISTS (SELECT 1 FROM picking_scan_history reversal WHERE reversal.original_scan_id = scan.scan_id);
        UPDATE order_item SET picked_quantity = 0 WHERE order_id = o;
        UPDATE picking_task SET task_status = 'PENDING', start_time = NULL, confirm_packing_time = NULL, failed_at = NULL,
            failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL WHERE picking_task_id = t.picking_task_id;
        IF t.task_status <> 'PENDING' THEN
            PERFORM say('The picking task ' || CASE WHEN target = 'OPEN' THEN 'opens again with nothing picked.' ELSE 'is closed.' END);
        END IF;

    ELSIF target = 'WITH_WORKER' THEN
        UPDATE picking_task SET task_status = 'IN_PROGRESS', start_time = COALESCE(start_time, clock_timestamp()),
            confirm_packing_time = NULL, failed_at = NULL, failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL
        WHERE picking_task_id = t.picking_task_id;
        IF holder IS NULL THEN
            INSERT INTO picking_assignment_history (picking_task_id, worker_user_id, assigned_at)
            VALUES (t.picking_task_id, worker, clock_timestamp());
            PERFORM say('The picking task goes to ' || username_of(worker) || '.');
        END IF;

    ELSIF target = 'FAILED' THEN
        UPDATE picking_task SET task_status = 'FAILED', failed_at = clock_timestamp(), failed_by_user_id = adm,
            failure_reason = 'OTHER', failure_note = why WHERE picking_task_id = t.picking_task_id;

    ELSIF target = 'CLOSED' THEN
        UPDATE picking_task SET task_status = 'CANCELLED' WHERE picking_task_id = t.picking_task_id;

    ELSE -- PACKED: every missing unit gets an accepted scan, and missing packing an assignment that starts and ends now.
        FOR line IN SELECT item.*, product.sku FROM order_item item JOIN product USING (product_id) WHERE order_id = o LOOP
            INSERT INTO picking_scan_history (picking_task_id, order_item_id, worker_user_id, scanned_identifier, scan_time, result,
                reason)
            SELECT t.picking_task_id, line.order_item_id, adm, line.sku, clock_timestamp(), 'ACCEPTED', 'Recorded by an Admin.'
            FROM generate_series(1, line.quantity - line.picked_quantity);
        END LOOP;
        UPDATE order_item SET picked_quantity = quantity WHERE order_id = o;
        IF t.confirm_packing_time IS NULL THEN
            INSERT INTO picking_assignment_history (picking_task_id, worker_user_id, assigned_at, ended_at)
            SELECT t.picking_task_id, adm, moment, moment FROM clock_timestamp() AS moment;
            PERFORM say('Picking and packing are recorded as done by an Admin.');
        END IF;
        UPDATE picking_task SET task_status = 'PACKED', start_time = COALESCE(start_time, clock_timestamp()), failed_at = NULL,
            failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL WHERE picking_task_id = t.picking_task_id;
        UPDATE picking_task SET confirm_packing_time = COALESCE(confirm_packing_time, clock_timestamp())
        WHERE picking_task_id = t.picking_task_id;
    END IF;
END $$;


-- ===== 4. PACKAGE, ATTEMPTS AND RETURN =====

-- The Delivery Worker whose collection DeliveryAttemptService.currentPickup accepts, or nobody.
CREATE FUNCTION current_pickup_worker(pkg BIGINT) RETURNS BIGINT LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN last_event.event_type = 'PICKED_UP' THEN COALESCE((
            SELECT new_worker_user_id FROM delivery_assignment_history
            WHERE package_id = $1 AND assignment_kind = 'REASSIGNED_WHILE_HELD' AND assigned_at >= last_event.event_time
            ORDER BY assigned_at DESC, assignment_id DESC LIMIT 1), last_event.actor_user_id) END
    FROM (SELECT * FROM package_custody_event WHERE package_id = $1
            AND event_type IN ('PICKED_UP', 'RETURN_REQUESTED', 'RETURN_RECEIVED', 'DELIVERED')
          ORDER BY event_time DESC, custody_event_id DESC LIMIT 1) last_event $$;

CREATE FUNCTION last_pickup(pkg BIGINT) RETURNS BIGINT LANGUAGE sql STABLE AS $$
    SELECT custody_event_id FROM package_custody_event WHERE package_id = $1 AND event_type = 'PICKED_UP'
    ORDER BY event_time DESC, custody_event_id DESC LIMIT 1 $$;

-- clock_timestamp() keeps the events of one transaction in order.
CREATE FUNCTION add_event(pkg BIGINT, kind TEXT, actor BIGINT, adm BIGINT) RETURNS BIGINT LANGUAGE sql AS $$
    INSERT INTO package_custody_event (package_id, event_type, actor_user_id, event_time, details)
    VALUES ($1, $2, $3, clock_timestamp(),
        CASE WHEN $4 IS NULL THEN NULL ELSE ('{"recordedByUserId": ' || $4 || '}')::jsonb END)
    RETURNING custody_event_id $$;

-- The workload rule (5.2). `left_out` is chosen only when no other worker is active.
CREATE FUNCTION next_delivery_worker(left_out BIGINT) RETURNS BIGINT LANGUAGE sql STABLE AS $$
    SELECT worker.user_id
    FROM app_user worker
    LEFT JOIN (
        SELECT package.package_id,
               CASE WHEN package.custody_status = 'WAREHOUSE' THEN package.assigned_delivery_user_id
                    ELSE package.current_handler_user_id END AS user_id
        FROM delivery_package package JOIN customer_order orders USING (order_id)
        WHERE package.custody_status = 'DELIVERY'
           OR (package.custody_status = 'WAREHOUSE' AND orders.order_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY'))
    ) open_package ON open_package.user_id = worker.user_id
    WHERE worker.role = 'DELIVERY_WORKER' AND worker.account_status = 'ACTIVE'
    GROUP BY worker.user_id
    ORDER BY worker.user_id IS NOT DISTINCT FROM $1, COUNT(open_package.package_id), worker.user_id LIMIT 1 $$;

CREATE FUNCTION assign_package(pkg BIGINT, redelivery BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE chosen BIGINT; failed_by BIGINT;
BEGIN
    IF redelivery THEN
        SELECT delivery_worker_user_id INTO failed_by FROM delivery_attempt WHERE package_id = pkg AND outcome = 'FAILED'
        ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1;
    END IF;
    chosen := next_delivery_worker(failed_by);
    UPDATE delivery_package SET ready_since = clock_timestamp(), assigned_delivery_user_id = chosen,
        assigned_at = CASE WHEN chosen IS NOT NULL THEN clock_timestamp() END, assigned_by_user_id = NULL WHERE package_id = pkg;
    IF chosen IS NULL THEN
        PERFORM say(label || ' waits for a Delivery Worker.');
    ELSE
        INSERT INTO delivery_assignment_history (package_id, new_worker_user_id, assignment_kind, reason, assigned_at)
        VALUES (pkg, chosen, 'ASSIGNED', 'Assigned by the workload rule.', clock_timestamp());
        PERFORM say(label || ' is assigned to ' || username_of(chosen) || '.');
    END IF;
END $$;

-- The Delivery Worker who has the package or is to collect it.
CREATE FUNCTION package_worker(o BIGINT) RETURNS BIGINT LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN custody_status = 'DELIVERY' THEN current_handler_user_id
                WHEN ready_since IS NOT NULL THEN assigned_delivery_user_id END FROM delivery_package WHERE order_id = $1 $$;

CREATE FUNCTION set_package(o BIGINT, new_status TEXT, worker BIGINT, adm BIGINT, why TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE pkg delivery_package%ROWTYPE; ret delivery_return_receipt%ROWTYPE; trip delivery_attempt%ROWTYPE;
    with_worker BOOLEAN := new_status IN ('SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'AWAITING_WAREHOUSE');
    needs_package BOOLEAN := with_worker OR new_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY', 'RETURN_DAMAGED', 'DELIVERED');
    no_package BOOLEAN := new_status IN ('AWAITING_PAYMENT', 'READY_FOR_PICKING', 'PICKING', 'CANCELLED');
    ended_as TEXT; detail BIGINT; ev BIGINT; label TEXT;
BEGIN
    SELECT * INTO pkg FROM delivery_package WHERE order_id = o FOR UPDATE;
    IF pkg.package_id IS NULL AND NOT needs_package THEN RETURN; END IF;
    label := COALESCE('Package ' || pkg.package_id, 'The new package');
    IF pkg.package_id IS NULL THEN
        INSERT INTO delivery_package (order_id, package_qr_code)
        SELECT order_id, order_reference || '-PACKAGE' FROM customer_order WHERE order_id = o RETURNING * INTO pkg;
    ELSIF needs_package AND pkg.emptied_at IS NOT NULL THEN
        -- The emptied package is used again, with the same package ID and QR.
        UPDATE delivery_package SET emptied_at = NULL, created_at = clock_timestamp() WHERE package_id = pkg.package_id;
    END IF;
    SELECT delivery_detail_id INTO detail FROM order_delivery_detail WHERE order_id = o ORDER BY version_no DESC LIMIT 1;
    SELECT * INTO ret FROM delivery_return_receipt WHERE package_id = pkg.package_id AND status = 'AWAITING_WAREHOUSE';

    -- An attempt in progress ends.
    ended_as := CASE WHEN new_status IN ('DELIVERY_FAILED', 'AWAITING_WAREHOUSE') THEN 'FAILED'
        WHEN new_status = 'DELIVERED' THEN 'DELIVERED' ELSE 'STOPPED' END;
    UPDATE delivery_attempt SET outcome = ended_as, end_time = clock_timestamp(), internal_note = 'Recorded by an Admin.',
        failure_reason = CASE WHEN ended_as = 'FAILED' THEN 'OTHER' END
    WHERE package_id = pkg.package_id AND outcome = 'IN_PROGRESS';
    IF FOUND AND ended_as = 'STOPPED' THEN PERFORM say('The delivery attempt in progress is stopped.'); END IF;

    -- Cancelled: what the client has stays there, and a Delivery Worker brings the package back.
    IF new_status = 'CANCELLED' AND pkg.custody_status = 'RECIPIENT' THEN
        PERFORM say('The goods stay with the client. Stock does not change.');
        RETURN;
    ELSIF new_status = 'CANCELLED' AND pkg.custody_status = 'DELIVERY' THEN
        IF ret.return_id IS NULL THEN
            PERFORM add_event(pkg.package_id, 'RETURN_REQUESTED', pkg.current_handler_user_id, adm);
            INSERT INTO delivery_return_receipt (package_id, pickup_event_id, reported_by_user_id, recorded_by_user_id, reason,
                status, reported_at)
            VALUES (pkg.package_id, last_pickup(pkg.package_id), pkg.current_handler_user_id, adm, 'The order was cancelled.',
                'AWAITING_WAREHOUSE', clock_timestamp());
        END IF;
        PERFORM say(username_of(pkg.current_handler_user_id) || ' is asked to bring package ' || pkg.package_id
            || ' back to the warehouse.');
        RETURN;
    END IF;

    -- A package that somebody had counts as back, unless a Delivery Worker has it now or it is delivered.
    IF pkg.custody_status <> 'WAREHOUSE' AND NOT with_worker AND new_status <> 'DELIVERED' THEN
        ev := add_event(pkg.package_id, 'RETURN_RECEIVED', adm, adm);
        PERFORM say(label || ' counts as back at the warehouse.');
    END IF;

    -- An open return ends, unless this worker's return goes on.
    IF ret.return_id IS NOT NULL AND new_status = 'AWAITING_WAREHOUSE' AND ret.reported_by_user_id = worker THEN
        UPDATE delivery_return_receipt SET reason = why, failed_attempt = TRUE, recorded_by_user_id = adm WHERE return_id = ret.return_id;
    ELSIF ret.return_id IS NOT NULL THEN
        IF new_status IN ('READY_FOR_REDELIVERY', 'RETURN_DAMAGED') THEN
            UPDATE delivery_return_receipt SET status = 'RECEIVED', received_at = clock_timestamp(), received_by_user_id = adm,
                receipt_event_id = ev, check_result = new_status,
                condition = CASE WHEN new_status = 'READY_FOR_REDELIVERY' THEN 'INTACT' ELSE 'DAMAGED' END
            WHERE return_id = ret.return_id;
            INSERT INTO delivery_return_line (return_id, product_id, quantity, unavailable_quantity)
            SELECT ret.return_id, product_id, quantity, 0 FROM order_item WHERE order_id = o;
            PERFORM say('The return counts as checked by an Admin.');
        ELSE
            UPDATE delivery_return_receipt SET status = 'CLOSED', received_at = clock_timestamp(), received_by_user_id = adm
            WHERE return_id = ret.return_id;
            PERFORM say('The return that waits for the Warehouse is closed.');
        END IF;
        ret := NULL;
    END IF;

    IF with_worker THEN
        IF pkg.custody_status <> 'DELIVERY' OR pkg.current_handler_user_id IS DISTINCT FROM worker THEN
            PERFORM say(label || ' is with ' || username_of(worker) || '.');
        END IF;
        UPDATE delivery_package SET custody_status = 'DELIVERY', current_handler_user_id = worker, delivery_hold_reason = NULL,
            assigned_at = CASE WHEN assigned_delivery_user_id = worker THEN assigned_at ELSE clock_timestamp() END,
            assigned_delivery_user_id = worker, assigned_by_user_id = adm, ready_since = NULL, delivery_detail_id = detail
        WHERE package_id = pkg.package_id;
        IF ret.return_id IS NULL AND current_pickup_worker(pkg.package_id) IS DISTINCT FROM worker THEN
            PERFORM add_event(pkg.package_id, 'PICKED_UP', worker, adm);
        END IF;
        SELECT * INTO trip FROM delivery_attempt WHERE pickup_custody_event_id = last_pickup(pkg.package_id)
        ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1;
        IF new_status = 'OUT_FOR_DELIVERY' THEN
            INSERT INTO delivery_attempt (package_id, delivery_detail_id, delivery_worker_user_id, pickup_custody_event_id,
                start_time, delivery_managed, internal_note)
            VALUES (pkg.package_id, detail, worker, last_pickup(pkg.package_id), clock_timestamp(), TRUE, 'Recorded by an Admin.');
            PERFORM say('A delivery attempt starts for ' || username_of(worker) || '.');
        ELSIF new_status IN ('DELIVERY_FAILED', 'AWAITING_WAREHOUSE') AND trip.outcome IS DISTINCT FROM 'FAILED' THEN
            INSERT INTO delivery_attempt (package_id, delivery_detail_id, delivery_worker_user_id, pickup_custody_event_id,
                start_time, end_time, outcome, failure_reason, delivery_managed, internal_note)
            SELECT pkg.package_id, detail, worker, last_pickup(pkg.package_id), moment, moment, 'FAILED', 'OTHER', TRUE,
                'Recorded by an Admin.' FROM clock_timestamp() AS moment RETURNING * INTO trip;
            PERFORM say('A failed delivery attempt is recorded.');
        END IF;
        IF new_status = 'AWAITING_WAREHOUSE' AND ret.return_id IS NULL THEN
            PERFORM add_event(pkg.package_id, 'RETURN_REQUESTED', worker, adm);
            INSERT INTO delivery_return_receipt (package_id, pickup_event_id, delivery_attempt_id, reported_by_user_id,
                recorded_by_user_id, reason, status, reported_at, failed_attempt)
            VALUES (pkg.package_id, last_pickup(pkg.package_id), trip.delivery_attempt_id, worker, adm, why, 'AWAITING_WAREHOUSE',
                clock_timestamp(), TRUE);
            PERFORM say('A return waits for the Warehouse.');
        END IF;

    ELSIF new_status = 'DELIVERED' THEN
        SELECT * INTO trip FROM delivery_attempt WHERE package_id = pkg.package_id
        ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1;
        IF trip.outcome IS DISTINCT FROM 'DELIVERED' THEN
            INSERT INTO delivery_attempt (package_id, delivery_detail_id, delivery_worker_user_id, pickup_custody_event_id,
                start_time, end_time, outcome, delivery_managed, internal_note)
            SELECT pkg.package_id, detail, COALESCE(pkg.current_handler_user_id, adm), last_pickup(pkg.package_id), moment, moment,
                'DELIVERED', TRUE, 'Recorded by an Admin.' FROM clock_timestamp() AS moment
            RETURNING * INTO trip;
        END IF;
        UPDATE delivery_proof SET delivery_used_for_outcome = TRUE WHERE delivery_attempt_id = trip.delivery_attempt_id;
        IF NOT FOUND THEN PERFORM say('The order counts as delivered without a proof.'); END IF;
        PERFORM add_event(pkg.package_id, 'DELIVERED', adm, adm);
        UPDATE delivery_package SET custody_status = 'RECIPIENT', current_handler_user_id = NULL, delivery_hold_reason = NULL,
            ready_since = NULL WHERE package_id = pkg.package_id;

    ELSE
        IF no_package AND pkg.emptied_at IS NULL THEN PERFORM say(label || ' is emptied.'); END IF;
        UPDATE delivery_package SET custody_status = 'WAREHOUSE', current_handler_user_id = NULL, delivery_hold_reason = NULL,
            assigned_delivery_user_id = NULL, assigned_at = NULL, assigned_by_user_id = NULL, ready_since = NULL,
            emptied_at = CASE WHEN no_package THEN COALESCE(emptied_at, clock_timestamp()) ELSE emptied_at END
        WHERE package_id = pkg.package_id;
        IF new_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY') THEN
            PERFORM assign_package(pkg.package_id, new_status = 'READY_FOR_REDELIVERY', label);
        END IF;
    END IF;
END $$;


-- ===== 5. THE WHOLE CHANGE =====

CREATE FUNCTION change_status(o BIGINT, new_status TEXT, worker BIGINT, adm BIGINT, why TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE place TEXT; had BIGINT := package_worker(o); slot BIGINT;
BEGIN
    DELETE FROM effect;
    PERFORM 1 FROM customer_order WHERE order_id = o FOR UPDATE;
    SELECT custody_status INTO place FROM delivery_package WHERE order_id = o;

    PERFORM set_payment(o, new_status NOT IN ('AWAITING_PAYMENT', 'CANCELLED'), adm);
    IF new_status IN ('SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'AWAITING_WAREHOUSE', 'DELIVERED') THEN
        PERFORM set_units(o, 'OUT', adm);
    ELSIF new_status NOT IN ('AWAITING_PAYMENT', 'CANCELLED') THEN
        PERFORM set_units(o, 'HELD', adm);
    ELSIF new_status = 'AWAITING_PAYMENT' OR COALESCE(place, 'WAREHOUSE') = 'WAREHOUSE' THEN
        PERFORM set_units(o, 'FREE', adm);
    END IF;
    PERFORM set_task(o, CASE WHEN new_status = 'AWAITING_PAYMENT' THEN 'RESET' WHEN new_status = 'READY_FOR_PICKING' THEN 'OPEN'
        WHEN new_status = 'PICKING' THEN 'WITH_WORKER' WHEN new_status = 'PICKING_FAILED' THEN 'FAILED'
        WHEN new_status = 'CANCELLED' THEN 'CLOSED' ELSE 'PACKED' END, worker, adm, why);
    slot := nextval('effect_n_seq'); -- this sentence comes before the other ones about the package
    PERFORM set_package(o, new_status, worker, adm, why);
    IF had IS NOT NULL AND package_worker(o) IS DISTINCT FROM had THEN
        INSERT INTO effect (n, sentence) SELECT slot, 'Package ' || package_id || ' is taken off its Delivery Worker.'
        FROM delivery_package WHERE order_id = o;
    END IF;

    UPDATE customer_order SET order_status = new_status, payment_deadline = CASE WHEN new_status = 'AWAITING_PAYMENT'
        THEN now() + interval '24 hours' ELSE payment_deadline END WHERE order_id = o;
    IF new_status = 'AWAITING_PAYMENT' THEN PERFORM say('The client has 24 hours to pay.'); END IF;
    UPDATE shortage_case SET case_status = CASE WHEN new_status = 'CANCELLED' THEN 'CANCELLED' ELSE 'RESOLVED' END, decision_note = why
    WHERE order_id = o AND case_status IN ('OPEN', 'WAITING_RESTOCK');
    IF FOUND THEN PERFORM say('The open shortage case is closed.'); END IF;
END $$;


-- ===== 6. WHAT MUST BE TRUE IN EACH STATUS =====

CREATE FUNCTION need(ok BOOLEAN, what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'REFUSED: %', what; END IF; END $$;

CREATE FUNCTION check_order(o BIGINT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s TEXT; held BIGINT; gone BIGINT; total BIGINT; t picking_task%ROWTYPE; pkg delivery_package%ROWTYPE;
    open_returns INTEGER; holders INTEGER; trips INTEGER; paid BOOLEAN;
BEGIN
    SELECT order_status INTO s FROM customer_order WHERE order_id = o;
    SELECT COALESCE(SUM(CASE WHEN r.status = 'HELD' THEN r.quantity END), 0),
           COALESCE(SUM(CASE WHEN r.status = 'CONSUMED' THEN r.quantity END), 0)
    INTO held, gone FROM stock_reservation r JOIN order_item USING (order_item_id) WHERE order_id = o;
    SELECT SUM(quantity) INTO total FROM order_item WHERE order_id = o;
    SELECT * INTO t FROM picking_task WHERE order_id = o;
    SELECT * INTO pkg FROM delivery_package WHERE order_id = o;
    SELECT COUNT(*) INTO open_returns FROM delivery_return_receipt WHERE package_id = pkg.package_id AND status = 'AWAITING_WAREHOUSE';
    SELECT COUNT(*) INTO holders FROM picking_assignment_history WHERE picking_task_id = t.picking_task_id AND ended_at IS NULL;
    SELECT COUNT(*) INTO trips FROM delivery_attempt WHERE package_id = pkg.package_id AND outcome = 'IN_PROGRESS';
    paid := counting_payment(o) IS NOT NULL;

    PERFORM need(paid = (s NOT IN ('AWAITING_PAYMENT', 'CANCELLED')), 'state: payment in ' || s);
    PERFORM need(CASE
        WHEN s IN ('PICKING_FAILED', 'RETURN_DAMAGED') THEN gone = 0 AND held <= total -- broken units leave the hold
        WHEN s IN ('READY_FOR_PICKING', 'PICKING', 'READY_FOR_PICKUP', 'READY_FOR_REDELIVERY') THEN held = total AND gone = 0
        WHEN s = 'CANCELLED' THEN held = 0 AND (gone = 0 OR pkg.custody_status <> 'WAREHOUSE')
        WHEN s = 'AWAITING_PAYMENT' THEN gone = 0 -- an open checkout holds units
        ELSE gone = total AND held = 0 END, 'state: units in ' || s || ', held ' || held || ', out ' || gone);
    PERFORM need(holders = (CASE WHEN s = 'PICKING' THEN 1 ELSE 0 END), 'state: assignments in ' || s);
    PERFORM need(trips = (CASE WHEN s = 'OUT_FOR_DELIVERY' THEN 1 ELSE 0 END), 'state: attempts in progress in ' || s);
    PERFORM need(open_returns = (CASE WHEN s = 'AWAITING_WAREHOUSE' OR (s = 'CANCELLED' AND pkg.custody_status = 'DELIVERY')
        THEN 1 ELSE 0 END), 'state: open returns in ' || s);
    PERFORM need(CASE
        WHEN s IN ('SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'AWAITING_WAREHOUSE')
            THEN pkg.custody_status = 'DELIVERY' AND pkg.current_handler_user_id IS NOT NULL
        WHEN s = 'DELIVERED' THEN pkg.custody_status = 'RECIPIENT'
        WHEN s IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY')
            THEN pkg.custody_status = 'WAREHOUSE' AND pkg.emptied_at IS NULL AND pkg.ready_since IS NOT NULL
        WHEN s = 'RETURN_DAMAGED' THEN pkg.custody_status = 'WAREHOUSE' AND pkg.emptied_at IS NULL AND pkg.assigned_delivery_user_id IS NULL
        WHEN s = 'CANCELLED' THEN pkg.package_id IS NULL OR pkg.custody_status <> 'WAREHOUSE' OR pkg.emptied_at IS NOT NULL
        WHEN s = 'PICKING_FAILED' THEN pkg.package_id IS NULL OR (pkg.custody_status = 'WAREHOUSE' AND pkg.assigned_delivery_user_id IS NULL)
        ELSE pkg.package_id IS NULL OR (pkg.emptied_at IS NOT NULL AND pkg.custody_status = 'WAREHOUSE') END, 'state: package in ' || s);
    PERFORM need(NOT EXISTS (SELECT 1 FROM inventory v WHERE v.reserved_stock <> (SELECT COALESCE(SUM(r.quantity), 0)
        FROM stock_reservation r JOIN order_item i USING (order_item_id) WHERE i.product_id = v.product_id AND r.status = 'HELD')),
        'stock: reserved stock differs from the held units');
END $$;
