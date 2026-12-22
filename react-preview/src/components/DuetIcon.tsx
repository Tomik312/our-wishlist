const shapes = {
  calendar:"M4 6h16v15H4zM4 11h16M8 3v5m8-5v5",
  menu: "M3 8h18M3 15.5h12.5", share: "M7.2 10H5v10h14V10h-2.2M12 14V3m-4 4 4-4 4 4",
  search: "M16.1 16.1l4.8 4.8M16.9 10.3a6.6 6.6 0 1 1-13.2 0 6.6 6.6 0 0 1 13.2 0Z",
  plus: "M12 4.5v15M4.5 12h15", arrow: "M4 12h15m-5.8-5.8L19 12l-5.8 5.8", chevron: "M9 5.8l6.3 6.2L9 18.2",
  shuffle: "M3 6h2c5 0 7 12 12 12h4m-3-3 3 3-3 3M3 18h2c2 0 3.5-2 5-4.5M14 8.5c1-1.6 2-2.5 4-2.5h3m-3-3 3 3-3 3",
  pencil: "M4 20l4.7-1 11-11a1.8 1.8 0 0 0 0-2.5l-1.5-1.4a1.8 1.8 0 0 0-2.5 0l-11 11L4 20ZM14.3 6.3l3.6 3.6",
  ellipsis: "M5 12h.1M12 12h.1M19 12h.1", check: "M5 12l4.4 4.4L19 7",
  close: "M6 6l12 12M18 6 6 18", link: "M10 14a4 4 0 0 0 6 0l3.2-3.2a4 4 0 0 0-5.7-5.7L11.8 7M14 10a4 4 0 0 0-6 0L4.8 13.2a4 4 0 0 0 5.7 5.7l1.7-1.7",
  copy: "M8 8h12v12H8ZM16 8V4H4v12h4", external: "M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5", trash: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7",
  heartPlus: "M20.2 5.2a5.15 5.15 0 0 0-7.3 0l-.9.9-.9-.9a5.15 5.15 0 0 0-7.3 7.3l7.6 7.5a.85.85 0 0 0 1.2 0l7.6-7.5a5.15 5.15 0 0 0 0-7.3ZM12 8.4v5.5m-2.75-2.75h5.5",
  heart: "M12 20s-8-4.9-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.1-8 10-8 10Z",
  flag: "M5 21V4m0 1c3-3 6 3 10 1l4-1v11l-4 1c-4 2-7-4-10-1", clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  sliders: "M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M10 15v6", home: "M3 11l9-8 9 8v9h-6v-6H9v6H3Z",
  users: "M15.5 20v-3a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v3h12.5M13 7.7a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 0 1 7.4 0ZM16 4.5a3.4 3.4 0 0 1 0 6.4M17 13.5A4 4 0 0 1 21 17v3",
  sun: "M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  moon: "M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z", help: "M9.3 8a3 3 0 1 1 5 2.3c-1.7 1.2-2.3 1.7-2.3 3.2M12 17h.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z", mail: "M3 5h18v14H3Zm0 1 9 7 9-7",
  leaf: "M4 16.5C4.5 11 7.7 7.5 13 5.6c0 6-3.5 9.5-9 10.9Zm1.2.4c4.8-.2 9-2.7 12-7.3 1.8 6.1-.9 11.2-6.9 11.1-2.2 0-4-1.2-5.1-3.8Z"
};
export function DuetIcon({ name, size = 24 }: { name: keyof typeof shapes; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={name === "leaf" ? "currentColor" : "none"}>
    <path d={shapes[name]} stroke={name === "leaf" ? "none" : "currentColor"} strokeWidth={name === "ellipsis" ? "2.8" : "1.7"} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
