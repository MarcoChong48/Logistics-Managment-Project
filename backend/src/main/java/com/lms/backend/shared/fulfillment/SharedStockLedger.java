package com.lms.backend.shared.fulfillment;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class SharedStockLedger {
    private final JdbcTemplate db;

    public SharedStockLedger(JdbcTemplate db) {
        this.db = db;
    }

    public Balance record(long productId, Long orderId, Long packageId, Long custodyEventId, long actorId,
            String kind, Integer units, int physicalDelta, int reservedDelta, String reasonCode, String note) {
        int before = db.queryForObject("SELECT physical_stock FROM inventory WHERE product_id = ? FOR UPDATE",
                Integer.class, productId);
        int after = Math.toIntExact(Math.max(0L, (long) before + physicalDelta));
        db.update("""
                UPDATE inventory SET physical_stock = ?, reserved_stock = reserved_stock + ?, updated_at = clock_timestamp()
                WHERE product_id = ?
                """, after, reservedDelta, productId);
        db.update("""
                INSERT INTO stock_movement (product_id, order_id, package_id, custody_event_id, actor_user_id,
                    movement_type, units, quantity_delta, reserved_delta, physical_before, physical_after, reason_code,
                    note, event_time)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                """, productId, orderId, packageId, custodyEventId, actorId, kind, units, after - before, reservedDelta,
                before, after, reasonCode, note);
        return new Balance(before, after);
    }

    public List<Reservation> lockReservations(long orderItemId, String status) {
        return db.query("""
                SELECT reservation_id, quantity, payment_id FROM stock_reservation
                WHERE order_item_id = ? AND status = ? ORDER BY reservation_id FOR UPDATE
                """, (row, index) -> new Reservation(row.getLong(1), row.getInt(2), row.getObject(3, Long.class)),
                orderItemId, status);
    }

    public void consume(List<Reservation> reservations) {
        for (Reservation reservation : reservations) {
            db.update("UPDATE stock_reservation SET status = 'CONSUMED', consumed_at = clock_timestamp() WHERE reservation_id = ?",
                    reservation.id());
        }
    }

    // A partial return or loss can divide a former allocation between goods still held and units released.
    public void keepHeld(List<Reservation> reservations, int heldUnits) {
        int remaining = heldUnits;
        for (Reservation reservation : reservations) {
            int held = Math.min(remaining, reservation.units());
            remaining -= held;
            if (held == 0) {
                db.update("""
                        UPDATE stock_reservation SET status = 'RELEASED', consumed_at = NULL, released_at = clock_timestamp()
                        WHERE reservation_id = ?
                        """, reservation.id());
            } else {
                db.update("""
                        UPDATE stock_reservation SET status = 'HELD', quantity = ?, consumed_at = NULL, released_at = NULL
                        WHERE reservation_id = ?
                        """, held, reservation.id());
                if (held < reservation.units()) {
                    db.update("""
                            INSERT INTO stock_reservation (order_item_id, payment_id, quantity, status, reserved_at, released_at)
                            SELECT order_item_id, payment_id, ?, 'RELEASED', reserved_at, clock_timestamp()
                            FROM stock_reservation WHERE reservation_id = ?
                            """, reservation.units() - held, reservation.id());
                }
            }
        }
        if (remaining > 0) throw new IllegalStateException("Insufficient reservations to keep held.");
    }

    public record Balance(int before, int after) {}

    public record Reservation(long id, int units, Long paymentId) {}
}
