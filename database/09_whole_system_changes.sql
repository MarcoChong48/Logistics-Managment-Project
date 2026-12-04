-- Whole-system changes of 2026-12-03. Apply after 07 and 08. The script can run again without harm.
BEGIN;

-- 1. Order statuses. The column has no CHECK list, so the three new words need no new constraint.
COMMENT ON COLUMN customer_order.order_status IS
    'AWAITING_PAYMENT, READY_FOR_PICKING, PICKING, PICKING_FAILED, READY_FOR_PICKUP, SHIPPED, OUT_FOR_DELIVERY, '
    'DELIVERY_FAILED, AWAITING_WAREHOUSE, READY_FOR_REDELIVERY, RETURN_DAMAGED, DELIVERED or CANCELLED';

-- 2. Package assignment: the Delivery Worker who collects the package, since when, and the Admin who chose them.
--    assigned_by_user_id is empty when the workload rule chose. ready_since is the start of the current wait.
--    emptied_at is set while an unpacked package is kept as history. Packing again clears it.
ALTER TABLE delivery_package
    ADD COLUMN IF NOT EXISTS assigned_delivery_user_id BIGINT REFERENCES app_user(user_id),
    ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS assigned_by_user_id BIGINT REFERENCES app_user(user_id),
    ADD COLUMN IF NOT EXISTS ready_since TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS emptied_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_delivery_package_assigned
    ON delivery_package (assigned_delivery_user_id) WHERE custody_status = 'WAREHOUSE';

ALTER TABLE delivery_assignment_history ALTER COLUMN assigned_by_admin_id DROP NOT NULL;
ALTER TABLE delivery_assignment_history
    ADD COLUMN IF NOT EXISTS assignment_kind VARCHAR(30) NOT NULL DEFAULT 'REASSIGNED_WHILE_HELD';
ALTER TABLE delivery_assignment_history DROP CONSTRAINT IF EXISTS chk_delivery_assignment_kind;
ALTER TABLE delivery_assignment_history ADD CONSTRAINT chk_delivery_assignment_kind CHECK (
    assignment_kind IN ('ASSIGNED', 'CHANGED_AT_WAREHOUSE', 'REASSIGNED_WHILE_HELD'));

-- 3. Stock movements: the new kinds RESTOCK, COUNT, BROKEN and PUT_BACK, with the numbers before and after.
ALTER TABLE stock_movement
    ADD COLUMN IF NOT EXISTS order_id BIGINT REFERENCES customer_order(order_id),
    ADD COLUMN IF NOT EXISTS units INTEGER,
    ADD COLUMN IF NOT EXISTS physical_before INTEGER,
    ADD COLUMN IF NOT EXISTS physical_after INTEGER,
    ADD COLUMN IF NOT EXISTS reason_code VARCHAR(40),
    ADD COLUMN IF NOT EXISTS note VARCHAR(600);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS chk_stock_movement_nonzero;
ALTER TABLE stock_movement ADD CONSTRAINT chk_stock_movement_nonzero CHECK (
    quantity_delta <> 0 OR reserved_delta <> 0 OR units IS NOT NULL);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS chk_stock_movement_units;
ALTER TABLE stock_movement ADD CONSTRAINT chk_stock_movement_units CHECK (units IS NULL OR units >= 0);
ALTER TABLE stock_movement DROP CONSTRAINT IF EXISTS chk_stock_movement_reason_code;
ALTER TABLE stock_movement ADD CONSTRAINT chk_stock_movement_reason_code CHECK (
    reason_code IS NULL OR reason_code IN ('BROKEN', 'DAMAGED_IN_STORAGE', 'EXPIRED', 'MISSING', 'OTHER'));
CREATE INDEX IF NOT EXISTS idx_stock_movement_order ON stock_movement (order_id) WHERE order_id IS NOT NULL;

-- 4. Failed picking: task_status gains the word FAILED, with who stopped it, when and why.
ALTER TABLE picking_task
    ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS failed_by_user_id BIGINT REFERENCES app_user(user_id),
    ADD COLUMN IF NOT EXISTS failure_reason VARCHAR(40),
    ADD COLUMN IF NOT EXISTS failure_note VARCHAR(600);
ALTER TABLE picking_task DROP CONSTRAINT IF EXISTS chk_picking_task_failure_reason;
ALTER TABLE picking_task ADD CONSTRAINT chk_picking_task_failure_reason CHECK (
    failure_reason IS NULL OR failure_reason IN ('ITEMS_DAMAGED', 'ITEMS_MISSING', 'OTHER'));

-- 5. Return check. CLOSED is a return that an Admin's status change ended without a check.
--    condition keeps INTACT (all good) and DAMAGED. unavailable_quantity counts broken and missing units.
ALTER TABLE delivery_return_receipt
    ADD COLUMN IF NOT EXISTS recorded_by_user_id BIGINT REFERENCES app_user(user_id),
    ADD COLUMN IF NOT EXISTS check_result VARCHAR(40),
    ADD COLUMN IF NOT EXISTS check_note VARCHAR(600);
ALTER TABLE delivery_return_receipt DROP CONSTRAINT IF EXISTS delivery_return_receipt_status_check;
ALTER TABLE delivery_return_receipt ADD CONSTRAINT delivery_return_receipt_status_check CHECK (
    status IN ('AWAITING_WAREHOUSE', 'RECEIVED', 'CLOSED'));
ALTER TABLE delivery_return_receipt DROP CONSTRAINT IF EXISTS chk_delivery_return_result;
ALTER TABLE delivery_return_receipt ADD CONSTRAINT chk_delivery_return_result CHECK (
    check_result IS NULL OR check_result IN ('READY_FOR_REDELIVERY', 'RETURN_DAMAGED', 'CANCELLED'));
ALTER TABLE delivery_return_line
    ADD COLUMN IF NOT EXISTS missing_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE delivery_return_line DROP CONSTRAINT IF EXISTS chk_delivery_return_line_missing;
ALTER TABLE delivery_return_line ADD CONSTRAINT chk_delivery_return_line_missing CHECK (
    missing_quantity BETWEEN 0 AND unavailable_quantity);

-- 6. Replay protection for stock changes and return checks.
CREATE TABLE IF NOT EXISTS warehouse_command (
    actor_user_id BIGINT NOT NULL REFERENCES app_user(user_id),
    action VARCHAR(40) NOT NULL,
    target VARCHAR(160) NOT NULL,
    request_id UUID NOT NULL,
    payload_hash CHAR(64) NOT NULL,
    result_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (actor_user_id, action, target, request_id)
);

-- 7. Payments: the Admin who recorded an order as paid without money moving, and the checkouts of the test provider.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS recorded_by_user_id BIGINT REFERENCES app_user(user_id);
CREATE TABLE IF NOT EXISTS client_test_payment (
    payment_id BIGINT PRIMARY KEY REFERENCES payment(payment_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    declined_count INTEGER NOT NULL DEFAULT 0 CHECK (declined_count >= 0),
    answered_at TIMESTAMPTZ
);

-- 8. Notification types. The column has no CHECK list. New words of this change:
COMMENT ON COLUMN notification.type IS
    'New on 2026-12-03: WORKER_PACKAGE_TO_COLLECT, WORKER_PACKAGE_MOVED, WORKER_PACKAGE_WITH_YOU, WORKER_BRING_BACK, '
    'WORKER_ORDER_CHANGED, WAREHOUSE_RETURN_COMING, ADMIN_PICKING_FAILED, ADMIN_RETURN_DAMAGED, ADMIN_PACKAGE_WAITING, '
    'READY_FOR_REDELIVERY, CLIENT_ORDER_CANCELLED, CLIENT_ORDER_CANCELLED_REFUND_EXISTS, CLIENT_ORDER_CANCELLED_UNPAID, '
    'CLIENT_ORDER_CANCELLED_RECORDED and CLIENT_PAYMENT_REFUNDED';

-- 9. Returns reported before this change: their orders now wait for the Warehouse.
UPDATE customer_order SET order_status = 'AWAITING_WAREHOUSE'
WHERE order_status IN ('SHIPPED', 'DELIVERY_FAILED') AND order_id IN (
    SELECT package.order_id FROM delivery_package package
    JOIN delivery_return_receipt receipt ON receipt.package_id = package.package_id
    WHERE receipt.status = 'AWAITING_WAREHOUSE' AND package.custody_status = 'DELIVERY');

-- 10. A delivered package is with the client. Old sample orders say it is still with Delivery.
UPDATE delivery_package SET custody_status = 'RECIPIENT', current_handler_user_id = NULL
WHERE custody_status = 'DELIVERY' AND order_id IN (
    SELECT order_id FROM customer_order WHERE order_status = 'DELIVERED');

-- 11. The packages of cancelled orders at the warehouse count as emptied.
UPDATE delivery_package SET emptied_at = NOW()
WHERE custody_status = 'WAREHOUSE' AND emptied_at IS NULL AND order_id IN (
    SELECT order_id FROM customer_order WHERE order_status = 'CANCELLED');

-- 12. Packages that already wait for collection: since when. Waiting packages are assigned oldest first.
UPDATE delivery_package SET ready_since = COALESCE(
    (SELECT MAX(event_time) FROM package_custody_event
     WHERE package_custody_event.package_id = delivery_package.package_id AND event_type = 'RETURN_RECEIVED'),
    (SELECT confirm_packing_time FROM picking_task WHERE picking_task.order_id = delivery_package.order_id),
    created_at)
WHERE ready_since IS NULL AND emptied_at IS NULL AND custody_status = 'WAREHOUSE' AND order_id IN (
    SELECT order_id FROM customer_order WHERE order_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY'));

-- 13. "Cannot collect" is gone, so its holds end. The reasons stay in pickup_list_item and in the audit log.
UPDATE delivery_package SET delivery_hold_reason = NULL WHERE delivery_hold_reason IS NOT NULL;

COMMIT;
