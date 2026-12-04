package com.lms.backend.shared.database;

import java.math.BigDecimal;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.lms.backend.client.order.ClientOrderDetailsResponse.DeliveryDetails;

@Repository
public class CustomerOrderWriteRepository {

    private final JdbcClient database;

    public CustomerOrderWriteRepository(JdbcClient database) {
        this.database = database;
    }

    public void insertInitialDeliveryDetail(long orderId, String recipientName, String phone, String address) {
        database.sql("""
                INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text)
                VALUES (:orderId, 1, :recipientName, :phone, :address)
                """)
                .param("orderId", orderId)
                .param("recipientName", recipientName)
                .param("phone", phone)
                .param("address", address)
                .update();
    }

    // The caller holds the order lock. Each delivery attempt keeps its address version.
    public DeliveryDetails updateDeliveryDetail(long orderId, String recipientName, String phone, String address) {
        var previous = database.sql("""
                SELECT version_no, recipient_name, phone, address_text FROM order_delivery_detail
                WHERE order_id = :order ORDER BY version_no DESC LIMIT 1
                """).param("order", orderId)
                .query((row, index) -> new DeliveryDetails(row.getInt(1), row.getString(2), row.getString(3),
                        row.getString(4))).optional();
        int version = previous.map(DeliveryDetails::version).orElse(0);
        var current = new DeliveryDetails(version, recipientName, phone, address);
        if (previous.filter(current::equals).isPresent()) {
            return current;
        }
        database.sql("""
                INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text)
                VALUES (:order, :version, :name, :phone, :address)
                """).param("order", orderId).param("version", version + 1)
                .param("name", recipientName).param("phone", phone).param("address", address).update();
        return new DeliveryDetails(version + 1, recipientName, phone, address);
    }

    public void insertItem(long orderId, long productId, int quantity, BigDecimal unitPrice) {
        database.sql("""
                INSERT INTO order_item (order_id, product_id, quantity, unit_price)
                VALUES (:orderId, :productId, :quantity, :unitPrice)
                """)
                .param("orderId", orderId)
                .param("productId", productId)
                .param("quantity", quantity)
                .param("unitPrice", unitPrice)
                .update();
    }

    public void insertHeldReservation(long orderItemId, long paymentId, int quantity) {
        database.sql("""
                INSERT INTO stock_reservation (order_item_id, payment_id, quantity, status)
                VALUES (:orderItemId, :paymentId, :quantity, 'HELD')
                """)
                .param("orderItemId", orderItemId)
                .param("paymentId", paymentId)
                .param("quantity", quantity)
                .update();
    }

    public void insertReservationMovement(long productId, long actorUserId, int quantity, String orderReference) {
        database.sql("""
                INSERT INTO stock_movement
                    (product_id, actor_user_id, movement_type, quantity_delta, reserved_delta, reason)
                VALUES (:productId, :actorUserId, 'RESERVE', 0, :quantity, :reason)
                """)
                .param("productId", productId)
                .param("actorUserId", actorUserId)
                .param("quantity", quantity)
                .param("reason", orderReference)
                .update();
    }
}
