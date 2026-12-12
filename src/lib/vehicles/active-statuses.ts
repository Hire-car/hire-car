/**
 * Original four `public.approval_status` enum values present since initial schema migration.
 * Filtering with `.in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)` excludes both `'deleted'`
 * and `'archived'` vehicles without ever casting potentially missing enum labels (`'deleted'`
 * or `'archived'`) in PostgreSQL `WHERE` clauses (`22P02`).
 */
export const ACTIVE_VEHICLE_APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "suspended",
] as const;

type FilterableQuery = {
  in?: (column: string, values: readonly string[]) => FilterableQuery;
  neq?: (column: string, value: string) => FilterableQuery;
  or?: (filters: string) => FilterableQuery;
};

/**
 * Applies active non-deleted vehicle filtering safely across both real Supabase/PostgREST
 * query builders and simplified test mocks.
 */
export function applyActiveVehicleFilter<T>(
  query: T,
  options: { includeIsDeletedCheck?: boolean } = {},
): T {
  let current = query as unknown as FilterableQuery;
  const includeIsDeletedCheck = options.includeIsDeletedCheck ?? true;

  if (typeof current.in === "function") {
    current = current.in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES);
  } else if (typeof current.neq === "function") {
    current = current.neq("status", "deleted");
  }

  if (includeIsDeletedCheck && typeof current.or === "function") {
    current = current.or("is_deleted.is.null,is_deleted.eq.false");
  }

  return current as unknown as T;
}
