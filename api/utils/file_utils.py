"""Safe file and directory helpers."""
from pathlib import Path
import re


def ensure_job_dir(outputs_dir: str | Path, job_id: str) -> Path:
    # Job IDs are generated as UUIDs by the server; still validate before joining paths.
    if not re.fullmatch(r"[0-9a-fA-F-]{32,36}", job_id):
        raise ValueError("Invalid job identifier.")
    root = Path(outputs_dir)
    if not root.is_absolute():
        root = Path(__file__).resolve().parents[1] / root
    root = root.resolve()
    target = (root / job_id).resolve()
    if root not in target.parents:
        raise ValueError("Invalid output directory.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def sticker_filename(number: int) -> str:
    if number < 1 or number > 16:
        raise ValueError("Sticker number must be between 1 and 16.")
    return f"StickerLab_Sticker_{number:02d}.png"
