import { mkdir, readFile, writeFile } from "node:fs/promises";
import { render, renderListLoading, renderListError, renderParticipants } from "../react-preview/bridge/wishes.mjs";

import { navigate } from "../react-preview/bridge/navigation.mjs";

import { dashboard } from "../react-preview/bridge/dashboard.mjs";

import { updateConnectionUI, bindConnection, adaptConnection } from "../react-preview/bridge/connection.mjs";

import { adaptExperience } from "../react-preview/bridge/experience.mjs";

const source = await readFile(new URL("../index.html", import.meta.url), "utf8");
const styles = source.match(/<style>([\s\S]*?)<\/style>/)?.[1];
const scripts = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (!styles || scripts.length !== 1) throw new Error("Unexpected legacy entry point structure");
const directory = new URL("../react-preview/src/generated/", import.meta.url);
await mkdir(directory, { recursive: true });
let controller = scripts[0][1].replace(/\r\n/g, "\n");
for (const [start, end, replacement] of [
  ["function setAppView(", "if (sidebarToggle) sidebarToggle.addEventListener", navigate],
  ["function renderListLoading(", "function renderListError(", renderListLoading],
  ["function renderListError(", "function updateConnectionUI(", renderListError],
  ["function updateConnectionUI(", 'const homeAction = $("homeWishAction");', updateConnectionUI],
  ['const homeAction = $("homeWishAction");', "function sparkleAt(", dashboard],
  ["function render()", "async function ensureSignedIn()", render],
  ['elements.addWishDisclosure.addEventListener("toggle"', 'elements.create.addEventListener("click", createRoom);', "      bindWishComposer(addWish);"],
  ['elements.create.addEventListener("click", createRoom);', "function buildInviteMessage(", bindConnection],
  ["function renderParticipants()", "async function notifyRoom(", renderParticipants]
]) {
  const offset = controller.indexOf("      " + start);
  const stop = controller.indexOf("      " + end, offset + 1);
  if (offset < 0 || stop < 0) throw new Error("Cannot identify React migration boundary: " + start);
  controller = controller.slice(0, offset) + replacement.trimEnd().replace(/^\n/, "") + "\n\n" + controller.slice(stop);
}
controller = adaptExperience(adaptConnection(controller));
const imports = 'import { paintWishList } from "../components/WishList";\n' +
  'import { paintParticipants } from "../components/Participants";\n' +
  'import { selectScreen, bindScreenNavigation } from "../navigation";\n' +
  'import { bindSupportTransport } from "../support-transport";\n' +
  'import { bindDashboard, updateDashboard } from "../dashboard";\n' +
  'import { bindWishComposer } from "../composer-transport";\n' +
  'import { updateRoomUi, bindRoomActions } from "../room-ui";\n' +
  'import { bindExperience, updateExperience, updateCoach } from "../experience";\n';
await Promise.all([
  writeFile(new URL("app.css", directory), styles + "\n#react-root { display: contents; }\n"),
  writeFile(new URL("controller.js", directory), imports + controller + "\n")
]);
