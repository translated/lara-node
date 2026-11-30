const dateFields = new Set(["createdAt", "updatedAt", "sharedAt"]);
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.[0-9]{3}Z$/;

/**
 * Recursively parses API response content:
 * - Converts ISO timestamps in SDK date fields to Date objects
 * - Converts snake_case keys to camelCase
 */
export function parseContent(content: any): any {
    if (content === null || typeof content !== "object") return content;
    if (Array.isArray(content)) return content.map(parseContent);

    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(content)) {
        const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
        if (dateFields.has(camelKey) && typeof value === "string" && isoTimestamp.test(value)) {
            result[camelKey] = new Date(value);
        } else {
            result[camelKey] = parseContent(value);
        }
    }
    return result;
}
