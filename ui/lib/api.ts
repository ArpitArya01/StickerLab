export async function responseError(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({})) as { detail?: unknown };
  return typeof body.detail === "string" ? body.detail : fallback;
}

export function cacheBusted(url: string, version: string | number) {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}v=${encodeURIComponent(String(version))}`;
}
