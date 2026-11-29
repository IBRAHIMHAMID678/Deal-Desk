from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    GROQ_API_KEY: str = ""
    GROQ_ORCHESTRATOR_MODEL: str = "openai/gpt-oss-120b"
    GROQ_SUBAGENT_MODEL: str = "qwen/qwen3.8-27b"
    SUPABASE_URL: str = ""
    SUPABASE_KEY: str = ""
    LOCAL_DB_PATH: Path = BASE_DIR / "dealdesk_local.db"
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"


settings = Settings()
