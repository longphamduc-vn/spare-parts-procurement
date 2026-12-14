import pytest

from opsflow.core.scheduler import close_connectors


class Broken:
    async def close(self) -> None:
        raise RuntimeError("socket gone")


class Fine:
    closed = False

    async def close(self) -> None:
        self.closed = True


@pytest.mark.asyncio
async def test_a_failing_close_is_logged_and_the_others_still_close(caplog: pytest.LogCaptureFixture) -> None:
    fine = Fine()
    await close_connectors({"a": Broken(), "b": fine})
    assert fine.closed
    assert "Closing connector Broken failed" in caplog.text
