// Internal commands for the transaction lab. No HTTP endpoints or external publishers.
export function commands(db: D1Database) {
    const run = (sql: string, ...args: (string | number)[]) =>
        db
            .prepare(sql)
            .bind(...args)
            .run();
    return {
        approve: (id: number, version: number, now: string) =>
            run(
                "UPDATE stories SET approved=1, status='public',ever_public=1,published_at=?,version=version+1 WHERE id=? AND status='pending' AND version=? AND deleted_at IS NULL",
                now,
                id,
                version,
            ),
        publish: (id: number, now: string) =>
            run(
                "UPDATE stories SET status='public',ever_public=1,version=version+1 WHERE id=? AND status='scheduled' AND approved=1 AND deleted_at IS NULL AND published_at<=?",
                id,
                now,
            ),
        react: (id: number, actor: string, now: string) =>
            run(
                "INSERT INTO reactions(story,reader) SELECT id,? FROM stories WHERE id=? AND status='public' AND approved=1 AND deleted_at IS NULL AND published_at<=? ON CONFLICT(story,reader) DO NOTHING",
                actor,
                id,
                now,
            ),
        reserve: (day: string, request: string, cost: number) =>
            run(
                "INSERT INTO reservations(request,day,cost) SELECT ?,day,? FROM wallets WHERE day=? AND remaining>=? ON CONFLICT(request) DO NOTHING",
                request,
                cost,
                day,
                cost,
            ),
        receive: (kind: string, key: string) =>
            run(
                "INSERT INTO receipt(kind,event_key) VALUES(?,?) ON CONFLICT(kind,event_key) DO NOTHING",
                kind,
                key,
            ),
    };
}
