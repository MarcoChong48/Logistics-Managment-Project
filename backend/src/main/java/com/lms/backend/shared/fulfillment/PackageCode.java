package com.lms.backend.shared.fulfillment;

public final class PackageCode {
    private PackageCode() {}

    public static String fromRequest(Object value) {
        if (value instanceof String text) return text;
        if (value instanceof Integer || value instanceof Long) return value.toString();
        return "";
    }

    public static Long numericId(String code) {
        if (code == null || !code.matches("[0-9]+")) return null;
        try {
            return Long.valueOf(code);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    public static boolean matches(String code, long packageId, String qr) {
        return qr.equals(code) || Long.valueOf(packageId).equals(numericId(code));
    }
}
