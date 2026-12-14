from opsflow.connectors.nexacro.connector import fill_session_values
from opsflow.core.context import Context
from opsflow.steps.assert_step import AssertStep


async def test_assert_passes_and_fails_with_the_message() -> None:
    ctx = Context("run-1", inputs={"code": "VH0001", "short": "ab"})
    ok = await AssertStep().execute({"that": "len(inputs.code) >= 3"}, ctx)
    assert ok.ok is True

    bad = await AssertStep().execute({"that": "len(inputs.short) >= 3", "message": "too short"}, ctx)
    assert bad.ok is False and bad.error is not None
    assert (bad.error.kind, bad.error.code, bad.error.message) == ("validation", "ASSERTION_FAILED", "too short")


async def test_assert_fails_on_a_broken_or_missing_condition() -> None:
    ctx = Context("run-1", inputs={})
    broken = await AssertStep().execute({"that": "len(inputs.missing.strip()) > 0", "message": "m"}, ctx)
    assert broken.ok is False and broken.error is not None and broken.error.message.startswith("m (")
    assert (await AssertStep().execute({}, ctx)).ok is False


class User:
    user_id = "600001"
    organization_id = "20001"
    sso_id = "secret"


def test_session_values_are_filled_and_checked() -> None:
    params = {"params": {"_ems_userId": "@session.user_id"},
              "in_datasets": {"ds": [{"organizationId": "@session.organization_id", "x": "keep"}]}}
    assert fill_session_values(params, User()) == {
        "params": {"_ems_userId": "600001"},
        "in_datasets": {"ds": [{"organizationId": "20001", "x": "keep"}]},
    }
    try:
        fill_session_values({"a": "@session.sso_id"}, User())
    except ValueError as exc:
        assert "@session.user_id" in str(exc)
    else:  # pragma: no cover
        raise AssertionError("ssoId must not be available")
