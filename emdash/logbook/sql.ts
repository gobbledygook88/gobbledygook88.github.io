/** Writing values into SQL for D1 (the statements run from a file through wrangler) */

export type Value = string | number | null | undefined;

export const row = (values: Value[]) => `(${values.map(literal).join(", ")})`;

export function literal(value: Value): string {
	if (value === null || value === undefined) return "NULL";
	if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
	return `'${value.replaceAll("'", "''")}'`;
}
