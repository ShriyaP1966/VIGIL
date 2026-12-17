"""The Render Blueprint (render.yaml at the repository root) must describe a static site that works with no backend and
an optional backend that runs from the repository root and reseeds its ephemeral SQLite database. PyYAML comes with the
pinned uvicorn[standard]."""
import platform
import re
from pathlib import Path

import yaml

from backend.app.core.config import Settings
from backend.app.main import app

ROOT = Path(__file__).resolve().parents[2]
BLUEPRINT = yaml.safe_load((ROOT / "render.yaml").read_text(encoding="utf-8"))
SERVICES = {s["name"]: s for s in BLUEPRINT["services"]}
STATIC, BACKEND = SERVICES["vigil-demo"], SERVICES["vigil-backend"]
env = lambda service: {e["key"]: e for e in service.get("envVars", [])}  # noqa: E731
FULL_VERSION = re.compile(r"^\d+\.\d+\.\d+$")


def test_one_blueprint_at_the_path_render_expects():
    assert (ROOT / "render.yaml").is_file()
    assert not (ROOT / "deployment" / "render.yaml").exists()
    assert set(SERVICES) == {"vigil-demo", "vigil-backend"}
    assert all(s.get("branch") == "main" for s in SERVICES.values())


def test_static_site_builds_the_frontend_reproducibly():
    assert STATIC["type"] == "web" and STATIC["runtime"] == "static"
    assert STATIC["rootDir"] == "frontend"
    assert STATIC["buildCommand"].startswith("npm ci") and "npm run build" in STATIC["buildCommand"]
    assert "--include=dev" in STATIC["buildCommand"]            # Vite and TypeScript are devDependencies
    assert STATIC["staticPublishPath"] == "dist"
    assert "outDir" not in (ROOT / "frontend" / "vite.config.ts").read_text(encoding="utf-8")   # Vite's default: dist
    assert (ROOT / "frontend" / "package-lock.json").is_file()   # npm ci needs the lockfile
    assert FULL_VERSION.match(env(STATIC)["NODE_VERSION"]["value"])


def test_static_site_rewrites_every_non_file_path_to_the_app():
    assert {"type": "rewrite", "source": "/*", "destination": "/index.html"} in STATIC["routes"]
    assert not [r for r in STATIC["routes"] if r["type"] == "redirect"]


def test_the_api_url_is_a_build_time_variable_entered_in_the_dashboard():
    assert env(STATIC)["VITE_API_BASE_URL"] == {"key": "VITE_API_BASE_URL", "sync": False}
    config = (ROOT / "frontend" / "src" / "services" / "api" / "config.ts").read_text(encoding="utf-8")
    assert "import.meta.env?.VITE_API_BASE_URL" in config


def test_backend_runs_from_the_repository_root_on_the_free_plan():
    assert BACKEND["type"] == "web" and BACKEND["runtime"] == "python" and BACKEND["plan"] == "free"
    assert "rootDir" not in BACKEND                              # backend.* and ai_engine.* are imported from the root
    assert BACKEND["buildCommand"] == "pip install -r backend/requirements.txt"
    assert BACKEND["startCommand"] == "uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT"
    assert BACKEND["healthCheckPath"] == "/health"
    assert "/health" in {getattr(r, "path", None) for r in app.routes}


def test_backend_seeds_sqlite_on_the_ephemeral_disk_and_lists_allowed_origins():
    e = env(BACKEND)
    assert e["SEED_ON_START"]["value"] == "true"
    assert e["DATABASE_URL"]["value"].startswith("sqlite:///")
    assert e["FRONTEND_ORIGIN"] == {"key": "FRONTEND_ORIGIN", "sync": False}
    settings_fields = set(Settings.model_fields)
    assert set(e) - {"PYTHON_VERSION"} <= settings_fields         # every other variable is one the app reads


def test_python_version_is_pinned_to_the_minor_version_the_tests_run_on():
    pinned = env(BACKEND)["PYTHON_VERSION"]["value"]
    assert FULL_VERSION.match(pinned)                             # Render needs a fully qualified version
    assert pinned.rsplit(".", 1)[0] == ".".join(platform.python_version_tuple()[:2])


def test_no_secret_is_written_into_the_blueprint():
    for service in SERVICES.values():
        for key, item in env(service).items():
            if re.search(r"KEY|TOKEN|SECRET|PASSWORD", key):
                assert "value" not in item, key
