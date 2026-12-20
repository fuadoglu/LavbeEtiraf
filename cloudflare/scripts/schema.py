"""Generate an isolated import schema. Preserve legacy IDs without JS Number conversion."""

import re


def ident(value):
    if not re.fullmatch("[a-zA-Z_][a-zA-Z_0-9]*", value):
        raise ValueError("Identifier outside schema")
    return '"' + value + '"'


def columns(names):
    return ",".join(map(ident, names))


def tab(name):
    return ident("lv_" + name)


def primary(t):
    return t["keys"]["PRIMARY"]["columns"]


def ddl(schema):
    for table, t in schema.items():
        entries = []
        for name, c in t["columns"].items():
            col = ident(name) + " " + c["target"]
            if not c["nullable"]:
                col += " NOT NULL"
            if c["source"].startswith("bigint"):
                col += " CHECK(typeof(" + ident(name) + ") IN ('text','null'))"
            if "unsigned" in c["source"]:
                col += " CHECK(substr(" + ident(name) + ",1,1)<>'-')"
            entries.append(col)
        entries.append("PRIMARY KEY(" + columns(primary(t)) + ")")
        for constraint in t["checks"]:
            match = re.fullmatch(
                r'json_valid\(["\x60](\w+)["\x60]\)', constraint, re.I
            )
            if not match:
                raise ValueError("Review database check: " + constraint)
            col = ident(match[1])
            entries.append("CHECK(" + col + " IS NULL OR json_valid(" + col + "))")
        used = set()
        for e in t["foreign"]:
            if e["key"] in used:
                raise ValueError("Composite foreign key requires mapping")
            used.add(e["key"])
            entries.append(
                "FOREIGN KEY("
                + ident(e["local"])
                + ") REFERENCES "
                + tab(e["table"])
                + "("
                + ident(e["column"])
                + ") ON UPDATE "
                + e["update"]
                + " ON DELETE "
                + e["delete"]
                + " DEFERRABLE INITIALLY DEFERRED"
            )
        yield "CREATE TABLE " + tab(table) + " (\n  " + ",\n  ".join(entries) + "\n)"
    for table, t in schema.items():
        for name, key in t["keys"].items():
            if name != "PRIMARY":
                yield (
                    "CREATE "
                    + ("UNIQUE " if key["unique"] else "")
                    + "INDEX "
                    + ident("idx_" + table + "_" + name)
                    + " ON "
                    + tab(table)
                    + "("
                    + columns(key["columns"])
                    + ")"
                )
