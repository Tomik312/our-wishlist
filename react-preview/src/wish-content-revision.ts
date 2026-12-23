// Opaque server-owned tokens; never compare wish content through a query URL.
type Content = { text: string; description?: string | null };
type VersionedContent = Content & { content_revision?: string | null };
export function validContentRevision(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
export function missingContentRevision(error?: {code?:string;message?:string}|null) {
  return !!error && ["42703","PGRST204"].includes(error.code ?? "") && /\bcontent_revision\b/i.test(error.message ?? "");
}
export function changedContent(opened: Content, desired: Content) {
  return ["text","description"].some(k => (opened[k as keyof Content] ?? "") !== (desired[k as keyof Content] ?? ""));
}
export function rebaseContent(opened: Content, desired: Content, current: VersionedContent) {
  if (!validContentRevision(current.content_revision)) return null;
  // Do not turn untouched old fields into writes when explicitly rebasing a draft.
  return {
    baseline:{ text:current.text, description:current.description ?? "", content_revision:current.content_revision },
    draft:{
      text:desired.text === opened.text ? current.text : desired.text,
      description:(desired.description ?? "") === (opened.description ?? "") ? current.description ?? "" : desired.description ?? ""
    }
  };
}
export function isContentAck(row: unknown, id: string, room: string, previous: string) {
  if (!row || typeof row !== "object") return false;
  const r=row as Record<string,unknown>;
  return r.id===id && r.room_id===room && validContentRevision(r.content_revision) && r.content_revision!==previous;
}
