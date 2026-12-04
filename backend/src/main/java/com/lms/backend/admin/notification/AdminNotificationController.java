package com.lms.backend.admin.notification;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.lms.backend.shared.error.SharedMessageResponse;

@RestController
@RequestMapping("/api/admin/notifications")
class AdminNotificationController {

    private final AdminNotificationService notices;

    AdminNotificationController(AdminNotificationService notices) {
        this.notices = notices;
    }

    @GetMapping
    AdminNotificationService.NotificationPage adminSearchNotifications(
            @RequestParam(defaultValue = "1") int adminSearchNotificationPageNumber) {
        return notices.adminSearchNotifications(adminSearchNotificationPageNumber);
    }

    @PostMapping("/{notificationID}/read")
    SharedMessageResponse adminMarkNotificationRead(@PathVariable long notificationID) {
        return notices.adminMarkNotificationRead(notificationID);
    }

    @PostMapping("/read-all")
    SharedMessageResponse adminMarkAllNotificationsRead() {
        return notices.adminMarkAllNotificationsRead();
    }
}
