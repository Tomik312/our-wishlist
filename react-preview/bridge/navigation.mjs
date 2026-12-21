export const navigate = String.raw`
      function setAppView(viewName) {
        if (!appViews[viewName]) return;
        selectScreen(viewName);
        closeAppSidebar();
        syncAmbientMotion();
        window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }

      bindScreenNavigation(setAppView);
      bindSupportTransport(async (topic, message) => {
        await ensureSignedIn();
        await registerTelegramProfile();
        const result = await apiCall("support", { topic, message });
        if (!result?.sent) throw new Error("Delivery not confirmed");
      });`;
