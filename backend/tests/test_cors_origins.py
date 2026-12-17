"""CORS for the optional hosted backend: FRONTEND_ORIGIN may list several origins (for example the Render static site and,
while it is being replaced, the Vercel site). Only the listed origins may read responses; "*" allows any."""
import pytest
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from backend.app import main as app_main
from backend.app.core.config import cors_origins


@pytest.mark.parametrize("value, expected", [
    ("*", ["*"]),
    ("", ["*"]),
    ("   ", ["*"]),
    ("https://vigil-demo.onrender.com", ["https://vigil-demo.onrender.com"]),
    ("https://vigil-demo.onrender.com/", ["https://vigil-demo.onrender.com"]),
    (" https://a.onrender.com/ , https://vigil-demo-eta.vercel.app ",
     ["https://a.onrender.com", "https://vigil-demo-eta.vercel.app"]),
    ("vigil-demo.onrender.com", ["https://vigil-demo.onrender.com"]),          # a bare host gets https://
    ("http://localhost:5173", ["http://localhost:5173"]),                      # an explicit scheme is kept
    ("https://a.example,https://a.example/", ["https://a.example"]),            # duplicates collapse
    ("https://a.example,*", ["*"]),                                             # "*" anywhere means any origin
    (",,https://a.example,,", ["https://a.example"]),
])
def test_cors_origins_parsing(value, expected):
    assert cors_origins(value) == expected


def _app(origins: str) -> TestClient:
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=cors_origins(origins), allow_methods=["*"], allow_headers=["*"])

    @app.get("/health")
    def health():
        return {"status": "ok"}

    return TestClient(app)


def test_listed_origins_are_allowed_and_others_are_not():
    client = _app("https://vigil-demo.onrender.com/, https://vigil-demo-eta.vercel.app")
    for origin in ("https://vigil-demo.onrender.com", "https://vigil-demo-eta.vercel.app"):
        r = client.get("/health", headers={"Origin": origin})
        assert r.headers.get("access-control-allow-origin") == origin
    r = client.get("/health", headers={"Origin": "https://elsewhere.example"})
    assert "access-control-allow-origin" not in r.headers


def test_the_app_builds_its_cors_list_with_the_parser():
    cors = next(m for m in app_main.app.user_middleware if m.cls is CORSMiddleware)
    assert cors.kwargs["allow_origins"] == cors_origins(app_main.settings.FRONTEND_ORIGIN)
    assert cors.kwargs["allow_credentials"] is False
