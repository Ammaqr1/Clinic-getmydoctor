import json
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_firebase_project_id() -> str:
    root_cfg = Path(__file__).resolve().parents[3] / "firebase-applet-config.json"
    if root_cfg.exists():
        try:
            data = json.loads(root_cfg.read_text(encoding="utf-8"))
            if isinstance(data.get("projectId"), str):
                return data["projectId"]
        except Exception:
            pass
    return ""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "GetMyDoctor API"
    API_V1_PREFIX: str = "/api/v1"
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/clinicq"
    FIREBASE_PROJECT_ID: str = _default_firebase_project_id()
    FIREBASE_CREDENTIALS_PATH: str = ""
    PLATFORM_ADMIN_EMAIL: str = "ammarkannukollam@gmail.com"
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()
