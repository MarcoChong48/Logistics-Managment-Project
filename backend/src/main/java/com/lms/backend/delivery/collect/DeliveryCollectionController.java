package com.lms.backend.delivery.collect;

import com.lms.backend.shared.login.SharedCurrentUserReader;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("delivery-full")
class DeliveryCollectionController {
    private final SharedCurrentUserReader currentUser;
    private final DeliveryCollectionService collection;

    DeliveryCollectionController(SharedCurrentUserReader currentUser, DeliveryCollectionService collection) {
        this.currentUser = currentUser;
        this.collection = collection;
    }

    @PostMapping("/api/delivery/packages/collect")
    Map<String, Object> collect(@RequestBody Map<String, Object> body) {
        return collection.collect(currentUser.sharedReadCurrentUser().userID(), body);
    }
}
