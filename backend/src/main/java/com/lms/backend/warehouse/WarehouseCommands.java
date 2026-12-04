package com.lms.backend.warehouse;

import static com.lms.backend.warehouse.WarehouseInputs.error;
import static com.lms.backend.warehouse.WarehouseInputs.requestId;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
class WarehouseCommands {
    private final JdbcTemplate db;
    private final JsonMapper json;

    WarehouseCommands(JdbcTemplate db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    // The caller holds the target row lock, even on a replay.
    Map<String, Object> run(long actor, String action, String target, Map<String, Object> body,
            Supplier<Map<String, Object>> work) {
        UUID id = requestId(body.get("requestId"));
        var payload = new TreeMap<>(body);
        payload.remove("requestId");
        String hash = hash(json.writeValueAsBytes(payload));
        var saved = db.query("""
                SELECT payload_hash, result_json::text FROM warehouse_command
                WHERE actor_user_id = ? AND action = ? AND target = ? AND request_id = ?
                """, (row, index) -> new Saved(row.getString(1), row.getString(2)), actor, action, target, id);
        if (!saved.isEmpty()) {
            if (!hash.equals(saved.getFirst().hash())) {
                throw error(HttpStatus.CONFLICT, "WAREHOUSE_REQUEST_ID_REUSED",
                        "This request ID was already used for a different picking change.");
            }
            return json.readValue(saved.getFirst().result(), new TypeReference<Map<String, Object>>() {});
        }
        Map<String, Object> result = work.get();
        db.update("""
                INSERT INTO warehouse_command (actor_user_id, action, target, request_id, payload_hash, result_json)
                VALUES (?, ?, ?, ?, ?, CAST(? AS JSONB))
                """, actor, action, target, id, hash, json.writeValueAsString(result));
        return result;
    }

    private static String hash(byte[] payload) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private record Saved(String hash, String result) {}
}
