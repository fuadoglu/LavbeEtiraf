// Local D1 only. Keep the same statements, including batch boundaries. Never
// persist request parameters, response data or SQL, only aggregate counters.
export function metered(db: D1Database) {
    const metrics = {
        queries: 0,
        reads: 0,
        writes: 0,
        throttleReads: 0,
        throttleWrites: 0,
    };
    function record<T>(sql: string, result: D1Result<T>) {
        metrics.queries++;
        metrics.reads += result.meta.rows_read;
        metrics.writes += result.meta.rows_written;
        if (sql.includes("reader_limits")) {
            metrics.throttleReads += result.meta.rows_read;
            metrics.throttleWrites += result.meta.rows_written;
        }
        return result;
    }
    function observed(sql: string, statement: D1PreparedStatement) {
        return {
            sql,
            statement,
            bind: (...args: unknown[]) =>
                observed(sql, statement.bind(...args)),
            all: async () => record(sql, await statement.all()),
            run: async () => record(sql, await statement.run()),
            first: async (column?: string) => {
                const first = record(
                    sql,
                    await statement.all<Record<string, unknown>>(),
                ).results[0];
                return (column ? first?.[column] : first) ?? null;
            },
        };
    }
    const binding = {
        prepare: (sql: string) => observed(sql, db.prepare(sql)),
        batch: async (statements: ReturnType<typeof observed>[]) => {
            const results = await db.batch(
                statements.map((item) => item.statement),
            );
            return results.map((result, i) =>
                record(statements[i]!.sql, result),
            );
        },
    };
    return { binding: binding as unknown as D1Database, metrics };
}
