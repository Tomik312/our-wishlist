export function adaptExperience(controller) {
  function patch(pattern, replacement) {
    if (!pattern.test(controller)) throw new Error("Cannot identify React settings boundary: " + pattern);
    controller = controller.replace(pattern, replacement);
  }
  patch(/        if \(themeToggle\) \{[\s\S]*?if \(themeToggleIcon\) themeToggleIcon.textContent = isDark \? "☼" : "☾";/,
    "        updateExperience({ dark: isDark });");
  patch(/      if \(themeToggle\) \{\n        themeToggle.addEventListener\("click", \(\) => \{([\s\S]*?)\n        \}\);\n      \}/,
    "      bindExperience(\"theme\", () => {$1\n      });");
  patch(/        onboarding\.icon\.textContent = step\.icon;[\s\S]*?(?=        let description = step\.description;)/, "");
  patch(/        onboarding\.description\.textContent = description;[\s\S]*?\n        \}\);/,
    "        updateCoach({ index: onboardingStepIndex, total: onboardingSteps.length, icon: step.icon, kicker: step.kicker, title: step.title, description });");
  patch(/        onboarding\.root\.hidden = true;\n        onboarding\.root\.setAttribute\("aria-hidden", "true"\);/, "        updateCoach({ open: false });");
  patch(/        onboarding\.root\.hidden = false;\n        onboarding\.root\.setAttribute\("aria-hidden", "false"\);/, "        updateCoach({ open: true });");
  patch(/onboarding\.replay\.addEventListener\("click", openOnboarding\);/, 'bindExperience("replay", openOnboarding);');
  patch(/onboarding\.next\.addEventListener\("click",/, 'bindExperience("next",');
  patch(/onboarding\.back\.addEventListener\("click",/, 'bindExperience("back",');
  patch(/onboarding\.skip\.addEventListener\("click", finishOnboarding\);\s*onboarding\.close\.addEventListener\("click", finishOnboarding\);/,
    'bindExperience("finish", finishOnboarding);');
  patch(/        elements\.toast\.textContent = message;[\s\S]*?toastTimer = setTimeout\(\(\) => elements\.toast\.classList\.remove\("show"\), 2200\);/,
    '        updateExperience({ toast: message, toastVisible: true });\n        clearTimeout(toastTimer);\n        toastTimer = setTimeout(() => updateExperience({ toastVisible: false }), 2200);');
  patch(/        if \(!elements\.networkStatus\) return;[\s\S]*?elements\.networkStatus\.textContent = offline\s*\? "[^"]+"\s*: "";/,
    "        updateExperience({ offline: navigator.onLine === false });");
  return controller;
}
