"""Safe file and directory helpers."""
from pathlib import Path
import re
import uuid

from services.pack_layout import PACK_SIZE


def _outputs_root(outputs_dir: str | Path) -> Path:
    root = Path(outputs_dir)
    if not root.is_absolute():
        root = Path(__file__).resolve().parents[1] / root
    return root.resolve()


def is_uuid(value: str) -> bool:
    """True only for a UUID in its standard lowercase form, as the server creates them."""
    try:
        return str(uuid.UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False


def tool_outputs_root(outputs_dir: str | Path) -> Path:
    """The folder that holds photo tool results: <outputs>/tools."""
    return _outputs_root(outputs_dir) / "tools"


def ensure_tool_job_dir(outputs_dir: str | Path, job_id: str) -> Path:
    if not is_uuid(job_id):
        raise ValueError("Invalid job identifier.")
    root = tool_outputs_root(outputs_dir)
    target = (root / job_id).resolve()
    if target.parent != root:
        raise ValueError("Invalid output directory.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def ensure_job_dir(outputs_dir: str | Path, job_id: str) -> Path:
    # Job IDs are generated as UUIDs by the server; still validate before joining paths.
    if not re.fullmatch(r"[0-9a-fA-F-]{32,36}", job_id):
        raise ValueError("Invalid job identifier.")
    root = _outputs_root(outputs_dir)
    target = (root / job_id).resolve()
    if root not in target.parents:
        raise ValueError("Invalid output directory.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def sticker_filename(number: int) -> str:
    if number < 1 or number > PACK_SIZE:
        raise ValueError(f"Sticker number must be between 1 and {PACK_SIZE}.")
    return f"StickerLab_Sticker_{number:02d}.png"
