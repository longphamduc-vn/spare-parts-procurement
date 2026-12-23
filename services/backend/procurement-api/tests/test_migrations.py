import asyncio
import json

from procurement_api import schema_migrations
from procurement_api.db import create_engine


def _current(database_url: str) -> str | None:
    async def read() -> str | None:
        engine = create_engine(database_url)
        try:
            async with engine.connect() as conn:
                return await conn.run_sync(schema_migrations.current_revision)
        finally:
            await engine.dispose()

    return asyncio.run(read())


def test_upgrade_and_downgrade_roundtrip(database_url: str) -> None:
    schema_migrations.upgrade(database_url)
    assert _current(database_url) == schema_migrations.head_revision()

    schema_migrations.downgrade(database_url, "base")
    assert _current(database_url) is None

    schema_migrations.upgrade(database_url)
    assert _current(database_url) == schema_migrations.head_revision()


def test_single_head() -> None:
    # Two heads means two migrations claim the same parent: merge them before release.
    assert schema_migrations.head_revision() is not None


def test_models_match_migrations(database_url: str) -> None:
    """A model change without a migration (or the other way round) fails here."""
    from alembic.autogenerate import compare_metadata
    from alembic.runtime.migration import MigrationContext

    from procurement_api.models import Base

    schema_migrations.upgrade(database_url)

    async def diff() -> list[object]:
        engine = create_engine(database_url)
        try:
            async with engine.connect() as conn:
                return await conn.run_sync(
                    lambda sync_conn: compare_metadata(
                        MigrationContext.configure(sync_conn, opts={"compare_type": True}),
                        Base.metadata,
                    )
                )
        finally:
            await engine.dispose()

    assert asyncio.run(diff()) == []


def test_the_process_of_a_person_becomes_their_list_of_processes(database_url: str) -> None:
    from sqlalchemy import text

    schema_migrations.upgrade(database_url, "0029_ems_binding")

    async def run(sql: str) -> list[tuple]:
        engine = create_engine(database_url)
        try:
            async with engine.begin() as conn:
                res = await conn.execute(text(sql))
                return [tuple(r) for r in res] if res.returns_rows else []
        finally:
            await engine.dispose()

    cols = ("employee_no, name, email, phone, title, department, department_code, ems_user_id, ems_person_id, "
            "role, process, team, notes, is_active, source, part, created_at, updated_at")
    for no, process in (("VH500001", "PA"), ("VH500002", "")):
        asyncio.run(run(f"INSERT INTO personnel ({cols}) VALUES ('{no}', 'Employee', '', '', '', '', '', '', '', "
                        f"'ENGINEER', '{process}', '', '', 1, 'MANUAL', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
    schema_migrations.upgrade(database_url, "0038_login_event")  # 0039 drops the unit table
    rows = asyncio.run(run("SELECT employee_no, process, processes FROM personnel ORDER BY employee_no"))
    assert rows == [("VH500001", "PA", '["PA"]'), ("VH500002", "", "[]")]
    assert asyncio.run(run("SELECT processes, budget_code, ems_budget_code FROM unit")) == []

    schema_migrations.downgrade(database_url, "0029_ems_binding")
    assert asyncio.run(run("SELECT employee_no, process FROM personnel ORDER BY employee_no")) == [
        ("VH500001", "PA"), ("VH500002", "")]


def test_em_no_fields_from_the_code_and_line_ids_without_prefix(database_url: str) -> None:
    from sqlalchemy import text

    schema_migrations.upgrade(database_url, "0030_org_from_ems")

    async def run(sql: str) -> list[tuple]:
        engine = create_engine(database_url)
        try:
            async with engine.begin() as conn:
                res = await conn.execute(text(sql))
                return [tuple(r) for r in res] if res.returns_rows else []
        finally:
            await engine.dispose()

    now = "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP"
    asyncio.run(run(f"INSERT INTO line (id, factory_id, floor, processes, active, note, updated_by, created_at, "
                    f"updated_at) VALUES ('Line #201', '', '', '[]', 1, '', '', {now})"))
    asyncio.run(run("INSERT INTO team (id, code, name, lead_name, lead_employee_id, processes, lines, location, "
                    "active, department, department_code, updated_by, created_at, updated_at) VALUES "
                    f"('T1', 'T1', 'Alpha', '', '', '[]', '[\"Line #201\"]', '', 1, '', '', '', {now})"))
    cols = ("em_no, factory, factory_id, line, line_hex, model_product, process, machine, unit, assembly, element, "
            "maker, floor, shop, status, criticality, notes, extra, updated_by, created_at, updated_at")
    for code in ("HWBMTL21EC0101", "OLD-1"):
        asyncio.run(run(f"INSERT INTO em_no ({cols}) VALUES ('{code}', 'Old', 'F1', 'Line #201', '1', '', 'PA', "
                        f"'', '', '', '', '', '9', 'S1', 'ACTIVE', 'HIGH', 'n', '{{}}', 'u', {now})"))

    schema_migrations.upgrade(database_url, "0031_em_no_structure")
    em_nos = "SELECT em_no, factory, zone, group_line, floor, line, shop, team FROM em_no ORDER BY em_no"
    assert asyncio.run(run(em_nos)) == [
        ("HWBMTL21EC0101", "HW", "B", "MTL", "2", "#201", "S1", ""),
        ("OLD-1", "Old", "", "", "9", "#201", "S1", ""),  # not decoded: values kept, line renamed
    ]
    assert asyncio.run(run("SELECT id FROM line")) == [("#201",)]
    assert asyncio.run(run("SELECT lines FROM team")) == [('["#201"]',)]

    schema_migrations.downgrade(database_url, "0030_org_from_ems")
    assert asyncio.run(run("SELECT em_no, line, status, criticality FROM em_no ORDER BY em_no")) == [
        ("HWBMTL21EC0101", "Line #201", "ACTIVE", "STANDARD"), ("OLD-1", "Line #201", "ACTIVE", "STANDARD")]
    assert asyncio.run(run("SELECT id FROM line")) == [("Line #201",)]
    assert asyncio.run(run("SELECT lines FROM team")) == [('["Line #201"]',)]


def test_character_3_of_an_em_no_becomes_its_shop(database_url: str) -> None:
    from sqlalchemy import text

    schema_migrations.upgrade(database_url, "0032_requisition_purpose")

    async def run(sql: str) -> list[tuple]:
        engine = create_engine(database_url)
        try:
            async with engine.begin() as conn:
                res = await conn.execute(text(sql))
                return [tuple(r) for r in res] if res.returns_rows else []
        finally:
            await engine.dispose()

    text_cols = ("factory", "group_line", "floor", "line", "process", "model_product", "machine", "unit", "assembly",
                 "element", "maker", "team", "budget_code", "budget_name")
    cols = ", ".join(("em_no", "zone", "shop", *text_cols, "created_at", "updated_at"))
    blanks = ", ".join("''" for _ in text_cols)
    for code, zone in (("HWBMTL21EC0101", "B"), ("OLD-1", "")):
        asyncio.run(run(f"INSERT INTO em_no ({cols}) VALUES ('{code}', '{zone}', 'S1', {blanks}, "
                        "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))

    # Up to the revision under test: later ones replace em_no with equipment (0046).
    schema_migrations.upgrade(database_url, "0033_em_no_shop")
    # Decoded: the shop is character 3; not decoded: the typed shop stays.
    assert asyncio.run(run("SELECT em_no, shop FROM em_no ORDER BY em_no")) == [("HWBMTL21EC0101", "B"), ("OLD-1", "S1")]

    schema_migrations.downgrade(database_url, "0032_requisition_purpose")
    assert asyncio.run(run("SELECT em_no, zone, shop FROM em_no ORDER BY em_no")) == [
        ("HWBMTL21EC0101", "B", ""), ("OLD-1", "", "S1")]



def _sql(database_url: str, sql: str, params: dict | None = None) -> list[tuple]:
    from sqlalchemy import text

    async def run() -> list[tuple]:
        engine = create_engine(database_url)
        try:
            async with engine.begin() as conn:
                res = await conn.execute(text(sql), params or {})
                return [tuple(r) for r in res] if res.returns_rows else []
        finally:
            await engine.dispose()

    return asyncio.run(run())


def test_contacts_move_from_the_setting_to_their_table(database_url: str) -> None:
    schema_migrations.upgrade(database_url, "0034_line_models")
    stored = {"MASTER_CODE": [{"employeeId": "e1", "name": "Mo", "email": "mo@x.corp", "scope": [], "active": True}],
              "PURCHASER": [{"employeeId": "E2", "name": "Pat", "email": "pat@x.corp", "cc": "a@x.corp", "scope": ["Q4"],
                             "active": False, "emsPersonId": "77"}]}
    _sql(database_url, "INSERT INTO app_config (key, value, version, updated_by, created_at, updated_at) "
                       "VALUES ('sourcing-contacts', :v, 1, '', '2026-01-01', '2026-01-01')", {"v": json.dumps(stored)})
    schema_migrations.upgrade(database_url, "0035_contacts")  # contact goes into person in 0044-0045
    rows = _sql(database_url, "SELECT role, employee_no, cc, scope, active, ems_person_id FROM contact ORDER BY role")
    assert rows == [("MASTER_CODE", "E1", "", "[]", 1, ""), ("PURCHASER", "E2", "a@x.corp", '["Q4"]', 0, "77")]
    assert _sql(database_url, "SELECT count(*) FROM app_config WHERE key = 'sourcing-contacts'") == [(0,)]
    schema_migrations.downgrade(database_url, "0034_line_models")
    back = json.loads(_sql(database_url, "SELECT value FROM app_config WHERE key = 'sourcing-contacts'")[0][0])
    assert [c["employeeId"] for c in back["PURCHASER"]] == ["E2"]


def test_purchasers_stored_before_the_quote_flag_keep_counting_as_buyers(database_url: str) -> None:
    schema_migrations.upgrade(database_url, "0036_ems_po_tracking")
    for role, emp, active in [("PURCHASER", "E1", True), ("PURCHASER", "E2", False), ("MASTER_CODE", "E3", True)]:
        _sql(database_url, "INSERT INTO contact (role, employee_no, name, email, cc, scope, active, ems_person_id, updated_by, created_at, updated_at) "
                           "VALUES (:r, :e, 'x', 'x@x.corp', '', '[]', :a, '', '', '2026-01-01', '2026-01-01')", {"r": role, "e": emp, "a": active})
    schema_migrations.upgrade(database_url, "0037_contact_handles_quote")
    rows = _sql(database_url, "SELECT employee_no, handles_quote FROM contact ORDER BY employee_no")
    assert rows == [("E1", 1), ("E2", 0), ("E3", 0)]


def test_substitute_groups_move_to_their_tables_and_element_goes(database_url: str) -> None:
    from procurement_api import substitutes
    from procurement_api.db import create_sessionmaker

    schema_migrations.upgrade(database_url, "0047_drop_person_category")
    docs = {"g1": ({"name": "Pads", "direction": "ONE_WAY", "primaryCode": "qb", "codes": ["QA", "qb", "QA"],
                    "note": "n", "createdBy": "VH1 (A)"}, 3),
            "g2": ({"name": "Odd", "primaryCode": "QX", "codes": ["QC"]}, 1)}
    for gid, (data, version) in docs.items():
        _sql(database_url, "INSERT INTO replenishment_doc (kind, id, team, item_code, owner_sso_id, version, data, "
                           "created_by, updated_by, created_at, updated_at) VALUES ('substitute-group', :id, '', '', '', "
                           ":v, :d, 'u1', 'u2', '2026-01-01', '2026-01-02')", {"id": gid, "v": version, "d": json.dumps(data)})
    schema_migrations.upgrade(database_url, "0048_ebom")
    assert _sql(database_url, "SELECT id, name, direction, note, version, created_by FROM substitute_group ORDER BY id") == [
        ("g1", "Pads", "ONE_WAY", "n", 3, "VH1 (A)"), ("g2", "Odd", "TWO_WAY", "", 1, "u1")]
    assert _sql(database_url, "SELECT item, group_id, is_primary, sort_order FROM substitute_member "
                              "ORDER BY group_id, sort_order") == [("QA", "g1", 0, 0), ("QB", "g1", 1, 1), ("QC", "g2", 1, 0)]
    assert _sql(database_url, "SELECT count(*) FROM replenishment_doc WHERE kind = 'substitute-group'") == [(0,)]
    assert "element" not in [c[1] for c in _sql(database_url, "PRAGMA table_info(equipment)")]

    async def documents() -> list[dict]:
        engine = create_engine(database_url)
        async with create_sessionmaker(engine)() as db:
            out = [g.document for g in await substitutes.list_groups(db)]
        await engine.dispose()
        return out

    keys = ("id", "name", "direction", "primaryCode", "codes", "note", "createdBy")
    assert [{k: d[k] for k in keys} for d in asyncio.run(documents())] == [
        {"id": "g1", "name": "Pads", "direction": "ONE_WAY", "primaryCode": "QB", "codes": ["QA", "QB"], "note": "n",
         "createdBy": "VH1 (A)"},
        {"id": "g2", "name": "Odd", "direction": "TWO_WAY", "primaryCode": "QC", "codes": ["QC"], "note": "",
         "createdBy": "u1"}]
    schema_migrations.downgrade(database_url, "0047_drop_person_category")
    back = {r[0]: json.loads(r[1]) for r in _sql(database_url, "SELECT id, data FROM replenishment_doc "
                                                               "WHERE kind = 'substitute-group'")}
    assert (back["g1"]["primaryCode"], back["g1"]["codes"], back["g2"]["codes"]) == ("QB", ["QA", "QB"], ["QC"])
    assert "element" in [c[1] for c in _sql(database_url, "PRAGMA table_info(equipment)")]


def test_owners_and_actors_move_from_login_names_to_employee_numbers(database_url: str) -> None:
    schema_migrations.upgrade(database_url, "0051_drawing_miss")
    _sql(database_url, "INSERT INTO person (employee_no, sso_id, name, email, phone, job_title, ems_dept_code, "
                       "ems_user_id, ems_person_id, role, is_lead, contact_cc, is_active, source, note, created_at, "
                       "updated_at) VALUES ('VH000002', 'alice01', 'Alice', '', '', '', '', '', '', 'REQUESTOR', 0, "
                       "'', 1, 'LOGIN', '', '2026-01-01', '2026-01-01')")
    _sql(database_url, "INSERT INTO replenishment_doc (kind, id, team, item_code, owner_sso_id, version, data, "
                       "created_by, updated_by, created_at, updated_at) VALUES ('prep-line', 'p1', '', '', "
                       "'ALICE01', 1, '{}', 'alice01', 'ghost', '2026-01-01', '2026-01-02')")
    schema_migrations.upgrade(database_url, "0052_identity_employee_no")
    assert _sql(database_url, "SELECT owner_employee_no, created_by, updated_by FROM replenishment_doc") == [
        ("VH000002", "VH000002", "ghost")]  # a login name nobody in People has stays as it is
    assert "requestor_sso_id" not in [c[1] for c in _sql(database_url, "PRAGMA table_info(requisition)")]
