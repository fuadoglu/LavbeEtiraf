import { parseHTML } from "linkedom";
import { expect, test } from "vitest";
import { roundTrip } from "../scripts/transfer-compat";
import { origin } from "./lab";

test("Laravel → Worker → Laravel preserves selected ownership, rejects stale replay and excludes former staff", async () => {
    const verified = await roundTrip(async ({ mf }, source) => {
        const start = "/en/my/transfer";
        const story = source.items.find(
            (i) => i.kind === "confession" && i.status === "public",
        )!;
        const other = source.items.find(
            (i) => i.kind === "confession" && i.status === "unpublished",
        )!;
        const comment = source.items.find((i) => i.kind === "comment")!;
        expect(
            source.id === "9007199254740993" &&
                story.id === "9007199254741001" &&
                comment.parent === story.id,
        ).toBe(true);
        const jar: Record<string, string> = {};
        async function request(
            path: string,
            status: number,
            data?: Record<string, string>,
        ) {
            const response = await mf.dispatchFetch(origin + path, {
                method: data ? "POST" : "GET",
                redirect: "manual",
                headers: {
                    Origin: origin,
                    Cookie: Object.entries(jar)
                        .map(([k, v]) => k + "=" + v)
                        .join("; "),
                    ...(data
                        ? {
                              "Content-Type":
                                  "application/x-www-form-urlencoded",
                          }
                        : {}),
                },
                body: data
                    ? new URLSearchParams({
                          ...data,
                          _token: jar["__Host-lavbe-csrf"]!,
                      }).toString()
                    : undefined,
            });
            expect(response.status).toBe(status);
            for (const line of response.headers.getSetCookie()) {
                const [name, value] = line.split(";")[0]!.split("=");
                jar[name!] = value!;
            }
            return response.text();
        }
        const status = "/pt-br/my/" + story.public_id;
        await request(start, 200);
        await request(start, 302, {
            email: source.email.toUpperCase(),
            password: source.password,
        });
        const list = await request(start, 200);
        expect(source.items.every((i) => list.includes(i.public_id))).toBe(
            true,
        );
        await request(status, 404);
        const codes = { confession: "", comment: "" };
        for (const { kind, public_id } of [story, comment]) {
            const html = await request(start + "/select", 200, {
                kind,
                item: public_id,
            });
            const { document } = parseHTML(html);
            const code = document.querySelectorAll(".submission-result code")[1]
                ?.textContent;
            if (!code || code.length !== 43)
                throw new Error("No transfer challenge");
            await request(start + "/confirm", 302, { recovery_code: code });
            codes[kind] = code;
        }
        await request(status, 200);
        await request("/en/my/" + other.public_id, 404);
        const remaining = await request(start, 200);
        expect(
            remaining.includes(other.public_id) &&
                !remaining.includes(story.public_id) &&
                !remaining.includes(comment.public_id),
        ).toBe(true);
        return codes;
    });
    expect(verified).toBe(true);
});
