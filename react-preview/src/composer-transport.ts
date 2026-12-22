type Save = (title: string, url: string, description: string, priority: string, category?: string, plannedFor?: string) => Promise<boolean>;
let saveWish: Save | undefined;
export const bindWishComposer = (save: Save) => { saveWish = save; };
export const submitNewWish: Save = (title, url, description, priority, category, plannedFor) =>
  saveWish?.(title, url, description, priority, category, plannedFor) ?? Promise.resolve(false);

// Read at interaction time; a Realtime update can arrive while a suggestion is open.
export interface IdeaContext { session: number; titles: string[] }
let readIdeas: (() => IdeaContext) | undefined;
let useIdea: ((title: string, session: number) => string | null) | undefined;
export function bindWishIdeas(read: () => IdeaContext, prepare: (title: string, session: number) => string | null) {
  readIdeas = read; useIdea = prepare;
}
export const readIdeaContext = () => readIdeas?.();
export const prepareIdeaDraft = (title: string, session: number) =>
  useIdea ? useIdea(title, session) : "Попробуй ещё раз после загрузки приложения.";
