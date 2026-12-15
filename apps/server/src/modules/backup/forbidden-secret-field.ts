/** Returns the path of the first field whose name looks like a secret, or null. */
export function findForbiddenSecretField(json: string): string | null {
  try {
    return visitJson(JSON.parse(json) as unknown, []);
  }
  // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
  catch {
    return null;
  }
}

function visitJson(value: unknown, path: readonly string[]): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = visitJson(item, path);
      if (found !== null) return found;
    }
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  for (const [key, nested] of Object.entries(value)) {
    const canonical = key.replace(/[^a-z0-9]/giu, "").toLocaleLowerCase();
    if (/(?:password|credential|token|authorization|secret|routekey|keyhash|rawkey|accesskey)/u.test(canonical)) return [...path, key].join(".");
    const found = visitJson(nested, [...path, key]);
    if (found !== null) return found;
  }
  return null;
}
