package com.lms.backend.admin.placeholder;

import static com.lms.backend.shared.value.SharedPlaceholderWord.SHARED_MOVEMENT_TYPE_RESERVATION_RELEASED;
import static com.lms.backend.shared.value.SharedPlaceholderWord.SHARED_PICKING_TASK_STATUS_CANCELLED;
import static com.lms.backend.shared.value.SharedPlaceholderWord.SHARED_RESERVATION_STATUS_HELD;
import static com.lms.backend.shared.value.SharedPlaceholderWord.SHARED_RESERVATION_STATUS_RELEASED;

import java.time.Instant;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.shared.database.CheckoutPaymentRepository;
import com.lms.backend.shared.database.CustomerOrder;
import com.lms.backend.shared.database.CustomerOrderRepository;
import com.lms.backend.shared.database.InventoryRepository;
import com.lms.backend.shared.database.OrderItem;
import com.lms.backend.shared.database.OrderItemRepository;
import com.lms.backend.shared.database.PickingAssignmentHistoryRepository;
import com.lms.backend.shared.database.PickingTask;
import com.lms.backend.shared.database.PickingTaskRepository;
import com.lms.backend.shared.database.StockMovement;
import com.lms.backend.shared.database.StockMovementRepository;
import com.lms.backend.shared.database.StockReservation;
import com.lms.backend.shared.database.StockReservationRepository;
import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.value.SharedOrderStatus;

@Component
public class AdminOrderCancellationTemporary implements AdminOrderCancellationPlaceholder {

    // ===== SECTION 1: OTHER CLASSES THIS CLASS USES =====

    private final CheckoutPaymentRepository payments;
    private final JdbcClient database;
    private final CustomerOrderRepository adminCancelOrderOrderRepository;
    private final OrderItemRepository adminCancelOrderOrderItemRepository;
    private final StockReservationRepository adminCancelOrderReservationRepository;
    private final InventoryRepository adminCancelOrderInventoryRepository;
    private final StockMovementRepository adminCancelOrderMovementRepository;
    private final PickingTaskRepository adminCancelOrderPickingTaskRepository;
    private final PickingAssignmentHistoryRepository adminCancelOrderAssignmentRepository;

    /**
     * What it does: Connects cancellation to the order, inventory and picking records.
     * Input: The repositories for the affected tables.
     * Output: The shared cancellation stand-in.
     */
    public AdminOrderCancellationTemporary(CustomerOrderRepository adminCancelOrderOrderRepository,
            OrderItemRepository adminCancelOrderOrderItemRepository,
            StockReservationRepository adminCancelOrderReservationRepository,
            InventoryRepository adminCancelOrderInventoryRepository,
            StockMovementRepository adminCancelOrderMovementRepository,
            PickingTaskRepository adminCancelOrderPickingTaskRepository,
            PickingAssignmentHistoryRepository adminCancelOrderAssignmentRepository,
            CheckoutPaymentRepository payments, JdbcClient database) {
        this.payments = payments;
        this.database = database;
        this.adminCancelOrderOrderRepository = adminCancelOrderOrderRepository;
        this.adminCancelOrderOrderItemRepository = adminCancelOrderOrderItemRepository;
        this.adminCancelOrderReservationRepository = adminCancelOrderReservationRepository;
        this.adminCancelOrderInventoryRepository = adminCancelOrderInventoryRepository;
        this.adminCancelOrderMovementRepository = adminCancelOrderMovementRepository;
        this.adminCancelOrderPickingTaskRepository = adminCancelOrderPickingTaskRepository;
        this.adminCancelOrderAssignmentRepository = adminCancelOrderAssignmentRepository;
    }

    // ===== SECTION 2: adminCancelOrderPlaceholder =====

    /**
     * What it does: Cancels the order, releases only held reservations and ends its picking task.
     * Input: Order ID, Admin ID and reason in the caller's transaction.
     * Output: No return value, or a conflict if the order is missing or in a final state.
     * Placeholder: PO-01. Replace this implementation with the team's shared order cancellation.
     */
    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void adminCancelOrderPlaceholder(Long orderID, Long adminCancelOrderAdminUserID, String adminCancelOrderReason) {
        cancelOrder(orderID, adminCancelOrderAdminUserID, adminCancelOrderReason, false);
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void cancelClientOrder(long orderId, Long actorUserId, String reason) {
        cancelOrder(orderId, actorUserId, reason, true);
        // Publish pending entity changes to JDBC readers in this transaction.
        adminCancelOrderReservationRepository.flush();
    }

    private void cancelOrder(Long orderID, Long actorUserId, String reason, boolean requireExactBalance) {
        CustomerOrder adminCancelOrderOrder = adminCancelOrderOrderRepository.findByOrderIDForUpdate(orderID)
                .orElseThrow(() -> new SharedRuleException(HttpStatus.CONFLICT, "ADMIN_ORDER_STATE_CONFLICT",
                        "The order cannot be cancelled in its current state."));
        if (SharedOrderStatus.CANCELLED.name().equals(adminCancelOrderOrder.orderStatus)
                || SharedOrderStatus.DELIVERED.name().equals(adminCancelOrderOrder.orderStatus)) {
            throw new SharedRuleException(HttpStatus.CONFLICT, "ADMIN_ORDER_STATE_CONFLICT",
                    "The order cannot be cancelled in its current state.");
        }

        Instant adminCancelOrderTime = Instant.now();

        // Close task work and settle package custody before touching payments or inventory.
        PickingTask task = adminCancelOrderPickingTaskRepository.findByOrderIDForUpdate(orderID).orElse(null);
        if (task != null) {
            adminCancelOrderAssignmentRepository.findOpenAssignmentForChange(task.pickingTaskID)
                    .ifPresent(assignment -> assignment.endedTime = adminCancelOrderTime);
            task.taskStatus = SHARED_PICKING_TASK_STATUS_CANCELLED;
        }
        var parcel = database.sql("""
                SELECT package_id, custody_status FROM delivery_package WHERE order_id = :order FOR UPDATE
                """).param("order", orderID).query((row, index) -> new Parcel(row.getLong(1), row.getString(2))).optional();
        boolean inWarehouse = parcel.isEmpty() || "WAREHOUSE".equals(parcel.orElseThrow().custody());
        if (parcel.isPresent() && inWarehouse) {
            long packageId = parcel.orElseThrow().id();
            database.sql("""
                    UPDATE delivery_return_receipt SET status = 'CLOSED', received_at = clock_timestamp(),
                        received_by_user_id = :actor WHERE package_id = :package AND status = 'AWAITING_WAREHOUSE'
                    """).param("package", packageId).param("actor", actorUserId, java.sql.Types.BIGINT).update();
            database.sql("""
                    UPDATE delivery_package SET assigned_delivery_user_id = NULL, assigned_at = NULL,
                        assigned_by_user_id = NULL, current_handler_user_id = NULL, ready_since = NULL,
                        delivery_hold_reason = NULL, emptied_at = COALESCE(emptied_at, clock_timestamp())
                    WHERE package_id = :package
                    """).param("package", packageId).update();
        }
        payments.closePendingEntry(orderID);
        payments.markUnverifiedAcceptanceForReconciliation(orderID);
        adminCancelOrderOrder.orderStatus = SharedOrderStatus.CANCELLED.name();

        // Keep the inventory lock order the same when two orders contain some of the same products.
        for (OrderItem adminCancelOrderItem : adminCancelOrderOrderItemRepository.findByOrderIDOrderByProductIDAsc(orderID)) {
            if (inWarehouse) {
                returnConsumed(orderID, actorUserId, parcel.map(Parcel::id).orElse(null), adminCancelOrderItem);
            }
            for (StockReservation adminCancelOrderReservation : adminCancelOrderReservationRepository
                    .findByOrderItemIDAndStatusOrderByReservationIDAsc(
                            adminCancelOrderItem.orderItemID, SHARED_RESERVATION_STATUS_HELD)) {
                if (requireExactBalance && (adminCancelOrderReservation.releasedAt != null
                        || adminCancelOrderReservation.consumedAt != null)) {
                    throw new IllegalStateException("HELD reservation has a terminal timestamp: "
                            + adminCancelOrderReservation.reservationID);
                }
                int updated = requireExactBalance
                        ? adminCancelOrderInventoryRepository.releaseExactReservation(adminCancelOrderItem.productID,
                                adminCancelOrderReservation.quantity, adminCancelOrderTime)
                        : adminCancelOrderInventoryRepository.adminCancelOrderReleaseReservation(adminCancelOrderItem.productID,
                                adminCancelOrderReservation.quantity, adminCancelOrderTime);
                if (updated != 1) {
                    throw new IllegalStateException("Inconsistent inventory for product " + adminCancelOrderItem.productID);
                }
                adminCancelOrderReservation.status = SHARED_RESERVATION_STATUS_RELEASED;
                adminCancelOrderReservation.releasedAt = adminCancelOrderTime;

                StockMovement adminCancelOrderStockMovement = new StockMovement();
                adminCancelOrderStockMovement.productID = adminCancelOrderItem.productID;
                adminCancelOrderStockMovement.actorUserID = actorUserId;
                adminCancelOrderStockMovement.movementType = SHARED_MOVEMENT_TYPE_RESERVATION_RELEASED;
                adminCancelOrderStockMovement.quantityDelta = 0;
                adminCancelOrderStockMovement.reservedDelta = -adminCancelOrderReservation.quantity;
                adminCancelOrderStockMovement.eventTime = adminCancelOrderTime;
                adminCancelOrderStockMovement.reason = reason;
                adminCancelOrderMovementRepository.save(adminCancelOrderStockMovement);
            }
        }

    }

    private void returnConsumed(long orderId, Long actor, Long packageId, OrderItem item) {
        var released = database.sql("""
                UPDATE stock_reservation SET status = 'RELEASED', consumed_at = NULL,
                    released_at = clock_timestamp()
                WHERE order_item_id = :item AND status = 'CONSUMED' RETURNING quantity
                """).param("item", item.orderItemID).query(Integer.class).list();
        int quantity = released.stream().mapToInt(Integer::intValue).sum();
        if (quantity == 0) {
            return;
        }
        database.sql("""
                WITH balance AS (
                    UPDATE inventory SET physical_stock = physical_stock + :units, updated_at = clock_timestamp()
                    WHERE product_id = :product RETURNING physical_stock
                )
                INSERT INTO stock_movement (order_id, package_id, product_id, actor_user_id, movement_type,
                    quantity_delta, reserved_delta, units, physical_before, physical_after)
                SELECT :order, :package, :product, :actor, 'PUT_BACK', :units, 0, :units,
                    physical_stock - :units, physical_stock FROM balance
                """).param("order", orderId).param("package", packageId, java.sql.Types.BIGINT)
                .param("product", item.productID).param("actor", actor, java.sql.Types.BIGINT).param("units", quantity)
                .update();
    }

    private record Parcel(long id, String custody) {}
}
