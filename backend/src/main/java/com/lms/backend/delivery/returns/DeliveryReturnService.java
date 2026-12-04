package com.lms.backend.delivery.returns;

import static com.lms.backend.delivery.support.DeliveryValues.fields;
import static com.lms.backend.delivery.support.DeliveryValues.required;

import com.lms.backend.delivery.support.DeliveryCommands;
import com.lms.backend.shared.fulfillment.PackageHandBack;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

@Service
@Profile("delivery-full")
class DeliveryReturnService {
    private final DeliveryCommands commands;
    private final PackageHandBack handBack;

    DeliveryReturnService(DeliveryCommands commands, PackageHandBack handBack) {
        this.commands = commands;
        this.handBack = handBack;
    }

    Map<String, Object> report(long actor, long packageId, Map<String, Object> body) {
        return commands.run(actor, "RETURN", Long.toString(packageId), body, () -> {
            long returnId = handBack.report(actor, packageId, required(body, "reason", 600));
            return fields("message", "The package is on its way back. You stay responsible until the Warehouse checks it.",
                    "returnId", Long.toString(returnId));
        });
    }
}
