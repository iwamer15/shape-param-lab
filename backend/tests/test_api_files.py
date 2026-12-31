"""ファイルの扱い: 読み込みに失敗しても元の形状を消さない・デモで保存済みの設定を上書きしない。"""

import asyncio
import io
import json

import pytest
from fastapi import HTTPException, UploadFile

from shapelab.api import make_router


def _call(router, name):
    return next(r.endpoint for r in router.routes if r.name == name)


def test_failed_upload_keeps_the_previous_model(tmp_path):
    router = make_router(tmp_path)
    _call(router, "make_demo")("step")
    path = tmp_path / "models" / "demo_casting.step"
    before = path.read_bytes()
    with pytest.raises(HTTPException):
        asyncio.run(_call(router, "upload")(UploadFile(io.BytesIO(b"broken"), filename=path.name)))
    assert path.read_bytes() == before
    assert not list((tmp_path / "models").glob("*.bak"))
    # 正しいファイルなら置き換わり、控えは残らない
    asyncio.run(_call(router, "upload")(UploadFile(io.BytesIO(before), filename=path.name)))
    assert not list((tmp_path / "models").glob("*.bak"))


def test_demo_does_not_overwrite_a_saved_project(tmp_path):
    router = make_router(tmp_path)
    mine = tmp_path / "projects" / "demo.json"
    mine.write_text(json.dumps({"mine": True}), "utf-8")
    assert _call(router, "make_demo")("step")["data"]["params"]
    assert json.loads(mine.read_text("utf-8")) == {"mine": True}
