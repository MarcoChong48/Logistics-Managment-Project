package com.lms.backend.shared.value;

// The confirmed main statuses of an order.
public enum SharedOrderStatus {
    AWAITING_PAYMENT,
    READY_FOR_PICKING,
    PICKING,
    PICKING_FAILED,
    READY_FOR_PICKUP,
    SHIPPED,
    OUT_FOR_DELIVERY,
    DELIVERY_FAILED,
    AWAITING_WAREHOUSE,
    READY_FOR_REDELIVERY,
    RETURN_DAMAGED,
    DELIVERED,
    CANCELLED
}
