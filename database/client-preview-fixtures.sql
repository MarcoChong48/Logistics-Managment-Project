-- Run on first startup of the disposable Client preview database.
\getenv fixture_a LMS_M10E_TEST_A_USERNAME
\getenv fixture_b LMS_M10E_TEST_B_USERNAME
\getenv fixture_role LMS_M10E_TEST_ROLE_USERNAME
\getenv fixture_forced LMS_M10E_TEST_FORCED_USERNAME
\getenv pass_a LMS_M10E_TEST_A_PASSWORD
\getenv pass_b LMS_M10E_TEST_B_PASSWORD
\getenv pass_role LMS_M10E_TEST_ROLE_PASSWORD
\getenv pass_forced LMS_M10E_TEST_FORCED_PASSWORD
\i /client-preview-fixtures/client-portal-fixtures.sql

BEGIN;

INSERT INTO product (sku, name, current_price) VALUES ('CPREVIEW-MUG', 'Preview Mug', 29.50);
INSERT INTO inventory (product_id, physical_stock)
SELECT product_id, 12 FROM product WHERE sku = 'CPREVIEW-MUG';

-- Separate paid and unpaid examples for the payment return flow.
INSERT INTO customer_order (order_reference, client_user_id, order_status, created_at, payment_deadline, total_amount)
SELECT fixture.reference, app_user.user_id, fixture.status, NOW() - interval '10 minutes',
    NOW() + interval '23 hours 50 minutes', product.current_price
FROM (VALUES
    ('ORD-CPREVIEW-AWAITING', 'AWAITING_PAYMENT', 'M10E-SMALL'),
    ('ORD-CPREVIEW-PAID', 'READY_FOR_PICKING', 'M10E-PAID')
) AS fixture(reference, status, sku)
JOIN product USING (sku)
CROSS JOIN app_user WHERE app_user.username = :'fixture_a';

INSERT INTO order_item (order_id, product_id, quantity, unit_price)
SELECT order_id, product_id, 1, current_price
FROM (VALUES ('ORD-CPREVIEW-AWAITING', 'M10E-SMALL'), ('ORD-CPREVIEW-PAID', 'M10E-PAID')) AS fixture(reference, sku)
JOIN product USING (sku)
JOIN customer_order ON order_reference = fixture.reference;

INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text, created_at)
SELECT order_id, 1, default_recipient_name, default_phone, default_address, customer_order.created_at
FROM customer_order JOIN client_profile ON client_profile.user_id = customer_order.client_user_id
WHERE order_reference IN ('ORD-CPREVIEW-AWAITING', 'ORD-CPREVIEW-PAID');

INSERT INTO payment (order_id, amount, payment_status, created_at, checkout_expires_at, ended_at, accepted_at)
SELECT order_id, total_amount, 'ACCEPTED', created_at + interval '2 minutes', created_at + interval '32 minutes',
    created_at + interval '4 minutes', created_at + interval '4 minutes'
FROM customer_order WHERE order_reference = 'ORD-CPREVIEW-PAID';

INSERT INTO stock_reservation (order_item_id, payment_id, quantity, reserved_at)
SELECT order_item_id, payment_id, quantity, payment.created_at
FROM customer_order JOIN order_item USING (order_id) JOIN payment USING (order_id)
WHERE order_reference = 'ORD-CPREVIEW-PAID';

UPDATE inventory SET reserved_stock = reserved_stock + 1
FROM product WHERE inventory.product_id = product.product_id AND product.sku = 'M10E-PAID';

INSERT INTO picking_task (order_id)
SELECT order_id FROM customer_order WHERE order_reference = 'ORD-CPREVIEW-PAID';

-- Give fixture A more than one page of linked notices, older than the two failure notices.
INSERT INTO notification (recipient_user_id, order_id, type, message, created_at)
SELECT client_user_id, order_id, 'GENERAL', 'You have a notification.', NOW() - make_interval(mins => 150 + n)
FROM customer_order CROSS JOIN generate_series(1, 21) AS n
WHERE order_reference = 'ORD-M10E-FAILED';

COMMIT;
