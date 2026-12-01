export function isOrderReference(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 60
    && value !== "." && value !== ".." && !/[/\\%\u0000-\u001f\u007f\p{Cs}]/u.test(value);
}
