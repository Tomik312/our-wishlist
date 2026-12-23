import { useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useHomeRoomPhase, runRoomAction } from "../room-ui";
import { useOffline } from "../experience";
import { openSharedAccess } from "../navigation";
import { DuetIcon } from "./DuetIcon";
import { renderInRegion } from "./renderInRegion";

type Profile = { user_id: string; display_name?: string; photo_url?: string };

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
function firstInitial(part: string) {
  // The iterator fallback consumes a Unicode code point, never half a surrogate pair.
  const initial = graphemes?.segment(part)[Symbol.iterator]().next().value?.segment ?? part[Symbol.iterator]().next().value ?? "";
  return /^[\uD800-\uDFFF]$/u.test(initial) ? "" : initial;
}

function Participant({ profile, online, known }: { profile: Profile; online: boolean; known: boolean }) {
  const [unavailablePhoto, setUnavailablePhoto] = useState<string>();
  const name = profile.display_name?.trim() || "Участник";
  const parts = name.split(/\s+/u).slice(0, 2);
  const initials = parts.map(firstInitial).join("").toUpperCase() || "У";
  return <div className="home-participant">
    <div className="home-participant-avatar" aria-hidden="true" data-initials={parts.length}>
      {profile.photo_url && profile.photo_url !== unavailablePhoto
        ? <img src={profile.photo_url} alt="" referrerPolicy="no-referrer" onError={() => setUnavailablePhoto(profile.photo_url)} />
        : initials}
    </div>
    <div className="home-participant-info">
      <div className="home-participant-name">{name}</div>
      <div className={"home-participant-state" + (online ? " online" : "")}>{online ? "● Сейчас онлайн" : known ? "Не в приложении" : "Статус недоступен"}</div>
    </div>
  </div>;
}

function EmptyPair({ connected = false }: { connected?: boolean }) {
  const phase = useHomeRoomPhase(), offline = useOffline();
  if (phase === "loading") return <p className="duet-pair-notice" role="status">Проверяем подключение…</p>;
  if (phase === "error") return <div className="duet-empty-pair"><span>Не удалось открыть список.</span>
    <button type="button" onClick={openSharedAccess}>Проверить подключение<DuetIcon name="arrow" size={15}/></button></div>;
  if (connected || phase === "connected") return <div className="duet-empty-pair"><span>Профили участников пока недоступны</span>
    <button type="button" onClick={openSharedAccess}>Общий доступ<DuetIcon name="arrow" size={15}/></button></div>;
  return <div className="duet-start">
    <p>Что хотите сделать вдвоём?</p>
    <span>Сохраняйте идеи в одном списке и отмечайте то, что уже сбылось.</span>
    <div className="duet-start-actions">
      <button type="button" className="duet-start-primary" disabled={offline} onClick={() => {
        openSharedAccess(); runRoomAction("create");
      }}>Создать список<DuetIcon name="arrow" size={16}/></button>
      <button type="button" onClick={() => {
        openSharedAccess(); document.getElementById("inviteInput")?.focus();
      }}>У меня есть код</button>
    </div>
    {offline && <small>Для создания списка нужен интернет.</small>}
  </div>;
}

// Home has one React owner from its loading state through room changes.
// The controller sends snapshots instead of mounting a competing root over the placeholder.
type HomePairSnapshot = { profiles: Profile[]; online:Set<string>; known:boolean; connected:boolean };
let homePair: HomePairSnapshot = { profiles:[], online:new Set(), known:false, connected:false };
const pairListeners = new Set<() => void>();
function subscribePair(notify:() => void) { pairListeners.add(notify); return () => { pairListeners.delete(notify); }; }
const readPair = () => homePair;
export function HomeParticipants() {
  const {profiles, online, known, connected} = useSyncExternalStore(subscribePair, readPair);
  return profiles.length ? <>
    {profiles.slice(0, 2).map(profile => <Participant key={profile.user_id} profile={profile} online={online.has(profile.user_id)} known={known} />)}
    {profiles.length === 1 && <button className="duet-invite" type="button" onClick={openSharedAccess}><span aria-hidden="true"><DuetIcon name="plus" size={23} /></span>Пригласить</button>}
  </> : <EmptyPair connected={connected} />;
}

export function paintParticipants(host: HTMLElement, profiles: Profile[], online: Set<string>, known: boolean, connected: boolean) {
  if (host.id === "homeParticipantList") {
    homePair = {profiles,online,known,connected};
    flushSync(()=>pairListeners.forEach(notify=>notify()));
    return;
  }
  renderInRegion(host, profiles.length
    ? <>{profiles.map(profile => <Participant key={profile.user_id} profile={profile} online={online.has(profile.user_id)} known={known} />)}</>
    : <div className="home-presence-empty">{connected ? "Профили участников пока недоступны." : "Здесь появятся участники общего списка."}</div>);
}
