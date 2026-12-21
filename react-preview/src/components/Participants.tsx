import { useState } from "react";
import { renderInRegion } from "./renderInRegion";

type Profile = { user_id: string; display_name?: string; photo_url?: string };

function Participant({ profile, online }: { profile: Profile; online: boolean }) {
  const [unavailablePhoto, setUnavailablePhoto] = useState<string>();
  const initials = (profile.display_name || "У").trim().split(" ").filter(Boolean).slice(0, 2)
    .map(part => part[0] || "").join("").toUpperCase() || "💗";
  return <div className="home-participant">
    <div className="home-participant-avatar">
      {profile.photo_url && profile.photo_url !== unavailablePhoto
        ? <img src={profile.photo_url} alt="" referrerPolicy="no-referrer" onError={() => setUnavailablePhoto(profile.photo_url)} />
        : initials}
    </div>
    <div className="home-participant-info">
      <div className="home-participant-name">{profile.display_name || "Участник"}</div>
      <div className={"home-participant-state" + (online ? " online" : "")}>{online ? "● Сейчас онлайн" : "Не в приложении"}</div>
    </div>
  </div>;
}

export function paintParticipants(host: HTMLElement, profiles: Profile[], online: Set<string>) {
  renderInRegion(host, profiles.length
    ? <>{profiles.map(profile => <Participant key={profile.user_id} profile={profile} online={online.has(profile.user_id)} />)}</>
    : <div className="home-presence-empty">Участники появятся после подключения общего списка</div>);
}
