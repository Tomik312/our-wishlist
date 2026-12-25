import { openWishComposer } from "./open-wish-composer";
import { indicateConfirmedWish } from "./completion-feedback";
import { prepareWishShift } from "./wish-row-motion";
import { retainWishCheckFocus } from "./wish-row-focus";
import {trash,trashBuild,trashMovesEnabled,bindTrash} from "./trash-rollout";
import { planBuild,hasPlans,setPlanAvailability } from "./plan-rollout";
import { isPlanDay,missingPlanColumn } from "./wish-plans";
import { paintPlans } from "./components/WishPlans";
import {priceReleaseEnabled, hasPrices, setPriceAvailability} from "./price-rollout";
import {isWishPrice,missingPriceColumn} from "./wish-price";
import { categoryReleaseEnabled, hasCategories, setCategoryAvailability } from "./category-rollout";
import { categoryLabel, normalizeCategory, legacyWishColumns, categoryWishColumns, missingCategoryColumn } from "./wish-categories";
import { normalizeWishUrl } from "./wish-url";
import { planWishEdit } from "./wish-edit";
import { normalizeWishIdeaTitle } from "./wish-ideas";
import { keepFocusedWishFieldVisible } from "./keyboard-viewport";
import { paintWishList } from "./components/WishList";
import { paintParticipants } from "./components/Participants";
import { selectScreen, bindScreenNavigation } from "./navigation";
import { bindSupportTransport } from "./support-transport";
import { bindMemories, notifyMemories } from "./wish-memories";
import { bindDashboard, updateDashboard } from "./dashboard";
import { bindWishComposer, bindWishIdeas } from "./composer-transport";
import { offerInvite } from "./room-invite";
import { updateRoomUi, bindRoomActions } from "./room-ui";
import { bindExperience, updateExperience, updateCoach } from "./experience";
import { compareWishes, summarizeWishes } from "./wish-order";
import { readWishSnapshot, sameWishSnapshot, resolveWishChange } from "./wish-sync";
import { createWishSearchMatcher, wishMatchesSearch } from "./wish-search";

// The explicit marker is injected only by the isolated Staging entry. A malformed
// or null marker must never fall back to the original production client.
const strictStageRequested = Object.prototype.hasOwnProperty.call(window, "__OWL_STRICT_STAGE__");
const strictStageUrl = "https://sjdypwutolbovmjkmcas.supabase.co";
let strictControllerStarted = false;

// STRICT_SNAPSHOT_PARSER_START
function parseStrictRoomSnapshot(value, requestedRoomId) {
  if (value?.status === "denied") return { kind: "denied" };
  if (value?.status !== "allowed" || value.roomId !== requestedRoomId || !Array.isArray(value.items) || value.items.length > 500) return { kind: "unavailable" };
  const ids = new Set();
  for (const row of value.items) {
    if (!row || typeof row.id !== "string" || !row.id || row.room_id !== requestedRoomId || ids.has(row.id)) return { kind: "unavailable" };
    ids.add(row.id);
  }
  return { kind: "allowed", items: value.items };
}
// STRICT_SNAPSHOT_PARSER_END

export function startProtectedController(context) {
  const config = window.__OWL_STRICT_STAGE__;
  if (!strictStageRequested || config?.environment !== "staging" || config.supabaseUrl !== strictStageUrl ||
      context?.stageUrl !== strictStageUrl || context.supabaseClient?.supabaseUrl !== strictStageUrl ||
      !context.session?.user?.id || !context.lease?.signal || typeof context.lease.isCurrent !== "function" ||
      !context.lease.isCurrent() || context.lease.signal.aborted || typeof context.onAccessLost !== "function") {
    throw new Error("Strict Staging controller unavailable");
  }
  // The PR155 UI has shared external stores and legacy global listeners. Never
  // mount a second protected controller in this page lifetime: gate must reload
  // after revocation before mounting another authorized application.
  if (strictControllerStarted) throw new Error("Strict Staging requires a fresh page");
  strictControllerStarted = true;
  return runController(context);
}

function runController(protectedContext = null) {
      const strict = protectedContext !== null;
      let disposed = false;
      const strictCleanups = [];
      const currentAccess = () => !strict || (!disposed && !protectedContext.lease.signal.aborted && protectedContext.lease.isCurrent());
      function requireAccess() {
        if (currentAccess()) return;
        if (strict && !disposed) loseAccess();
        throw new Error("Strict Staging access unavailable");
      }
      function listen(target, type, listener, options) {
        if (!target) return;
        if (!strict) return target.addEventListener(type, listener, options);
        const guarded = function(...args) {
          if (currentAccess()) return listener.apply(this,args);
          if (!disposed) loseAccess();
        };
        target.addEventListener(type, guarded, options);
        strictCleanups.push(() => target.removeEventListener(type, guarded, options));
      }
      function listenTelegram(event, listener) {
        if (!telegram?.onEvent) return;
        if (!strict) return telegram.onEvent(event, listener);
        const guarded = (...args) => { if (currentAccess()) return listener(...args); if (!disposed) loseAccess(); };
        telegram.onEvent(event, guarded);
        strictCleanups.push(() => telegram.offEvent?.(event, guarded));
      }
      function strictSdkFacade(client) {
        // The Stage entry also constrains the SDK fetch origin + lease. Expose
        // only Data API/RPC here: no functions, no Auth mutation, no channels.
        const guard = query => new Proxy(query, {
          get(target, key) {
            if (key === "then" && typeof target.then === "function") return (resolve,reject) => {
              let pending;
              try { requireAccess(); pending = Promise.resolve(target); }
              catch (error) { pending = Promise.reject(error); }
              return pending.then(result => {
                requireAccess();
                if (result?.error && (result.error.code === "42501" || result.status === 401 || result.status === 403)) {
                  loseAccess(); throw new Error("Strict Staging access unavailable");
                }
                // No raw diagnostic responses (which may contain identifiers) in strict UI logs.
                if (result?.error) return {...result,error:Object.assign(new Error("Staging request failed"),{code:result.error.code})};
                return result;
              },() => { throw new Error("Staging request failed"); }).then(resolve,reject);
            };
            const value=Reflect.get(target,key,target);
            if (typeof value !== "function") return value;
            return (...args)=>{requireAccess();return guard(value.apply(target,args));};
          }
        });
        return {
          from(...args) { requireAccess(); return guard(client.from(...args)); },
          rpc(...args) { requireAccess(); return guard(client.rpc(...args)); }
        };
      }
      function loseAccess() {
        if (disposed || !strict) return;
        dispose();
        protectedContext.onAccessLost("unavailable");
      }

      // Настройки проекта Supabase. Publishable key предназначен для клиентского приложения.
      const SUPABASE_URL = "https://ehfwenpvztiqcvojkzun.supabase.co";
      const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_zlLdPsKQbJONYgvPWFK1hg_1q6IUP3v";
      const ROOM_STORAGE_KEY = strict ? "owl-stage-room-v1" : "our-wishlist-room-v2";
      const DISMISSED_ROOM_STORAGE_KEY = strict ? "owl-stage-dismissed-room-v1" : "our-wishlist-dismissed-room-v1";
      const STARTER_WISHES = [
        "Устроить пикник вдвоём 🧺",
        "Сходить на романтический ужин 🍝",
        "Посмотреть любимый фильм вместе 🎬",
        "Встретить красивый закат 🌅",
        "Сделать совместные фотографии 📸",
        "Приготовить или купить любимый десерт 🍰"
      ];

      const $ = id => document.getElementById(id);
      const elements = {
        list: $("wishList"), form: $("addForm"),
        input: $("wishInput"), descriptionInput: $("wishDescriptionInput"), priorityInput: $("wishPriorityInput"), wishUrlInput: $("wishUrlInput"), wishUrlDisclosure: $("wishUrlDisclosure"),
        status: $("connectionStatus"), create: $("createRoomButton"),
        inviteInput: $("inviteInput"), inviteWrap: $("inviteCodeWrap"),
        exitRoom: $("exitRoomButton"), cancelExitRoom: $("cancelExitRoomButton"),
        addWishToggle: $("addWishToggle"), addWishDisclosure: $("addWishDisclosure"),
        sidebarWishCount: $("sidebarWishCount"),
        filterSelect: $("wishFilter"),
        sortSelect: $("wishSort"),
        searchInput: $("wishSearch"), searchStatus: $("wishSearchStatus"),
        searchClear: $("wishSearchClear"),
        wishRoomHint: $("wishRoomHint")
      };
      elements.submit = elements.form.querySelector('button[type="submit"]');

      const appShell = document.querySelector(".app-shell");
      const appSidebar = $("appSidebar");
      const appMain = appShell?.querySelector(".app-main");
      const sidebarToggle = $("sidebarToggle");
      const sidebarBackdrop = $("sidebarBackdrop");
      const sidebarBreakpoint = window.matchMedia("(max-width: 760px)");
      function syncSidebarAccessibility() {
        if (!appSidebar || !appShell) return;
        const open = appShell.classList.contains("sidebar-open");
        const hiddenOnMobile = sidebarBreakpoint.matches && !open;
        appSidebar.inert = hiddenOnMobile;
        if (appMain) appMain.inert = sidebarBreakpoint.matches && open;
        if (hiddenOnMobile) appSidebar.setAttribute("aria-hidden", "true");
        else appSidebar.removeAttribute("aria-hidden");
      }
      const appViews = {
        wishes: $("viewWishes"),
        memories: $("viewMemories"),
        connection: $("viewConnection"),
        support: $("viewSupport")
      };
      function closeAppSidebar() {
        if (!appShell) return;
        const wasOpen = appShell.classList.contains("sidebar-open");
        appShell.classList.remove("sidebar-open");
        if (sidebarBackdrop) sidebarBackdrop.inert = true;
        if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", "false");
        syncSidebarAccessibility();
        if (wasOpen && sidebarBreakpoint.matches && sidebarToggle) sidebarToggle.focus({ preventScroll: true });
      }

      // Top-layer native sheets own input until they close. Never make their
      // app-main ancestor inert or steal the sheet's focus with a drawer.
      const modalSelector = window.CSS?.supports?.("selector(:modal)") === true;
      function hasModalDialog() {
        // The managed sheets mark successful native showModal() themselves;
        // their inline fallback must not block navigation on a legacy WebView.
        // The custom onboarding overlay owns the entire app via inert.
        if (appShell?.inert || document.querySelector("#addWishComposer[data-sheet-modal], .wish-trash-dialog[data-trash-modal]")) return true;
        return modalSelector && Boolean(document.querySelector("dialog:modal"));
      }

      function openAppSidebar() {
        if (!appShell || hasModalDialog()) return;
        appShell.classList.add("sidebar-open");
        if (sidebarBackdrop) sidebarBackdrop.inert = false;
        if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", "true");
        syncSidebarAccessibility();
        const currentLink = appSidebar?.querySelector('.sidebar-link[aria-current="page"]') ?? appSidebar?.querySelector(".sidebar-link");
        currentLink?.focus();
      }

      function isAppInactive() {
        return document.hidden || telegram?.isActive === false;
      }

      function setAppView(viewName) {
        if (strict && !currentAccess()) return;
        if (!appViews[viewName]) return;
        if(trashBuild && viewName!=="wishes"){trash.close();trash.dismiss();}
        selectScreen(viewName);
        closeAppSidebar();
        if (viewName === "memories") $("memoriesHeading")?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: "instant" });
      }

      bindScreenNavigation(setAppView);
      bindSupportTransport(async (topic, message) => {
        if (strict) throw new Error("Поддержка отключена на тестовом стенде");
        await ensureSignedIn();
        await registerTelegramProfile();
        const result = await apiCall("support", { topic, message });
        if (!result?.sent) throw new Error("Delivery not confirmed");
      });

      if (sidebarToggle) listen(sidebarToggle, "click", () => {
        if (appShell && appShell.classList.contains("sidebar-open")) closeAppSidebar();
        else openAppSidebar();
      });
      if (sidebarBackdrop) listen(sidebarBackdrop, "click", closeAppSidebar);

      // Mobile edge-swipe gestures: swipe right from the left edge to open,
      // swipe left from the drawer or its backdrop to close.
      function isSidebarSwipeEdge(x) {
        return x <= Math.min(64, window.innerWidth * 0.18);
      }
      let sidebarSwipeStart = null;
      let suppressSidebarClick = false;
      let suppressSidebarClickTarget = null;
      let suppressSidebarClickTimer = 0;

      function clearSuppressedSidebarClick() {
        suppressSidebarClick = false;
        suppressSidebarClickTarget = null;
        window.clearTimeout(suppressSidebarClickTimer);
      }

      // A fresh user press starts a new gesture; don't discard its click.
      listen(document, "pointerdown", clearSuppressedSidebarClick, { capture: true, passive: true });
      listen(document, "touchstart", event => {
        clearSuppressedSidebarClick();
        if (!sidebarBreakpoint.matches || hasModalDialog() || !event.touches || event.touches.length !== 1) {
          sidebarSwipeStart = null;
          return;
        }
        const touch = event.touches[0];
        const isOpen = appShell && appShell.classList.contains("sidebar-open");
        const startedInSidebar = appSidebar && appSidebar.contains(event.target);
        const startedOnBackdrop = sidebarBackdrop && sidebarBackdrop.contains(event.target);
        const mode = isOpen && (startedInSidebar || startedOnBackdrop)
          ? "close"
          : (!isOpen && !event.target?.closest?.("#homeHighlights") && isSidebarSwipeEdge(touch.clientX) ? "open" : null);
        sidebarSwipeStart = mode ? { x: touch.clientX, y: touch.clientY, mode, target: event.target } : null;
      }, { passive: true });

      listen(document, "touchmove", event => {
        if (!sidebarSwipeStart || !event.touches || event.touches.length !== 1) return;
        // A modal can open after touchstart; cancel the candidate completely.
        if (hasModalDialog()) { sidebarSwipeStart = null; return; }
        const touch = event.touches[0];
        const deltaX = touch.clientX - sidebarSwipeStart.x;
        const deltaY = touch.clientY - sidebarSwipeStart.y;
        const intendedDirection = sidebarSwipeStart.mode === "open" ? deltaX > 0 : deltaX < 0;
        if (intendedDirection && Math.abs(deltaX) > 12 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15 && event.cancelable) {
          event.preventDefault();
        }
      }, { passive: false });

      listen(document, "touchend", event => {
        if (!sidebarSwipeStart || !event.changedTouches || event.changedTouches.length !== 1) {
          sidebarSwipeStart = null;
          return;
        }
        const start = sidebarSwipeStart;
        sidebarSwipeStart = null;
        if (!sidebarBreakpoint.matches || hasModalDialog()) return;
        const touch = event.changedTouches[0];
        const deltaX = touch.clientX - start.x;
        const deltaY = touch.clientY - start.y;
        const isHorizontalSwipe = Math.abs(deltaX) >= 64 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15;
        const isCorrectDirection = start.mode === "open" ? deltaX > 0 : deltaX < 0;
        if (!isHorizontalSwipe || !isCorrectDirection) return;
        if (event.cancelable) event.preventDefault();
        suppressSidebarClick = true;
        suppressSidebarClickTarget = start.target || null;
        window.clearTimeout(suppressSidebarClickTimer);
        suppressSidebarClickTimer = window.setTimeout(clearSuppressedSidebarClick, 500);
        if (start.mode === "open") openAppSidebar();
        else closeAppSidebar();
      }, { passive: false });

      listen(document, "touchcancel", () => {
        sidebarSwipeStart = null;
      }, { passive: true });

      listen(document, "click", event => {
        if (!suppressSidebarClick || event.detail === 0) return;
        const target = event.target;
        const path = typeof event.composedPath === "function" ? event.composedPath() : [];
        const originatedInSidebar = appSidebar && appSidebar.contains(target);
        const originatedOnBackdrop = sidebarBackdrop && sidebarBackdrop.contains(target);
        const originatedOnSwipeTarget = suppressSidebarClickTarget
          && (target === suppressSidebarClickTarget || path.includes(suppressSidebarClickTarget));
        if (originatedInSidebar || originatedOnBackdrop || originatedOnSwipeTarget) {
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
        }
        clearSuppressedSidebarClick();
      }, true);

      syncSidebarAccessibility();
      if (sidebarBreakpoint.addEventListener) {
        listen(sidebarBreakpoint, "change", () => {
          closeAppSidebar();
          syncSidebarAccessibility();
        });
      }
      keepFocusedWishFieldVisible(appMain || appViews.wishes, document.querySelector(".app-topbar"));
      const wishlistTools = $("wishlistTools");
      const wishlistToolsToggle = wishlistTools ? wishlistTools.querySelector(":scope > summary") : null;
      const wishlistToolsPopover = wishlistTools ? wishlistTools.querySelector(":scope > .wishlist-tools-popover") : null;
      function syncWishlistToolsPopover() {
        if (!wishlistTools || !wishlistToolsPopover) return;
        const isOpen = wishlistTools.open;
        wishlistToolsPopover.hidden = !isOpen;
        if (wishlistToolsToggle) wishlistToolsToggle.setAttribute("aria-expanded", String(isOpen));
      }
      if (wishlistTools) listen(wishlistTools, "toggle", syncWishlistToolsPopover);
      syncWishlistToolsPopover();

      function closeTransientMenus(restoreFocus = false) {
        const selector = "#wishlistTools[open], .wish-menu[open], #wishUrlDisclosure[open]";
        const activeOwner = document.activeElement && document.activeElement.closest
          ? document.activeElement.closest("#wishlistTools, .wish-menu, #wishUrlDisclosure")
          : null;
        const openDetails = [...document.querySelectorAll(selector)];
        openDetails.forEach(details => {
          details.open = false;
          if (details.id === "wishlistTools") syncWishlistToolsPopover();
        });
        if (restoreFocus && activeOwner) {
          const summary = activeOwner.querySelector(":scope > summary");
          if (summary) {
            summary.focus({ preventScroll: true });
            // The inline panel can span several screens. Only scroll when its trigger is obscured.
            if (activeOwner === wishlistTools) {
              const r = summary.getBoundingClientRect();
              if (!summary.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) {
                summary.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
              }
            }
          }
        }
      }

      function dismissOutsideMenus(event) {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const interactedDetails = target.closest("#wishlistTools, .wish-menu, #wishUrlDisclosure");
        document.querySelectorAll("#wishlistTools[open], .wish-menu[open], #wishUrlDisclosure[open]").forEach(details => {
          if (details === interactedDetails) return;
          // On mobile the tools panel pushes the list down. Wait until click
          // has a target, or pointerdown can move a different wish under a finger.
          const inlineTools = details === wishlistTools && sidebarBreakpoint.matches;
          if (inlineTools !== (event.type === "click")) return;
          // Don't move the composer under a pointer on its own controls.
          if (details.id === "wishUrlDisclosure" && target.closest("#addWishComposer")) return;

          // A select or search field inside the closing popover can otherwise
          // retain focus after the whole details panel becomes display:none.
          const activeElement = document.activeElement;
          if (activeElement && details.contains(activeElement) && typeof activeElement.blur === "function") {
            activeElement.blur();
          }
          details.open = false;
          if (details.id === "wishlistTools") syncWishlistToolsPopover();
        });
      }
      listen(document, "pointerdown", dismissOutsideMenus, true);
      listen(document, "click", event => {
        if (wishlistTools?.open && sidebarBreakpoint.matches) dismissOutsideMenus(event);
      }, true);

      listen(document, "keydown", event => {
        if (event.key !== "Escape") return;
        closeAppSidebar();
        closeTransientMenus(true);
      });



      const telegram = strict ? protectedContext.telegram : window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
      function getCurrentTelegramId() {
        if (strict) return protectedContext.session.user.id; // isolated local room-selection correlation only
        const telegramId = telegram && telegram.initDataUnsafe && telegram.initDataUnsafe.user
          ? telegram.initDataUnsafe.user.id
          : null;
        return telegramId === null || telegramId === undefined ? null : String(telegramId);
      }

      const THEME_STORAGE_KEY = "our-wishlist-theme-v1";
      const themeToggle = $("themeToggle");
      const themeToggleIcon = $("themeToggleIcon");

      function applyTelegramTheme() {
        if (!telegram) return;
        const isLight = document.documentElement.dataset.theme === "light";
        try {
          if (typeof telegram.setHeaderColor === "function") {
            telegram.setHeaderColor(isLight ? "#f7f3ee" : "#202122");
          }
          if (typeof telegram.setBackgroundColor === "function") {
            telegram.setBackgroundColor(isLight ? "#f7f3ee" : "#202122");
          }
        } catch (error) {
          console.warn("Не удалось обновить цвета Telegram:", error);
        }
      }

      function applyTheme(theme, options = {}) {
        const nextTheme = theme === "light" ? "light" : "dark";
        const isDark = nextTheme === "dark";
        document.documentElement.dataset.theme = nextTheme;

        updateExperience({ dark: isDark });

        const themeColor = document.querySelector('meta[name="theme-color"]');
        if (themeColor) themeColor.content = isDark ? "#202122" : "#f7f3ee";
        applyTelegramTheme();

        if (options.persist !== false) {
          try {
            window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
          } catch (error) {
            console.warn("Не удалось сохранить тему приложения:", error);
          }
        }
      }

      bindExperience("theme", () => {
          const currentTheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
          applyTheme(currentTheme === "dark" ? "light" : "dark");
      });

      listen(window, "storage", event => {
        if (event.key !== THEME_STORAGE_KEY) return;
        applyTheme(event.newValue === "light" ? "light" : "dark", { persist: false });
      });

      applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark", { persist: false });

      let supabaseClient = null;
      /** @type {import("./wish-sync").SyncedWish[]} */
      let wishes = [];
      let activeWishFilter = "all";
      let activeCategory = "all";
      let planMissingInSession=false;
      let priceMissingInSession = false;
      let categoryMissingInSession = false;
      let activeWishSort = elements.sortSelect.value;
      let activeWishSearch = "";
      let wishSearchMatcher = null;
      let roomId = null;
      let inviteCode = null;
      let channel = null;
      let realtimeSubscribed = false;
      let toastTimer = null;
      let busy = false;
      let busyAction = null;
      let appReady = false;
      let addBusy = false;
      let pendingWishInsert = null;
      const defaultRoomHint = elements.wishRoomHint?.textContent || "";
      const insertPrompts = {
        verify: ["Проверить сохранение желания", "Сохранение не подтверждено. Нажми ↻, чтобы проверить, появилось ли желание."],
        missing: ["Отправить желание заново", "Предыдущее желание пока не найдено. Первая отправка ещё может завершиться. Нажми ✓ ещё раз, чтобы отправить желание заново."],
        separate: ["Добавить отдельное желание", "Предыдущее желание уже сохранено. Нажми ✓ ещё раз, чтобы добавить этот черновик как отдельное желание."],
        missingSeparate: ["Добавить отдельное желание", "Предыдущее желание пока не найдено, но первая отправка ещё может завершиться. Нажми ✓ ещё раз, чтобы добавить изменённый черновик как отдельное желание."]
      };
      let copyBusy = false;
      let shareBusy = false;
      let disconnectBusy = false;
      const pendingWishActions = new Set();
      const pendingDeletes = new Map();
      let suggestedDraft = "";
      let editingWishId = null;
      let editingBaseline = null;
      let currentUserId = null;
      let presenceUserId = null;
      let roomProfiles = [];
      let presenceUsers = new Set();
      let presenceReady = false;
      let profileFlight = null;
      let roomSession = 0;
      let memorySnapshotSession = -1;
      bindMemories(() => ({
        session: roomSession,
        ready: !!roomId && memorySnapshotSession === roomSession,
        pending: !!roomId && memorySnapshotSession !== roomSession,
        rows: roomId && memorySnapshotSession === roomSession ? wishes : []
      }), id => {
        if (!roomId || memorySnapshotSession !== roomSession || !wishes.some(w => w.id === id && w.done)) return;
        setAppView("wishes"); showWishes("all", id);
      });
      if (trashBuild) {
        bindTrash({context:()=>({room:roomId,session:roomSession}),id:createId,
          rpc:(name,args)=>supabaseClient.rpc(name,args),sync:async removedId=>{
            const session=roomSession;
            const settle=removedId ? prepareWishShift(elements.list,removedId,"trash") : null;
            try { return await loadRoomItems(); }
            finally { settle?.(session===roomSession && !isAppInactive()); }
          }});
        // No startup query. A deliberate action menu open only probes membership/capability.
        listen(document, "toggle",e=>{
          const el=e.target;
          if(el instanceof HTMLDetailsElement&&el.open&&el.matches("#wishlistTools,.wish-menu")) void trash.probe();
        },true);
      }
      let listLoadSequence = 0;
      let activePriorityWrites = 0;
      let settledPriorityWrites = 0;
      let fullSyncVersion = 0;
      let needsFullSync = true;
      function requireFullSync() {
        fullSyncVersion += 1;
        needsFullSync = true;
      }
      let deletionSyncTimer = null;
      let deletionSyncFlight = null;
      let strictRoomAbort = strict ? new AbortController() : null;
      let strictSnapshotFlight = null;
      function stopStrictRoomSync() {
        if (!strict) return;
        strictRoomAbort.abort();
        strictRoomAbort = new AbortController();
        strictSnapshotFlight = null;
        deletionSyncFlight = null;
        if (deletionSyncTimer !== null) { clearInterval(deletionSyncTimer); deletionSyncTimer = null; }
      }
      const DELETE_SYNC_INTERVAL_MS = 15000;

      const ONBOARDING_STORAGE_KEY = "our-wishlist-onboarding-v1";
      const onboarding = {
        root: $("onboardingOverlay"),
        spotlight: $("onboardingSpotlight"),
        replay: $("onboardingReplay"),
        icon: $("onboardingIcon"),
        kicker: $("onboardingKicker"),
        counter: $("onboardingCounter"),
        progress: $("onboardingProgress"),
        title: $("onboardingTitle"),
        description: $("onboardingDescription"),
        back: $("onboardingBack"),
        next: $("onboardingNext"),
        skip: $("onboardingSkip"),
        close: $("onboardingClose")
      };
      const onboardingSteps = [
        {
          icon: "✿", kicker: "Знакомство", title: "Желания для двоих",
          description: "Записывайте идеи для двоих в одном списке, планируйте вместе и отмечайте то, что уже сбылось.",
          view: "wishes", target: null
        },
        {
          icon: "♡", kicker: "Общий список", title: "Как подключить список",
          description: "Создайте список или введите код партнёра. Код нового списка можно сразу отправить партнёру.",
          view: "connection", target: "connection"
        },
        {
          icon: "✧", kicker: "Новое желание", title: "Как добавить желание",
          description: "Нажмите «Добавить» внизу по центру. Укажите название; остальные поля необязательны.",
          view: "wishes", target: "#addWishToggle"
        },
        {
          icon: "✿", kicker: "Приоритет", title: "Как задать приоритет",
          description: "Выберите приоритет в меню ⋯ на карточке. Там же можно изменить или удалить желание.",
          view: "wishes", target: "priority"
        },
        {
          icon: "❀", kicker: "Прогресс", title: "Как отметить исполненное",
          description: "Нажмите галочку слева от желания, чтобы отметить его. Полоска показывает долю исполненного.",
          view: "wishes", target: "#wishProgress"
        }
      ];
      let onboardingStepIndex = 0;
      let onboardingFirstRun = false;
      let onboardingFinishTarget = "previous";
      let onboardingPreviousView = "wishes";
      let onboardingHasOpened = false;
      let onboardingFocusBeforeOpen = null;
      let onboardingScrollBeforeOpen = 0;
      let onboardingFrame = 0;
      let onboardingAutoFrame = 0;

      function getCurrentAppViewName() {
        return Object.entries(appViews).find(([, node]) => !node.hidden)?.[0] || "wishes";
      }

      function visibleCoachTarget(element) {
        return element && !element.closest("[hidden]") && element.getClientRects().length ? element : null;
      }

      function resolveOnboardingTarget(step) {
        if (step.target === "connection") {
          if (roomId) return visibleCoachTarget(elements.inviteWrap)
            || visibleCoachTarget(document.querySelector("#viewConnection .connection-members")) || elements.status;
          return elements.create;
        }
        if (step.target === "priority") {
          return visibleCoachTarget(elements.list.querySelector(".wish-more-button:not([aria-disabled=true])"))
            || visibleCoachTarget($("wishPriorityInput"));
        }
        if (step.target === "#addWishToggle") {
          return visibleCoachTarget(elements.addWishToggle) || visibleCoachTarget(elements.input);
        }
        return step.target ? visibleCoachTarget(document.querySelector(step.target)) : null;
      }

      function updateOnboardingSpotlight(target) {
        if (onboarding.root.hidden) return;
        const root = onboarding.root;
        const viewport = window.visualViewport;
        const x = viewport?.offsetLeft || 0;
        const y = viewport?.offsetTop || 0;
        const width = Math.min(window.innerWidth, viewport?.width || window.innerWidth);
        const tgHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tg-viewport-height"));
        const height = Math.min(window.innerHeight, viewport?.height || window.innerHeight,
          tgHeight > 0 ? tgHeight : window.innerHeight);
        const padding = getComputedStyle(root);
        const top = y + parseFloat(padding.paddingTop);
        const bottom = y + height - parseFloat(padding.paddingBottom);
        const left = x + parseFloat(padding.paddingLeft);
        const right = x + width - parseFloat(padding.paddingRight);
        root.style.setProperty("--coach-top", top + "px");
        root.style.setProperty("--coach-bottom", Math.max(0, window.innerHeight - bottom) + "px");
        root.style.setProperty("--coach-left", left + "px");
        root.style.setProperty("--coach-right", Math.max(0, window.innerWidth - right) + "px");
        root.style.setProperty("--coach-height", Math.max(100, bottom - top) + "px");
        root.classList.add("is-intro");
        root.removeAttribute("data-card-position");
        if (!target) return;

        const rect = target.getBoundingClientRect();
        const spotTop = Math.max(top, rect.top - 6);
        const spotBottom = Math.min(bottom, rect.bottom + 6);
        const spotLeft = Math.max(left, rect.left - 6);
        const spotRight = Math.min(right, rect.right + 6);
        const above = spotTop - top - 8;
        const below = bottom - spotBottom - 8;
        const available = Math.max(above, below);
        if (!rect.width || !rect.height || spotRight <= spotLeft || spotBottom <= spotTop || available < 175) return;

        root.classList.remove("is-intro");
        root.dataset.cardPosition = above >= below ? "top" : "bottom";
        root.style.setProperty("--coach-height", available + "px");
        Object.assign(onboarding.spotlight.style, {
          top: spotTop + "px", left: spotLeft + "px",
          width: (spotRight - spotLeft) + "px", height: (spotBottom - spotTop) + "px"
        });
      }

      function scheduleOnboardingPlacement(scroll = false) {
        window.cancelAnimationFrame(onboardingFrame);
        if (onboarding.root.hidden) return;
        onboardingFrame = window.requestAnimationFrame(() => {
          const target = resolveOnboardingTarget(onboardingSteps[onboardingStepIndex]);
          if (scroll && target) target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
          updateOnboardingSpotlight(target);
        });
      }

      function renderOnboardingStep() {
        const step = onboardingSteps[onboardingStepIndex];
        if (!step) return;
        if (getCurrentAppViewName() !== step.view) setAppView(step.view);
        let description = step.description;
        if (onboardingStepIndex === 1 && roomId) {
          description = "Список уже подключён. Здесь видны участники и можно скопировать или отправить код приглашения.";
        }
        if (onboardingStepIndex === 2 && !roomId) {
          description = "Для сохранения нужен общий список. Подключитесь на предыдущем шаге, затем нажмите «Добавить» внизу по центру и укажите название.";
        }
        if (onboardingStepIndex === 3 && !visibleCoachTarget(elements.list.querySelector(".wish-more-button:not([aria-disabled=true])"))) {
          description = visibleCoachTarget($("wishPriorityInput"))
            ? "Выберите приоритет в открытой форме. При сортировке по приоритету важные активные желания идут первыми."
            : "Приоритет можно выбрать при добавлении. После сохранения изменяйте его через меню ⋯.";
        }
        onboardingFinishTarget = onboardingFirstRun ? (roomId ? "wishes" : "connection") : "previous";
        updateCoach({ index: onboardingStepIndex, total: onboardingSteps.length, icon: step.icon, kicker: step.kicker, title: step.title, description,
          finishTarget: onboardingFinishTarget });

        scheduleOnboardingPlacement(true);
      }

      function finishOnboarding(destination = onboardingPreviousView) {
        window.cancelAnimationFrame(onboardingFrame);
        window.cancelAnimationFrame(onboardingAutoFrame);
        try {
          window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "completed");
        } catch (error) {
          console.warn("Не удалось сохранить статус обучения:", error);
        }
        updateCoach({ open: false });
        onboarding.root.classList.add("is-intro");
        onboarding.spotlight.removeAttribute("style");
        onboarding.root.removeAttribute("data-card-position");
        onboarding.root.removeAttribute("style");
        document.body.classList.remove("onboarding-active");
        appShell.inert = false;
        setAppView(destination);
        const returning = destination === onboardingPreviousView;
        if (returning) window.scrollTo({ top: onboardingScrollBeforeOpen, behavior: "instant" });
        const opener = onboardingFocusBeforeOpen;
        const focusTarget = returning
          ? (visibleCoachTarget(opener) && opener !== document.body && !opener.closest("[inert]")
              ? opener : [sidebarToggle, onboarding.replay].find(element => visibleCoachTarget(element) && !element.closest("[inert]")))
          : $(destination === "connection" ? "connectionHeading" : "premiumHeroTitle");
        focusTarget?.focus({ preventScroll: true });
        onboardingFocusBeforeOpen = null;
      }

      function openOnboarding(firstRun = false) {
        if (strict && !currentAccess()) return;
        if (onboarding.root.hidden === false) return;
        window.cancelAnimationFrame(onboardingAutoFrame);
        window.cancelAnimationFrame(onboardingFrame);
        onboardingPreviousView = getCurrentAppViewName();
        onboardingFirstRun = firstRun;
        onboardingFocusBeforeOpen = document.activeElement;
        onboardingScrollBeforeOpen = window.scrollY;
        closeAppSidebar();
        appShell.inert = true;
        onboardingStepIndex = 0;
        onboardingHasOpened = true;
        document.body.classList.add("onboarding-active");
        updateCoach({ open: true });
        renderOnboardingStep();
        onboarding.next.focus({ preventScroll: true });
      }

      function maybeStartOnboarding() {
        if (strict && !currentAccess()) return;
        if (onboardingHasOpened) return;
        try {
          if (window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === "completed") return;
        } catch (_) {}
        onboardingHasOpened = true;
        onboardingAutoFrame = window.requestAnimationFrame(() => openOnboarding(true));
      }

      bindExperience("replay", openOnboarding);
      bindExperience("next", () => {
        if (onboardingStepIndex >= onboardingSteps.length - 1) {
          finishOnboarding(onboardingFinishTarget === "previous" ? onboardingPreviousView : onboardingFinishTarget);
          return;
        }
        onboardingStepIndex += 1;
        renderOnboardingStep();
      });
      bindExperience("back", () => {
        if (onboardingStepIndex === 0) return;
        onboardingStepIndex -= 1;
        renderOnboardingStep();
        if (onboardingStepIndex === 0) onboarding.next.focus({ preventScroll: true });
      });
      bindExperience("finish", finishOnboarding);
      listen(onboarding.root, "keydown", event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finishOnboarding();
          return;
        }
        if (event.key !== "Tab") return;
        const focusable = [...onboarding.root.querySelectorAll("button:not([hidden]):not(:disabled)")];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
      const refreshOnboardingPlacement = () => scheduleOnboardingPlacement();
      listen(window, "resize", refreshOnboardingPlacement);
      listen(window.visualViewport, "resize", refreshOnboardingPlacement);
      listen(window.visualViewport, "scroll", refreshOnboardingPlacement);
      for (const event of ["safeAreaChanged", "contentSafeAreaChanged", "viewportChanged"]) {
        listenTelegram(event, refreshOnboardingPlacement);
      }

      function createId() {
        if (window.crypto.randomUUID) return window.crypto.randomUUID();
        const bytes = window.crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        return Array.from(bytes, (byte, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") +
          byte.toString(16).padStart(2, "0")).join("");
      }

      function makeStarterWishes() {
        return STARTER_WISHES.map(text => ({ text, done: false, priority: 2 }));
      }

      function showToast(message) {
        if (strict && !currentAccess()) return;
        updateExperience({ toast: message, toastVisible: true });
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => updateExperience({ toastVisible: false }), 2200);
      }

      function currentWishInsert() {
        if (pendingWishInsert && (pendingWishInsert.room !== roomId || pendingWishInsert.session !== roomSession)) {
          pendingWishInsert = null;
        }
        return pendingWishInsert;
      }

      function updateActionButtons() {
        if (strict && !currentAccess()) return;
        const disabled = !appReady || busy || disconnectBusy;
        const exitDisabled = disabled || addBusy || copyBusy || shareBusy || pendingWishActions.size > 0;
        updateRoomUi({ disabled, exitDisabled, disconnectBusy, creating: busy && busyAction === "create",
          joining: busy && busyAction === "join", copying: copyBusy, sharing: shareBusy });
        // Keep the composer editable even before a shared room is connected.
        // This lets users prepare a wish first; saving still requires roomId.
        elements.submit.disabled = addBusy || disabled;
        elements.input.disabled = addBusy;
        elements.wishUrlInput.disabled = addBusy;
        elements.descriptionInput.disabled = addBusy;
        elements.priorityInput.disabled = addBusy;
        const categoryInput = $("wishCategoryInput");
        if (categoryInput) categoryInput.disabled = addBusy;
        const planInput=$("wishPlannedFor"); if(planInput) planInput.disabled=addBusy;
        const priceInput = $("wishPriceInput");
        if (priceInput) priceInput.disabled = addBusy;
        const phase = currentWishInsert()?.phase;
        const prompt = insertPrompts[phase];
        if (elements.wishRoomHint) {
          const hint = prompt?.[1] || defaultRoomHint;
          if (elements.wishRoomHint.textContent !== hint) elements.wishRoomHint.textContent = hint;
          elements.wishRoomHint.hidden = !appReady || (Boolean(roomId) && !prompt) || busy || disconnectBusy;
        }
        const submitGlyph = elements.submit.querySelector("span");
        (submitGlyph || elements.submit).textContent = addBusy ? "…" : phase === "verify" ? "↻" : "✓";
        const label = addBusy ? (phase === "verify" ? "Проверяем сохранение" : "Добавляем желание")
          : prompt?.[0] || "Добавить желание";
        const caption = elements.submit.querySelector(".wish-submit-label");
        if (caption) caption.textContent = addBusy ? (phase === "verify" ? "Проверяем…" : "Добавляем…") : prompt?.[0] || "Добавить";
        elements.submit.setAttribute("aria-label", label);
        elements.submit.title = label;
        if (prompt) elements.submit.setAttribute("aria-describedby", "wishRoomHint");
        else elements.submit.removeAttribute("aria-describedby");
      }

      function setBusy(value, action = null) {
        busy = value;
        busyAction = value ? action : null;
        updateActionButtons();
      }

      function setAddBusy(value) {
        addBusy = value;
        elements.form.setAttribute("aria-busy", String(value));
        updateActionButtons();
      }

      function getFriendlyError(error, fallback) {
        const message = String(error && error.message ? error.message : "").trim();
        const code = String(error && error.code ? error.code : "");
        const normalized = (message + " " + code).toLowerCase();
        if (normalized.includes("already has two") || message.includes("уже два участника")) {
          return "В списке уже два участника.";
        }
        if (normalized.includes("invalid") && normalized.includes("session")) {
          return "Сессия устарела. Закрой и снова открой приложение в Telegram.";
        }
        if (normalized.includes("permission denied") || normalized.includes("row-level security") || code === "42501") {
          return "Не хватает прав для этого действия. Попробуй открыть приложение заново.";
        }
        if (normalized.includes("failed to fetch") || normalized.includes("network") || normalized.includes("load failed")) {
          return "Нет связи с сервером. Проверь интернет и повтори попытку.";
        }
        if (message.includes("Не удалось привязать текущий Telegram-аккаунт") || message.includes("новую сессию") || message.includes("сессию приложения")) return message;
        if (message.includes("Неверный код приглашения")) return "Код приглашения не найден. Проверь его и попробуй снова.";
        // Do not surface raw PostgREST/PostgreSQL diagnostics to end users.
        return fallback;
      }

      function renderListLoading(message = "Загружаем ваши желания…") {
        if (strict && !currentAccess()) return;
        elements.searchStatus.textContent = "";
        paintWishList(elements.list, { kind: "loading", message });
        elements.list.setAttribute("aria-busy", "true");
      }

      function renderListError(message = "Проверь подключение и попробуй открыть приложение снова.") {
        if (strict && !currentAccess()) return;
        elements.searchStatus.textContent = "";
        paintWishList(elements.list, { kind: "error", message });
        elements.list.setAttribute("aria-busy", "false");
      }

      function updateConnectionUI(connected) {
        if (strict && !currentAccess()) return;
        if (connected && !strict) elements.inviteInput.value = ""; // Strict draft is consumed only by explicit join.
        if (!roomProfiles.length) renderParticipants();
        updateRoomUi({
          status: connected ? "Подключено 💗" : "Не подключено",
          phase: connected ? "connected" : "idle",
          hint: connected
            ? "Это общий список. Изменения будут видны обоим участникам."
            : "Создай список для двоих или войди по коду партнёра.",
          connected, code: connected ? inviteCode || "" : "", exitOpen: false, actionError: null, inviteOutcome: "none"
        });
        updateActionButtons();
      }

      function focusWishTarget(target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
      }

      let previewTarget = null;
      let previewTargetTimer = 0;

      function showWishes(filter, wishId) {
        const clearCategory = (wishId != null || filter === "all") && activeCategory !== "all";
        if (activeWishFilter !== filter || activeWishSearch || clearCategory) {
          if (clearCategory) activeCategory = "all";
          activeWishSearch = "";
          elements.searchInput.value = "";
          setWishFilter(filter);
        }
        revealRenderedWish(wishId);
      }

      function revealRenderedWish(wishId) {
        window.clearTimeout(previewTargetTimer);
        previewTarget?.removeAttribute("data-preview-target");
        const target = wishId && Array.from(elements.list.children).find(row => row.dataset.wishId === String(wishId));
        previewTarget = target || null;
        if (previewTarget) {
          previewTarget.setAttribute("data-preview-target", "");
          previewTargetTimer = window.setTimeout(() => {
            previewTarget?.removeAttribute("data-preview-target");
            previewTarget = null;
          }, 2200);
        }
        focusWishTarget(target || $("wishListTitle"));
      }

      bindDashboard(showWishes, () => openWishComposer(elements.addWishDisclosure));

      function updateProgress() {
        if (strict && !currentAccess()) return;
        updateDashboard(summarizeWishes(wishes));
      }

      function updateFilterControls() {
        elements.filterSelect.value = activeWishFilter;
        for (const [id, value] of [["homeActiveFilter", "active"], ["homeDoneFilter", "done"]]) {
          $(id)?.setAttribute("aria-pressed", String(value === activeWishFilter));
        }
        const categoryFilter = $("wishCategoryFilter"), reset = $("clearWishCategory");
        if (categoryFilter && reset) {
          categoryFilter.value = activeCategory;
          reset.hidden = activeCategory === "all";
          if (activeCategory !== "all") {
            const label = categoryLabel(activeCategory);
            reset.textContent = label + " ×";
            reset.setAttribute("aria-label", "Сбросить фильтр: " + label);
          }
        }
      }

      function setWishFilter(filter) {
        if (!["all", "active", "done"].includes(filter)) return;
        activeWishFilter = filter;
        render();
      }

      function setWishSort(sort) {
        if (!["newest", "oldest", "active-first", "done-first", "priority-first"].includes(sort)) return;
        activeWishSort = sort;
        render();
      }

      function getSortedWishes(items) {
        return items.sort((a, b) => compareWishes(a, b, activeWishSort));
      }

      function updateSearchClearButton() {
        if (elements.searchClear) {
          elements.searchClear.hidden = !elements.searchInput.value;
        }
      }

      function clearPlanSession() {
        wishSearchMatcher = null;
        memorySnapshotSession = -1; notifyMemories();
        if(trashBuild) trash.reset();
        planMissingInSession=false;setPlanAvailability(false);
        const host=$("sharedPlanHost"); if(host) host.hidden=true;
      }

      function render() {
        if (strict && !currentAccess()) return;
        if (!appViews.memories.hidden) notifyMemories();
        if(planBuild) {
          const host=$("sharedPlanHost");
          if(host) { host.hidden=!hasPlans(); if(!host.hidden) paintPlans(host,wishes,roomSession,showWishes); }
        }
        updateSearchClearButton();
        if (elements.sidebarWishCount) elements.sidebarWishCount.textContent = String(wishes.length);
        updateFilterControls();
        if (elements.sortSelect) elements.sortSelect.value = activeWishSort;
        const searchTerm = activeWishSearch.trim().toLocaleLowerCase();
        if (!searchTerm || wishes.length > 1000) wishSearchMatcher = null;
        else wishSearchMatcher ??= createWishSearchMatcher();
        const matchSearch = wishSearchMatcher ?? wishMatchesSearch;
        appViews.wishes.toggleAttribute("data-searching", Boolean(searchTerm));
        if (!wishes.length) {
          elements.searchStatus.textContent = searchTerm ? "Найдено: 0" : "";
          paintWishList(elements.list, {
            kind: "empty", initial: true, icon: "pencil", title: "С чего начнём?",
            message: "Запишите первое желание для двоих или выберите готовую идею.",
            actionLabel: "Подобрать идею", act: () => {
              // Reuse the native tools panel; no duplicate picker, new route or write.
              if (!wishlistTools) return;
              wishlistTools.open = true;
              syncWishlistToolsPopover();
              const draw = $("wishIdeaNext");
              draw?.focus();
              if (!$("wishIdeaPreview")?.textContent) draw?.click();
            }
          });
          updateProgress();
          return;
        }
        const visibleWishes = getSortedWishes(wishes.filter(wish => {
          const matchesFilter = activeWishFilter === "all" ||
            (activeWishFilter === "active" && !wish.done) ||
            (activeWishFilter === "done" && wish.done);
          const matchesCategory = activeCategory === "all" || (normalizeCategory(wish.category_id) ?? "") === activeCategory;
          // A partner can reclassify this item mid-edit; never unmount an unsaved draft.
          if (hasCategories() && wish.id === editingWishId) return true;
          return matchesCategory && matchesFilter && (!searchTerm ||
            matchSearch(wish, searchTerm));
        }));
        elements.searchStatus.textContent = searchTerm ? "Найдено: " + visibleWishes.length : "";
        if (!visibleWishes.length) {
          paintWishList(elements.list, {
            kind: "empty", initial: false,
            icon: searchTerm ? "search" : activeCategory !== "all" ? "sliders" : "check",
            title: searchTerm ? "Ничего не найдено" : activeCategory !== "all" ? "Нет желаний в этой выборке"
              : activeWishFilter === "active" ? "Все желания уже выполнены!" : "Пока нет выполненных желаний",
            message: searchTerm ? "Список на месте. Попробуйте другое слово или вернитесь ко всем желаниям."
              : activeCategory !== "all" ? "Здесь появятся желания этой категории, которые подходят под выбранный фильтр."
              : activeWishFilter === "active" ? "Можно вернуться ко всему списку и вспомнить, что вы уже сделали."
              : "Здесь останутся желания, которые вы отметите как исполненные.",
            actionLabel: "Показать все желания", act: () => showWishes("all")
          });
          updateProgress();
          return;
        }
        paintWishList(elements.list, {
          kind: "rows",
          groupPriorities: activeWishSort === "priority-first",
          rows: visibleWishes.map(wish => ({
            wish,
            editing: editingWishId === wish.id,
            pending: pendingWishActions.has(wish.id),
            url: wish.url || ""
          })),
          actions: {
            toggle: toggleWish, edit: startEditingWish, save: saveWishEdit, cancel: cancelEditingWish,
            remove: deleteWish, prioritize: updateWishPriority, openLink: openReactWishLink
          }
        });
        updateProgress();
      }

      function openReactWishLink(event, url) {
        if (!telegram) return;
        const host = new URL(url).hostname.toLowerCase();
        const open = ["t.me", "telegram.me", "telegram.dog"].includes(host)
          ? telegram.openTelegramLink : telegram.openLink;
        if (typeof open !== "function") return;
        event.preventDefault();
        try { open.call(telegram, url); } catch (error) {
          console.warn("Не удалось открыть ссылку через Telegram:", error);
          window.open(url, "_blank", "noopener,noreferrer");
        }
      }

      async function ensureSignedIn() {
        if (strict) { requireAccess(); return protectedContext.session; }
        const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
        if (sessionError) throw sessionError;
        if (sessionData.session) return sessionData.session;
        const { data, error } = await supabaseClient.auth.signInAnonymously();
        if (error) throw error;
        return data.session;
      }

      async function apiCall(action, extra = {}) {
        if (strict) throw new Error("Legacy Edge API disabled in Strict Staging");
        const initData = telegram && telegram.initData ? telegram.initData : "";
        if (!initData) throw new Error("Открой приложение через Telegram, чтобы включить профили и уведомления.");
        const { data, error } = await supabaseClient.functions.invoke("ourwishlist-api", {
          body: { action, initData, ...extra }
        });
        if (error) throw error;
        if (data && data.error) throw new Error(data.error);
        return data;
      }

      async function strictRegistration() {
        requireAccess();
        const { data, error } = await supabaseClient.from("wishlist_members").select("room_id").eq("user_id", currentUserId);
        if (error || !Array.isArray(data)) throw new Error("Stage membership unavailable");
        return { rooms: data };
      }

      async function registerTelegramProfile() {
        if (strict) throw new Error("Legacy registration disabled in Strict Staging");
        if (!telegram || !telegram.initData) return null;

        // A phone may already have the selected room locally. Share that
        // preference with the server only when the saved room is tagged to
        // the currently verified Telegram account.
        let savedActiveRoomId = null;
        try {
          const savedRoom = JSON.parse(localStorage.getItem(ROOM_STORAGE_KEY) || "null");
          const telegramId = getCurrentTelegramId();
          if (savedRoom && savedRoom.roomId && telegramId &&
              String(savedRoom.telegramId || "") === telegramId) {
            savedActiveRoomId = String(savedRoom.roomId);
          }
        } catch (_) {}
        const registrationExtra = savedActiveRoomId ? { activeRoomId: savedActiveRoomId } : {};

        try {
          return await apiCall("register", registrationExtra);
        } catch (error) {
          // A WebView can be reused after the user switches Telegram accounts.
          // Retry only the exact, server-verified identity conflict.
          const response = error && error.context;
          const status = Number((response && response.status) || (error && error.status) || 0);
          let payload = null;
          if (response && typeof response.clone === "function") {
            try {
              payload = await response.clone().json();
            } catch (_) {}
          }
          const serverMessage = payload && typeof payload.error === "string" ? payload.error : "";
          const isTelegramAccountConflict =
            status === 409 &&
            serverMessage.includes("Эта сессия уже привязана к другому Telegram-аккаунту");

          if (!isTelegramAccountConflict) throw error;

          console.info("Обнаружена смена Telegram-аккаунта. Создаём отдельную сессию для этого устройства.");
          const { error: signOutError } = await supabaseClient.auth.signOut({ scope: "local" });
          if (signOutError) {
            throw new Error("Не удалось безопасно сменить сессию приложения. Закрой и снова открой OurWishlist.");
          }

          let nextSession;
          try {
            const { data, error: signInError } = await supabaseClient.auth.signInAnonymously();
            if (signInError) throw signInError;
            nextSession = data && data.session;
          } catch (signInError) {
            console.error("Не удалось создать новую сессию после смены Telegram-аккаунта:", signInError);
            throw new Error("Не удалось создать новую сессию для этого Telegram-аккаунта. Повтори открытие приложения.");
          }

          if (!nextSession || !nextSession.user || !nextSession.user.id) {
            throw new Error("Сервер не вернул новую сессию. Закрой и снова открой OurWishlist.");
          }
          currentUserId = nextSession.user.id;

          // Room selection is device-local. Do not carry the previous Telegram
          // account's active room or dismissal state into the new account.
          try {
            localStorage.removeItem(ROOM_STORAGE_KEY);
            localStorage.removeItem(DISMISSED_ROOM_STORAGE_KEY);
          } catch (storageError) {
            console.warn("Не удалось очистить локальный выбор общего списка:", storageError);
          }

          try {
            return await apiCall("register");
          } catch (retryError) {
            console.error("Не удалось зарегистрировать новый Telegram-сеанс:", retryError);
            throw new Error("Не удалось привязать текущий Telegram-аккаунт. Закрой и снова открой приложение.");
          }
        }
      }

      function refreshRoomProfiles({ presenceChanged = false } = {}) {
        if (strict) { renderParticipants(); return Promise.resolve(); }
        const requestedRoomId = roomId;
        const session = roomSession;
        if (!requestedRoomId || !telegram || !telegram.initData) {
          renderParticipants();
          return Promise.resolve();
        }
        if (profileFlight?.session === session) {
          if (presenceChanged) profileFlight.repeat = true;
          return profileFlight.promise;
        }

        const flight = { session, repeat: false, promise: null };
        profileFlight = flight;
        flight.promise = (async () => {
          try {
            do {
              flight.repeat = false;
              const result = await apiCall("profiles", { roomId: requestedRoomId });
              if (session !== roomSession) return;
              if (!flight.repeat) {
                roomProfiles = Array.isArray(result.profiles) ? result.profiles : [];
                renderParticipants();
              }
            } while (flight.repeat);
          } catch (error) {
            if (session === roomSession) console.warn("Не удалось загрузить профили участников:", error);
          } finally {
            if (profileFlight === flight) profileFlight = null;
          }
        })();
        return flight.promise;
      }

      function renderParticipants() {
        if (strict && !currentAccess()) return;
        const profiles = roomProfiles.slice();
        for (const id of ["homeParticipantsCount", "connectionParticipantsCount"]) {
          const node = $(id);
          if (node) node.textContent = strict && roomId ? "Статус недоступен" : profiles.length + " из 2";
        }
        for (const id of ["homeParticipantList", "connectionParticipantList"]) {
          const node = $(id);
          if (node) paintParticipants(node, profiles, presenceUsers, presenceReady, Boolean(roomId));
        }
      }

      async function notifyRoom(event, wishText) {
        if (strict) return;
        if (!roomId || !telegram || !telegram.initData) return;
        try {
          const result = await apiCall("notify", { roomId, event, wishText });
          if (result && result.reason === "recipient_not_linked") {
            console.info("У второго участника пока не подключены уведомления.");
          }
        } catch (error) {
          console.warn("Не удалось отправить уведомление:", error);
        }
      }

      function loadRoomItems(options = {}) {
        if (!strict) return loadRoomItemsCore(options);
        if (!currentAccess()) { if (!disposed) loseAccess(); return Promise.resolve(false); }
        if (!roomId) return Promise.resolve(false);
        const session = roomSession;
        if (strictSnapshotFlight?.session === session) {
          if (!options.quiet) {
            // A write-triggered reconciliation must not reuse a pre-write snapshot.
            strictSnapshotFlight.repeat = true;
            listLoadSequence += 1;
            requireFullSync();
          }
          return strictSnapshotFlight.promise;
        }
        const flight = { session, repeat:false, promise:null };
        strictSnapshotFlight = flight;
        flight.promise = (async () => {
          let result, next=options;
          do {
            flight.repeat = false;
            result = await loadRoomItemsCore(next);
            next = { quiet:false };
          } while (strictSnapshotFlight === flight && session === roomSession && currentAccess() && flight.repeat);
          return result;
        })().finally(() => { if (strictSnapshotFlight === flight) strictSnapshotFlight = null; });
        return flight.promise;
      }

      async function loadRoomItemsCore({ quiet = false } = {}) {
        const requestedRoomId = roomId;
        const session = roomSession;
        if (!requestedRoomId || (quiet && (isAppInactive() || editingWishId || pendingWishActions.size))) return false;
        const requestSequence = ++listLoadSequence;
        const priorityRevision = settledPriorityWrites;
        // Deletes started after this point invalidate this request. A read started
        // during a delete may still contain that row, even if its ACK arrives first.
        const excludedIds = new Set();
        for (const [id, generation] of pendingDeletes) {
          if (generation === session) excludedIds.add(id);
        }
        const syncVersion = fullSyncVersion;
        if (!quiet) elements.list.setAttribute("aria-busy", "true");
        try {
          const project = columns => supabaseClient.from("wishlist_items").select(columns)
            .eq("room_id", requestedRoomId).order("created_at", { ascending: true });
          const current = () => currentAccess() && requestSequence === listLoadSequence && session === roomSession &&
            (!quiet || (syncVersion === fullSyncVersion && !editingWishId && !pendingWishActions.size));
          let categories = categoryReleaseEnabled && !categoryMissingInSession;
          let plans = planBuild && !planMissingInSession;
          let withPrice = priceReleaseEnabled && !priceMissingInSession;
          let data;
          if (strict) {
            const signal = strictRoomAbort.signal;
            const request = new AbortController();
            const cancel = () => request.abort();
            signal.addEventListener("abort", cancel, {once:true});
            if (signal.aborted) cancel();
            const timeout = setTimeout(() => {
              cancel();
              if (!signal.aborted && session === roomSession && currentAccess()) loseAccess();
            }, 8000);
            try {
              const result = await supabaseClient.rpc("owl_app_gate_snapshot", { p_room_id: requestedRoomId }).abortSignal(request.signal);
              // A superseded room or expired admission cannot accept a result.
              if (signal.aborted || session !== roomSession || !currentAccess()) return false;
              const verdict = parseStrictRoomSnapshot(result.error ? null : result.data, requestedRoomId);
              if (verdict.kind !== "allowed") {
                loseAccess(); throw new Error("Strict Staging snapshot unavailable");
              }
              if (!current()) return false;
              if (activePriorityWrites || priorityRevision !== settledPriorityWrites) { requireFullSync(); return false; }
              data = verdict.items;
              // Snapshot RPC returns the actual Stage row shape (not a client-selected projection).
              if (data.length) {
                categories = categories && data.every(row=>Object.hasOwn(row,"category_id"));
                plans = plans && data.every(row=>Object.hasOwn(row,"planned_for"));
                withPrice = withPrice && data.every(row=>Object.hasOwn(row,"estimated_price_kopecks"));
              }
            } catch (_) {
              if (signal.aborted || session !== roomSession || !currentAccess()) return false;
              loseAccess(); throw new Error("Strict Staging snapshot unavailable");
            } finally {
              clearTimeout(timeout); signal.removeEventListener("abort", cancel);
            }
          } else {
          // At most one fallback per specifically missing optional column per session.
          for (;;) {
            const base = categories ? categoryWishColumns : legacyWishColumns;
            const projection = base + (plans ? ", planned_for" : "") + (withPrice ? ", estimated_price_kopecks" : "");
            const result = await project(projection);
            if (!current()) return false;
            // An overlapping full read may predate an optimistic priority write.
            // Preserve newer state even if the device missed its own Realtime echo.
            if (activePriorityWrites || priorityRevision !== settledPriorityWrites) {
              requireFullSync();
              return false;
            }
            if (!result.error) { data=result.data; break; }
            if (withPrice && missingPriceColumn(result.error)) { withPrice=false; priceMissingInSession=true; continue; }
            if (plans && missingPlanColumn(result.error)) { plans=false; planMissingInSession=true; continue; }
            if (categories && missingCategoryColumn(result.error)) { categories=false; categoryMissingInSession=true; activeCategory="all"; continue; }
            throw result.error;
          }
          }
          if (!current()) return false;
          const planAvailabilityChanged=hasPlans()!==plans;
          setCategoryAvailability(categories); setPlanAvailability(plans);
          setPriceAvailability(withPrice);
          const snapshot = readWishSnapshot(data, excludedIds);
          memorySnapshotSession = session;
          if (planAvailabilityChanged || !sameWishSnapshot(wishes, snapshot) || elements.list.querySelector(".loading-state, .error-state")) {
            // A full read can recover a move/restore whose Realtime event never arrived.
            // Compare membership only while the archive is open; edits must not reset its pages.
            if (trashBuild && trash.state().panel === "list") {
              const ids = new Set(snapshot.map(item => item.id));
              if (ids.size !== wishes.length || wishes.some(item => !ids.has(item.id))) trash.changed();
            }
            wishes = snapshot;
            if (editingWishId && !wishes.some(wish => wish.id === editingWishId)) editingWishId = null;
            render();
          }
          if (syncVersion === fullSyncVersion) needsFullSync = false;
          return true;
        } finally {
          if (requestSequence === listLoadSequence && session === roomSession) {
            elements.list.setAttribute("aria-busy", "false");
          }
        }
      }

      function applyRealtimeChange(payload) {
        if(trashBuild && ["DELETE","INSERT"].includes(payload?.eventType)) trash.changed();
        const change = resolveWishChange(wishes, payload, hasCategories(), hasPlans(), {withPrice:hasPrices()});
        if (change.kind === "refresh") {
          loadRoomItems().catch(error => console.error("Не удалось обновить общий список:", error));
          return;
        }
        // Even a duplicate confirms a newer server event than an outstanding read.
        listLoadSequence += 1;
        if (change.kind === "delete") {
          if (editingWishId === change.id) editingWishId = null;
          const nextWishes = wishes.filter(item => item.id !== change.id);
          if (nextWishes.length !== wishes.length) {
            wishes = nextWishes;
            render();
          }
        } else if (change.kind === "append") {
          wishes.push(change.wish);
          render();
        } else if (change.kind === "replace") {
          wishes[change.index] = change.wish;
          render();
        }
        elements.list.setAttribute("aria-busy", "false");
      }

      // Healthy Realtime only needs a compact ID check. After a gap,
      // keep requesting full snapshots until one current response is applied.
      async function syncDeletedWishes() {
        const requestedRoomId = roomId;
        const session = roomSession;
        if (!requestedRoomId || isAppInactive() || deletionSyncFlight?.session === session) return false;
        const useFullSnapshot = !realtimeSubscribed || needsFullSync;
        if (useFullSnapshot && (editingWishId || pendingWishActions.size)) return false;
        const flight = { session };
        deletionSyncFlight = flight;
        const observedSequence = listLoadSequence;
        const syncVersion = fullSyncVersion;
        try {
          if (useFullSnapshot) return await loadRoomItems({ quiet: true });
          const { data, error } = await supabaseClient
            .from("wishlist_items")
            .select("id")
            .eq("room_id", requestedRoomId)
            .order("created_at", { ascending: true });
          if (error) throw error;
          if (session !== roomSession || observedSequence !== listLoadSequence || syncVersion !== fullSyncVersion) return false;

          const unseenIds = new Set((data || []).map(item => item.id));
          const remainingWishes = wishes.filter(item => unseenIds.delete(item.id));
          if (remainingWishes.length !== wishes.length) {
            if (trashBuild) trash.changed();
            if (editingWishId && !remainingWishes.some(item => item.id === editingWishId)) editingWishId = null;
            wishes = remainingWishes;
            render();
          }
          for (const id of unseenIds) {
            if (pendingDeletes.get(id) === session) continue;
            // Keep the obligation if an edit, another event or a failed fetch intervenes.
            requireFullSync();
            return await loadRoomItems({ quiet: true });
          }
          return true;
        } catch (error) {
          console.warn("Не удалось выполнить фоновую сверку списка:", error);
          return false;
        } finally {
          if (deletionSyncFlight === flight) {
            deletionSyncFlight = null;
            if (flight.resumeRequested && session === roomSession && needsFullSync) void syncDeletedWishes();
          }
        }
      }

      function startDeletionSync() {
        if (deletionSyncTimer !== null) clearInterval(deletionSyncTimer);
        // The verified initial read just finished. Reconcile at SUBSCRIBED to cover
        // the handshake gap; the timer still reconciles if the channel never connects.
        deletionSyncTimer = setInterval(syncDeletedWishes, DELETE_SYNC_INTERVAL_MS);
      }

      // Telegram can suspend a still-visible WebView without disconnecting Realtime.
      // Merge the two signals: a single real return needs one up-to-date full snapshot.
      function requestRecoverySnapshot() {
        // A whole add-and-archive cycle during the gap leaves the active IDs unchanged.
        if (trashBuild) trash.changed();
        requireFullSync();
        if (deletionSyncFlight?.session === roomSession) {
          // A read started before the gap cannot satisfy the new obligation.
          // Its finally block runs a single trailing snapshot for this room.
          deletionSyncFlight.resumeRequested = true;
          return false;
        }
        return syncDeletedWishes();
      }

      let wasInactive = isAppInactive();
      function syncAppActivity() {
        const inactive = isAppInactive();
        if (inactive === wasInactive) return;
        wasInactive = inactive;
        if (strict && inactive) { loseAccess(); return; }
        if(trashBuild){if(inactive){trash.close();trash.dismiss();}else trash.changed();}
        if (inactive || !roomId) return;
        void requestRecoverySnapshot();
      }
      listen(document, "visibilitychange", syncAppActivity);
      if (typeof telegram?.isActive === "boolean" && typeof telegram.onEvent === "function") {
        listenTelegram("activated", syncAppActivity);
        listenTelegram("deactivated", syncAppActivity);
      }
      listen(window, "focus", () => {
        if (isAppInactive()) return;
        // A restore followed by another move leaves the same active IDs but a new archive receipt.
        // Revalidate the open sheet on return, not on every healthy background ID scan.
        if (trashBuild) trash.changed();
        void syncDeletedWishes();
      });

      async function subscribeToRoom() {
        if (strict) return;
        const requestedRoomId = roomId;
        const session = roomSession;
        const previousChannel = channel;
        channel = null;
        realtimeSubscribed = false;
        requireFullSync();
        if (previousChannel) await supabaseClient.removeChannel(previousChannel);
        if (!requestedRoomId || session !== roomSession) return;

        presenceUsers = new Set();
        presenceReady = false;
        const roomChannel = supabaseClient
          .channel("wishlist-room-" + requestedRoomId, {
            config: { presence: { key: presenceUserId || currentUserId || "guest" } }
          });
        channel = roomChannel;
        const isCurrentChannel = () => channel === roomChannel && session === roomSession;

        roomChannel
          .on("postgres_changes", {
            event: "INSERT", schema: "public", table: "wishlist_items",
            filter: "room_id=eq." + requestedRoomId
          }, payload => {
            if (isCurrentChannel()) applyRealtimeChange(payload);
          })
          .on("postgres_changes", {
            event: "UPDATE", schema: "public", table: "wishlist_items",
            filter: "room_id=eq." + requestedRoomId
          }, payload => {
            if (isCurrentChannel()) applyRealtimeChange(payload);
          })
          .on("postgres_changes", {
            event: "DELETE", schema: "public", table: "wishlist_items"
          }, payload => {
            if (isCurrentChannel()) applyRealtimeChange(payload);
          })
          .on("presence", { event: "sync" }, () => {
            if (!isCurrentChannel()) return;
            const state = roomChannel.presenceState();
            const ids = Object.values(state).flat().map(meta => meta.user_id).filter(Boolean);
            const nextPresence = new Set(ids);
            const changed = nextPresence.size !== presenceUsers.size || ids.some(id => !presenceUsers.has(id));
            if (!changed && presenceReady) return;
            presenceUsers = nextPresence;
            presenceReady = true;
            renderParticipants();
            if (changed) void refreshRoomProfiles({ presenceChanged: true });
          })
          .subscribe(async status => {
            if (!isCurrentChannel()) return;
            const wasSubscribed = realtimeSubscribed;
            realtimeSubscribed = status === "SUBSCRIBED";

            if (realtimeSubscribed && !wasSubscribed) {
              await requestRecoverySnapshot();
              if (!isCurrentChannel() || !realtimeSubscribed) return;
              await refreshRoomProfiles();
            } else if (!realtimeSubscribed && ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
              requireFullSync();
              presenceUsers = new Set();
              presenceReady = false;
              renderParticipants();
              console.warn("Realtime временно недоступен; включена полная фоновая сверка списка.");
            }

            if (isCurrentChannel() && realtimeSubscribed && currentUserId) {
              try {
                const profile = roomProfiles.find(item => item.user_id === (presenceUserId || currentUserId));
                await roomChannel.track({
                  user_id: presenceUserId || currentUserId,
                  display_name: profile ? profile.display_name : "Участник",
                  online_at: new Date().toISOString()
                });
              } catch (error) {
                console.warn("Не удалось обновить онлайн-статус:", error);
              }
            }
          });
      }

      function saveConnectedRoom() {
        try {
          localStorage.removeItem(DISMISSED_ROOM_STORAGE_KEY);
          localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify({ roomId, inviteCode: strict ? null : inviteCode, telegramId: getCurrentTelegramId() }));
        } catch (error) {
          console.warn("Не удалось сохранить общий список на этом устройстве:", error);
        }
      }

      async function loadRoomInvite(session, id) {
        if (inviteCode) return;
        try {
          const { data, error } = await supabaseClient.from("wishlist_rooms")
            .select("invite_code").eq("id", id).maybeSingle();
          if (error) throw error;
          if (session !== roomSession || !data?.invite_code) return;
          inviteCode = data.invite_code;
          saveConnectedRoom();
          updateRoomUi({ code: inviteCode });
        } catch (error) {
          console.warn("Не удалось восстановить код приглашения:", error);
        }
      }

      async function connectToRoom(id, code, { rememberOnAccount = true } = {}) {
        if (strict) {
          requireAccess();
          stopStrictRoomSync();
          listLoadSequence += 1;
          wishes = []; roomProfiles = []; pendingWishActions.clear(); pendingDeletes.clear();
          pendingWishInsert = null; editingWishId = null; editingBaseline = null; memorySnapshotSession = -1;
          elements.input.value = ""; elements.descriptionInput.value = ""; elements.wishUrlInput.value = "";
          activeWishSearch = ""; elements.searchInput.value = "";
          updateDashboard(summarizeWishes([])); notifyMemories();
          updateRoomUi({code:"",connected:false,phase:"loading",exitOpen:false});
        }
        suggestedDraft = "";
        priceMissingInSession = false; setPriceAvailability(false);
        clearPlanSession(); activeCategory = "all"; categoryMissingInSession = false; setCategoryAvailability(false);
        const session = ++roomSession;
        roomId = id;
        inviteCode = code || null;
        presenceUsers = new Set();
        presenceReady = false;
        roomProfiles = [];
        requireFullSync();
        saveConnectedRoom();
        renderListLoading();
        try {
          const loaded = await loadRoomItems();
          if (session !== roomSession || !currentAccess()) return;
          if (strict && !loaded) throw new Error("Strict Staging initial snapshot unavailable");
          // The verified room's first snapshot is available. Participant names and
          // invitation details can fill in later, without blocking actions or Realtime.
          void refreshRoomProfiles();
          void loadRoomInvite(session, id);
          if (!strict && rememberOnAccount && telegram && telegram.initData) {
            try {
              await apiCall("set_active_room", { roomId: id });
            } catch (preferenceError) {
              // Keep the current device usable if account-level preference
              // syncing is temporarily unavailable.
              console.warn("Не удалось синхронизировать выбранный общий список между устройствами:", preferenceError);
            }
          }
          if (session !== roomSession) return;
          await subscribeToRoom();
          if (session !== roomSession) return;
          startDeletionSync();
          updateConnectionUI(true);
        } catch (error) {
          if (session !== roomSession) return;
          suggestedDraft = "";
          roomSession += 1;
          clearPlanSession();
          roomId = null;
          inviteCode = null;
          updateConnectionUI(false);
          renderListError("Данные не удалены. Проверь интернет и повтори подключение.");
          throw error;
        }
      }

      function getRestorableRoom(saved, registeredRooms, dismissedRoomId, activeRoomId) {
        const registeredRoomIds = new Set(
          Array.isArray(registeredRooms)
            ? registeredRooms.map(room => room && room.room_id ? String(room.room_id) : null).filter(Boolean)
            : []
        );
        const preferredRoomId = activeRoomId ? String(activeRoomId) : null;
        const savedRoomId = saved && saved.roomId ? String(saved.roomId) : null;
        if (preferredRoomId && preferredRoomId !== dismissedRoomId && registeredRoomIds.has(preferredRoomId)) {
          // The caller has already checked that the saved room belongs to this Telegram account.
          const savedCode = savedRoomId === preferredRoomId ? saved.inviteCode || null : null;
          return { roomId: preferredRoomId, inviteCode: savedCode, source: "account" };
        }

        if (savedRoomId && savedRoomId !== dismissedRoomId
            && (!Array.isArray(registeredRooms) || registeredRoomIds.has(savedRoomId))) {
          return {
            roomId: savedRoomId,
            inviteCode: saved.inviteCode || null,
            source: "saved"
          };
        }

        if (Array.isArray(registeredRooms) && registeredRooms.length === 1 && registeredRooms[0].room_id) {
          const registeredRoomId = String(registeredRooms[0].room_id);
          if (registeredRoomId !== dismissedRoomId) {
            return { roomId: registeredRoomId, inviteCode: null, source: "registered" };
          }
        }
        return null;
      }

      async function disconnectFromRoom() {
        if (!roomId || !appReady || busy || disconnectBusy || addBusy || copyBusy || shareBusy || pendingWishActions.size > 0) {
          return false;
        }

        const disconnectedRoomId = roomId;
        disconnectBusy = true;
        updateActionButtons();

        try {
          // This is a device-local disconnect. No room, membership or wish rows are changed.
          localStorage.setItem(DISMISSED_ROOM_STORAGE_KEY, disconnectedRoomId);
          localStorage.removeItem(ROOM_STORAGE_KEY);
        } catch (error) {
          console.error("Не удалось сохранить отключение от общего списка:", error);
          disconnectBusy = false;
          updateActionButtons();
          showToast("Не удалось сохранить выход на этом устройстве. Попробуй ещё раз.");
          return false;
        }

        // Invalidate pending reads before detaching the current realtime channel.
        if (strict) stopStrictRoomSync();
        listLoadSequence += 1;
        suggestedDraft = "";
        roomSession += 1;
        roomId = null;
        inviteCode = null;
        wishes = [];
        priceMissingInSession = false; setPriceAvailability(false);
        clearPlanSession(); activeCategory = "all"; categoryMissingInSession = false; setCategoryAvailability(false);
        roomProfiles = [];
        presenceUsers = new Set();
        presenceReady = false;
        editingWishId = null;

        if (deletionSyncTimer !== null) {
          clearInterval(deletionSyncTimer);
          deletionSyncTimer = null;
        }

        const previousChannel = channel;
        channel = null;
        realtimeSubscribed = false;
        if (previousChannel && supabaseClient) {
          try {
            await supabaseClient.removeChannel(previousChannel);
          } catch (error) {
            // Local disconnection is still complete even if the transport is offline.
            console.warn("Не удалось сразу закрыть канал общего списка:", error);
          }
        }

        updateConnectionUI(false);
        render();
        updateRoomUi({ hint: "Ты вышел из общего режима на этом устройстве. Сам список и желания сохранены — можно создать новый список или подключиться к другому." });
        disconnectBusy = false;
        updateActionButtons();
        (elements.create.disabled ? $("connectionHeading") : elements.create).focus();
        showToast("Ты вышел из общего режима. Список сохранён.");
        return true;
      }

      async function createRoom() {
        if (!appReady || busy || disconnectBusy) return;
        updateRoomUi({ actionError: null });
        setBusy(true, "create");
        try {
          await ensureSignedIn();
          const { data, error } = await supabaseClient.rpc("create_wishlist_room");
          if (error) throw error;
          const result = Array.isArray(data) ? data[0] : data;
          if (!result || !result.room_id || !result.invite_code) {
            throw new Error("Supabase вернул неожиданный ответ при создании списка.");
          }
          if (!strict) { roomId = result.room_id; inviteCode = result.invite_code; }
          const starterRows = makeStarterWishes().map(w => ({
            room_id: strict ? result.room_id : roomId, text: w.text, done: false, priority: w.priority || 2
          }));
          const { error: insertError } = await supabaseClient.from("wishlist_items").insert(starterRows);
          if (insertError) {
            // The room RPC has already committed. Keep the newly created room usable
            // even if optional starter examples fail to insert.
            console.error("Не удалось добавить стартовые желания:", insertError);
          }
          await connectToRoom(strict ? result.room_id : roomId, strict ? result.invite_code : inviteCode);
          showToast(insertError
            ? "Список создан, но примеры желаний не добавились. Можно сразу записать своё первое желание."
            : "Список создан. Отправь код партнёру.");
        } catch (error) {
          console.error(error);
          updateRoomUi({ actionError: {action:"create", message:getFriendlyError(error, "Не удалось создать список. Попробуй ещё раз.")} });
        } finally {
          setBusy(false);
        }
      }

      async function joinRoom() {
        if (!appReady || busy || disconnectBusy) return;
        const code = elements.inviteInput.value.trim().toUpperCase();
        if (!code) {
          showToast("Введи код приглашения");
          return;
        }
        updateRoomUi({ actionError: null });
        setBusy(true, "join");
        try {
          await ensureSignedIn();
          const { data, error } = await supabaseClient.rpc("join_wishlist_room", {
            p_invite_code: code
          });
          if (error) throw error;
          const id = typeof data === "string" ? data : (Array.isArray(data) ? data[0] : data);
          const resolvedId = id && typeof id === "object" ? (id.room_id || id.join_wishlist_room) : id;
          if (!resolvedId) throw new Error("Код не найден или список уже заполнен.");
          await connectToRoom(resolvedId, code);
          if (strict && currentAccess()) elements.inviteInput.value = "";
          showToast("Список подключён");
        } catch (error) {
          console.error(error);
          updateRoomUi({ actionError: {action:"join", message:getFriendlyError(error, "Не удалось войти. Проверь код и подключение.")} });
        } finally {
          setBusy(false);
        }
      }

      function animateWishArrival(id) {
        if (id == null || document.hidden || appViews.wishes.hidden ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const row = Array.from(elements.list.children).find(node => node.dataset.wishId === String(id));
        const content = row?.querySelector(".wish-content");
        if (!content) return;
        content.classList.add("wish-arriving");
        const clear = () => content.classList.remove("wish-arriving");
        listen(content, "animationend", clear, { once: true });
        window.setTimeout(clear, 350);
      }

      function readWishReceipt(attempt) {
        return supabaseClient.from("wishlist_items").select("id")
          .eq("room_id", attempt.room).eq("id", attempt.id).maybeSingle();
      }

      function requestSeparateOrResend(attempt, draft, found) {
        attempt.phase = found ? "separate" : draft === attempt.draft ? "missing" : "missingSeparate";
        attempt.reviewedDraft = draft;
        showToast(insertPrompts[attempt.phase][1]);
      }

      async function addWish({title:textValue, url:urlValue, description:descriptionValue, priority:priorityValue, category:categoryValue, plannedFor, estimatedPrice}) {
        if (hasPlans() && plannedFor != null && plannedFor !== "" && !isPlanDay(plannedFor)) {showToast("Проверь дату плана."); return false;}
        const cleanText = String(textValue || "").trim().slice(0, 500);
        const cleanDescription = String(descriptionValue || "").trim().slice(0, 1200);
        const cleanPriority = [1, 2, 3].includes(Number(priorityValue)) ? Number(priorityValue) : 2;
        if (!cleanText) {
          showToast("Введите название желания");
          return false;
        }
        const cleanUrl = normalizeWishUrl(urlValue);
        if (cleanUrl === null) {
          showToast("Введите корректную ссылку, начинающуюся с http:// или https://");
          elements.wishUrlDisclosure.open = true;
          elements.wishUrlInput.focus();
          return false;
        }
        if (!roomId) {
          showToast("Сначала подключи общий список");
          return false;
        }
        if (addBusy) return false;
        const session = roomSession;
        const targetRoomId = roomId;
        const isCurrent = () => session === roomSession && roomId === targetRoomId;
        setAddBusy(true);
        try {
          const row = {
            room_id: targetRoomId, text: cleanText, done: false, url: cleanUrl || null,
            description: cleanDescription || null, priority: cleanPriority,
            ...(hasPlans() && plannedFor ? {planned_for: plannedFor} : {}),
            ...(hasPrices() && isWishPrice(estimatedPrice) ? { estimated_price_kopecks: estimatedPrice } : {}),
            ...(hasCategories() ? { category_id: normalizeCategory(categoryValue) } : {})
          };
          const draft = JSON.stringify(row);
          let attempt = currentWishInsert();
          if (attempt?.phase === "verify") {
            // Read only: a partner may already have edited or deleted the wish.
            const receipt = await readWishReceipt(attempt);
            if (!isCurrent()) return false;
            if (receipt.error) throw receipt.error;
            if (receipt.data && receipt.data.id !== attempt.id) throw new Error("Неожиданный ответ при проверке желания.");
            if (!receipt.data || draft !== attempt.draft) {
              if (receipt.data) void notifyRoom("new_wish", attempt.text);
              requestSeparateOrResend(attempt, draft, Boolean(receipt.data));
              return false;
            }
          } else {
            if (attempt && attempt.reviewedDraft !== draft) {
              // The warning must cover the draft that will actually be sent.
              requestSeparateOrResend(attempt, draft, attempt.phase === "separate");
              return false;
            }
            const resend = attempt?.phase === "missing"; // explicit, unchanged draft
            const id = resend ? attempt.id : createId();
            attempt = { room: targetRoomId, session, draft, text: cleanText, id, phase: "verify" };
            pendingWishInsert = attempt;
            let result = await supabaseClient.from("wishlist_items").insert({ ...row, id }).select("id").maybeSingle();
            if (!isCurrent()) return false;
            if (resend && result.error?.code === "23505") {
              // The original POST can still commit after an empty read. Reusing
              // its UUID prevents a duplicate; never update the existing row.
              result = await readWishReceipt(attempt);
            } else if (!resend && /^(?:22|23|42)[A-Z0-9]{3}$/.test(result.error?.code || "")) {
              // PostgreSQL explicitly rejected this fresh statement. Nothing to reconcile.
              pendingWishInsert = null;
            }
            if (result.error) throw result.error;
            if (result.data?.id !== id) throw new Error("Сохранение желания не подтверждено.");
          }
          if (!isCurrent()) return false;

          let refreshFailed = false;
          try {
            await loadRoomItems();
            if (isCurrent()) animateWishArrival(attempt.id);
          } catch (refreshError) {
            refreshFailed = true;
            console.error("Желание сохранено, но список не удалось обновить:", refreshError);
          }
          if (!isCurrent()) return false;
          pendingWishInsert = null;
          showToast(refreshFailed
            ? "Желание сохранено. Не удалось обновить список — открой приложение снова."
            : activeCategory !== "all" && activeCategory !== (normalizeCategory(categoryValue) ?? "")
              ? "Желание добавлено. Сбрось фильтр категории, чтобы его увидеть."
            : suggestedDraft && (activeWishFilter === "done" || (activeWishSearch.trim() &&
                !(cleanText + " " + cleanDescription).toLocaleLowerCase().includes(activeWishSearch.trim().toLocaleLowerCase())))
              ? "Желание добавлено, но скрыто текущим поиском или фильтром." : "Желание добавлено");
          void notifyRoom("new_wish", cleanText);
          return true;
        } catch (error) {
          console.error(error);
          if (isCurrent()) showToast(currentWishInsert()?.phase === "verify"
            ? "Сохранение не подтверждено. " + getFriendlyError(error, "Нажми ↻, чтобы проверить.")
            : "Не удалось добавить желание: " + getFriendlyError(error, "Попробуй ещё раз."));
          return false;
        } finally {
          setAddBusy(false);
        }
      }

      async function updateWishPriority(id, priorityValue) {
        if (!roomId) return;
        const nextPriority = Number(priorityValue);
        if (![1, 2, 3].includes(nextPriority)) return;
        const wish = wishes.find(item => item.id === id);
        if (!wish || pendingWishActions.has(id)) return;
        const previousPriority = [1, 2, 3].includes(Number(wish.priority)) ? Number(wish.priority) : 2;
        if (previousPriority === nextPriority) return;

        const targetRoomId = roomId;
        const session = roomSession;
        const notMatched = new Error("Приоритет уже изменился или желание недоступно. Проверь список.");
        pendingWishActions.add(id);
        const settle = prepareWishShift(elements.list, id, "priority");
        wish.priority = nextPriority;
        render();
        settle();

        try {
          let write = supabaseClient.from("wishlist_items").update({ priority: nextPriority })
            .eq("id", id).eq("room_id", targetRoomId);
          // Normal priority is 2; clients have always displayed legacy NULL as 2.
          write = previousPriority === 2 ? write.or("priority.eq.2,priority.is.null") : write.eq("priority", previousPriority);
          activePriorityWrites++;
          try {
            const { data, error } = await write.select("id").maybeSingle();
            if (error) throw error;
            if (!data) throw notMatched;
          } finally {
            activePriorityWrites--;
            settledPriorityWrites++;
          }
          if (session !== roomSession) return;
          showToast("Приоритет изменён");
        } catch (error) {
          if (error !== notMatched) console.error(error);
          if (session === roomSession) {
            const currentWish = wishes.find(item => item.id === id);
            if (currentWish === wish && currentWish.priority === nextPriority) {
              currentWish.priority = previousPriority;
              render();
            }
            showToast(error === notMatched ? notMatched.message : "Не удалось изменить приоритет: " + getFriendlyError(error, "Попробуй ещё раз."));
            requireFullSync(); // A failed refresh must not degrade to ID-only polling.
            try {
              await loadRoomItems();
            } catch (refreshError) {
              console.warn("Не удалось обновить приоритет после ошибки:", refreshError);
            }
          }
        } finally {
          pendingWishActions.delete(id);
          if (session === roomSession) render();
        }
      }

      // Complete from a rightward touch on card content; a tap on the check also reopens.
      let wishSwipe = null;
      function clearWishSwipe() {
        if (!wishSwipe) return;
        wishSwipe.row.classList.remove("is-swiping", "is-swipe-ready");
        wishSwipe.row.style.removeProperty("--wish-swipe-shift");
        wishSwipe = null;
      }
      listen(document, "pointerdown", event => {
        if (event.pointerType !== "touch") return;
        clearWishSwipe();
        if (!event.isPrimary || isSidebarSwipeEdge(event.clientX) ||
          appShell.classList.contains("sidebar-open") || appViews.wishes.hidden) return;
        const target = event.target instanceof Element ? event.target : null;
        const row = target?.closest("#wishList .wish:not(.done):not(.is-editing)");
        if (!row || target.closest("a, button, input, textarea, select, summary, [contenteditable], .wish-actions") ||
          row.querySelector(".check-button")?.disabled) return;
        wishSwipe = {
          row, id: event.pointerId, x: event.clientX, y: event.clientY,
          threshold: Math.max(56, Math.min(86, row.clientWidth * .24)),
          reduce: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          moved: false
        };
      }, { passive: true });

      listen(document, "pointermove", event => {
        if (event.pointerId !== wishSwipe?.id) return;
        const { row, x, y, threshold, reduce } = wishSwipe;
        const dx = event.clientX - x;
        const dy = Math.abs(event.clientY - y);
        if (!row.isConnected || dx < -12 || (dy > 12 && dy >= dx * .7)) {
          clearWishSwipe();
          return;
        }
        if (dx <= 12) return;
        wishSwipe.moved = true;
        row.classList.toggle("is-swipe-ready", dx >= threshold && dx > 1.6 * dy);
        if (!reduce) {
          row.classList.add("is-swiping");
          row.style.setProperty("--wish-swipe-shift", Math.min(16, dx * .16) + "px");
        }
      }, { passive: true });

      listen(document, "pointerup", event => {
        if (event.pointerId !== wishSwipe?.id) return;
        const { row, x, y, threshold, moved } = wishSwipe;
        const dx = event.clientX - x;
        const dy = Math.abs(event.clientY - y);
        clearWishSwipe();
        if (!moved || dx < threshold || dx <= 1.6 * dy || !row.isConnected ||
          appViews.wishes.hidden || appShell.classList.contains("sidebar-open") ||
          row.querySelector(".check-button")?.disabled) return;
        const wish = wishes.find(item => String(item.id) === row.dataset.wishId);
        if (wish && !wish.done && editingWishId !== wish.id) void toggleWish(wish.id);
      }, { passive: true });

      listen(document, "pointercancel", event => {
        if (event.pointerId === wishSwipe?.id) clearWishSwipe();
      }, { passive: true });
      listen(window, "blur", clearWishSwipe);

      async function toggleWish(id) {
        if (!roomId) {
          showToast("Сначала подключи общий список");
          return;
        }
        const wish = wishes.find(item => item.id === id);
        if (!wish || pendingWishActions.has(id)) return;
        const targetRoomId = roomId;
        const session = roomSession;
        const nextDone = !wish.done;
        const notMatched = new Error("Желание уже удалено или изменено. Обнови список.");
        let changeSaved = false;
        const finishFocus = retainWishCheckFocus(elements.list, id);
        pendingWishActions.add(id);
        try {
          render();
          const { data: updatedRow, error } = await supabaseClient
            .from("wishlist_items")
            .update({ done: nextDone })
            .eq("id", id)
            .eq("room_id", targetRoomId)
            .eq("done", !nextDone) // Only the participant who changed state sends the notification.
            .select("id")
            .maybeSingle();
          if (error) throw error;
          if (session !== roomSession) return;
          if (!updatedRow) throw notMatched;
          changeSaved = true;
          // Apply the acknowledgement only if Realtime hasn't already replaced the row.
          if (roomId === targetRoomId && wishes.find(item => item.id === id) === wish) wish.done = nextDone;

          let refreshFailed = false;
          try {
            await loadRoomItems();
          } catch (refreshError) {
            refreshFailed = true;
            // The partner may have changed the same row without changing its ID.
            requireFullSync();
            console.error("Изменение сохранено, но список не удалось обновить:", refreshError);
          }
          if (session !== roomSession) return;
          void notifyRoom(nextDone ? "completed_wish" : "reopened_wish", wish.text);
          showToast(refreshFailed
            ? "Изменение сохранено. Список обновится при следующем открытии."
            : (nextDone ? "Желание отмечено выполненным" : "Отметка снята"));
        } catch (error) {
          if (session !== roomSession) return;
          if (error !== notMatched) console.error(error);
          requireFullSync();
          let refreshed = false;
          try {
            refreshed = await loadRoomItems();
          } catch (refreshError) {
            console.warn("Не удалось сверить желание после ошибки изменения:", refreshError);
          }
          if (session !== roomSession) return;
          // A lost ACK is not a failed write. A fresh snapshot proves the current
          // state, not who changed it: never replay the toggle or notify on this path.
          if (refreshed && wishes.some(item => item.id === id && item.done === nextDone)) {
            showToast(nextDone ? "Желание уже отмечено выполненным" : "Отметка уже снята");
            return;
          }
          if (!refreshed && error !== notMatched) {
            showToast("Не удалось подтвердить отметку. Сверим список при подключении.");
            return;
          }
          showToast("Не удалось изменить желание: " + getFriendlyError(error, "Попробуй ещё раз."));
        } finally {
          pendingWishActions.delete(id);
          const celebrate = roomId === targetRoomId && changeSaved && nextDone
            && wishes.some(item => item.id === id && item.done);
          let painted = false;
          try { render(); painted = true; }
          finally { finishFocus(painted && session === roomSession && roomId === targetRoomId && !isAppInactive()); }
          if (celebrate && !document.hidden && !appViews.wishes.hidden && telegram?.isActive !== false) {
            indicateConfirmedWish(elements.list, id);
            try { telegram?.HapticFeedback?.notificationOccurred?.("success"); } catch (_) {
              // Unsupported Telegram versions must never affect saved changes.
            }
          }
        }
      }

      function startEditingWish(id) {
        if (pendingWishActions.has(id)) return;
        const wish = wishes.find(item => item.id === id);
        if (!wish) return;
        editingWishId = id;
        editingBaseline = { estimated_price_kopecks:wish.estimated_price_kopecks ?? null, planned_for: wish.planned_for ?? null, category_id: wish.category_id ?? null, text: wish.text, url: wish.url || null, description: wish.description || "" };
        render();
        const editor = elements.list.querySelector(".wish-edit-input");
        if (editor) {
          editor.focus();
          editor.select();
        }
      }

      function cancelEditingWish(id) {
        if (pendingWishActions.has(id) || editingWishId !== id) return;
        const row = elements.list.querySelector(".wish.is-editing");
        editingWishId = null;
        editingBaseline = null;
        render();
        row?.querySelector(".wish-more-button")?.focus({ preventScroll: true });
      }

      async function saveWishEdit(id, {title:textValue, url:urlValue, description:descriptionValue, category:categoryValue, plannedFor, estimatedPrice}) {
        if (!roomId || pendingWishActions.has(id)) return;
        const wish = wishes.find(item => item.id === id);
        if (!wish || editingWishId !== id) return;

        if (hasPlans() && plannedFor != null && plannedFor !== "" && !isPlanDay(plannedFor)) {showToast("Проверь дату плана."); return false;}
        const cleanText = String(textValue || "").trim().slice(0, 500);
        if (!cleanText) {
          showToast("Текст желания не может быть пустым");
          const editor = elements.list.querySelector(".wish-edit-input");
          if (editor) editor.focus();
          return;
        }
        const cleanUrl = normalizeWishUrl(urlValue);
        const nextDescription = String(descriptionValue || "").trim().slice(0, 1200);
        if (cleanUrl === null) {
          showToast("Введите корректную ссылку, начинающуюся с http:// или https://");
          const urlEditor = elements.list.querySelector(".wish-edit-url-input");
          if (urlEditor) {
            const disclosure = urlEditor.closest("details");
            if (disclosure) disclosure.open = true;
            urlEditor.focus();
          }
          return;
        }
        const nextUrl = cleanUrl || null;
        const baseline = editingBaseline || wish;
        const decision = planWishEdit(baseline, {
          text: cleanText, url: nextUrl, description: nextDescription,
          ...(hasPrices() && (estimatedPrice === null || isWishPrice(estimatedPrice)) ? {estimated_price_kopecks:estimatedPrice} : {}),
          ...(hasPlans() && plannedFor!==undefined ? {planned_for: plannedFor || null} : {}),
          ...(hasCategories() && categoryValue !== undefined ? {category_id: normalizeCategory(categoryValue)} : {})
        }, wish);
        if (decision.kind === "conflict") {
          const fieldLabel = { text: "название", description: "описание", url: "ссылку", category_id: "категорию", planned_for: "дату плана", estimated_price_kopecks:"примерную цену" }[decision.field];
          showToast("Партнёр изменил " + fieldLabel + ". Твой вариант остался в форме. Скопируй его и открой желание заново.");
          return;
        }
        if (decision.kind === "unchanged") {
          editingWishId = null;
          editingBaseline = null;
          render();
          showToast("Изменений нет");
          return;
        }
        const { patch } = decision;

        const session = roomSession;
        const targetRoomId = roomId;
        pendingWishActions.add(id);
        listLoadSequence += 1;
        render();

        try {
          let write = supabaseClient.from("wishlist_items").update(patch)
            .eq("id", id).eq("room_id", targetRoomId);
          // Compare in the write itself: the partner's change may not have reached this tab.
          if ("url" in patch) write = baseline.url == null
            ? write.is("url", null) : write.eq("url", baseline.url);
          if ("category_id" in patch) write = baseline.category_id == null
            ? write.is("category_id", null) : write.eq("category_id", baseline.category_id);
          if ("estimated_price_kopecks" in patch) write = baseline.estimated_price_kopecks == null
            ? write.is("estimated_price_kopecks",null) : write.eq("estimated_price_kopecks",baseline.estimated_price_kopecks);
          if ("planned_for" in patch) write=baseline.planned_for==null ? write.is("planned_for",null) : write.eq("planned_for",baseline.planned_for);
          const { data: updatedRow, error } = await write.select("id").maybeSingle();
          if (error) throw error;
          if (!updatedRow && ("url" in patch || "estimated_price_kopecks" in patch || "category_id" in patch || "planned_for" in patch) && session === roomSession) {
            requireFullSync();
            try { await loadRoomItems(); } catch { /* the next reconciliation will retry */ }
            if (session === roomSession) showToast("Изменения не сохранены: желание изменилось. Проверь список и открой его заново.");
            return;
          }
          if (!updatedRow) throw new Error("Желание уже удалено или изменено. Обнови список.");
          if (session !== roomSession) return;
          const currentWish = wishes.find(item => item.id === id);
          if (currentWish === wish) Object.assign(currentWish, patch);
          if (editingWishId === id) {
            editingWishId = null;
            editingBaseline = null;
          }
          showToast("Изменения сохранены");
          try {
            await loadRoomItems();
          } catch (refreshError) {
            requireFullSync();
            console.warn("Изменение сохранено; список обновится при сверке:", refreshError);
          }
        } catch (error) {
          console.error(error);
          if (session === roomSession) {
            showToast("Не удалось сохранить изменение: " + getFriendlyError(error, "Попробуй ещё раз."));
          }
        } finally {
          pendingWishActions.delete(id);
          if (session === roomSession) render();
        }
      }

      async function deleteWish(id) {
        if(trashBuild){
          const row=wishes.find(w=>w.id===id);
          if(trashMovesEnabled && row && !pendingWishActions.has(id)) trash.ask(row);
          return; // A trash intent never downgrades to a hard delete, even on an old server.
        }
        if (!roomId) {
          showToast("Сначала подключи общий список");
          return;
        }
        if (pendingWishActions.has(id)) return;

        const targetRoomId = roomId;
        const session = roomSession;
        const wishIndex = wishes.findIndex(item => item.id === id);
        if (wishIndex === -1) return;
        const settle = prepareWishShift(elements.list, id, "delete");
        const [removedWish] = wishes.splice(wishIndex, 1);
        pendingWishActions.add(id);
        pendingDeletes.set(id, session);
        listLoadSequence += 1;
        render();
        settle();
        elements.list.setAttribute("aria-busy", "false");

        try {
          const { data: deletedRow, error } = await supabaseClient
            .from("wishlist_items")
            .delete()
            .eq("id", id)
            .eq("room_id", targetRoomId)
            .select("id")
            .maybeSingle();
          if (error) throw error;
          if (!deletedRow) throw new Error("Желание уже удалено или доступ к нему изменился.");

          if (session !== roomSession) return;
          wishes = wishes.filter(item => item.id !== id);
          showToast("Желание удалено");
        } catch (error) {
          console.error(error);
          if (session !== roomSession) return;
          pendingDeletes.delete(id); // The recovery read must be able to restore the row.
          if (!wishes.some(item => item.id === id)) {
            wishes.splice(Math.min(wishIndex, wishes.length), 0, removedWish);
            render();
          }
          showToast("Не удалось удалить желание: " + getFriendlyError(error, "Попробуй ещё раз."));

          try {
            await loadRoomItems();
          } catch (refreshError) {
            console.warn("Не удалось проверить список после ошибки удаления:", refreshError);
          }
        } finally {
          if (pendingDeletes.get(id) === session) pendingDeletes.delete(id);
          pendingWishActions.delete(id);
          if (session === roomSession) render();
        }
      }

      const hasIdeaTitle = title => wishes.some(wish => normalizeWishIdeaTitle(wish.text) === normalizeWishIdeaTitle(title));
      bindWishIdeas(() => ({ session: roomSession, titles: wishes.map(wish => wish.text) }), (title, session) => {
        if (session !== roomSession) return "Список изменился. Попроси другую идею.";
        if (hasIdeaTitle(title)) return "Такое желание уже в списке. Попробуй другую идею.";
        if (editingWishId || addBusy || currentWishInsert()) return "Сначала закончи текущее изменение.";
        if (elements.input.value || elements.descriptionInput.value || elements.wishUrlInput.value || elements.priorityInput.value !== "2" || $("wishPlannedFor")?.value || $("wishPriceInput")?.value || $("wishCategoryInput")?.value) {
          return "В форме уже есть черновик. Сохрани его или очисти поля.";
        }
        closeTransientMenus();
        suggestedDraft = title;
        elements.input.value = title;
        openWishComposer(elements.addWishDisclosure);
        return null;
      });
      if (categoryReleaseEnabled) {
        // Controls mount only after the first successful room projection. Delegate once.
        listen(appViews.wishes, "change", event => {
          if (event.target.id !== "wishCategoryFilter" || !hasCategories()) return;
          activeCategory = event.target.value; render();
        });
        listen(appViews.wishes, "click", event => {
          if (event.target.id !== "clearWishCategory") return;
          activeCategory = "all"; render(); $("wishListTitle").focus({preventScroll:true});
        });
      }
      listen(elements.filterSelect, "change", () => setWishFilter(elements.filterSelect.value));
      for (const [id, value] of [["homeActiveFilter", "active"], ["homeDoneFilter", "done"]]) {
        listen($(id), "click", () => {
          // A status segment refines the current search/category rather than navigating away.
          setWishFilter(activeWishFilter === value ? "all" : value);
          revealRenderedWish(null);
        });
      }
      listen(elements.sortSelect, "change", () => setWishSort(elements.sortSelect.value));
      listen(elements.searchInput, "input", () => {
        activeWishSearch = elements.searchInput.value;
        updateSearchClearButton();
        render();
      });
      listen(elements.searchClear, "click", () => {
        elements.searchInput.value = "";
        activeWishSearch = "";
        updateSearchClearButton();
        render();
        elements.searchInput.focus();
      });
      listen(elements.input, "input", () => {
        if (suggestedDraft && normalizeWishIdeaTitle(suggestedDraft) !== normalizeWishIdeaTitle(elements.input.value)) suggestedDraft = "";
      });
      bindWishComposer(async draft => {
        const {title:text} = draft;
        // The partner may have added this suggestion between preview and save.
        // Leave receipt reconciliation for previously attempted writes untouched.
        if (suggestedDraft && normalizeWishIdeaTitle(text) === normalizeWishIdeaTitle(suggestedDraft)
            && !currentWishInsert() && hasIdeaTitle(text)) {
          showToast("Такое желание уже в списке. Измени название или выбери другую идею.");
          return false;
        }
        const saved = await addWish(draft);
        if (saved) suggestedDraft = "";
        return saved;
      });

      bindRoomActions({
        create: createRoom, join: joinRoom, copy: () => handleInvitation("copy"), share: () => handleInvitation("share"),
        requestExit() {
          if (!roomId || disconnectBusy || busy) return;
          updateRoomUi({ exitOpen: true });
          elements.cancelExitRoom.focus();
        },
        cancelExit() {
          if (disconnectBusy) return;
          updateRoomUi({ exitOpen: false });
          elements.exitRoom.focus();
        },
        exit: disconnectFromRoom
      });

      async function handleInvitation(mode) {
        if (!appReady || busy || copyBusy || shareBusy || !inviteCode) return;
        const code = inviteCode, session = roomSession;
        if (strict) {
          // Never share a synthetic Stage code with the legacy production bot URL.
          showToast("Отправка приглашений отключена на тестовом стенде. Код можно выделить вручную.");
          return;
        }
        if (mode === "share") shareBusy = true; else copyBusy = true;
        updateRoomUi({ inviteOutcome: "none" });
        updateActionButtons();
        try {
          const outcome = await offerInvite(mode, code, navigator);
          if (session === roomSession && inviteCode === code) updateRoomUi({ inviteOutcome: outcome });
        } finally {
          if (mode === "share") shareBusy = false; else copyBusy = false;
          updateActionButtons();
        }
      }

      function updateNetworkStatus() {
        if (strict && !currentAccess()) return;
        updateExperience({ offline: navigator.onLine === false });
      }

      listen(window, "offline", () => {
        updateNetworkStatus();
        showToast("Нет подключения. Проверь интернет.");
      });

      listen(window, "online", async () => {
        updateNetworkStatus();
        if (!roomId) return;
        showToast("Соединение восстановлено. Обновляем список…");
        const session = roomSession;
        const refreshed = await requestRecoverySnapshot();
        if (session !== roomSession) return;
        void refreshRoomProfiles();
        if (refreshed) showToast("Список синхронизирован");
      });

      async function init() {
        updateNetworkStatus();
        updateRoomUi({ status: "Подключаемся…", phase: "loading", hint: "Проверяем подключение и загружаем общий список.", connected: false });
        updateActionButtons();
        renderListLoading("Подключаемся к общему списку…");
        if (telegram) {
          try {
            telegram.ready();
            telegram.expand();
            // The Telegram bottom-sheet swipe competes with vertical page scrolling.
            // Keep the app expanded while allowing users to close it from Telegram's header.
            if (typeof telegram.disableVerticalSwipes === "function") {
              telegram.disableVerticalSwipes();
            }
            applyTelegramTheme();
          } catch (error) {
            console.warn("Telegram WebApp init:", error);
          }
        }
        if (!strict && (!window.supabase || !window.supabase.createClient)) {
          throw new Error("Не загрузилась библиотека Supabase.");
        }
        if (strict) requireAccess();
        supabaseClient = strict ? strictSdkFacade(protectedContext.supabaseClient) : window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
        wishes = [];
        renderListLoading("Подключаемся к общему списку…");

        const session = await ensureSignedIn();
        currentUserId = session && session.user ? session.user.id : null;
        const registration = strict ? await strictRegistration() : await registerTelegramProfile();
        if (strict) requireAccess();
        if (strict && typeof protectedContext.lease.inviteDraft === "string") elements.inviteInput.value = protectedContext.lease.inviteDraft;
        presenceUserId = (registration && registration.canonicalUserId) || currentUserId;
        if (!registration && telegram && telegram.initData) {
          console.warn("Telegram-профиль не удалось сохранить; остальные функции продолжают работать.");
        }
        let saved = null;
        let dismissedRoomId = null;
        try {
          saved = JSON.parse(localStorage.getItem(ROOM_STORAGE_KEY) || "null");
          dismissedRoomId = localStorage.getItem(DISMISSED_ROOM_STORAGE_KEY);
        } catch (_) {}

        const currentTelegramId = getCurrentTelegramId();
        const savedTelegramId = saved && saved.telegramId != null ? String(saved.telegramId) : null;
        if (saved && currentTelegramId && savedTelegramId !== currentTelegramId) {
          // A saved room belongs to the Telegram account that selected it.
          // Older untagged entries are discarded and can be restored from the
          // verified account's server memberships below.
          try {
            localStorage.removeItem(ROOM_STORAGE_KEY);
            localStorage.removeItem(DISMISSED_ROOM_STORAGE_KEY);
          } catch (storageError) {
            console.warn("Не удалось очистить выбор комнаты другого Telegram-аккаунта:", storageError);
          }
          saved = null;
          dismissedRoomId = null;
        }

        const savedRoomId = saved && saved.roomId ? String(saved.roomId) : null;
        const restorableRoom = getRestorableRoom(
          saved,
          registration && registration.rooms,
          dismissedRoomId,
          registration && registration.activeRoomId
        );
        let roomRestoreFailed = false;
        if (restorableRoom) {
          try {
            await connectToRoom(restorableRoom.roomId, strict ? null : restorableRoom.inviteCode, {
              rememberOnAccount: restorableRoom.source !== "account"
            });
            showToast(restorableRoom.source === "saved"
              ? "Общий список загружен"
              : restorableRoom.source === "account"
                ? "Общий список восстановлен с другого устройства"
                : "Общий список восстановлен");
          } catch (error) {
            roomRestoreFailed = true;
            console.warn("Не удалось восстановить общий список:", error);
            roomId = null;
            inviteCode = null;
            updateConnectionUI(false);
            updateRoomUi({ phase: "error", status: "Не удалось открыть список", hint: "Не получилось открыть сохранённый список. Данные не удалены: проверь интернет или введи код приглашения." });
            renderListError("Сохранённый список не удалён. Повтори открытие приложения после проверки интернета.");
            showToast("Не удалось загрузить список. Попробуй снова позже.");
          }
        } else {
          if (savedRoomId && savedRoomId === dismissedRoomId) {
            try { localStorage.removeItem(ROOM_STORAGE_KEY); } catch (_) {}
          }
          updateConnectionUI(false);
          render();
          elements.list.setAttribute("aria-busy", "false");
        }
        if (strict && !currentAccess()) return;
        appReady = true;
        updateActionButtons();
        if (!roomRestoreFailed) maybeStartOnboarding();
      }

      function dispose() {
        if (!strict || disposed) return;
        disposed = true; appReady = false;
        // Hide immediately even if the gate React unmount has not happened yet.
        if (appShell) { appShell.inert = true; appShell.style.display = "none"; }
        stopStrictRoomSync(); strictRoomAbort.abort();
        listLoadSequence += 1; roomSession += 1; memorySnapshotSession = -1;
        roomId = null; inviteCode = null; currentUserId = null; presenceUserId = null;
        wishes=[]; roomProfiles=[]; presenceUsers=new Set(); presenceReady=false;
        pendingWishActions.clear(); pendingDeletes.clear(); pendingWishInsert=null;
        editingWishId=null; editingBaseline=null; suggestedDraft=""; wishSearchMatcher=null; activeWishSearch="";
        for (const cleanup of strictCleanups.splice(0)) { try { cleanup(); } catch (_) {} }
        clearTimeout(toastTimer); window.clearTimeout(previewTargetTimer); clearSuppressedSidebarClick();
        window.cancelAnimationFrame(onboardingFrame); window.cancelAnimationFrame(onboardingAutoFrame);
        document.body.classList.remove("onboarding-active");
        for (const field of [elements.input,elements.descriptionInput,elements.wishUrlInput,elements.searchInput,elements.inviteInput]) if (field) field.value="";
        // Shared stores are cleared before unmount; a subsequent protected mount
        // requires a fresh page to avoid retained legacy listeners/async callbacks.
        try { if(trashBuild) trash.reset(); notifyMemories(); updateDashboard(summarizeWishes([])); } catch (_) {}
        try { updateRoomUi({connected:false,code:"",exitOpen:false,phase:"idle",disabled:true,actionError:null}); updateExperience({toast:"",toastVisible:false}); updateCoach({open:false}); } catch (_) {}
      }
      if (strict) {
        protectedContext.lease.signal.addEventListener("abort", dispose, {once:true});
        strictCleanups.push(() => protectedContext.lease.signal.removeEventListener("abort",dispose));
        if (!currentAccess()) loseAccess();
      }
      const ready = (disposed ? Promise.resolve() : init()).catch(error => {
        if (strict) { loseAccess(); return; }
        console.error("Ошибка запуска:", error);
        appReady = false;
        const friendlyMessage = getFriendlyError(error, "Проверь подключение и открой приложение снова.");
        updateRoomUi({ status: "Ошибка подключения", phase: "error", hint: friendlyMessage, connected: false });
        updateActionButtons();
        renderListError(friendlyMessage + " Данные не удалены. Можно попробовать ещё раз.");
        showToast("Ошибка запуска: " + friendlyMessage);
      });
      return { dispose, ready };
}

if (!strictStageRequested) runController();
