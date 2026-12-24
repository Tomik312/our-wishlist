import { experienceAction, useExperience } from "../experience";
import { DuetIcon } from "./DuetIcon";

const stepMarks = ["leaf", "users", "heartPlus", "flag", "check"] as const;

export function Onboarding() {
  const { coach } = useExperience();
  const stepCount = coach.total - 1;
  const last = coach.index === stepCount;
  const finishLabel = coach.finishTarget === "connection" ? "Подключить список"
    : coach.finishTarget === "wishes" ? "К желаниям" : "Готово";
  return <div className="onboarding-overlay is-intro" id="onboardingOverlay" data-shows-add={coach.open && coach.index === 2 ? "" : undefined} hidden={!coach.open} aria-hidden={!coach.open}>
    <div className="onboarding-dim" aria-hidden="true" />
    <div className="onboarding-spotlight" id="onboardingSpotlight" aria-hidden="true" />
    <section className="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboardingTitle" aria-describedby="onboardingDescription">
      <div className="onboarding-announcement" role="status" aria-atomic="true">
        {coach.open && coach.index > 0 ? `Шаг ${coach.index} из ${coach.total - 1}. ${coach.title}` : ""}
      </div>
      <div className="onboarding-card-body">
        <div className="onboarding-card-top">
          <div className="duet-guidance-label">
            <span className="onboarding-illustration" id="onboardingIcon" aria-hidden="true">
              <DuetIcon name={stepMarks[coach.index] ?? "leaf"} size={20} />
            </span>
            <p className="onboarding-kicker" id="onboardingKicker">{coach.kicker}</p>
          </div>
          <button className="onboarding-close" id="onboardingClose" type="button" aria-label="Закрыть обучение" onClick={() => experienceAction("finish")}>
            <DuetIcon name="close" size={18} />
          </button>
        </div>
        <h2 id="onboardingTitle">{coach.title}</h2>
        <p className="onboarding-description" id="onboardingDescription">{coach.description}</p>
        <div className="onboarding-progress-row">
          <span className="onboarding-counter" id="onboardingCounter">
            {coach.index === 0 ? `${stepCount} шага` : `Шаг ${coach.index} из ${stepCount}`}
          </span>
          <progress id="onboardingProgress" max={stepCount} value={coach.index} aria-hidden="true" />
        </div>
      </div>
      <div className="onboarding-footer">
        <button className="onboarding-skip" id="onboardingSkip" type="button" hidden={last} onClick={() => experienceAction("finish")}>Пропустить</button>
        <div className="onboarding-footer-actions">
          <button className="onboarding-back" id="onboardingBack" type="button" hidden={!coach.index} onClick={() => experienceAction("back")}>Назад</button>
          <button className="onboarding-next" id="onboardingNext" type="button" onClick={() => experienceAction("next")}>
            {last ? finishLabel : "Далее"}<DuetIcon name={last ? "check" : "arrow"} size={17} />
          </button>
        </div>
      </div>
    </section>
  </div>;
}
