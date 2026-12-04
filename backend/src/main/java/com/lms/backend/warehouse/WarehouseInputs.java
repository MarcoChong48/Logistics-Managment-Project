package com.lms.backend.warehouse;

import com.lms.backend.shared.error.SharedRuleException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;

final class WarehouseInputs {
    private WarehouseInputs() {}

    static Map<String, Object> fields(Object... pairs) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (int index = 0; index < pairs.length; index += 2) {
            result.put((String) pairs[index], pairs[index + 1]);
        }
        return result;
    }

    static String text(Object input) {
        return input instanceof String value ? value.strip() : "";
    }

    static int characters(String text) {
        return text.codePointCount(0, text.length());
    }

    static int units(Object input) {
        if (!(input instanceof Integer || input instanceof Long)) return -1;
        long value = ((Number) input).longValue();
        return value < 0 || value > Integer.MAX_VALUE ? -1 : (int) value;
    }

    static Long id(Object input) {
        if (!(input instanceof String || input instanceof Integer || input instanceof Long)) return null;
        try {
            long id = Long.parseLong(input.toString());
            return id > 0 ? id : null;
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    static UUID requestId(Object input) {
        try {
            return UUID.fromString(text(input));
        } catch (IllegalArgumentException ignored) {
            throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_REQUEST_ID_REQUIRED", "Provide a request ID before modifying picking.");
        }
    }

    static List<?> lines(Map<String, Object> body) {
        return body.get("lines") instanceof List<?> lines ? lines : List.of();
    }

    static SharedRuleException error(HttpStatus status, String code, String message) {
        return new SharedRuleException(status, code, message);
    }
}
