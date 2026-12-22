import type { CategoryId } from "../wish-categories";
import type { ReactNode } from "react";

// Tiny vector bookplates, shared by category. No external images, requests or private photo URLs.
const motifs: Record<CategoryId | "wish" | "heart" | "done", ReactNode> = {
  outdoors: <><circle cx="87" cy="27" r="13" fill="currentColor" stroke="none"/><path d="M7 68c14-7 25-27 39-27s29 23 43 23 24-11 38-15m-118 26c25-8 35-20 49-20s20 13 40 14m-71-41h12m-5-4v8"/></>,
  travel: <><path d="m18 58 47-13 22-24 8-2-9 24 24 6-1 5-30 2-17 13-6 1 7-14-26 6z"/><path opacity=".6" strokeDasharray="2 5" d="M5 72c8 2 17 1 24-3m61-34c12-12 25-13 38-14"/></>,
  culture: <g transform="rotate(-12 68 45)"><path d="M27 27h73v11a8 8 0 0 0 0 16v11H27V54a8 8 0 0 0 0-16Zm52 1v6m0 7v7m0 7v8M40 43h25m-25 8h16"/></g>,
  food: <><path d="M38 43h48v10c0 11-10 18-24 18s-24-7-24-18Zm48 1h7a8 8 0 0 1 0 16h-9M29 73h71M52 34c-7-9 6-9 0-19m14 19c-7-9 6-9 0-19"/><path opacity=".55" d="m103 25 3-5 3 5-3 5z"/></>,
  creative: <><path d="M40 62c-4-3-7-1-8 2s-1 6-5 8c14 2 20-5 13-10Zm0 0 32-37c3-4 9-5 11-2 2 2 2 5-1 8L44 65m22-29 6 6M66 70c9 2 16-6 25-5"/><path d="m92 35 2-5 3 5 5 2-5 2-3 5-2-5-5-2z"/></>,
  things: <><path d="M38 39h48l4 33H34Zm13 3V32a11 11 0 0 1 22 0v10m-20 8c5 7 11 10 18 2"/><path d="m99 24 2-5 2 5 5 2-5 2-2 5-2-5-5-2z"/></>,
  heart: <><path d="M65 70S35 52 35 37c0-15 20-19 30-3 10-16 30-12 30 3 0 15-30 33-30 33Z"/><path d="m102 20 2-6 2 6 6 2-6 2-2 6-2-6-6-2zM21 57l4-3"/></>,
  wish: <><path d="m30 33 67 5-3 34-67-5Zm0 0 31 25L97 38M27 67l22-16m45 21L76 54"/><path d="m76 22 2-6 2 6 6 2-6 2-2 6-2-6-6-2z"/></>,
  done: <><path d="M65 21c7 0 10 4 15 7s12 3 13 10-4 11-5 16 0 11-7 14-13-1-18-1-12 2-17-2-3-9-5-15-8-10-6-16 9-7 14-10 9-7 16-7Z"/><path d="m49 45 10 9 19-21"/></>
};
export function WishCover({ category, priority, done }: { category: CategoryId | null; priority: number; done: boolean }) {
  return <span aria-hidden="true" className="duet-cover">
    <svg viewBox="0 0 128 86" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">{motifs[category ?? (done ? "done" : priority === 3 ? "heart" : "wish")]}</svg>
  </span>;
}
