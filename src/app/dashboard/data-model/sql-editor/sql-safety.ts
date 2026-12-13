/** Removes comments and string literals so keyword checks see only SQL. */
function stripSql(sql: string) {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

/**
 * Describes why a statement is risky enough to need a typed confirmation, or
 * returns null. A heuristic for the UI only: the database enforces read-only
 * mode on its own.
 */
export function destructiveReason(sql: string): string | null {
  const code = stripSql(sql).replace(/\s+/g, " ").trim().toLowerCase();
  if (/\b(drop|truncate)\b/.test(code)) return "It drops or truncates database objects. This cannot be undone.";
  if (/^(with\b.*\b)?delete\b/.test(code) && !/\bwhere\b/.test(code)) return "It deletes rows without a WHERE clause: every row in the table.";
  if (/^(with\b.*\b)?update\b/.test(code) && !/\bwhere\b/.test(code)) return "It updates rows without a WHERE clause: every row in the table.";
  if (/^alter\b/.test(code)) return "It changes the database structure.";
  if (/^(grant|revoke)\b/.test(code)) return "It changes database permissions.";
  return null;
}

/** True when a statement can only read (used to suggest read-only mode). */
export function looksReadOnly(sql: string) {
  return /^(select|with|values|table|show|explain)\b/i.test(stripSql(sql).trim()) && !/\b(insert|update|delete|merge)\b/i.test(stripSql(sql));
}
