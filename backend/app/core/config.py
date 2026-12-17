from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional


class Settings(BaseSettings):
    APP_NAME: str = "VIGIL"
    APP_VERSION: str = "3.2.0"
    APP_MODE: str = "offline"  # offline | local | cloud
    DATABASE_URL: str = "sqlite:///./vigil.db"
    T_CANDIDATE: float = 0.75
    LOG_LEVEL: str = "INFO"
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_MODEL: Optional[str] = "gemini-1.5-flash"
    # Allowed browser origins for CORS: "*" (any), or one or more comma-separated origins such as
    # "https://vigil-demo.onrender.com,https://vigil-demo-eta.vercel.app" (no trailing slash needed).
    FRONTEND_ORIGIN: str = "*"
    # Seed the synthetic demo incidents on startup when the DB is empty (for ephemeral-disk hosts).
    SEED_ON_START: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


def cors_origins(value: str) -> list[str]:
    """Parse FRONTEND_ORIGIN into the list CORS needs. "*" (or an empty value) allows any origin. Each entry loses
    surrounding space and trailing slashes; an entry without a scheme gets https:// (hosts serve over HTTPS)."""
    entries = [e.strip().rstrip("/") for e in (value or "").split(",")]
    entries = [e for e in entries if e]
    if not entries or "*" in entries:
        return ["*"]
    out: list[str] = []
    for e in entries:
        origin = e if "://" in e else f"https://{e}"
        if origin not in out:
            out.append(origin)
    return out


settings = Settings()
