export const codes = ["heart", "celebrate", "sparkles"] as const;
export type Code = (typeof codes)[number];
export type Comment = { id: string; body: string; created_at: string; revision: number; mine: boolean };
export type Reaction = { code: Code; total: number; mine: boolean };
export type Page = { thread: string | null; comments: Comment[]; reactions: Reaction[] };
export type Command = { kind:"comment"; id:string; body:string } | { kind:"reaction"; value:Code|null };
export type Result = "saved" | "removed" | "invalid" | "limit" | "conflict" | "unavailable";
export interface DiscussionPort {
  page():Promise<Page>; open():Promise<string>; run(thread:string, command:Command):Promise<Result>;
}

export class AccessLost extends Error {}
