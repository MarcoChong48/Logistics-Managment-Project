package com.lms.backend.shared.notification;

import com.lms.backend.shared.value.SharedDeliveryFailureReason;

public enum ClientNotificationType {
    PAYMENT_CONFIRMED("Payment was confirmed for your order."),
    SHIPPED("Your order was picked up for delivery."),
    DELIVERY_FAILED("The delivery could not be completed."),
    DELIVERED("Your order was delivered."),
    READY_FOR_REDELIVERY("Your order will be delivered again."),
    CLIENT_ORDER_CANCELLED("Your order was cancelled. Your refund is being processed."),
    CLIENT_ORDER_CANCELLED_REFUND_EXISTS("Your order was cancelled. A refund for this order had already been started."),
    CLIENT_ORDER_CANCELLED_UNPAID("Your order was cancelled. No payment had been received for this order."),
    CLIENT_ORDER_CANCELLED_RECORDED("Your order was cancelled."),
    CLIENT_PAYMENT_REFUNDED("Your payment is being refunded in full. You can pay for the order again."),
    GENERAL("You have a notification.");

    private final String message;

    ClientNotificationType(String message) {
        this.message = message;
    }

    public static ClientNotificationType fromStored(String type) {
        for (var candidate : values()) {
            if (candidate.name().equals(type)) {
                return candidate;
            }
        }
        return GENERAL;
    }

    String messageForEvent(String failureCode) {
        return this == DELIVERY_FAILED ? SharedDeliveryFailureReason.messageForCode(failureCode) : message;
    }

    public String safeMessage(String storedMessage) {
        return this == DELIVERY_FAILED ? SharedDeliveryFailureReason.approvedMessage(storedMessage) : message;
    }
}
