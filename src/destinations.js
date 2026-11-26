// Where each door leads. All four are separate repos with live sites:
//   The Garrison Tavern -> Gilded Minstrels   github.com/jakecush1/3js-interactive-tavern
//   音楽アパート         -> Bedroom Studio     github.com/jakecush1/bedroom-studio
//   Made North          -> handmade store     github.com/jakecush1/online-store-template
//   Dancing Thunes      -> 3D dance party     github.com/jakecush1/thunes
// To point a door at a local dev server instead, set VITE_TAVERN_URL / VITE_STUDIO_URL /
// VITE_ARTISAN_URL / VITE_CLUB_URL in .env.local.
const env = import.meta.env;

export const DESTINATIONS = {
  tavern: {
    id: "tavern",
    name: "The Garrison Tavern",
    blurb: "Gilded Minstrels · a candlelit band tavern",
    url: env.VITE_TAVERN_URL || "https://sideproj.ca/",
    accent: "#e8b45a",
  },
  artisan: {
    id: "artisan",
    name: "Made North",
    blurb: "Handmade goods · made to order by a makers' collective",
    url: env.VITE_ARTISAN_URL || "https://north-made-store.vercel.app/",
    accent: "#9fd08a",
  },
  club: {
    id: "club",
    name: "Dancing Thunes",
    blurb: "The Thunes · a 3D dance party you direct",
    url: env.VITE_CLUB_URL || "https://thunes-nine.vercel.app/",
    accent: "#9b8cff",
  },
  studio: {
    id: "studio",
    name: "音楽アパート · Room 808",
    blurb: "Bedroom Studio · lofi machines after midnight",
    url: env.VITE_STUDIO_URL || "https://bedroom-studio-three.vercel.app/",
    accent: "#ff6fcf",
  },
};
