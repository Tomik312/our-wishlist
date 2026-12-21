type Save = (title: string, url: string, description: string, priority: string) => Promise<boolean>;
let saveWish: Save | undefined;
export const bindWishComposer = (save: Save) => { saveWish = save; };
export const submitNewWish: Save = (title, url, description, priority) =>
  saveWish?.(title, url, description, priority) ?? Promise.resolve(false);
