const paths = {
  page: "M6 3h8l4 4v14H6z M13 3v5h5 M9 12h6 M9 16h5",
  review: "M4 4h16v13H9l-5 4z M8 9h8 M8 12h5",
  note: "M4 4h16v13H9l-5 4z M9 10h6 M12 7v6",
  link: "M9 15l6-6 M8 11l-2 2a4 4 0 0 0 6 6l3-3 M16 13l2-2a4 4 0 0 0-6-6L9 8",
  scan: "M3 8V4h4 M17 4h4v4 M3 16v4h4 M21 16v4h-4 M7 12h10 M7 9h6 M7 15h8",
  edit: "M4 20l1-5L16 4q1-1 2 0l2 2q1 1 0 2L9 19z M14 6l4 4 M13 20h7",
  save: "M4 4h13l3 3v13H4z M8 4v6h8V4 M8 20v-6h8v6",
  outline: "M4 6h1 M9 6h11 M4 12h1 M9 12h11 M4 18h1 M9 18h11",
  focus: "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5",
  side: "M3 4h18v16H3z M14 4v16",
  code: "M7 6l-5 6 5 6 M17 6l5 6-5 6 M14 4l-4 16",
  chevron:"M7 10l5 5 5-5",
};
export function ManuscriptIcon({name}:{name:keyof typeof paths}) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
