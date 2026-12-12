import "server-only";

/** Vercel serverless functions reject request bodies above ~4.5 MB, so stay under it. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Per-user cap so nobody can fill the storage bucket. */
export const MAX_DOCS_PER_USER = 100;

export const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
type Allowed = (typeof ALLOWED_TYPES)[number];

const EXT_BY_TYPE: Record<Allowed, string[]> = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

/** Executable / script / markup extensions are refused ANYWHERE in the name (blocks "shell.php.pdf", "x.js.png", ".htaccess"...). */
const BLOCKED_EXT = new RegExp(
  "(^|\\.)(php\\d?|phtml|phar|pht|js|mjs|cjs|jsx|ts|tsx|html?|xhtml|svg|svgz|xml|xsl|asp|aspx|jsp|jspx|cgi|pl|py|rb|sh|bash|bat|cmd|exe|dll|msi|scr|ps1|vbs|wsf|jar|war|swf|hta|lnk|htaccess|htpasswd)(\\.|$)",
  "i",
);

/** Don't trust the browser's Content-Type: check the file's real first bytes. */
export function matchesMagicBytes(type: string, b: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  switch (type) {
    case "application/pdf": return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case "image/jpeg": return starts(0xff, 0xd8, 0xff);
    case "image/png": return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/webp": // RIFF....WEBP
      return starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
    default: return false;
  }
}

/** File NAME rules: real extension must match the declared type, no dangerous extension anywhere, no path tricks. Returns an error or null. */
export function checkUploadName(name: string, type: string): string | null {
  if (!name || name.length > 200) return "Invalid file name.";
  if (/[\u0000-\u001F\u007F/\\]/.test(name)) return "Invalid file name.";
  if (BLOCKED_EXT.test(name)) return "This file type is not allowed.";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (!(EXT_BY_TYPE[type as Allowed] ?? []).includes(ext)) return "The file extension does not match the file type.";
  return null;
}

/**
 * Content scan: rejects PHP / script / HTML / SVG payloads hidden inside an "image" (polyglot files)
 * and active content (JavaScript, auto-launch, embedded files) inside a PDF.
 * Baseline defence — files are also stored in a PRIVATE bucket and never served inline.
 */
export function scanUploadContent(type: string, bytes: Uint8Array): string | null {
  const s = Buffer.from(bytes).toString("latin1");
  if (/<\?php|<\?=|<%[=@]?\s*(?:import|page|response|eval)/i.test(s)) return "The file contains code and was rejected.";
  if (type === "application/pdf") {
    if (/\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|SubmitForm|ImportData)\b/.test(s)) return "PDFs with scripts, forms or embedded files are not allowed.";
    return null;
  }
  if (/<\s*script|<\s*\/\s*script|<\s*(?:html|svg|iframe|object|embed|body|meta|link)\b|javascript:/i.test(s)) return "The file contains code and was rejected.";
  return null;
}

/** Stored / displayed name: safe characters only, extension forced from the verified type. */
export function safeUploadName(name: string, type: string): string {
  const ext = EXT_BY_TYPE[type as Allowed]?.[0] ?? "bin";
  const base = name.replace(/\.[^.]*$/, "").replace(/[^\w\- ]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 100) || "file";
  return `${base}.${ext}`;
}

export const safeFileName = (name: string) => name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
