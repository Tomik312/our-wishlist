const shapes = {
  menu: "M3 8h18M3 15.5h12.5", share: "M7.2 10H5v10h14V10h-2.2M12 14V3m-4 4 4-4 4 4",
  search: "M16.1 16.1l4.8 4.8M16.9 10.3a6.6 6.6 0 1 1-13.2 0 6.6 6.6 0 0 1 13.2 0Z",
  plus: "M12 4.5v15M4.5 12h15", arrow: "M4 12h15m-5.8-5.8L19 12l-5.8 5.8", chevron: "M9 5.8l6.3 6.2L9 18.2",
  pencil: "M4 20l4.7-1 11-11a1.8 1.8 0 0 0 0-2.5l-1.5-1.4a1.8 1.8 0 0 0-2.5 0l-11 11L4 20ZM14.3 6.3l3.6 3.6",
  leaf: "M4 16.5C4.5 11 7.7 7.5 13 5.6c0 6-3.5 9.5-9 10.9Zm1.2.4c4.8-.2 9-2.7 12-7.3 1.8 6.1-.9 11.2-6.9 11.1-2.2 0-4-1.2-5.1-3.8Z"
};
export function DuetIcon({ name, size = 24 }: { name: keyof typeof shapes; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={name === "leaf" ? "currentColor" : "none"}>
    <path d={shapes[name]} stroke={name === "leaf" ? "none" : "currentColor"} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
