package com.lms.backend.admin.order;

import static com.lms.backend.admin.common.AdminCommonRule.adminCheckReasonText;
import static com.lms.backend.admin.common.AdminPrivateValueRule.adminHidePrivateValue;
import static com.lms.backend.shared.value.SharedOrderStatus.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.lms.backend.admin.common.AdminDecidedRowResponse;
import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.fulfillment.PackageAssignments;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import com.lms.backend.shared.login.SharedCurrentUser;
import com.lms.backend.shared.login.SharedCurrentUserReader;
import com.lms.backend.shared.notification.ClientNotificationType;
import com.lms.backend.shared.notification.ClientNotificationWriter;
import com.lms.backend.shared.notification.SharedNotificationSender;
import com.lms.backend.shared.notification.SharedNotificationType;
import com.lms.backend.shared.value.SharedOrderStatus;

@Service
public class AdminOrderStatusService {
    private final JdbcClient db;
    private final PackageAssignments assignments;
    private final AdminStatusPaymentService payments;
    private final AdminStatusPickingAndStock pickingAndStock;
    private final AdminStatusPackages packages;
    private final SharedCurrentUserReader currentUser;
    private final SharedAuditLogWriter audit;
    private final SharedNotificationSender staffMessages;
    private final ClientNotificationWriter clientMessages;
    private final TransactionTemplate previewTransaction;

    AdminOrderStatusService(JdbcClient db, PackageAssignments assignments, AdminStatusPaymentService payments,
            AdminStatusPickingAndStock pickingAndStock, AdminStatusPackages packages, SharedCurrentUserReader currentUser,
            SharedAuditLogWriter audit, SharedNotificationSender staffMessages, ClientNotificationWriter clientMessages,
            PlatformTransactionManager transactions) {
        this.db = db;
        this.assignments = assignments;
        this.payments = payments;
        this.pickingAndStock = pickingAndStock;
        this.packages = packages;
        this.currentUser = currentUser;
        this.audit = audit;
        this.staffMessages = staffMessages;
        this.clientMessages = clientMessages;
        this.previewTransaction = new TransactionTemplate(transactions);
        this.previewTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public Preview preview(long orderId, String requestedStatus, Long requestedWorker) {
        return previewTransaction.execute(transaction -> {
            transaction.setRollbackOnly();
            Order order = lockOrder(orderId);
            var target = parseStatus(requestedStatus);
            List<Worker> warehouse = warehouseWorkers(order.id());
            List<Worker> delivery = deliveryWorkers(order.id());
            List<Option> options = Arrays.stream(SharedOrderStatus.values()).filter(status -> status != order.status())
                    .map(status -> new Option(status, workerRole(status), blockedReason(status, warehouse, delivery)))
                    .toList();
            List<Worker> workers = target == order.status() ? List.of() : workers(target, warehouse, delivery);
            Long worker = requestedWorker != null ? requestedWorker : suggestedWorker(workers);
            List<String> effects = List.of();
            if (target != null && target != order.status() && blockedReason(target, warehouse, delivery) == null
                    && validWorker(target, worker, workers)) {
                effects = apply(order, target, worker, "Preview order status change.",
                        currentUser.sharedReadCurrentUser()).effects();
            }
            return new Preview(order.status(), options, workers, worker, effects);
        });
    }

    @Transactional
    public AdminDecidedRowResponse change(long orderId, Request request) {
        Order order = lockOrder(orderId);
        if (request == null || order.status() != parseStatus(request.adminChangeOrderStatusExpectedStatus())) {
            throw new SharedRuleException(HttpStatus.CONFLICT, "ADMIN_ORDER_STATE_CONFLICT",
                    "This order is now " + label(order.status()) + ". Check it and try again.");
        }
        var target = parseStatus(request.adminChangeOrderStatusNewStatus());
        if (target == null || target == order.status()) {
            throw new SharedRuleException(HttpStatus.BAD_REQUEST, "ADMIN_INPUT_INVALID", "Choose a valid order status.");
        }
        String reason = adminCheckReasonText(request.adminChangeOrderStatusReason());
        Long worker = request.adminChangeOrderStatusWorkerUserID();
        List<Worker> warehouse = target == PICKING ? warehouseWorkers(order.id()) : List.of();
        List<Worker> delivery = AdminStatusPackages.withWorker(target) ? deliveryWorkers(order.id()) : List.of();
        List<Worker> workers = workers(target, warehouse, delivery);
        if (!validWorker(target, worker, workers)) {
            String blocked = blockedReason(target, warehouse, delivery);
            throw new SharedRuleException(HttpStatus.CONFLICT, "ADMIN_WORKER_NOT_ALLOWED", blocked != null ? blocked
                    : "Choose an active " + (target == PICKING ? "Warehouse" : "Delivery") + " Worker.");
        }
        if (workerRole(target) == null) worker = null;
        var admin = currentUser.sharedReadCurrentUser();
        var result = apply(order, target, worker, reason, admin);
        return new AdminDecidedRowResponse("Order " + order.reference() + " is now " + label(target) + ".",
                target.name(), worker == null ? null : username(worker), admin.username(), Instant.now(),
                result.payment().refundId(), result.payment().refundIsNew());
    }

    private Order lockOrder(long orderId) {
        assignments.lock();
        db.sql("""
                SELECT user_id FROM app_user WHERE role IN ('DELIVERY_WORKER', 'WAREHOUSE_WORKER')
                   OR user_id IN (SELECT current_handler_user_id FROM delivery_package WHERE order_id = :order)
                ORDER BY user_id FOR UPDATE
                """).param("order", orderId).query(Long.class).list();
        return db.sql("SELECT order_id, order_reference, order_status FROM customer_order WHERE order_id = :id FOR UPDATE")
                .param("id", orderId).query((row, ignored) -> new Order(row.getLong(1), row.getString(2),
                        SharedOrderStatus.valueOf(row.getString(3))))
                .optional().orElseThrow(() -> new SharedRuleException(HttpStatus.NOT_FOUND, "ADMIN_ORDER_NOT_FOUND", "Order not found."));
    }

    private Result apply(Order order, SharedOrderStatus target, Long worker, String reason, SharedCurrentUser admin) {
        long orderId = order.id();
        long actor = admin.userID();
        var task = pickingAndStock.lockTask(orderId);
        var parcel = packages.lockPackage(orderId);
        var waitingReturn = packages.lockReturn(parcel);
        boolean mustBePaid = target != AWAITING_PAYMENT && target != CANCELLED;
        var payment = payments.reconcile(orderId, actor, reason, mustBePaid);
        List<String> effects = new ArrayList<>(payment.effects());
        List<String> pickingEffects = new ArrayList<>();
        List<String> packageEffects = new ArrayList<>();
        var units = AdminStatusPackages.withWorker(target) || target == DELIVERED ? AdminStatusPickingAndStock.Units.OUT
                : mustBePaid ? AdminStatusPickingAndStock.Units.HELD : AdminStatusPickingAndStock.Units.FREE;
        pickingAndStock.reconcileTask(orderId, task, target, worker, actor, reason, pickingEffects);
        db.sql("""
                UPDATE customer_order SET order_status = :status,
                       payment_deadline = CASE WHEN :status = 'AWAITING_PAYMENT' THEN now() + interval '24 hours'
                                               ELSE payment_deadline END
                WHERE order_id = :order
                """).param("status", target.name()).param("order", orderId).update();
        var savedParcel = packages.reconcile(orderId, order.reference(), parcel, waitingReturn, target, worker, actor, reason, packageEffects);
        if (target != CANCELLED || parcel == null || "WAREHOUSE".equals(parcel.custody())) {
            pickingAndStock.reconcileUnits(orderId, units, payment.countingPaymentId(), actor, savedParcel, effects);
        }
        effects.addAll(pickingEffects);
        Long oldDelivery = parcel == null ? null : parcel.responsibleWorker();
        Long oldWarehouse = task == null ? null : task.worker();
        Long removedWarehouse = oldWarehouse != null && (target != PICKING || !Objects.equals(oldWarehouse, worker))
                ? oldWarehouse : null;
        Long removedDelivery = oldDelivery != null && !Objects.equals(oldDelivery, savedParcel.responsibleWorker())
                ? oldDelivery : null;
        if (removedDelivery != null) {
            effects.add("Package " + savedParcel.id() + " is taken off its Delivery Worker.");
        }
        effects.addAll(packageEffects);
        if (target == AWAITING_PAYMENT) effects.add("The client has 24 hours to pay.");
        if (db.sql("""
                UPDATE shortage_case SET case_status = :status, decision_note = :reason
                WHERE order_id = :order AND case_status IN ('OPEN', 'WAITING_RESTOCK')
                """).param("status", target == CANCELLED ? "CANCELLED" : "RESOLVED")
                .param("reason", reason).param("order", orderId).update() != 0) {
            effects.add("The open shortage case is closed.");
        }
        var auditValues = new LinkedHashMap<String, Object>();
        auditValues.put("oldStatus", order.status().name());
        auditValues.put("newStatus", target.name());
        auditValues.put("reason", adminHidePrivateValue(reason));
        auditValues.put("workerUserId", worker);
        auditValues.put("effects", effects);
        auditValues.put("orderReference", order.reference());
        if (waitingReturn != null && target == RETURN_DAMAGED) {
            auditValues.put("returnCheckReceiptId", waitingReturn.id());
        }
        if (removedWarehouse != null) auditValues.put("removedWarehouseWorkerUserId", removedWarehouse);
        if (removedDelivery != null) auditValues.put("removedDeliveryWorkerUserId", removedDelivery);
        audit.sharedWriteAuditLog(actor, "ORDER_STATUS_CHANGED", "ORDER", Long.toString(orderId),
                Map.of("orderStatus", order.status().name()), auditValues);
        for (long refundId : payment.newRefundIds()) {
            audit.sharedWriteAuditLog(actor, "REFUND_REQUESTED", "ORDER", Long.toString(orderId), null,
                    Map.of("refundID", refundId));
        }
        sendStaffNotices(order, target, worker, oldWarehouse, savedParcel, removedWarehouse, removedDelivery);
        sendClientNotice(orderId, target, payment);
        return new Result(payment, List.copyOf(effects));
    }

    private void sendStaffNotices(Order order, SharedOrderStatus target, Long worker, Long oldWarehouse,
            AdminStatusPackages.SavedPackage parcel, Long removedWarehouse, Long removedDelivery) {
        if (removedWarehouse != null) staff(removedWarehouse, order, parcel.id(), target, SharedNotificationType.WORKER_ORDER_CHANGED);
        if (removedDelivery != null && !removedDelivery.equals(removedWarehouse)) {
            staff(removedDelivery, order, parcel.id(), target, SharedNotificationType.WORKER_ORDER_CHANGED);
        }
        if (target == PICKING && !Objects.equals(oldWarehouse, worker)) {
            staff(worker, order, parcel.id(), target, SharedNotificationType.WORKER_PICKING_TASK_ASSIGNED);
        }
        if (parcel.newHolder()) staff(worker, order, parcel.id(), target, SharedNotificationType.WORKER_PACKAGE_WITH_YOU);
        if (target == CANCELLED && parcel.responsibleWorker() != null) {
            staff(parcel.responsibleWorker(), order, parcel.id(), target, SharedNotificationType.WORKER_BRING_BACK);
        }
        if (target == AWAITING_WAREHOUSE) {
            for (long warehouseWorker : db.sql("""
                    SELECT user_id FROM app_user WHERE role = 'WAREHOUSE_WORKER' AND account_status = 'ACTIVE' ORDER BY user_id
                    """).query(Long.class).list()) {
                staff(warehouseWorker, order, parcel.id(), target, SharedNotificationType.WAREHOUSE_RETURN_COMING);
            }
        }
    }

    private void staff(long recipient, Order order, Long packageId, SharedOrderStatus status, SharedNotificationType type) {
        staffMessages.sharedSendNotification(recipient, order.id(), type,
                type.sharedFormatNotificationMessage(order.reference(), packageId, label(status)));
    }

    private void sendClientNotice(long orderId, SharedOrderStatus target, AdminStatusPaymentService.Result payment) {
        ClientNotificationType type = switch (target) {
            case SHIPPED -> ClientNotificationType.SHIPPED;
            case DELIVERY_FAILED -> ClientNotificationType.DELIVERY_FAILED;
            case READY_FOR_REDELIVERY -> ClientNotificationType.READY_FOR_REDELIVERY;
            case DELIVERED -> ClientNotificationType.DELIVERED;
            case AWAITING_PAYMENT -> payment.refundIsNew() ? ClientNotificationType.CLIENT_PAYMENT_REFUNDED : null;
            case CANCELLED -> payment.refundIsNew() ? ClientNotificationType.CLIENT_ORDER_CANCELLED
                    : payment.priorRefund() ? ClientNotificationType.CLIENT_ORDER_CANCELLED_REFUND_EXISTS
                    : payment.endedRecordedPayment() ? ClientNotificationType.CLIENT_ORDER_CANCELLED_RECORDED
                    : ClientNotificationType.CLIENT_ORDER_CANCELLED_UNPAID;
            default -> null;
        };
        if (type != null) clientMessages.statusChanged(orderId, type);
    }

    private List<Worker> warehouseWorkers(long orderId) {
        return db.sql("""
                SELECT person.user_id, person.username, COUNT(task.order_id) AS open_count,
                       COALESCE(BOOL_OR(task.order_id = :order), FALSE) AS current_worker, TRUE AS active
                FROM app_user person
                LEFT JOIN picking_assignment_history assignment ON assignment.worker_user_id = person.user_id
                         AND assignment.ended_at IS NULL
                LEFT JOIN picking_task task ON task.picking_task_id = assignment.picking_task_id AND task.task_status = 'IN_PROGRESS'
                WHERE person.role = 'WAREHOUSE_WORKER' AND person.account_status = 'ACTIVE'
                GROUP BY person.user_id ORDER BY open_count, person.user_id
                """).param("order", orderId).query(AdminOrderStatusService::worker).list();
    }

    private List<Worker> deliveryWorkers(long orderId) {
        return db.sql("""
                SELECT person.user_id, person.username, COUNT(pkg.package_id) AS open_count,
                       COALESCE(BOOL_OR(pkg.order_id = :order), FALSE) AS current_worker,
                       person.role = 'DELIVERY_WORKER' AND person.account_status = 'ACTIVE' AS active
                FROM app_user person LEFT JOIN (
                    SELECT pkg.package_id, pkg.order_id, CASE WHEN pkg.custody_status = 'DELIVERY' THEN pkg.current_handler_user_id
                                                              ELSE pkg.assigned_delivery_user_id END AS worker_id
                    FROM delivery_package pkg JOIN customer_order orders USING (order_id)
                    WHERE pkg.custody_status = 'DELIVERY' OR (pkg.custody_status = 'WAREHOUSE' AND pkg.emptied_at IS NULL
                          AND orders.order_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY'))
                ) pkg ON pkg.worker_id = person.user_id
                WHERE (person.role = 'DELIVERY_WORKER' AND person.account_status = 'ACTIVE') OR person.user_id IN (
                    SELECT current_handler_user_id FROM delivery_package WHERE order_id = :order AND custody_status = 'DELIVERY')
                GROUP BY person.user_id ORDER BY open_count, person.user_id
                """).param("order", orderId).query(AdminOrderStatusService::worker).list();
    }

    private static Worker worker(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Worker(row.getLong(1), row.getString(2), row.getLong(3), row.getBoolean(4), row.getBoolean(5));
    }

    private String username(long userId) {
        return db.sql("SELECT username FROM app_user WHERE user_id = :id").param("id", userId).query(String.class).single();
    }

    private static SharedOrderStatus parseStatus(String status) {
        if (status == null) return null;
        try {
            return SharedOrderStatus.valueOf(status);
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    private static boolean validWorker(SharedOrderStatus target, Long worker, List<Worker> workers) {
        return workerRole(target) == null || workers.stream().anyMatch(option -> Objects.equals(option.userID(), worker));
    }

    private static Long suggestedWorker(List<Worker> workers) {
        if (workers.isEmpty()) return null;
        return workers.stream().filter(Worker::isCurrent).findFirst().orElse(workers.getFirst()).userID();
    }

    private static List<Worker> workers(SharedOrderStatus target, List<Worker> warehouse, List<Worker> delivery) {
        if (target == PICKING) return warehouse;
        return AdminStatusPackages.withWorker(target) ? delivery : List.of();
    }

    private static String workerRole(SharedOrderStatus status) {
        if (status == PICKING) return "WAREHOUSE_WORKER";
        return AdminStatusPackages.withWorker(status) ? "DELIVERY_WORKER" : null;
    }

    private static String blockedReason(SharedOrderStatus status, List<Worker> warehouse, List<Worker> delivery) {
        if (workerRole(status) == null || !workers(status, warehouse, delivery).isEmpty()) return null;
        return status == PICKING ? "No Warehouse Worker is active." : "No Delivery Worker is active.";
    }

    static String label(SharedOrderStatus status) {
        if (status == AWAITING_WAREHOUSE) return "Awaiting Warehouse";
        String word = status.name().replace('_', ' ').toLowerCase(java.util.Locale.ROOT);
        return Character.toUpperCase(word.charAt(0)) + word.substring(1);
    }

    public record Request(String adminChangeOrderStatusNewStatus, String adminChangeOrderStatusExpectedStatus,
            Long adminChangeOrderStatusWorkerUserID, String adminChangeOrderStatusReason) {}

    public record Preview(SharedOrderStatus orderStatus, List<Option> adminPreviewOrderStatusChangeOptionList,
            List<Worker> adminPreviewOrderStatusChangeWorkerList, Long adminPreviewOrderStatusChangeWorkerUserID,
            List<String> adminPreviewOrderStatusChangeEffectList) {}

    public record Option(SharedOrderStatus orderStatus, String workerRole, String blockedReason) {}

    public record Worker(long userID, String username, long openCount, boolean isCurrent, boolean isActive) {}

    private record Order(long id, String reference, SharedOrderStatus status) {}

    private record Result(AdminStatusPaymentService.Result payment, List<String> effects) {}
}
