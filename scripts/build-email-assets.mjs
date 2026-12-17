import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";
const art = {
  banner: "M15 14H51L24 49H51M15 49L42 14",
  verify: "M32 6L54 15V29Q54 46 32 58Q10 46 10 29V15ZM20 31L28 39L44 23",
  reset: "M35 29A15 15 0 1 0 29 35L51 57L58 50L53 45L57 41Z M17 18L19 20",
  clock: "M32 6A26 26 0 1 0 32.01 6M32 17V33L44 39",
  receipt: "M14 7H50V57L41 51L32 57L23 51L14 57ZM23 21H41M23 32H35",
  vps: "M17 34Q29 8 56 8Q56 35 30 47ZM22 23H12L6 35H16M41 42V52L29 58V48M16 47L8 55M39 22L41 24",
};
for (const [id, path] of Object.entries(art)) {
  const w = id === "banner" ? 600 : 80;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="160" viewBox="0 0 ${w} 80">
<defs><linearGradient id="g"><stop stop-color="#39227e"/><stop offset="1" stop-color="#8854ea"/></linearGradient></defs>
<rect width="100%" height="80" rx="18" fill="url(#g)"/>
<path transform="translate(8 8)" d="${path}" stroke="#fff1cf" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
${w > 80 ? '<text x="86" y="53" fill="white" font-family="DejaVu Sans" font-size="36" font-weight="bold">Zeta VNC</text><path d="M382 80L455 0H509L436 80ZM464 80L537 0H591L518 80Z" fill="#ff9879"/><circle cx="585" cy="73" r="22" fill="#ffdb91"/>' : ""}</svg>`;
  const png = new Resvg(svg).render().asPng();
  if (png.length >= 100000) throw Error(id);
  writeFileSync("frontend/public/email/" + id + "-v1.png", png);
}
