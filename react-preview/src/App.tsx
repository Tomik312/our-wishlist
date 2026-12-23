import { Toast } from "./components/SystemMessages";
import { AppShell } from "./components/AppShell";
import { Onboarding } from "./components/Onboarding";

export function App() {
  return (
    <>
      <AppShell />
      <Onboarding />
      <Toast />
    </>
  );
}
