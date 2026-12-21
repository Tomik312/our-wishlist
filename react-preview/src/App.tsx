import { Toast } from "./components/SystemMessages";
import { AmbientGarden } from "./components/AmbientGarden";
import { AppShell } from "./components/AppShell";
import { Onboarding } from "./components/Onboarding";

export function App() {
  return (
    <>
      <AmbientGarden />
      <AppShell />
      <Onboarding />
      <div className={"sparkle-layer"} id={"sparkleLayer"} aria-hidden={"true"} />
      <Toast />
    </>
  );
}
