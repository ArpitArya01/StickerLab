"""Safe, user-facing error messages for integration failures."""
import logging

logger = logging.getLogger("stickerlab")


class IntegrationError(Exception):
    def __init__(self, message: str, *, user_message: str | None = None, status_code: int = 502):
        super().__init__(message)
        self.user_message = user_message or "A connected AI service could not complete this step. Please try again."
        self.status_code = status_code
