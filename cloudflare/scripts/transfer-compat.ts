// Test-only, one synthetic Laravel transaction source. No dump files or live bindings.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { lab, origin } from "../tests/lab";

type Kind = "confession" | "comment";
type Item = {
    kind: Kind;
    id: string;
    public_id: string;
    parent: string | null;
    status: string;
    alias: string;
    locale: string | null;
    category_key: string | null;
    published_at: string | null;
    credential_version: number;
    recovery_hash: string;
};
type Projection = {
    id: string;
    login_hash: string;
    password_hash: string;
    items: Item[];
};
type Snapshot = Awaited<ReturnType<typeof lab>>;

function check(ok: boolean) {
    if (!ok) throw new Error("Synthetic transfer identity mismatch");
}

// The Worker allocates local row IDs. Join via the source's decimal string ID
// and immutable public UUID, including for the parent of each comment.
async function project(source: Projection, key: string) {
    const stories = source.items.filter((i) => i.kind === "confession");
    const env = await lab(
        stories.map((item, index) => ({
            public_id: item.public_id,
            locale: item.locale,
            category_key: item.category_key,
            status: item.status,
            published_at: item.published_at,
            author_alias: item.alias,
            subtopic: null,
            title: "Fixture " + index,
            body: "Synthetic " + index,
        })),
        true,
        key,
    );
    const { db } = env;
    try {
        const actions = [
            db
                .prepare(
                    "INSERT INTO transfer_accounts(id, login_hash, password_hash, had_staff_grant) VALUES(?,?,?,0)",
                )
                .bind(source.id, source.login_hash, source.password_hash),
        ];
        for (const item of source.items) {
            check(typeof item.id === "string" && /^[1-9]\d*$/.test(item.id));
            const args = [
                source.id,
                item.credential_version,
                item.recovery_hash,
            ];
            if (item.kind === "confession") {
                actions.push(
                    db
                        .prepare(
                            "INSERT INTO ownership(story,legacy_owner,credential_version,recovery_hash) SELECT id,?,?,? FROM stories WHERE public_id=?",
                        )
                        .bind(...args, item.public_id),
                );
            } else {
                const parent = stories.find((i) => i.id === item.parent);
                if (!parent) throw new Error("Missing source parent");
                actions.push(
                    db
                        .prepare(
                            "INSERT INTO reader_comments(story,legacy_owner,credential_version,recovery_hash,public_id,status,author_alias,body) SELECT id, ?, ?, ?, ?, ?, ?, '' FROM stories WHERE public_id=?",
                        )
                        .bind(
                            ...args,
                            item.public_id,
                            item.status,
                            item.alias,
                            parent.public_id,
                        ),
                );
            }
        }
        await db.batch(actions);
        const rows = await db
            .prepare(
                "SELECT account_id,kind,item,credential_version FROM transferable_items",
            )
            .all<{
                account_id: string;
                kind: Kind;
                item: string;
                credential_version: number;
            }>();
        check(
            rows.results.length === source.items.length &&
                source.items.every((i) =>
                    rows.results.some(
                        (r) =>
                            r.account_id === source.id &&
                            r.kind === i.kind &&
                            r.item === i.public_id &&
                            r.credential_version === i.credential_version,
                    ),
                ),
        );
        return env;
    } catch {
        await env.mf.dispose();
        throw new Error("Synthetic projection failed");
    }
}

async function delta({ db }: Snapshot, source: Projection) {
    const { results } = await db
        .prepare(
            "SELECT 'confession' AS kind,s.public_id,o.legacy_owner,o.credential_version,o.recovery_hash FROM stories s JOIN ownership o ON o.story=s.id " +
                "UNION ALL SELECT 'comment',public_id,legacy_owner,credential_version,recovery_hash FROM reader_comments",
        )
        .all<
            Pick<
                Item,
                "kind" | "public_id" | "credential_version" | "recovery_hash"
            > & { legacy_owner: string | null }
        >();
    check(results.length === source.items.length);
    const changes = [];
    for (const { legacy_owner, ...row } of results) {
        const original = source.items.find(
            (i) => i.kind === row.kind && i.public_id === row.public_id,
        );
        if (!original) throw new Error("Unknown transfer item");
        if (legacy_owner === null) {
            check(
                row.credential_version === original.credential_version + 1 &&
                    row.recovery_hash !== original.recovery_hash,
            );
            changes.push({ ...row, id: original.id, account: source.id });
        } else {
            check(
                legacy_owner === source.id &&
                    row.credential_version === original.credential_version &&
                    row.recovery_hash === original.recovery_hash,
            );
        }
    }
    return changes;
}

export async function roundTrip(
    exercise: (
        env: Snapshot,
        source: {
            id: string;
            email: string;
            password: string;
            items: Omit<Item, "recovery_hash">[];
        },
    ) => Promise<Record<Kind, string>>,
) {
    const key = "base64:" + randomBytes(32).toString("base64");
    const child = spawn("php", ["scripts/transfer-compat.php"], {
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 80000,
        env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            APP_KEY: key,
            LAB: "synthetic",
            APP_ENV: "testing",
            APP_DEBUG: "false",
            APP_URL: origin,
            APP_LOCALE: "en",
            LOG_CHANNEL: '"null"',
            BCRYPT_ROUNDS: "4",
            DB_CONNECTION: "sqlite",
            DB_DATABASE: ":memory:",
            DB_URL: "",
            SESSION_DRIVER: "array",
            CACHE_STORE: "array",
            QUEUE_CONNECTION: "sync",
            MAIL_MAILER: "array",
            APP_CONFIG_CACHE: resolve(".generated/absent-config.php"),
            APP_ROUTES_CACHE: resolve(".generated/absent-routes.php"),
            LAVBE_AI_ENABLED: "false",
            LAVBE_EXTERNAL_TAGS_READY: "false",
            SEARCH_CONSOLE_AUTOMATION: "false",
            INDEXNOW_KEY: "",
        },
    });
    const finished = new Promise<number | null>((done) => {
        child.once("close", (code) => done(code));
        child.once("error", () => done(null));
    });
    const lines = createInterface({ input: child.stdout })[
        Symbol.asyncIterator
    ]();
    const read = async () => {
        const line = await lines.next();
        if (line.done) throw new Error("Synthetic Laravel process stopped");
        let data;
        try {
            data = JSON.parse(line.value);
        } catch {
            throw new Error("No synthetic Laravel reply");
        }
        if (data.failed)
            throw new Error("Synthetic Laravel stage failed: " + data.failed);
        return data;
    };
    let env: Snapshot | undefined;
    try {
        const login = {
            email: randomUUID() + "@example.invalid",
            password: randomBytes(32).toString("base64url"),
        };
        child.stdin.write(JSON.stringify(login) + "\n");
        const source: Projection = await read();
        env = await project(source, key);
        const codes = await exercise(env, {
            ...login,
            id: source.id,
            items: source.items.map(({ recovery_hash, ...item }) => item),
        });
        const changes = await delta(env, source);
        child.stdin.end(JSON.stringify({ changes, codes }) + "\n");
        const summary = await read();
        check((await finished) === 0);
        return (
            summary.restored === 2 &&
            summary.unchanged === 1 &&
            summary.staffExcluded === true &&
            summary.revoked === true
        );
    } finally {
        if (child.exitCode === null) child.kill();
        await env?.mf.dispose();
    }
}
