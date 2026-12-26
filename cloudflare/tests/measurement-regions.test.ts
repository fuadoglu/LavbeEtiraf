import { expect, test } from "vitest";
import { measurementApproval } from "../src/measurement-regions";

const regional = ["AZ", "GB", "JP"];
const active = { scope: regional, enabled: true };
const outside = { scope: regional, enabled: false };
const disabled = { scope: null, enabled: false };

for (const version of ["v1", "certified-v1"] as const) {
    test(`ADV-11/09: ${version} keeps global approval explicit and independent`, () => {
        const wrong = version === "v1" ? "certified-v1" : "v1";
        for (const value of [
            undefined,
            null,
            "",
            true,
            1,
            wrong,
            wrong + ":AZ",
        ])
            expect(measurementApproval(value, version, "AZ")).toEqual(disabled);
        for (const country of [undefined, "T1", "XX", "AZ"])
            expect(measurementApproval(version, version, country)).toEqual({
                scope: "all",
                enabled: true,
            });
    });

    test(`ADV-11/09: ${version} limits collection without hiding a configured report`, () => {
        const scope = version + ":AZ,GB,JP";
        for (const country of ["AZ", "GB", "JP"])
            expect(measurementApproval(scope, version, country)).toEqual(
                active,
            );
        for (const country of [
            undefined,
            null,
            "TR",
            "T1",
            "XX",
            "ZZ",
            "az",
            "AZ ",
            "AZ,GB",
            ["AZ"],
            { country: "AZ" },
        ])
            expect(measurementApproval(scope, version, country)).toEqual(
                outside,
            );
    });

    test(`ADV-11/09: ${version} rejects a malformed list even after an exact match`, () => {
        for (const list of [
            "",
            "AZ,",
            ",AZ",
            "AZ,,GB",
            "AZ,GB,AZ",
            "AZ, GB",
            "AZ,GB\n",
            "AZ,gb",
            "AZ,T1",
            "AZ,XX",
            "AZ,ZZ",
            "AZ,*",
            "AZ:GB",
        ])
            expect(
                measurementApproval(version + ":" + list, version, "AZ"),
            ).toEqual(disabled);
    });
}
