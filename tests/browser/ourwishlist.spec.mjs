import { rapidActionScenarios } from "../sync/rapid-actions.mjs";
import { runPrioritySyncScenarios } from "../sync/priority.mjs";
import {runWishFormScenarios} from "../forms/scenarios.mjs";
import { completionMotionScenarios } from '../completion-motion/scenarios.mjs';
import { runMemoryScenarios } from "../memories/scenarios.mjs";
import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { runSectionMotion } from "../section-motion/scenarios.mjs";
import { runNavigationScenarios } from "../navigation/scenarios.mjs";
import { runRedesignJourney } from "../redesign/visual-journey.mjs";
import {runTrashScenarios} from "../trash-fixture/scenarios.mjs";
import {runAgendaScenarios} from "../plans-fixture/agenda.mjs";


async function toggleThemeFromSidebar(page) {
  const shell = page.locator(".app-shell");
  const openedHere = !(await shell.evaluate(el => el.classList.contains("sidebar-open")));
  if (openedHere) await page.locator("#sidebarToggle").click();
  await page.locator("#themeToggle").click();
  if (openedHere) {
    const viewportWidth = page.viewportSize()?.width ?? 390;
    await page.locator("#sidebarBackdrop").click({ position: { x: viewportWidth - 2, y: 420 } });
    await expect(shell).not.toHaveClass(/sidebar-open/);
  }
}

async function installSafeAppMocks(page, { dismissOnboarding = true, simulateTelegramAccountSwitch = false, simulateStaleRoomAccount = false, simulateCanonicalProfiles = false, simulateCrossDeviceRoomRestore = false, simulateSavedCurrentRoom = false, simulateStaleVerifiedRoom = false, slowRestore = false, startupProbe = "", expectedConnected = false, expectRestoreFailure = false, duringStartup } = {}) {
  // Telegram and Supabase are mocked: tests never create accounts or write to production.
  await page.route("https://telegram.org/js/telegram-web-app.js", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
  );
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
  );
  await page.route("https://ehfwenpvztiqcvojkzun.supabase.co/**", route => route.abort());

  await page.addInitScript(({ simulateTelegramAccountSwitch, simulateStaleRoomAccount, simulateCanonicalProfiles, simulateCrossDeviceRoomRestore, simulateSavedCurrentRoom, simulateStaleVerifiedRoom, slowRestore, startupProbe }) => {
    const telegramCalls = { ready: 0, expand: 0, verticalSwipesDisabled: 0, headerColors: [], backgroundColors: [] };
    window.__telegramMockCalls = telegramCalls;
    const telegramEvents = new Map();
    window.__emitTelegramViewport = (name, data) => {
      for (const listener of telegramEvents.get(name) ?? []) listener(data);
    };
    window.__setTelegramMockActive = active => {
      window.Telegram.WebApp.isActive = active;
      for (const listener of telegramEvents.get(active ? "activated" : "deactivated") ?? []) listener();
    };
    window.Telegram = {
      WebApp: {
        version: "8.0",
        platform: "android",
        initData: "query_id=playwright-test&user=%7B%22id%22%3A123456%2C%22first_name%22%3A%22Test%22%7D",
        initDataUnsafe: { user: { id: 123456, first_name: "Test", username: "ourwishlist_test" } },
        colorScheme: "light",
        themeParams: {},
        viewportHeight: 844,
        viewportStableHeight: 844,
        isExpanded: true,
        isActive: true,
        onEvent(name, listener) {
          if (!telegramEvents.has(name)) telegramEvents.set(name, new Set());
          telegramEvents.get(name).add(listener);
        },
        ready() { telegramCalls.ready += 1; },
        expand() { telegramCalls.expand += 1; },
        setHeaderColor(color) { telegramCalls.headerColors.push(color); },
        setBackgroundColor(color) { telegramCalls.backgroundColors.push(color); },
        openTelegramLink(url) {
          telegramCalls.openedLinks ||= [];
          telegramCalls.openedLinks.push(url);
        },
        openLink() {},
        disableVerticalSwipes() { telegramCalls.verticalSwipesDisabled += 1; }
      }
    };
    const supabaseCalls = [];
    const authState = {
      userId: startupProbe === "warm" ? "ourwishlist-playwright-user" : simulateTelegramAccountSwitch ? "previous-telegram-session" : (simulateStaleRoomAccount ? "current-telegram-session" : null),
      anonymousSignIns: 0,
      signOutScopes: []
    };
    window.__authMockState = authState;
    if (simulateTelegramAccountSwitch || simulateStaleRoomAccount) {
      localStorage.setItem("our-wishlist-room-v2", JSON.stringify({
        roomId: "previous-account-room",
        inviteCode: "OLDROOM123",
        ...(simulateStaleRoomAccount ? { telegramId: "654321" } : {})
      }));
      localStorage.setItem("our-wishlist-dismissed-room-v1", "previous-dismissed-room");
    }
    if (simulateStaleVerifiedRoom) {
      localStorage.setItem("our-wishlist-room-v2", JSON.stringify({
        roomId: "stale-room", inviteCode: "OLDCODE123", telegramId: "123456"
      }));
    }
    if (simulateCrossDeviceRoomRestore) {
      localStorage.setItem("our-wishlist-room-v2", JSON.stringify({
        roomId: "older-room-one",
        inviteCode: "STALE12345",
        telegramId: "123456"
      }));
    }
    if (simulateSavedCurrentRoom && startupProbe !== "cold") {
      localStorage.setItem("our-wishlist-room-v2", JSON.stringify({
        roomId: "phone-selected-room",
        inviteCode: "PHONE12345",
        telegramId: "123456"
      }));
    }
    const testState = {
      items: [],
      wishReads: [],
      wishWriteCount: 0,
      wishUpdates: [],
      wishInsertCount: 0,
      wishLookups: [],
      channels: [],
      roomId: null,
      nextWishId: 1,
      returnEmptyUpdateOnce: false,
      returnEmptyDeleteOnce: false,
      returnInsertErrorOnce: false,
      notifyDelayMs: 0,
      activeRoomId: null,
      profiles: simulateCanonicalProfiles
        ? [
            { user_id: "canonical-telegram-user-one", display_name: "Первый аккаунт" },
            { user_id: "canonical-telegram-user-two", display_name: "Второй аккаунт" }
          ]
        : [{ user_id: "ourwishlist-playwright-user", display_name: "Test" }],
      channelStatus: "SUBSCRIBING",
      setRealtimeStatus(status) {
        this.channelStatus = status;
        this.channels.filter(channel => channel.active).forEach(channel => {
          if (channel.statusCallback) channel.statusCallback(status);
        });
      },
      addRemoteWish(values) {
        const row = {
          id: "remote-wish-" + this.nextWishId++,
          room_id: this.roomId,
          text: "Удалённое желание",
          done: false,
          url: null,
          description: "",
          priority: 2,
          created_at: new Date().toISOString(),
          ...values
        };
        this.items.push(row);
        return row;
      }
    };
    if (slowRestore) {
      const times = testState.startupTimes = {};
      testState.metadataWaiters = [];
      testState.waitForMetadata = () => new Promise(resolve => slowRestore === "hold"
        ? testState.metadataWaiters.push(resolve) : setTimeout(resolve, 850));
      testState.addRemoteWish({ room_id: "phone-selected-room", text: "Проверенное желание" });
      testState.addRemoteWish({ room_id: "older-room-one", text: "Другая комната" });
      new MutationObserver(() => {
        if (!times.rows && document.querySelector("#wishList [data-wish-id]")) times.rows = performance.now();
        if (!times.ready && document.querySelector("#connectionStatus")?.dataset.state === "connected"
            && document.querySelector('#addForm button[type="submit"]')?.disabled === false) times.ready = performance.now();
      }).observe(document, { subtree: true, childList: true, attributes: true });
    }
    window.__supabaseMockCalls = supabaseCalls;
    window.__ourWishlistTestState = testState;

    function projectColumns(row, columns) {
      if (!columns || columns === "*") return { ...row };
      return Object.fromEntries(columns.split(",").map(key => key.trim()).filter(Boolean).map(key => [key, row[key]]));
    }

    function emitDatabaseChange(eventType, row) {
      testState.channels.filter(channel => channel.active).forEach(channel => {
        channel.handlers
          .filter(handler => handler.event === "postgres_changes" && handler.filter.event === eventType)
          .forEach(handler => handler.callback({
            eventType,
            new: eventType === "DELETE" ? {} : { ...row },
            old: eventType === "DELETE" ? { ...row } : {}
          }));
      });
    }

    testState.emitDatabaseChange = emitDatabaseChange;
    testState.emitPresence = ids => {
      testState.presenceItems = { room: ids.map(user_id => ({ user_id })) };
      testState.channels.filter(channel => channel.active).forEach(channel =>
        channel.handlers.filter(handler => handler.event === "presence" && handler.filter.event === "sync")
          .forEach(handler => handler.callback()));
    };

    function createQuery(table) {
      let operation = "select";
      let payload = null;
      let columns = "*";
      let ordering = null;
      const filters = [];
      const matches = row => filters.every(([key, value, op]) => op === "normal-priority" ? row.priority == null || row.priority === 2 : op === "is" && value === null ? row[key] == null : row[key] === value);

      async function execute() {
        if (table === "wishlist_rooms") {
          if (slowRestore) await testState.waitForMetadata();
          const room = { id: testState.roomId, invite_code: "ABCDEF1234" };
          return { data: matches(room) ? [projectColumns(room, columns)] : [], error: null };
        }
        if (table !== "wishlist_items") return { data: [], error: null };
        if (operation !== "select") {
          testState.wishWriteCount++;
          if (testState.holdNextWishWrite) {
            testState.holdNextWishWrite = false;
            await new Promise(resolve => { testState.releaseWishWrite = resolve; });
            testState.releaseWishWrite = null;
          }
        }
        let rows = testState.items.filter(matches);
        if (operation === "select") {
          if (filters.some(([key]) => key === "id")) {
            testState.wishLookups.push(Object.fromEntries(filters));
            if (testState.failWishLookup) return { data: null, error: { code: "42501", message: "Lookup denied" } };
          }
          rows = rows.map(row => ({ ...row }));
          if (ordering) {
            rows.sort((a, b) => String(a[ordering.column] || "").localeCompare(String(b[ordering.column] || "")) * (ordering.ascending ? 1 : -1));
          }
          const kind = columns === "id" ? "id" : "full";
          testState.wishReads.push(kind);
          if (kind === "full" && testState.failNextFullRead) {
            testState.failNextFullRead = false;
            return { data: null, error: { message: "Failed to fetch" } };
          }
          // A test may hold the first snapshot and fail it; never hit a real backend.
          if (window.__activationReadGate) {
            await window.__activationReadGate;
            return { data: null, error: { code:"NETWORK", message:"mock snapshot unavailable" } };
          }
          testState.lastWishProjection = columns;
          if(kind==="full" && window.__traceWishProjections)(testState.projectionTrace??=[]).push(columns);
          if(columns.split(",").some(key=>key.trim()==="planned_for")){
            testState.planProbes=(testState.planProbes||0)+1;
            if(window.__mockMissingPlans) return {data:null,error:{code:"42703",message:"column wishlist_items.planned_for does not exist"}};
          }
          if (columns.split(",").some(key => key.trim() === "estimated_price_kopecks")) {
            testState.priceProbes = (testState.priceProbes || 0) + 1;
            if (window.__mockMissingWishPrice) return {data:null,error:{code:"42703",message:"column wishlist_items.estimated_price_kopecks does not exist"}};
          }
          if (columns.split(",").some(key => key.trim() === "category_id")) {
            testState.categoryProjectionCount = (testState.categoryProjectionCount || 0) + 1;
            if (window.__mockMissingWishCategory) return {data:null,error:{code:"42703",message:"column wishlist_items.category_id does not exist"}};
          }
          if (slowRestore && testState.wishReads.length === 1) await new Promise(resolve => setTimeout(resolve, 120));
          if (testState.holdWishRead === kind) {
            testState.holdWishRead = null;
            await new Promise(resolve => { testState.releaseWishRead = resolve; });
            testState.releaseWishRead = null;
          }
          return { data: rows.map(row => projectColumns(row, columns)), error: null };
        }
        if (operation === "insert") {
          if (!Array.isArray(payload)) testState.wishInsertCount += 1;
          if (testState.returnInsertErrorOnce) {
            testState.returnInsertErrorOnce = false;
            return { data: null, error: { code: "23514", message: "mock insert rejection" } };
          }
          const values = Array.isArray(payload) ? payload : [payload];
          if (values.some(value => value.id && testState.items.some(row => row.id === value.id))) {
            return { data: null, error: { code: "23505", message: "Duplicate primary key" } };
          }
          const inserted = values.map(value => ({
            id: "wish-" + testState.nextWishId++,
            created_at: new Date().toISOString(),
            done: false,
            priority: 2,
            ...value
          }));
          testState.items.push(...inserted);
          inserted.forEach(row => emitDatabaseChange("INSERT", row));
          if (testState.loseWishInsertReplyOnce) {
            const empty = testState.loseWishInsertReplyOnce === "empty";
            testState.loseWishInsertReplyOnce = false;
            return { data: null, error: empty ? null : { message: "Failed to fetch" } };
          }
          return { data: inserted.map(row => projectColumns(row, columns)), error: null };
        }
        if (operation === "update") {
          testState.wishUpdates.push({ ...payload });
          if (testState.returnEmptyUpdateOnce) {
            testState.returnEmptyUpdateOnce = false;
            return { data: [], error: null };
          }
          rows.forEach(row => Object.assign(row, payload));
          if ("done" in payload && testState.loseCompletionReplyOnce) {
            // The UPDATE committed. Neither its HTTP reply nor its Realtime echo arrived.
            testState.loseCompletionReplyOnce = false;
            return { data: null, error: { message: "Failed to fetch" } };
          }
          rows.forEach(row => emitDatabaseChange("UPDATE", row));
          if (payload.done === true && testState.undoNextCompletionBeforeRefresh) {
            testState.undoNextCompletionBeforeRefresh = false;
            rows.forEach(row => { row.done = false; });
          }
          return { data: rows.map(row => projectColumns(row, columns)), error: null };
        }
        if (operation === "delete") {
          if (testState.returnEmptyDeleteOnce) {
            testState.returnEmptyDeleteOnce = false;
            return { data: [], error: null };
          }
          if (testState.holdDelete) {
            await new Promise(resolve => { testState.releaseDelete = resolve; });
          }
          const removed = testState.items.filter(matches);
          testState.items = testState.items.filter(row => !matches(row));
          if (!testState.missDeleteEvent) removed.forEach(row => emitDatabaseChange("DELETE", row));
          return { data: removed.map(row => projectColumns(row, columns)), error: null };
        }
        return { data: [], error: null };
      }

      const query = {
        select(value = "*") { columns = value; return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        is(key, value) { filters.push([key, value, "is"]); return query; },
        or(expression) {
          if (expression !== "priority.eq.2,priority.is.null") throw new Error("Unsupported mock filter: " + expression);
          filters.push(["priority", 2, "normal-priority"]); return query;
        },
        order(column, options = {}) { ordering = { column, ascending: options.ascending !== false }; return query; },
        insert(value) { operation = "insert"; payload = value; return query; },
        update(value) { operation = "update"; payload = value; return query; },
        delete() { operation = "delete"; return query; },
        async maybeSingle() {
          const result = await execute();
          return { data: Array.isArray(result.data) ? (result.data[0] || null) : result.data, error: result.error };
        },
        then(resolve, reject) { return execute().then(resolve, reject); }
      };
      return query;
    }

    window.supabase = {
      createClient(url, key) {
        supabaseCalls.push({ type: "createClient", url, key });
        return {
          auth: {
            async getSession() {
              return {
                data: { session: authState.userId ? { user: { id: authState.userId } } : null },
                error: null
              };
            },
            async signInAnonymously() {
              authState.anonymousSignIns += 1;
              authState.userId = simulateTelegramAccountSwitch
                ? "fresh-telegram-session-" + authState.anonymousSignIns
                : "ourwishlist-playwright-user";
              return { data: { session: { user: { id: authState.userId } } }, error: null };
            },
            async signOut(options = {}) {
              authState.signOutScopes.push(options.scope || "default");
              authState.userId = null;
              return { error: null };
            }
          },
          functions: {
            async invoke(name, options) {
              supabaseCalls.push({ type: "invoke", name, options, userId: authState.userId });
              const action = options?.body?.action;
              if (action === "register") {
                if (slowRestore) {
                  testState.startupTimes.start = performance.now();
                  await new Promise(resolve => setTimeout(resolve, 220));
                }
                if (simulateTelegramAccountSwitch && authState.userId === "previous-telegram-session") {
                  return {
                    data: null,
                    error: {
                      name: "FunctionsHttpError",
                      context: new Response(JSON.stringify({
                        error: "Эта сессия уже привязана к другому Telegram-аккаунту. Открой приложение в отдельном профиле браузера."
                      }), { status: 409, headers: { "content-type": "application/json" } })
                    }
                  };
                }
                if (simulateStaleVerifiedRoom) {
                  testState.roomId = "verified-room";
                  return { data: { canonicalUserId: "canonical-telegram-account",
                    rooms: [{ room_id: "verified-room" }], activeRoomId: null }, error: null };
                }
                if (simulateCrossDeviceRoomRestore || simulateSavedCurrentRoom) {
                  testState.roomId = "phone-selected-room";
                  testState.activeRoomId = "phone-selected-room";
                  return {
                    data: {
                      canonicalUserId: "canonical-telegram-account",
                      rooms: [
                        { room_id: "older-room-one" },
                        { room_id: "phone-selected-room" },
                        { room_id: "older-room-two" }
                      ],
                      activeRoomId: "phone-selected-room"
                    },
                    error: null
                  };
                }
                return { data: { canonicalUserId: authState.userId, rooms: [], activeRoomId: null }, error: null };
              }
              if (action === "set_active_room") {
                testState.activeRoomId = options?.body?.roomId || null;
                return { data: { ok: true, activeRoomId: testState.activeRoomId }, error: null };
              }
              if (action === "support") {
                if (testState.supportFailure) return { data: { error: "Delivery failed" }, error: null };
                return { data: { ok: true, sent: true }, error: null };
              }
              if (action === "profiles") {
                if (slowRestore) {
                  await testState.waitForMetadata();
                  testState.startupTimes.profiles ??= performance.now();
                }
                return {
                  data: { profiles: testState.profiles },
                  error: null
                };
              }
              if (action === "notify") {
                if (testState.notifyDelayMs) {
                  await new Promise(resolve => setTimeout(resolve, testState.notifyDelayMs));
                }
                return { data: { ok: true, sent: false, reason: "no_other_member" }, error: null };
              }
              return { data: { canonicalUserId: "ourwishlist-playwright-user", rooms: [] }, error: null };
            }
          },
          async rpc(name, args) {
            supabaseCalls.push({ type: "rpc", name, args });
            if (window.__trashFixtureRpc && ["wish_trash_available","list_wish_trash","move_wish_to_trash","restore_trashed_wish"].includes(name)) return window.__trashFixtureRpc(name,args);
            // Shared smoke fixtures exercise the shipped confirmation flow. The dedicated
            // trash suite models idempotent retry, partner concurrency and recovery separately.
            if (name === "wish_trash_available") return {data:args.p_room===testState.roomId};
            if (name === "move_wish_to_trash") {
              const wish=testState.items.find(w=>w.id===args.p_item && w.room_id===args.p_room);
              const deleted=await createQuery("wishlist_items").delete().eq("id",args.p_item).eq("room_id",args.p_room).select("id").maybeSingle();
              if(wish&&deleted.data)(testState.archived??=new Map()).set(args.p_entry,wish);
              return {data:deleted.data?"moved":"unavailable"};
            }
            if (testState.rejectNextRoomAction === name && ["create_wishlist_room","join_wishlist_room"].includes(name)) {
              testState.rejectNextRoomAction = null;
              return { data:null, error:{message:name === "join_wishlist_room" ? "Неверный код приглашения" : "Failed to fetch"} };
            }
            if (name === "create_wishlist_room") {
              if (testState.holdRoomCreation) await new Promise(resolve => { testState.releaseRoomCreation = resolve; });
              testState.roomId = "ourwishlist-test-room";
              return { data: [{ room_id: testState.roomId, invite_code: "WISH123456" }], error: null };
            }
            if (name === "join_wishlist_room") {
              testState.roomId = "ourwishlist-test-room";
              return { data: testState.roomId, error: null };
            }
            return { data: null, error: { message: "Unsupported RPC" } };
          },
          from(table) { return createQuery(table); },
          channel(name) {
            const channel = {
              name,
              active: true,
              handlers: [],
              statusCallback: null,
              on(event, filter, callback) {
                this.handlers.push({ event, filter, callback });
                return this;
              },
              subscribe(callback) {
                this.statusCallback = callback;
                testState.channels.push(this);
                const acknowledge = () => {
                  if (this.active && callback) {
                    testState.channelStatus = "SUBSCRIBED";
                    return callback("SUBSCRIBED");
                  }
                };
                if (startupProbe) testState.releaseHandshake = acknowledge;
                else setTimeout(acknowledge, 0);
                return this;
              },
              presenceState() { return testState.presenceItems || {}; },
              async track() { return "ok"; }
            };
            return channel;
          },
          async removeChannel(channel) {
            if (channel) channel.active = false;
            return "ok";
          }
        };
      }
    };
  }, { simulateTelegramAccountSwitch, simulateStaleRoomAccount, simulateCanonicalProfiles, simulateCrossDeviceRoomRestore, simulateSavedCurrentRoom, simulateStaleVerifiedRoom, slowRestore, startupProbe });

  await page.goto(process.env.OWL_TEST_REACT === "1" ? "/our-wishlist/?v=react-preview" : "/");
  if (duringStartup) await duringStartup();
  await expect(page.locator("#connectionStatus")).toHaveText(expectRestoreFailure ? "Не удалось открыть список" : expectedConnected ? "Подключено 💗" : "Не подключено");
  await expect(page.locator("#premiumHeroTitle")).toBeVisible();
  if (dismissOnboarding) {
    await expect(page.locator("#onboardingOverlay")).toBeVisible();
    await page.locator("#onboardingSkip").click();
    await expect(page.locator("#onboardingOverlay")).toBeHidden();
  }
}

async function newMobilePage(browser, browserName, width, height = 844) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: browserName !== "firefox",
    colorScheme: "light"
  });
  const page = await context.newPage();
  await installSafeAppMocks(page);
  return { context, page };
}

async function createConnectedRoom(page) {
  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="connection"]').click();
  await page.locator("#createRoomButton").click();
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="wishes"]').click();
  await expect(page.locator("#viewWishes")).toBeVisible();
}

async function screenshot(page, testInfo, name) {
  const path = testInfo.outputPath(name);
  await mkdir(dirname(path), { recursive: true });
  await page.screenshot({ path, fullPage: true });
}

async function noHorizontalOverflow(page) {
  const size = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
  }));
  expect(size.content, `horizontal overflow: ${JSON.stringify(size)}`).toBeLessThanOrEqual(size.viewport);
}

runNavigationScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow});
runSectionMotion({test,expect,installSafeAppMocks});
runRedesignJourney({test,expect,installSafeAppMocks});

test("support sends through the bot and keeps the message when changing sections", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 320);
  try {
    await page.locator("#sidebarToggle").tap();
    const supportShortcut = page.locator('#appSidebar [data-view="support"]');
    const order = await supportShortcut.evaluate(button => {
      const drawer = button.closest("#appSidebar");
      const decorative = drawer.querySelector(".sidebar-bottom");
      if (drawer.closest("#react-root")) {
        return drawer.lastElementChild.classList.contains("sidebar-utilities") &&
          drawer.lastElementChild.contains(button) && [...drawer.querySelectorAll("button")].at(-1) === button;
      }
      return drawer.lastElementChild.contains(button) &&
        Boolean(decorative.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
    await supportShortcut.tap();
    await expect(page.locator("#viewSupport")).toBeVisible();
    await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-open/);
    await expect(page.locator("#viewWishes")).toBeHidden();
    await noHorizontalOverflow(page);
    await screenshot(page, testInfo, "support-light-320px.png");
    await page.locator('#supportForm button[type="submit"]').click();
    expect(await page.evaluate(() => window.__supabaseMockCalls.filter(call => call.options?.body?.action === "support"))).toEqual([]);
    await page.locator("#supportMessage").fill("   ");
    await page.locator('#supportForm button[type="submit"]').click();
    expect(await page.locator("#supportMessage").evaluate(el => el.checkValidity())).toBe(false);
    await page.locator("#supportTopic").selectOption("idea");
    await page.locator("#supportMessage").tap();
    await expect(page.locator("#supportMessage")).toBeFocused();
    await page.locator("#supportMessage").fill("Добавьте напоминания 💗\nСсылка https://example.com/?a=1&b=2");
    await page.locator('#supportForm button[type="submit"]').click();
    const calls = await page.evaluate(() => window.__supabaseMockCalls.filter(call => call.options?.body?.action === "support"));
    expect(calls).toHaveLength(1);
    expect(calls[0].options.body.topic).toBe("idea");
    expect(calls[0].options.body.message).toBe("Добавьте напоминания 💗\nСсылка https://example.com/?a=1&b=2");
    await expect(page.locator("#supportStatus")).toContainText("Обращение отправлено");
    await page.locator("#sidebarToggle").tap();
    await page.locator('[data-view="wishes"]').tap();
    await page.locator("#sidebarToggle").tap();
    await page.locator('[data-view="support"]').tap();
    await expect(page.locator("#supportTopic")).toHaveValue("idea");
    await expect(page.locator("#supportMessage")).toHaveValue("");
    await toggleThemeFromSidebar(page);
    await expect(page.locator("#supportMessage")).toHaveCSS("background-color", "rgb(48, 49, 51)"); // --duet-field
    const supportColors = await page.locator("#supportMessage").evaluate(el => {
      const style = getComputedStyle(el); return [style.color, style.backgroundColor];
    });
    expect(textContrast(...supportColors)).toBeGreaterThanOrEqual(4.5);
    await noHorizontalOverflow(page);
    await page.locator("#appSidebar").evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
    });
    await screenshot(page, testInfo, "support-dark-320px.png");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('[data-view="support"]')).toBeVisible();
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});

test("support handles delivery failure and clipboard errors without losing the draft", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.locator("#sidebarToggle").tap();
    await page.locator('[data-view="support"]').tap();
    await page.locator("#supportTopic").selectOption("usability");
    await page.locator("#supportMessage").fill("Неудобно выбирать приоритет");
    await page.evaluate(() => {
      window.__ourWishlistTestState.supportFailure = true;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async () => { throw new Error("Denied"); }
      } });
    });
    await page.locator('#supportForm button[type="submit"]').click();
    await expect(page.locator("#supportStatus")).toContainText("Не удалось подтвердить доставку");
    await page.locator("#supportCopy").click();
    await expect(page.locator("#supportStatus")).toContainText("скопируйте вручную");
    await expect(page.locator("#supportMessage")).toHaveValue("Неудобно выбирать приоритет");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async text => { window.__copiedSupportMessage = text; }
      } });
    });
    await page.locator("#supportCopy").click();
    await expect(page.locator("#supportStatus")).toContainText("Обращение скопировано");
    expect(await page.evaluate(() => window.__copiedSupportMessage)).toBe("OurWishlist — Рассказать о неудобстве\n\nНеудобно выбирать приоритет");
  } finally { await context.close(); }
});

test("support requires Telegram identity for bot delivery", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installSafeAppMocks(page);
  await page.locator('[data-view="support"]').click();
  await page.locator("#supportMessage").fill("Ошибка при открытии списка");
  await page.evaluate(() => { window.Telegram.WebApp.initData = ""; });
  await page.locator('#supportForm button[type="submit"]').click();
  await expect(page.locator("#supportStatus")).toContainText("Откройте OurWishlist через Telegram");
  await expect(page.locator("#supportMessage")).toHaveValue("Ошибка при открытии списка");
});

test.describe("mobile viewports", () => {
  for (const width of [320, 360, 375, 390, 414, 430]) {
    test(`${width}px portrait: no clipping and original sidebar navigation`, async ({ browser, browserName }, testInfo) => {
      const { context, page } = await newMobilePage(browser, browserName, width);
      try {
        await expect(page.locator(".duet-home")).toBeVisible();
        await expect(page.locator("#sidebarToggle")).toBeVisible();
        await expect(page.locator(".mobile-bottom-nav")).toHaveCount(0);
        await noHorizontalOverflow(page);
        await screenshot(page, testInfo, `mobile-${width}px.png`);
      } finally { await context.close(); }
    });
  }

  test("landscape: content remains inside the viewport", async ({ browser, browserName }, testInfo) => {
    const { context, page } = await newMobilePage(browser, browserName, 844, 390);
    try {
      await expect(page.locator(".duet-home")).toBeVisible();
      // At 844 CSS pixels the app intentionally switches to its wide sidebar layout.
      await expect(page.locator(".app-sidebar")).toBeVisible();
      await expect(page.locator("#sidebarToggle")).toBeHidden();
      await noHorizontalOverflow(page);
      await screenshot(page, testInfo, "mobile-landscape-844x390.png");
    } finally { await context.close(); }
  });
});

test("mobile header keeps its menu and wordmark inside Telegram safe areas after rotation", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 320, 568);
  try {
    const menu = page.locator("#sidebarToggle");
    const brand = page.locator(".app-topbar-brand");
    const bar = page.locator(".app-topbar");
    const initial = await menu.boundingBox();
    expect(initial).toMatchObject({ x: 13, y: 7, width: 44, height: 44 });

    for (const [width, height, systemTop, contentTop, left, right] of [
      [320, 568, 24, 36, 0, 0],
      [667, 375, 0, 20, 48, 16],
      [320, 568, 0, 0, 0, 0],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(([systemTop, contentTop, left, right]) => {
        const style = document.documentElement.style;
        style.setProperty("--tg-safe-area-inset-top", systemTop + "px");
        style.setProperty("--tg-content-safe-area-inset-top", contentTop + "px");
        style.setProperty("--tg-safe-area-inset-left", left + "px");
        style.setProperty("--tg-content-safe-area-inset-right", right + "px");
      }, [systemTop, contentTop, left, right]);
      const top = systemTop + contentTop;
      const button = await menu.boundingBox();
      const label = await brand.boundingBox();
      const header = await bar.boundingBox();
      expect(button).toMatchObject({ x: left + 13, y: top + 7, width: 44, height: 44 });
      expect(button.y + button.height).toBeLessThanOrEqual(header.y + header.height);
      expect(label.x).toBeGreaterThan(button.x + button.width);
      expect(label.y).toBeGreaterThanOrEqual(top);
      expect(Math.abs(label.x + label.width / 2 - (width + left - right) / 2)).toBeLessThan(1);
      expect(Math.abs(label.y + label.height / 2 - (top + 29))).toBeLessThan(1);
      await expect(page.locator("#networkStatus")).toHaveCSS("top", (58 + top) + "px");
      await expect(page.locator("#wishListTitle")).toHaveCSS("scroll-margin-top", (76 + top) + "px");
      await menu.tap();
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      const firstLink = page.locator('.sidebar-link[data-view="wishes"]');
      // Focusing the first link can legitimately scroll the brand out of view
      // in landscape. The scrollport and the actionable link must remain safe.
      const drawer = page.locator("#appSidebar");
      expect((await drawer.boundingBox()).y).toBeGreaterThanOrEqual(top);
      await expect(firstLink).toBeFocused();
      const link = await firstLink.boundingBox();
      expect(link.y).toBeGreaterThanOrEqual(top);
      expect(link.y + link.height).toBeLessThanOrEqual(height);
      await firstLink.tap();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
    }

    // Above the drawer breakpoint Telegram keeps the permanent sidebar.
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => {
      const style = document.documentElement.style;
      style.setProperty("--tg-safe-area-inset-top", "24px");
      style.setProperty("--tg-content-safe-area-inset-top", "46px");
      style.setProperty("--tg-safe-area-inset-left", "48px");
      style.setProperty("--tg-content-safe-area-inset-right", "32px");
    });
    await expect(menu).toBeHidden();
    const rail = await page.locator(".app-sidebar").boundingBox();
    const wideHeader = await bar.boundingBox();
    expect(rail.x).toBeGreaterThanOrEqual(48);
    expect(rail.y).toBeGreaterThanOrEqual(70);
    expect(wideHeader.y).toBeGreaterThanOrEqual(70);
    expect(wideHeader.x + wideHeader.width).toBeLessThanOrEqual(844 - 32);
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});

test("desktop layout keeps the sidebar and has no horizontal overflow", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installSafeAppMocks(page);
  await expect(page.locator(".app-sidebar")).toBeVisible();
  await expect(page.locator("#sidebarToggle")).toBeHidden();
  await expect(page.locator(".duet-home")).toBeVisible();
  await expect(page.locator(".mobile-bottom-nav")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await screenshot(page, testInfo, "desktop-1440x900.png");
});

test("mobile sidebar changes sections and closes after navigation", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    const shell = page.locator(".app-shell");
    const backdrop = page.locator("#sidebarBackdrop");
    await expect(backdrop).toHaveAttribute("inert", "");
    await expect(backdrop).toHaveCSS("pointer-events", "none");
    await expect(backdrop).toHaveCSS("transition-property", "opacity, visibility");
    await page.locator("#sidebarToggle").click();
    await expect(shell).toHaveClass(/sidebar-open/);
    await expect(backdrop).not.toHaveAttribute("inert", "");
    await expect(backdrop).toHaveCSS("opacity", "1");
    await page.locator('.sidebar-link[data-view="connection"]').click();
    await expect(page.locator("#viewConnection")).toBeVisible();
    await expect(page.locator("#connectionHeading")).toBeFocused();
    await expect(backdrop).toHaveAttribute("inert", "");
    await expect(backdrop).toHaveCSS("pointer-events", "none");
    await expect(backdrop).toHaveCSS("opacity", "0");
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="wishes"]').click();
    await expect(page.locator("#viewWishes")).toBeVisible();
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await screenshot(page, testInfo, "mobile-sidebar-navigation.png");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#sidebarToggle").click();
    await expect(backdrop).toHaveCSS("transition-property", "none");
    await page.locator('.sidebar-link[data-view="support"]').click();
    await expect(page.locator("#viewSupport > .page-heading")).toBeVisible();
    await expect(page.locator("#viewSupport > .page-heading")).toHaveCSS("animation-name", "none");
  } finally { await context.close(); }
});


test("shared-list and home participant surfaces remain dark in dark theme", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  const fixture = `
    <article class="home-participant">
      <span class="home-participant-avatar">A</span>
      <div class="home-participant-info">
        <div class="home-participant-name">Тестовый участник</div>
        <div class="home-participant-state online">В сети</div>
      </div>
    </article>`;
  await page.locator("#connectionParticipantList").evaluate((el, markup) => { el.innerHTML = markup; }, fixture);
  await page.locator("#homeParticipantList").evaluate((el, markup) => { el.innerHTML = markup; }, fixture);

  const connectionCard = page.locator("#connectionParticipantList .home-participant");
  const homeCard = page.locator("#homeParticipantList .home-participant");
  await toggleThemeFromSidebar(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const surfaces = await page.evaluate(() => {
    const read = selector => {
      const el = document.querySelector(selector);
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    return {
      connectionPanel: read("#viewConnection .connection-card"),
      membersPanel: read("#viewConnection .connection-members"),
      membersGroup: read("#connectionParticipantList"),
      connectionParticipant: read("#connectionParticipantList .home-participant"),
      homeParticipant: read("#homeParticipantList .home-participant"),
      wishList: read("#viewWishes .wish-list"),
      topbar: read(".app-topbar")
    };
  });
  expect(surfaces.connectionPanel).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.membersPanel).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.membersGroup).toBe("rgb(39, 40, 41)"); // --duet-surface; the group, not each row, is filled.
  expect(surfaces.connectionParticipant).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.homeParticipant).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.wishList).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.topbar).not.toBe("rgb(255, 255, 255)");

  await expect(connectionCard.locator(".home-participant-name")).toHaveCSS("color", "rgb(245, 240, 233)");
  await expect(homeCard.locator(".home-participant-state")).toHaveCSS("color", "rgb(163, 196, 176)");
  const rowSurface = async card => card.evaluate(el => {
    for (let node = el; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color.startsWith("rgb(")) return color;
    }
    return null;
  });
  await expect(homeCard).toBeVisible();
  expect(await rowSurface(homeCard)).toBe("rgb(32, 33, 34)");
  await page.locator("#sidebarToggle").click();
  await page.locator('#appSidebar [data-view="connection"]').click();
  await expect(connectionCard).toBeVisible();
  const darkRow = await rowSurface(connectionCard);
  expect(darkRow).toBe("rgb(39, 40, 41)"); // --duet-surface
  expect(textContrast(await connectionCard.locator(".home-participant-name").evaluate(el => getComputedStyle(el).color), darkRow)).toBeGreaterThanOrEqual(4.5);
  await screenshot(page, testInfo, "shared-participants-dark-theme.png");

  await toggleThemeFromSidebar(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(connectionCard).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const lightRow = await rowSurface(connectionCard);
  expect(lightRow).toBe("rgb(255, 253, 249)"); // --duet-surface
  expect(textContrast(await connectionCard.locator(".home-participant-name").evaluate(el => getComputedStyle(el).color), lightRow)).toBeGreaterThanOrEqual(4.5);
  await screenshot(page, testInfo, "shared-participants-light-theme.png");
});


test("shared visual shell uses our wording and soft block boundaries", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  await expect(page.locator("#premiumHeroTitle")).toHaveText("Вместе");
  const heroBorder = await page.locator(".duet-home").evaluate(el => getComputedStyle(el).borderTopColor);
  expect(heroBorder).not.toBe("rgb(255, 255, 255)");
  const shellBorder = await page.locator(".app-shell").evaluate(el => getComputedStyle(el).borderTopColor);
  expect(shellBorder).not.toBe("rgb(255, 255, 255)");
  await screenshot(page, testInfo, "our-space-organic-light.png");
  await toggleThemeFromSidebar(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const darkHeroBorder = await page.locator(".duet-home").evaluate(el => getComputedStyle(el).borderTopColor);
  expect(darkHeroBorder).not.toBe("rgb(255, 255, 255)");
  await screenshot(page, testInfo, "our-space-organic-dark.png");
});

test("theme toggle changes the welcome hero for both themes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  const root = page.locator("html");
  const hero = page.locator(".duet-home");
  await expect(root).toHaveAttribute("data-theme", "light");
  const lightTitle = await hero.locator("h1").evaluate(el => getComputedStyle(el).color);
  await toggleThemeFromSidebar(page);
  await expect(root).toHaveAttribute("data-theme", "dark");
  const darkTitle = await hero.locator("h1").evaluate(el => getComputedStyle(el).color);
  const darkBackground = await hero.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(darkTitle).not.toBe(lightTitle);
  expect(darkBackground).toBe("rgba(0, 0, 0, 0)");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(32, 33, 34)");
  await expect(page.locator(".duet-start > span")).toHaveCSS("color", "rgb(189, 184, 185)");
  await screenshot(page, testInfo, "welcome-hero-dark-theme.png");
  await toggleThemeFromSidebar(page);
  await expect(root).toHaveAttribute("data-theme", "light");
  await screenshot(page, testInfo, "welcome-hero-light-theme.png");
});

test("Telegram Mini App bootstrap uses the WebApp API mock and no live backend", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  const calls = await page.evaluate(() => ({
    telegram: window.__telegramMockCalls,
    supabase: window.__supabaseMockCalls
  }));
  expect(calls.telegram.ready).toBe(1);
  expect(calls.telegram.expand).toBe(1);
  expect(calls.telegram.headerColors.length).toBeGreaterThan(0);
  expect(calls.telegram.backgroundColors.length).toBeGreaterThan(0);
  const registration = calls.supabase.find(call => call.type === "invoke");
  expect(registration).toBeTruthy();
  expect(registration.name).toBe("ourwishlist-api");
  expect(registration.options.body.action).toBe("register");
  expect(registration.options.body.initData).toContain("playwright-test");
});

test("switching Telegram accounts rotates only the local Supabase session and retries profile linking", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, { simulateTelegramAccountSwitch: true });

  const result = await page.evaluate(() => ({
    auth: window.__authMockState,
    registrations: window.__supabaseMockCalls
      .filter(call => call.type === "invoke" && call.options?.body?.action === "register")
      .map(call => call.userId),
    savedRoom: localStorage.getItem("our-wishlist-room-v2"),
    dismissedRoom: localStorage.getItem("our-wishlist-dismissed-room-v1")
  }));

  expect(result.auth.signOutScopes).toEqual(["local"]);
  expect(result.auth.anonymousSignIns).toBe(1);
  expect(result.auth.userId).toBe("fresh-telegram-session-1");
  expect(result.registrations).toEqual(["previous-telegram-session", "fresh-telegram-session-1"]);
  expect(result.savedRoom).toBeNull();
  expect(result.dismissedRoom).toBeNull();
  await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
});

test("saved room from another Telegram account is not restored after an anonymous session reset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, { simulateStaleRoomAccount: true });

  const result = await page.evaluate(() => ({
    auth: window.__authMockState,
    registrations: window.__supabaseMockCalls
      .filter(call => call.type === "invoke" && call.options?.body?.action === "register")
      .map(call => call.userId),
    savedRoom: localStorage.getItem("our-wishlist-room-v2"),
    dismissedRoom: localStorage.getItem("our-wishlist-dismissed-room-v1")
  }));

  expect(result.auth.signOutScopes).toEqual([]);
  expect(result.auth.anonymousSignIns).toBe(0);
  expect(result.auth.userId).toBe("current-telegram-session");
  expect(result.registrations).toEqual(["current-telegram-session"]);
  expect(result.savedRoom).toBeNull();
  expect(result.dismissedRoom).toBeNull();
  await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
});


test("canonical Telegram profiles remain visible when room memberships use separate device session IDs", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await installSafeAppMocks(page, { simulateCanonicalProfiles: true });
  await createConnectedRoom(page);

  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="connection"]').click();

  await expect(page.locator("#connectionParticipantList .home-participant-name"))
    .toHaveText(["Первый аккаунт", "Второй аккаунт"]);
  await expect(page.locator("#connectionParticipantsCount")).toHaveText("2 из 2");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ["light", "dark"]) {
      const current = await page.locator("html").getAttribute("data-theme");
      if (current !== theme) await toggleThemeFromSidebar(page);
      const names = page.locator("#connectionParticipantList .home-participant-name");
      for (const name of await names.all()) {
        await expect(name).toHaveCSS("white-space", "normal");
        expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await expect(page.locator("#connectionParticipantList .home-participant-state").first()).toHaveCSS("font-size", "12px");
      await noHorizontalOverflow(page);
    }
  }
});


test("desktop restores the active shared room selected on a phone when the Telegram account has several rooms", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await installSafeAppMocks(page, {
    simulateCrossDeviceRoomRestore: true,
    expectedConnected: true
  });

  const state = await page.evaluate(() => ({
    roomId: window.__ourWishlistTestState.roomId,
    activeRoomId: window.__ourWishlistTestState.activeRoomId,
    savedRoom: JSON.parse(localStorage.getItem("our-wishlist-room-v2") || "null"),
    activeRoomCalls: window.__supabaseMockCalls
      .filter(call => call.type === "invoke" && call.options?.body?.action === "set_active_room")
      .map(call => call.options.body.roomId)
  }));
  expect(state.roomId).toBe("phone-selected-room");
  expect(state.activeRoomId).toBe("phone-selected-room");
  expect(state.savedRoom.roomId).toBe("phone-selected-room");
  expect(state.savedRoom.telegramId).toBe("123456");
  expect(state.savedRoom.inviteCode).toBe("ABCDEF1234");
  expect(state.activeRoomCalls).toEqual([]);
});

test("phone shares its locally saved room with the account registration", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, {
    simulateSavedCurrentRoom: true,
    expectedConnected: true
  });

  const registration = await page.evaluate(() => window.__supabaseMockCalls
    .find(call => call.type === "invoke" && call.options?.body?.action === "register"));
  expect(registration.options.body.activeRoomId).toBe("phone-selected-room");
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("our-wishlist-room-v2")).inviteCode))
    .toBe("PHONE12345");
  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="connection"]').click();
  await expect(page.locator("#inviteCodeText")).toHaveText("PHONE12345");
  await expect(page.locator("#copyInviteButton")).toBeVisible();
  await expect(page.locator("#shareInviteButton")).toBeVisible();
});

test("Duet rests on a flat surface without continuously animating offscreen decorations", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    for (const [theme, background] of [["light", "rgb(247, 243, 238)"], ["dark", "rgb(32, 33, 34)"]]) {
      if (theme === "dark") await toggleThemeFromSidebar(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("#appShell")).toHaveCSS("background-color", background);
      await expect(page.locator("#ambientGarden")).toHaveCount(0);
      const continuous = await page.locator("#viewWishes").evaluate(el =>
        el.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations === Infinity).length);
      expect(continuous).toBe(0);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("#progressFill")).toHaveCSS("transition-property", "none");
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});

test("only newly saved wishes animate, respecting reduced motion", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await page.evaluate(() => {
      window.__wishMotion = [];
      document.addEventListener("animationstart", event => {
        if (event.animationName !== "wish-arrive") return;
        window.__wishMotion.push(event.target.closest(".wish")?.querySelector(".wish-text")?.textContent);
      });
    });
    async function add(text, reject = false) {
      await page.locator("#addWishToggle").click();
      await page.locator("#wishInput").fill(text);
      if (reject) await page.evaluate(() => { window.__ourWishlistTestState.returnInsertErrorOnce = true; });
      await page.locator('#addForm button[type="submit"]').click();
      await expect(page.locator("#toast")).toContainText(reject ? "Не удалось добавить желание" : "Желание добавлено");
      if (reject) await page.locator("#closeAddWishComposer").click();
    }
    await add("Не сохранено", true);
    expect(await page.evaluate(() => window.__wishMotion)).toEqual([]);
    await add("Новая мечта с анимацией");
    await expect.poll(() => page.evaluate(() => window.__wishMotion)).toEqual(["Новая мечта с анимацией"]);
    await expect(page.locator("#wishList .wish-arriving")).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await add("Новая мечта без анимации");
    await expect(page.locator("#wishList .wish-arriving")).toHaveCount(0);
    expect(await page.evaluate(() => window.__wishMotion)).toEqual(["Новая мечта с анимацией"]);
  } finally { await context.close(); }
});

test("long lists avoid bulk row animations but keep intentional motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await installSafeAppMocks(page);
  const motion = await page.locator("#wishList").evaluate(list => {
    // Exercise the shipped CSS cascade, not machine-dependent timing thresholds.
    const rows = Array.from({ length: 1000 }, () => Object.assign(document.createElement("article"), { className: "wish" }));
    list.replaceChildren(...rows);
    const tail = rows.at(-1), content = document.createElement("span");
    content.className = "wish-content wish-arriving"; tail.append(content);
    const resting = rows.slice(30).every(row => getComputedStyle(row).animationName === "none");
    const check = document.createElement("button"), mark = document.createElement("span");
    check.className = "check-button"; check.setAttribute("aria-pressed", "true"); check.setAttribute("data-wish-confirmed", "");
    mark.className = "wish-check-mark"; check.append(mark); tail.append(check);
    const completion = getComputedStyle(mark).animationName, arrival = getComputedStyle(content).animationName;
    check.setAttribute("aria-pressed", "false");
    const undone = getComputedStyle(mark).animationName;
    check.setAttribute("aria-pressed", "true");
    list.append(rows[0]);
    return {resting, completion, undone, arrival, moved:getComputedStyle(rows[0]).animationName, tail:getComputedStyle(tail).animationName};
  });
  expect(motion).toEqual({resting:true,completion:"wish-seal-mark",undone:"none",arrival:"wish-arrive",moved:"none",tail:"none"});
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const selector of [".wish-check-mark", ".wish-arriving"])
    await expect(page.locator("#wishList " + selector)).toHaveCSS("animation-name", "none");
});

async function assertToolsPopoverPaint(page) {
  const panel = page.locator("#wishlistTools > .wishlist-tools-popover");
  await expect(panel).toBeVisible();
  const paint = await panel.evaluate(el => {
    const style = getComputedStyle(el);
    const color = style.backgroundColor.match(/[\d.]+/g).map(Number);
    return { alpha: color[3] ?? 1, image: style.backgroundImage,
      backdrop: style.backdropFilter || style.webkitBackdropFilter || "none", opacity: style.opacity,
      filter: style.filter, transform: style.transform };
  });
  expect(paint.alpha).toBe(1);
  expect(paint.image).toBe("none");
  expect(paint.backdrop).toBe("none");
  expect(paint.opacity).toBe("1");
  expect(paint.filter).toBe("none");
  expect(paint.transform).toBe("none");
  const layout = await panel.evaluate(el => {
    const first = document.querySelector("#wishList .wish");
    return { mobile: window.innerWidth <= 760, panelBottom: el.getBoundingClientRect().bottom,
      rowTop: first?.getBoundingClientRect().top ?? null };
  });
  if (layout.mobile && layout.rowTop !== null) {
    expect(layout.panelBottom, "mobile tools must not overpaint wish rows").toBeLessThanOrEqual(layout.rowTop + 1);
  }
  for (const selector of ["#wishFilter", "#wishSort", ".wish-idea button:first-child"]) {
    const control = page.locator(selector);
    await control.scrollIntoViewIfNeeded();
    const hit = await control.evaluate(el => {
      const p = el.getBoundingClientRect();
      const node = document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2);
      return Boolean(node && (node === el || el.contains(node)));
    });
    expect(hit, selector + " must be the visible, interactive layer above wishes").toBe(true);
  }
}

test("wishlist filter is discreetly tucked into the tools popover", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 320);
  try {
    const tools = page.locator("#wishlistTools");
    const trigger = tools.locator(":scope > summary");
    const filter = page.locator("#wishFilter");

    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-label", "Фильтр, сортировка и идеи желаний");
    await expect(tools).not.toHaveAttribute("open", "");
    await expect(filter).toBeHidden();
    await expect(page.locator("#wishlistSection > .wish-filter-control")).toHaveCount(0);

    await trigger.click();
    await expect(tools).toHaveAttribute("open", "");
    await expect(filter).toBeVisible();
    await expect(filter.locator("option")).toHaveCount(3);
    await expect(filter).toHaveCSS("min-height", "44px");
    await expect(filter).toHaveCSS("width", /.+/);
    await assertToolsPopoverPaint(page);

    await filter.selectOption("active");
    await expect(filter).toHaveValue("active");
    await filter.selectOption("done");
    await expect(filter).toHaveValue("done");
    await screenshot(page, testInfo, "mobile-filter-inside-tools-popover.png");

    // Tapping outside must close the popover and release focus from its hidden controls.
    await page.locator("#premiumHeroTitle").click();
    await expect(tools).not.toHaveAttribute("open", "");
    await expect(filter).toBeHidden();
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#wishlistTools")))).toBe(false);

    // Closing by tapping the trigger must not leave a visible focus outline.
    await trigger.click();
    await expect(tools).toHaveAttribute("open", "");
    await trigger.click();
    await expect(tools).not.toHaveAttribute("open", "");
    await expect(tools.locator(".wishlist-tools-popover")).toBeHidden();
    await expect(tools.locator(".wishlist-tools-popover")).toHaveAttribute("hidden", "");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(tools.locator(".wishlist-tools-popover")).toHaveCSS("display", "none");
    await screenshot(page, testInfo, "mobile-filter-closed-without-ghost-layer.png");

    // Exercise the same close path with a real touch tap, not only a synthetic click.
    await trigger.tap();
    await expect(tools.locator(".wishlist-tools-popover")).toBeVisible();
    await trigger.tap();
    await expect(tools.locator(".wishlist-tools-popover")).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    const triggerFocusStyle = await trigger.evaluate(el => ({
      outlineStyle: getComputedStyle(el).outlineStyle,
      boxShadow: getComputedStyle(el).boxShadow
    }));
    expect(triggerFocusStyle.outlineStyle).toBe("none");
    expect(triggerFocusStyle.boxShadow).toBe("none");

    // Keyboard dismissal still returns focus to the trigger for accessibility.
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(tools).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(tools).not.toHaveAttribute("open", "");
    await expect(trigger).toBeFocused();

    await toggleThemeFromSidebar(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const darkFilterSurface = await filter.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(darkFilterSurface).not.toBe("rgb(255, 255, 255)");
    await screenshot(page, testInfo, "mobile-filter-tools-dark-theme.png");
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});

for (const width of [320, 390]) {
  test(`outside taps below the inline tools keep the intended wish (${width}px)`, async ({ browser, browserName }) => {
    const { context, page } = await newMobilePage(browser, browserName, width);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await createConnectedRoom(page);
      if (width === 320) await toggleThemeFromSidebar(page);
      const tools = page.locator("#wishlistTools");
      const trigger = tools.locator(":scope > summary");
      const target = page.locator("#wishList .wish").filter({hasText:"Устроить пикник вдвоём"});
      const targetId = await target.getAttribute("data-wish-id");
      const check = target.locator(".check-button");

      // Native touch dispatch must click the same control at pointerup, not
      // whatever row moves into its place when the inline tools collapse.
      async function tapOutside(control) {
        await control.evaluate(el => el.scrollIntoView({block:"center",behavior:"instant"}));
        await expect.poll(() => control.evaluate(el => {
          const box = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2));
        })).toBe(true);
        const box = await control.boundingBox();
        await page.touchscreen.tap(box.x + box.width/2, box.y + box.height/2);
        await expect(tools).toHaveJSProperty("open", false);
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
      }

      await trigger.tap();
      await expect(tools).toHaveJSProperty("open", true);
      await tapOutside(check);
      await expect(check).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => window.__ourWishlistTestState.items.filter(wish => wish.done).map(wish => wish.id))).toEqual([targetId]);
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishUpdates)).toHaveLength(1);

      const other = page.locator("#wishList .wish").filter({hasText:"Сходить на романтический ужин"});
      await trigger.tap();
      await expect(tools).toHaveJSProperty("open", true);
      await tapOutside(other.locator(".wish-more-button"));
      await expect(other.locator(".wish-menu")).toHaveJSProperty("open", true);
      await expect(page.locator("#wishList .wish-menu[open]")).toHaveCount(1);
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishUpdates)).toHaveLength(1);
    } finally { await context.close(); }
  });
}

test("desktop tools retain immediate outside-pointer dismissal and the intended click", async ({page}) => {
  await page.setViewportSize({width:1280,height:900});
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page);
  await page.locator('.sidebar-link[data-view="connection"]').click();
  await page.locator("#createRoomButton").click();
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
  await page.locator('.sidebar-link[data-view="wishes"]').click();
  const tools=page.locator("#wishlistTools");
  await tools.locator(":scope > summary").click();
  await expect(tools).toHaveJSProperty("open", true);
  const check=page.locator("#wishList .wish").filter({hasText:"Устроить пикник вдвоём"}).locator(".check-button");
  await check.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await expect.poll(()=>check.evaluate(el=>{
    const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })).toBe(true);
  const r=await check.boundingBox();
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
  await page.mouse.down();
  await expect(tools).toHaveJSProperty("open", false);
  await page.mouse.up();
  await expect(check).toHaveAttribute("aria-pressed","true");
  expect(await page.evaluate(()=>window.__ourWishlistTestState.wishUpdates)).toHaveLength(1);
  await noHorizontalOverflow(page);
});

test("search stays reachable when a mobile keyboard reduces the viewport", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    const search = page.locator("#wishSearch");
    await expect(page.locator("#wishlistTools")).not.toHaveAttribute("open", "");
    await expect(search).toBeVisible();
    await search.focus();
    await expect(search).toBeFocused();
    // This is a reduced-viewport simulation, not a physical software keyboard.
    await page.setViewportSize({ width: 390, height: 430 });
    await search.scrollIntoViewIfNeeded();
    await expect(search).toBeFocused();
    const bounds = await search.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(430);
    await noHorizontalOverflow(page);
    await screenshot(page, testInfo, "mobile-search-keyboard-viewport.png");
  } finally { await context.close(); }
});


test("wish priority controls expose three levels and priority sorting on mobile", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.locator("#addWishDisclosure").evaluate(el => { el.open = true; });
    const priority = page.locator("#wishPriorityInput");
    await expect(priority).toBeVisible();
    await expect(priority.locator("option")).toHaveCount(3);
    await expect(priority).toHaveValue("2");
    await expect(priority.locator('option[value="3"]')).toHaveText("Очень хочется");
    await expect(priority.locator('option[value="2"]')).toHaveText("В планах");
    await expect(priority.locator('option[value="1"]')).toHaveText("Когда-нибудь");

    await page.locator("#wishlistTools").evaluate(el => { el.open = true; });
    const sort = page.locator("#wishSort");
    await expect(sort).toHaveValue("priority-first");
    await expect(sort.locator('option[value="priority-first"]')).toHaveText("Сначала важные");
    await expect(sort).toBeVisible();
    await expect(priority).toHaveCSS("min-height", "44px");
    await screenshot(page, testInfo, "mobile-wish-priority-controls.png");
  } finally { await context.close(); }
});

for (const width of [320, 1280]) for (const theme of ["light", "dark"]) {
  test(`Duet compact rows preserve section order, filter state and touch targets at ${width}px in ${theme}`, async ({browser, browserName}) => {
    const mobile = width === 320;
    const context = await browser.newContext({viewport:{width,height:800},deviceScaleFactor:1,
      hasTouch:mobile,isMobile:mobile && browserName !== "firefox",reducedMotion:"reduce"});
    try {
      const page = await context.newPage();
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      if (await page.locator("html").getAttribute("data-theme") !== theme) {
        if (mobile) await toggleThemeFromSidebar(page); else await page.locator("#themeToggle").click();
      }
      await page.evaluate(()=>{
        const s=window.__ourWishlistTestState;
        for (const wish of [
          {id:"list-2",text:"Сделать альбом из наших фотографий и подписать каждый снимок",priority:2},
          {id:"list-3",text:"Встретить закат у моря",description:"Прогуляться после ужина",priority:3,
            category_id:"travel",planned_for:"2027-01-03",estimated_price_kopecks:500000},
          {id:"list-1",text:"Научиться кататься на коньках",priority:1},
          {id:"list-4",text:"Устроить пикник вдвоём",done:true}
        ]) s.emitDatabaseChange("INSERT",s.addRemoteWish(wish));
      });
      const headings=page.locator("#wishList > .wish-group-title"), active=page.locator("#homeActiveFilter"),
        done=page.locator("#homeDoneFilter"), rows=page.locator("#wishList > .wish");
      await expect(headings).toHaveText(["Сначала важное","В планах","Исполнено"]);
      expect(await rows.evaluateAll(rr=>rr.map(r=>r.dataset.wishId))).toEqual(["list-3","list-2","list-1","list-4"]);
      await expect(page.locator("#wishSearch")).toHaveCount(1);
      // A grouped surface must have only inner, inset dividers; never clip an adjacent action.
      const geometry=await rows.evaluateAll(rr=>rr.map(row=>{
        const style=getComputedStyle(row), divider=getComputedStyle(row,"::after");
        return {surface:style.backgroundColor,border:style.borderBottomWidth,shadow:style.boxShadow,
          top:style.borderTopLeftRadius,bottom:style.borderBottomLeftRadius,
          divider:divider.display!=="none" && divider.content!=="none" && divider.height==="1px",
          inset:parseFloat(divider.left)};
      }));
      expect(geometry.every(g=>g.surface===(theme==="dark"?"rgb(39, 40, 41)":"rgb(255, 253, 249)") &&
        g.border==="0px" && g.shadow==="none")).toBe(true);
      expect(geometry.map(g=>g.top)).toEqual(["12px","12px","0px","12px"]);
      if(await page.evaluate(()=>CSS.supports("selector(.wish:has(+ .wish-group-title))"))) {
        expect(geometry.map(g=>g.bottom)).toEqual(["12px","0px","12px","12px"]);
      }
      expect(geometry.map(g=>g.divider)).toEqual([false,false,true,false]);
      expect(geometry[2].inset).toBeGreaterThanOrEqual(44);
      const firstCheck=await rows.first().locator(".check-button").boundingBox();
      const firstMenu=await rows.first().locator(".wish-more-button").boundingBox();
      expect(Math.abs(firstCheck.y+firstCheck.height/2-firstMenu.y-firstMenu.height/2)).toBeLessThan(2);
      const priority=rows.first().locator(".wish-priority-badge"), category=rows.first().locator(".wish-category-tag");
      await expect(category).toHaveText("Поездки");
      await expect(rows.first().locator(".wish-plan-date")).toBeVisible();
      await expect(rows.first().locator(".wish-price-note")).toBeVisible();
      expect(Math.abs((await priority.boundingBox()).y-(await category.boundingBox()).y)).toBeLessThan(5);
      const title=rows.nth(1).locator(".wish-text");
      expect(await title.evaluate(el=>el.clientHeight >= el.scrollHeight - 1)).toBe(true);
      for (const button of [active,done,rows.first().locator(".check-button"),rows.first().locator(".wish-more-button")]) {
        const rect=await button.boundingBox();
        expect(Math.min(rect.width,rect.height)).toBeGreaterThanOrEqual(44);
      }
      await noHorizontalOverflow(page);
      if (process.env.OWL_LIST_SHOTS && browserName==="chromium") {
        await mkdir(process.env.OWL_LIST_SHOTS,{recursive:true});
        await expect(page.locator("#toast.show")).toHaveCount(0);
        await page.locator("#wishlistSection").screenshot({path:`${process.env.OWL_LIST_SHOTS}/list-${width}-${theme}.png`,animations:"disabled"});
      }
      await done.click(); await expect(done).toHaveAttribute("aria-pressed","true");
      await expect(active).toHaveAttribute("aria-pressed","false");
      await expect(rows).toHaveCount(1); await expect(headings).toHaveCount(0);
      await done.click(); await expect(rows).toHaveCount(4); await expect(done).toHaveAttribute("aria-pressed","false");
      const query=page.locator("#wishSearch");
      await query.fill("закат"); await expect(rows).toHaveCount(1);
      await active.click(); await expect(query).toHaveValue("закат"); await expect(rows).toHaveCount(1);
      await active.click(); await query.fill(""); await expect(rows).toHaveCount(4);
      await page.locator("#wishlistTools > summary").click();
      await page.locator("#wishFilter").selectOption("active");
      await expect(active).toHaveAttribute("aria-pressed","true");
      await page.locator("#wishSort").selectOption("newest");
      await expect(headings).toHaveCount(0);
      await expect(rows).toHaveCount(3);
      if(mobile) {
        await page.locator("#wishlistTools > summary").click();
        await page.locator("html").evaluate(el=>el.style.setProperty("font-size","200%"));
        await expect(rows.first().locator(".wish-text")).toHaveCSS("font-size","32px");
        expect(await rows.evaluateAll(rr=>rr.every(row=>{
          const box=row.querySelector(".wish-content").getBoundingClientRect();
          return [...row.querySelector(".wish-content").children].every(item=>{
            const rect=item.getBoundingClientRect();return rect.left>=box.left-1 && rect.right<=box.right+1 && item.scrollWidth<=item.clientWidth+1;
          });
        }))).toBe(true);
        await noHorizontalOverflow(page);
      }
    } finally { await context.close(); }
  });
}

for (const width of [320, 1280]) {
  test(`Duet shows completion without losing priority or other actions at ${width}px`, async ({ browser, browserName, page: desktop }) => {
    const mobile = width === 320 ? await newMobilePage(browser, browserName, width) : null;
    const page = mobile?.page ?? desktop;
    try {
      if (mobile) {
        await createConnectedRoom(page);
      } else {
        await page.setViewportSize({ width, height: 844 });
        await installSafeAppMocks(page);
        await page.locator('.sidebar-link[data-view="connection"]').click();
        await page.locator("#createRoomButton").click();
        await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
        await page.locator('.sidebar-link[data-view="wishes"]').click();
      }
      const ids = await page.evaluate(() => {
        const state = window.__ourWishlistTestState;
        const rows = [
          state.addRemoteWish({ text: "Приоритетное тестовое желание", priority: 3 }),
          state.addRemoteWish({ text: "Обычное тестовое желание", priority: 2 })
        ];
        rows.forEach(row => state.emitDatabaseChange("INSERT", row));
        return rows.map(row => row.id);
      });
      const high = page.locator(`#wishList [data-wish-id="${ids[0]}"]`);
      const normal = page.locator(`#wishList [data-wish-id="${ids[1]}"]`);
      await expect(high.locator(".wish-priority-badge")).toHaveText("Очень хочется");
      await expect(normal.locator(".wish-priority-badge")).toHaveText("В планах");
      const relativeOrder = () => page.locator("#wishList > .wish").evaluateAll((rows, ids) =>
        rows.map(row => row.dataset.wishId).filter(id => ids.includes(id)), ids);
      expect(await relativeOrder()).toEqual(ids);

      for (const [card, level, label] of [[high, "3", "Очень хочется"], [normal, "2", "В планах"]]) {
        const badge = card.locator(".wish-priority-badge");
        const check = card.locator(".check-button");
        await check.click();
        await expect(check).toHaveAttribute("aria-pressed", "true");
        await expect(badge).toHaveText("Исполнено");
        await expect(badge).not.toHaveAttribute("aria-label", /Приоритет/);
        await expect(badge).toHaveAttribute("data-priority", level);
        await expect(card).toHaveAttribute("data-priority", level);
        await card.locator(".wish-more-button").click();
        await expect(card.locator(".wish-menu-priority-option").filter({ hasText: label })).toHaveAttribute("aria-pressed", "true");
        await expect(card.getByRole("button", { name: "Изменить" })).toBeVisible();
        await card.locator(".wish-more-button").click();
        await check.click();
        await expect(check).toHaveAttribute("aria-pressed", "false");
        await expect(badge).toHaveText(label);
        await expect(card).toHaveAttribute("data-priority", level);
      }
      expect(await relativeOrder()).toEqual(ids);
      const writes = await page.evaluate(ids => {
        const state = window.__ourWishlistTestState;
        return { updates: state.wishUpdates, priorities: ids.map(id => state.items.find(row => row.id === id).priority) };
      }, ids);
      expect(writes).toEqual({ updates: [{ done: true }, { done: false }, { done: true }, { done: false }], priorities: [3, 2] });
      await noHorizontalOverflow(page);
    } finally { if (mobile) await mobile.context.close(); }
  });
}

for (const width of [320, 1280]) {
  test(`Duet heart-plus add action floats safely at bottom center and opens the full-width form at ${width}px`, async ({ browser, browserName, page: desktop }) => {
    const mobile = width === 320 ? await newMobilePage(browser, browserName, width) : null;
    const page = mobile?.page ?? desktop;
    try {
      if (mobile) {
        await createConnectedRoom(page);
      } else {
        await page.setViewportSize({ width, height: 844 });
        await installSafeAppMocks(page);
        await page.locator('.sidebar-link[data-view="connection"]').click();
        await page.locator("#createRoomButton").click();
        await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
        await page.locator('.sidebar-link[data-view="wishes"]').click();
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      const trigger = page.locator("#addWishToggle");
      const title = page.locator("#wishListTitle");
      const firstWish = page.locator("#wishList .wish").first();
      await expect(firstWish).toBeVisible();
      await expect(trigger).toHaveCount(1);
      await expect(trigger).toHaveText("Добавить");
      await expect(trigger).toHaveAccessibleName("Добавить желание");
      await expect(trigger.locator("svg")).toHaveAttribute("aria-hidden", "true");
      await expect(trigger.locator("path")).toHaveAttribute("d", /ZM12 8.4v5.5/);
      // A Telegram bottom inset reserves extra room for the home indicator.
      await page.evaluate(() => document.documentElement.style.setProperty("--tg-content-safe-area-inset-bottom", "24px"));
      await page.evaluate(() => window.scrollTo({top:0, behavior:"instant"}));


      await expect(trigger).toBeInViewport({ ratio: 1 });
      const sectionBox = await page.locator("#wishlistSection").boundingBox();
      const buttonBox = await trigger.boundingBox();
      expect(buttonBox.width).toBeCloseTo(124, 0);
      expect(buttonBox.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(sectionBox.x + sectionBox.width / 2 - buttonBox.x - buttonBox.width / 2)).toBeLessThan(1);
      await expect(trigger).toHaveCSS("animation-name", "none");
      await expect(trigger).toHaveCSS("transition-duration", "0s");
      expect(await page.evaluate(() => innerHeight) - buttonBox.y - buttonBox.height).toBeGreaterThanOrEqual(34);
      await page.evaluate(() => window.scrollTo({top:document.documentElement.scrollHeight, behavior:"instant"}));
      const lastWish = page.locator("#wishList .wish").last();
      const last = await lastWish.boundingBox();
      const dock = await page.locator(".wish-action-dock").boundingBox();
      expect(last.y + last.height).toBeLessThanOrEqual(dock.y + 1);
      expect((await trigger.boundingBox()).y).toBeCloseTo(buttonBox.y, 0);
      const toggle = page.locator("#wishlistTools > summary");
      await toggle.click(); await expect(trigger).toBeHidden();
      await toggle.click(); await expect(trigger).toBeVisible();
      const menu = firstWish.locator(".wish-more-button");
      await menu.click(); await expect(trigger).toBeHidden();
      await page.keyboard.press("Escape"); await expect(trigger).toBeVisible();
      const search = page.locator("#wishSearch");
      await search.fill("пикник"); await expect(trigger).toBeHidden();
      await page.locator("#wishSearchClear").click(); await expect(trigger).toBeHidden();
      await search.blur(); await expect(trigger).toBeVisible();
      const titleBox = await title.boundingBox();
      await noHorizontalOverflow(page);

      await page.emulateMedia({ reducedMotion: "no-preference" });
      await expect(trigger).toHaveCSS("animation-name", "duet-add-enter");
      await expect(trigger).toHaveCSS("animation-iteration-count", "1");
      await expect(trigger).toHaveCSS("animation-duration", "0.18s");
      // A real press contracts the settled capsule, then releasing outside
      // restores it without opening a draft.
      await trigger.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
      const center = await trigger.boundingBox();
      await page.mouse.move(center.x + center.width / 2, center.y + center.height / 2);
      await page.mouse.down();
      await expect.poll(() => trigger.evaluate(el => {
        const value = getComputedStyle(el).transform;
        return value !== "none" && new DOMMatrixReadOnly(value).a < 0.99;
      })).toBe(true);
      await page.mouse.move(1, 1); await page.mouse.up();
      await expect(trigger).toHaveCSS("transform", "none");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(trigger).toHaveCSS("animation-name", "none");

      await trigger.press("Enter");
      const composer = page.locator("#addWishComposer");
      await expect(page.locator("#wishInput")).toBeFocused();
      await expect(trigger).toBeHidden();
      const formBox = await composer.boundingBox();
      const shiftedWishBox = await firstWish.boundingBox();
      if (mobile) {
        expect(await composer.evaluate(el => el.matches(":modal"))).toBe(true);
        expect(formBox.x).toBeCloseTo(0,0);
        expect(formBox.width).toBeCloseTo(width,0);
        expect(formBox.y + formBox.height).toBeCloseTo(await page.evaluate(() => innerHeight),0);
      } else {
        expect(formBox.x).toBeCloseTo(titleBox.x, 0);
        expect(formBox.x + formBox.width).toBeCloseTo(sectionBox.x + sectionBox.width, 0);
        expect(formBox.y + formBox.height).toBeLessThanOrEqual(shiftedWishBox.y + 1);
      }
      await page.locator("#closeAddWishComposer").click();
      await expect(trigger).toBeFocused();
    } finally { await mobile?.context.close(); }
  });
}

test("wish composer stays editable before a shared room is connected", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.locator("#addWishToggle").tap();
    await expect(page.locator("#wishRoomHint")).toBeVisible();

    const title = page.locator("#wishInput");
    const description = page.locator("#wishDescriptionInput");
    const priority = page.locator("#wishPriorityInput");
    const url = page.locator("#wishUrlInput");
    await expect(title).toBeEnabled();
    await expect(description).toBeEnabled();
    await expect(priority).toBeEnabled();

    await title.tap();
    await expect(title).toBeFocused();
    await title.fill("Мечта до подключения");
    await description.tap();
    await expect(description).toBeFocused();
    await description.fill("Черновик можно подготовить заранее");
    await priority.tap();
    await priority.selectOption("3");
    await page.locator("#wishUrlToggle").tap();
    await expect(url).toBeEnabled();
    await url.tap();
    await expect(url).toBeFocused();
    await url.fill("https://example.com/dream");

    await page.locator('#addForm button[type="submit"]').click();
    await expect(page.locator("#toast")).toContainText("Сначала подключи общий список");
    await expect(title).toHaveValue("Мечта до подключения");
    await expect(description).toHaveValue("Черновик можно подготовить заранее");
    await expect(priority).toHaveValue("3");
    await expect(url).toHaveValue("https://example.com/dream");
    await expect(page.locator("#addWishDisclosure")).toHaveAttribute("open", "");
  } finally { await context.close(); }
});

test("Telegram content swipes do not collapse the mini app and mobile safe area is reserved", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await expect.poll(() => page.evaluate(() => window.__telegramMockCalls.verticalSwipesDisabled)).toBe(1);
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--tg-safe-area-inset-bottom", "34px");
    });
    const spacing = await page.locator(".app-content").evaluate(el => ({
      paddingBottom: Number.parseFloat(getComputedStyle(el).paddingBottom),
      urlScrollMargin: Number.parseFloat(getComputedStyle(document.querySelector("#wishUrlInput")).scrollMarginBottom)
    }));
    expect(spacing.paddingBottom).toBeGreaterThanOrEqual(78);
    expect(spacing.urlScrollMargin).toBeGreaterThanOrEqual(78);
  } finally { await context.close(); }
});



test("first-run onboarding guides the user, persists completion and can be replayed", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, { dismissOnboarding: false });
  const tour = page.locator("#onboardingOverlay");
  await expect(tour).toBeVisible();
  await expect(page.locator("#onboardingSpotlight")).toBeHidden();
  await expect(page.locator("#onboardingTitle")).toHaveText("Желания для двоих");

  await page.locator("#onboardingNext").click();
  await expect(page.locator("#viewConnection")).toBeVisible();
  await expect(page.locator("#onboardingTitle")).toHaveText("Как подключить список");
  await expect(page.locator("#createRoomButton")).toBeVisible();
  await expect(page.locator("#onboardingDescription")).toContainText("Создайте список или введите код партнёра");
  await expect(page.locator("#onboardingSpotlight")).toBeVisible();
  await page.locator("#onboardingBack").click();
  await expect(page.locator("#onboardingSpotlight")).toBeHidden();
  await page.locator("#onboardingNext").click();
  await expect(page.locator("#onboardingSpotlight")).toBeVisible();

  await page.locator("#onboardingNext").click();
  await expect(page.locator("#viewWishes")).toBeVisible();
  await expect(page.locator("#onboardingTitle")).toHaveText("Как добавить желание");
  await expect(page.locator("#onboardingDescription")).toContainText("Для сохранения нужен общий список");
  await expect(page.locator("#onboardingDescription")).toContainText("«Добавить» внизу по центру");
  await expect(page.locator("#addWishToggle")).toBeInViewport({ ratio: 1 });

  await page.locator("#onboardingNext").click();
  await expect(page.locator("#onboardingTitle")).toHaveText("Как задать приоритет");
  await expect(page.locator("#onboardingDescription")).toContainText("Приоритет можно выбрать при добавлении");
  await expect(page.locator("#addWishToggle")).toBeHidden();

  await page.locator("#onboardingNext").click();
  await expect(page.locator("#onboardingTitle")).toHaveText("Как отметить исполненное");
  await expect(page.locator("#wishProgress")).toBeVisible();
  await expect(page.locator("#onboardingDescription")).toContainText("галочку слева от желания");
  await screenshot(page, testInfo, "first-run-onboarding-progress-step.png");

  await expect(page.locator("#onboardingNext")).toHaveText("Подключить список");
  await page.locator("#onboardingNext").click();
  await expect(tour).toBeHidden();
  await expect(page.locator("#viewConnection")).toBeVisible();
  await expect(page.locator("#connectionHeading")).toBeFocused();
  expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>c.type==="rpc" &&
    ["create_wishlist_room","join_wishlist_room"].includes(c.name)))).toBe(false);
  await expect(page.locator("body")).not.toHaveClass(/onboarding-active/);
  expect(await page.evaluate(() => localStorage.getItem("our-wishlist-onboarding-v1"))).toBe("completed");

  await page.reload();
  await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
  await expect(tour).toBeHidden();
  await page.locator("#addWishToggle").click();
  await expect(page.locator("#wishPriorityInput")).toBeVisible();
  await page.locator("#closeAddWishComposer").click();
  await page.locator("#sidebarToggle").click();
  await expect(page.locator("#onboardingReplay")).toBeVisible();
  await page.locator("#onboardingReplay").click();
  await expect(tour).toBeVisible();
  await expect(page.locator("#onboardingTitle")).toHaveText("Желания для двоих");
  for (let step = 0; step < 3; step++) {
    await page.locator("#onboardingNext").click();
  }
  await expect(page.locator("#onboardingDescription")).toContainText("Приоритет можно выбрать при добавлении");
  await page.locator("#onboardingSkip").click();
  await expect(tour).toBeHidden();
});

test("onboarding replay in a connected room uses its actual actions", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await page.locator("#sidebarToggle").click();
    await page.locator("#onboardingReplay").click();
    const next = page.locator("#onboardingNext");
    const description = page.locator("#onboardingDescription");

    await next.click();
    await expect(page.getByRole("dialog", { name: "Как подключить список" })).toBeVisible();
    await expect(description).toContainText("Список уже подключён");
    await expect(description).toContainText("отправить код приглашения");
    await next.click();
    await expect(description).toContainText("«Добавить» внизу по центру");
    await expect(description).toContainText("остальные поля необязательны");
    await expect(description).not.toContainText("Подключитесь");
    await next.click();
    await expect(description).toContainText("меню ⋯ на карточке");
    await expect(page.locator("#wishList .wish-more-button").first()).toBeVisible();
    await page.locator("#onboardingSkip").click();
    await expect(page.locator("#onboardingOverlay")).toBeHidden();
  } finally { await context.close(); }
});

// End-to-end data-flow coverage uses the in-memory Supabase implementation above.
// It exercises the real UI handlers without writing to the production backend.
test.describe("wish insert retries", () => {
  const submit = page => page.locator('#addForm button[type="submit"]');
  const rowsWithTitle = (page, title) => page.evaluate(text =>
    window.__ourWishlistTestState.items.filter(item => item.text === text), title);
  const notifications = page => page.evaluate(() => window.__supabaseMockCalls
    .map(call => call.options?.body).filter(body => body?.action === "notify" && body.event === "new_wish"));
  const writes = page => page.evaluate(() => window.__ourWishlistTestState.wishInsertCount);

  async function submitWithoutReply(page, title, mode = true) {
    await page.evaluate(value => { window.__ourWishlistTestState.loseWishInsertReplyOnce = value; }, mode);
    await submit(page).click();
    await expect(page.locator("#wishInput")).toHaveValue(title);
  }

  test("one lost reply creates only one wish; a later identical submission is separate", async ({ browser, browserName }) => {
    const { context, page } = await newMobilePage(browser, browserName, 390);
    try {
      await createConnectedRoom(page);
      const title = "Билеты в планетарий";
      await page.locator("#addWishToggle").tap();
      await page.locator("#wishInput").fill(title);
      await submitWithoutReply(page, title);
      const [first] = await rowsWithTitle(page, title);
      expect(first).toBeDefined();
      expect(await notifications(page)).toHaveLength(0);

      // If the original row cannot be verified, no new write is permitted.
      await page.evaluate(() => { window.__ourWishlistTestState.failWishLookup = true; });
      await submit(page).click();
      expect(await writes(page)).toBe(1);
      await expect(page.locator("#wishInput")).toBeVisible();
      await expect(page.locator("#wishInput")).toHaveValue(title);
      expect(await notifications(page)).toHaveLength(0);

      // Another member can change the committed row before the sender retries.
      await page.evaluate(id => {
        window.__ourWishlistTestState.failWishLookup = false;
        window.__ourWishlistTestState.items.find(item => item.id === id).done = true;
      }, first.id);
      await submit(page).click();
      await expect(page.locator("#addWishToggle")).toBeVisible();
      expect(await writes(page)).toBe(1);
      expect(await rowsWithTitle(page, title)).toEqual([{ ...first, done: true }]);
      await expect(page.locator("#wishList .wish").filter({ hasText: title })).toHaveCount(1);
      expect(await notifications(page)).toHaveLength(1);

      await page.locator("#addWishToggle").tap();
      await page.locator("#wishInput").fill(title);
      await submit(page).click();
      await expect(page.locator("#addWishToggle")).toBeVisible();
      const rows = await rowsWithTitle(page, title);
      expect(rows).toHaveLength(2);
      expect(rows[1].id).not.toBe(first.id);
      expect(await notifications(page)).toHaveLength(2);
    } finally { await context.close(); }
  });

  test("a rejected write can be retried; changing only the draft description starts another wish", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
    await page.locator('.sidebar-link[data-view="wishes"]').click();
    await page.locator("#addWishToggle").click();
    const title = "Поездка";
    await page.locator("#wishInput").fill(title);
    await page.locator("#wishDescriptionInput").fill("В лес");
    await page.evaluate(() => {
      // Some older WebViews expose getRandomValues, but not randomUUID.
      Object.defineProperty(window.crypto, "randomUUID", { configurable: true, value: undefined });
      window.__ourWishlistTestState.returnInsertErrorOnce = true;
    });
    await submit(page).click();
    await expect(page.locator("#toast")).toContainText("Не удалось добавить желание");
    expect(await rowsWithTitle(page, title)).toHaveLength(0);
    await expect(page.locator("#wishDescriptionInput")).toHaveValue("В лес");
    await submitWithoutReply(page, title);
    expect(await rowsWithTitle(page, title)).toHaveLength(1);
    await expect(page.locator("#toast")).toContainText("Сохранение не подтверждено");
    await page.locator("#wishDescriptionInput").fill("К морю");
    await submit(page).click();
    expect(await rowsWithTitle(page, title)).toHaveLength(1);
    await expect(page.locator("#wishDescriptionInput")).toHaveValue("К морю");
    await expect(page.locator("#wishRoomHint")).toContainText("уже сохранено");
    await expect(submit(page)).toHaveAccessibleName("Добавить отдельное желание");
    await submit(page).click();
    await expect(page.locator("#addWishToggle")).toBeVisible();
    const rows = await rowsWithTitle(page, title);
    expect(rows.map(row => row.description)).toEqual(["В лес", "К морю"]);
    for (const row of rows) expect(row.id).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i);
    expect(rows[1].id).not.toBe(rows[0].id);
  });

  test("checking an unconfirmed save never resurrects a wish deleted by a partner", async ({ browser, browserName }) => {
    const { context, page } = await newMobilePage(browser, browserName, 390);
    try {
      await createConnectedRoom(page);
      const title = "Вечер кино";
      await page.locator("#addWishToggle").tap();
      await page.locator("#wishInput").fill(title);
      await submitWithoutReply(page, title, "empty"); // No error, but also no saved ID.
      const [original] = await rowsWithTitle(page, title);
      await page.evaluate(id => {
        const state = window.__ourWishlistTestState;
        const row = state.items.find(item => item.id === id);
        state.items = state.items.filter(item => item !== row);
        state.emitDatabaseChange("DELETE", row);
      }, original.id);
      await submit(page).click();
      expect(await rowsWithTitle(page, title)).toHaveLength(0);
      expect(await writes(page)).toBe(1);
      await expect(page.locator("#wishRoomHint")).toContainText("пока не найдено");
      await expect(submit(page)).toHaveAccessibleName("Отправить желание заново");
      expect(await notifications(page)).toHaveLength(0);

      // A late original commit and this explicitly approved resend must still
      // converge on a single ID, without undoing any state of the existing row.
      await page.evaluate(row => window.__ourWishlistTestState.items.push({ ...row, done: true }), original);
      await submit(page).click();
      await expect(page.locator("#addWishToggle")).toBeVisible();
      expect(await rowsWithTitle(page, title)).toEqual([{ ...original, done: true }]);
      expect(await notifications(page)).toHaveLength(1);
    } finally { await context.close(); }
  });

  test("the same draft is independent after switching rooms", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
    await page.locator('.sidebar-link[data-view="wishes"]').click();
    await page.locator("#addWishToggle").click();
    const title = "Встреча в субботу";
    await page.locator("#wishInput").fill(title);
    await submitWithoutReply(page, title);
    await page.locator('.sidebar-link[data-view="connection"]').click();
    await page.locator("#exitRoomButton").click();
    await page.locator("#confirmExitRoomButton").click();
    await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
    await page.locator("#createRoomButton").click();
    await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
    await page.locator('.sidebar-link[data-view="wishes"]').click();
    await expect(page.locator("#wishInput")).toHaveValue(title);
    await submit(page).click();
    await expect(page.locator("#addWishToggle")).toBeVisible();
    const rows = await rowsWithTitle(page, title);
    expect(rows.map(row => row.room_id)).toEqual(["phone-selected-room", "ourwishlist-test-room"]);
    expect(rows[1].id).not.toBe(rows[0].id);
    expect((await notifications(page)).map(body => body.roomId)).toEqual(["ourwishlist-test-room"]);
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishLookups)).toEqual([]);
  });
});

test("wish CRUD, priority and completion require confirmed database writes", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await page.evaluate(() => { window.__ourWishlistTestState.notifyDelayMs = 1500; });

    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Тестовое желание");
    await page.locator("#wishDescriptionInput").fill("Подробности тестового желания");
    await page.locator("#wishPriorityInput").selectOption("3");
    await page.locator("#wishUrlDisclosure > summary").click();
    await page.locator("#wishUrlInput").fill("https://example.com/product");
    await page.locator('#addForm button[type="submit"]').click();

    let wish = page.locator("#wishList .wish").filter({ hasText: "Тестовое желание" });
    await expect(wish).toBeVisible();
    await expect(wish).toContainText("Подробности тестового желания");
    await expect(wish.locator(".wish-link")).toHaveAttribute("href", "https://example.com/product");
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.some(item =>
      item.text === "Тестовое желание" && item.description === "Подробности тестового желания" &&
      item.priority === 3 && item.url === "https://example.com/product"
    ))).toBe(true);
    await expect(page.locator("#addWishDisclosure")).not.toHaveAttribute("open", "", { timeout: 1000 });
    await expect(page.locator("#addForm")).toHaveAttribute("aria-busy", "false");

    await wish.locator(".wish-more-button").click();
    await wish.locator(".wish-menu-item").filter({ hasText: "Изменить" }).click();
    // Editing replaces visible wish text with input values; locate the editing card
    // by its state class rather than a hasText filter that can no longer match.
    const editingWish = page.locator("#wishList .wish.is-editing");
    await expect(editingWish).toHaveCount(1);
    await expect(editingWish.locator(".wish-edit-input")).toBeFocused();
    await expect(editingWish.locator(".wish-edit-fields")).toHaveCSS("animation-name", "wish-editor-in");
    await editingWish.locator(".wish-edit-input").fill("Изменённое желание");
    await editingWish.locator(".wish-edit-description-input").fill("Обновлённое описание");
    await editingWish.locator(".wish-edit-url-input").fill("https://example.com/updated");
    await editingWish.locator(".wish-edit-action.save").click();

    wish = page.locator("#wishList .wish").filter({ hasText: "Изменённое желание" });
    await expect(wish).toBeVisible();
    await expect(wish).toContainText("Обновлённое описание");
    await expect(wish.locator(".wish-link")).toHaveAttribute("href", "https://example.com/updated");

    await wish.locator(".wish-more-button").click();
    await wish.locator(".wish-menu-priority-option").filter({ hasText: "Когда-нибудь" }).click();
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.find(item =>
      item.text === "Изменённое желание"
    )?.priority)).toBe(1);

    // A successful HTTP response with zero updated rows must not be reported as a save.
    await page.evaluate(() => {
      window.__ourWishlistTestState.returnEmptyUpdateOnce = true;
      window.__completionHaptics = [];
      window.Telegram.WebApp.HapticFeedback = {
        notificationOccurred(kind) {
          window.__completionHaptics.push(kind);
          throw new Error("Intentional unsupported Telegram SDK behavior");
        }
      };
    });
    await wish.locator(".check-button").click();
    await expect(page.locator("#toast")).toContainText("Не удалось изменить желание");
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.find(item =>
      item.text === "Изменённое желание"
    )?.done)).toBe(false);
    await expect(page.locator("#wishList [data-wish-confirmed]")).toHaveCount(0);
    const check = wish.locator(".check-button");
    await expect(check).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => window.__completionHaptics)).toEqual([]);

    await check.click();
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.find(item =>
      item.text === "Изменённое желание"
    )?.done)).toBe(true);
    // The failed native vibration does not undo the confirmed save.
    await expect.poll(() => page.evaluate(() => window.__completionHaptics)).toEqual(["success"]);
    await expect(check).toHaveAttribute("aria-pressed", "true");
    await expect(check).toHaveAttribute("aria-busy", "false");

    await check.click();
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.find(item =>
      item.text === "Изменённое желание"
    )?.done)).toBe(false);
    await expect(check).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => window.__completionHaptics)).toEqual(["success"]);

    await page.evaluate(() => { window.__ourWishlistTestState.returnEmptyDeleteOnce = true; });
    await wish.locator(".wish-more-button").click();
    await wish.getByRole("button",{name:"В корзину",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(page.getByRole("status").filter({hasText:"Желание или список недоступны"})).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.some(item =>
      item.text === "Изменённое желание"
    ))).toBe(true);
    await expect(page.locator("#wishList .wish").filter({ hasText: "Изменённое желание" })).toBeVisible();

    await wish.locator(".wish-more-button").click();
    await wish.getByRole("button",{name:"В корзину",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(page.locator("#wishList .wish").filter({ hasText: "Изменённое желание" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.some(item =>
      item.text === "Изменённое желание"
    ))).toBe(false);
  } finally {
    await context.close();
  }
});

test("full wish snapshots recover remote changes when Realtime is unavailable", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");

    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.setRealtimeStatus("CHANNEL_ERROR");
      state.items[0].text = "Удалённое изменение от второго участника";
      state.addRemoteWish({
        text: "Новое желание от второго участника",
        description: "Доставлено резервной синхронизацией",
        priority: 3
      });
      window.dispatchEvent(new Event("focus"));
    });

    await expect(page.locator("#wishList .wish").filter({ hasText: "Удалённое изменение от второго участника" })).toBeVisible();
    await expect(page.locator("#wishList .wish").filter({ hasText: "Новое желание от второго участника" })).toBeVisible();
    await expect(page.locator("#wishList .wish").filter({ hasText: "Доставлено резервной синхронизацией" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("room creation remains usable when starter examples cannot be inserted", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="connection"]').click();
    await page.evaluate(() => { window.__ourWishlistTestState.returnInsertErrorOnce = true; });
    await page.locator("#createRoomButton").click();

    await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
    await expect(page.locator("#toast")).toContainText("Список создан, но примеры желаний не добавились");
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.roomId)).toBe("ourwishlist-test-room");
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.items.length)).toBe(0);
  } finally {
    await context.close();
  }
});

const luminance = value => {
  const channels = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => channel / 255);
  const linear = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};
const textContrast = (foreground, background) => {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

for (const theme of ["light", "dark"]) {
  test(`create shared list button has accessible contrast in ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installSafeAppMocks(page);
    if (await page.locator("html").getAttribute("data-theme") !== theme) await toggleThemeFromSidebar(page);
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="connection"]').click();

    const button = page.getByRole("button", { name: "Создать общий список", exact: true });
    await expect(button).toBeEnabled();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(button).toBeVisible();
      const style = await button.evaluate(el => {
        const { color, backgroundColor, backgroundImage } = getComputedStyle(el);
        return { color, backgroundColor, backgroundImage, height: el.getBoundingClientRect().height };
      });
      // Opaque foreground and a solid fill make computed colors sufficient for this contrast check.
      expect(style.color).toMatch(/^rgb\(/);
      expect(style.backgroundColor).toMatch(/^rgb\(/);
      expect(style.backgroundImage).toBe("none");
      expect(style.height).toBeGreaterThanOrEqual(44);
      expect(textContrast(style.color, style.backgroundColor),
        `${theme}/${width}: ${style.color} on ${style.backgroundColor}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("light theme secondary labels maintain WCAG AA text contrast", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createConnectedRoom(page);
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });

    async function addWish(name, priority, description = "") {
      await page.locator("#addWishToggle").click();
      await page.locator("#wishInput").fill(name);
      await page.locator("#wishDescriptionInput").fill(description);
      await page.locator("#wishPriorityInput").selectOption(String(priority));
      await page.locator('#addForm button[type="submit"]').click();
      const card = page.locator("#wishList .wish").filter({ hasText: name });
      await expect(card).toBeVisible();
      return card;
    }

    const normalWish = await addWish("Желание с обычным приоритетом", 2, "Контраст описания");
    const lowWish = await addWish("Желание на потом", 1);
    await normalWish.locator(".check-button").click();
    await expect(normalWish).toHaveClass(/done/);

    const inspect = selectorSpecs => page.evaluate(specs => {
      const parse = color => {
        const values = color.match(/[\d.]+/g).map(Number);
        return [values[0], values[1], values[2], values[3] ?? 1];
      };
      const composite = (above, below) => {
        const alpha = above[3] + below[3] * (1 - above[3]);
        if (!alpha) return [0, 0, 0, 0];
        return [0, 1, 2].map(n => (above[n] * above[3] + below[n] * below[3] * (1 - above[3])) / alpha).concat(alpha);
      };
      const rgb = color => `rgb(${color.slice(0, 3).map(Math.round).join(', ')})`;
      return specs.map(([name, selector, pseudo]) => {
        const element = document.querySelector(selector);
        if (!element || !element.getClientRects().length || element.closest("[hidden], [inert]")) return { name, missing: true };
        let background = [0, 0, 0, 0], unsupported = false;
        for (let node = element; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (Number(style.opacity) !== 1) unsupported = true;
          if (background[3] < 0.999) {
            if (style.backgroundImage !== "none") unsupported = true;
            background = composite(background, parse(style.backgroundColor));
          }
        }
        if (background[3] < 0.999) return { name, missing: true };
        const style = getComputedStyle(element, pseudo || null);
        const foreground = parse(style.color);
        if (pseudo) foreground[3] *= Number(style.opacity || 1);
        return { name, foreground: rgb(composite(foreground, background)), background: rgb(background), unsupported };
      });
    }, selectorSpecs);
    // Test actual rendered states, including the drawer and the expanded form.
    await page.locator("#sidebarToggle").click();
    await expect(page.locator("#appSidebar")).not.toHaveAttribute("aria-hidden", "true");
    const sidebar = await inspect([
      ["sidebar utility", ".sidebar-utility-copy small"],
      ["sidebar count", "#sidebarWishCount"],
      ["sidebar support", "#appSidebar [data-view=support] strong"],
      ["sidebar label", ".sidebar-label"]
    ]);
    await page.locator("#sidebarBackdrop").click({ position: { x: 388, y: 420 } });
    await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-open/);
    const wishes = await inspect([
      ["muted label", ".duet-count > span"],
      ["wish description", "#wishList .wish-description"],
      ["normal priority", "#wishList .wish-priority-badge.normal"],
      ["low priority", "#wishList .wish-priority-badge.low"],
      ["completed wish", "#wishList .wish.done .wish-text"],
      ["completed status", "#wishList .wish.done .wish-priority-badge"]
    ]);
    await page.locator("#addWishToggle").click();
    await expect(page.locator("#wishInput")).toBeVisible();
    const form = await inspect([["input placeholder", "#wishInput", "::placeholder"]]);
    for (const { name, foreground, background, missing, unsupported } of [...sidebar, ...wishes, ...form]) {
      expect(missing, name + " must render and have an opaque inherited background").toBeFalsy();
      expect(unsupported, name + " must be measured on solid surfaces without opacity layers").toBeFalsy();
      expect(textContrast(foreground, background), `${name}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

test("mobile wish composer uses three compact rows and the centered header has sidebar settings", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 320);
  try {
    const brand = page.locator(".app-topbar-brand");
    const brandBounds = await brand.boundingBox();
    expect(brandBounds).toBeTruthy();
    expect(Math.abs((brandBounds.x + brandBounds.width / 2) - 160)).toBeLessThanOrEqual(3);
    await expect(brand.locator(".app-topbar-brand-mark")).toBeVisible();
    await expect(brand.locator("strong")).toHaveText("Наш вишлист");
    await expect(brand.locator(".app-topbar-brand-mark")).toHaveCSS("animation-name", "brand-bloom");
    await expect(brand.locator(".app-topbar-brand-mark")).toHaveCSS("animation-iteration-count", "1");

    await page.locator("#sidebarToggle").click();
    await expect(page.locator(".sidebar-utilities")).toBeVisible();
    await expect(page.locator("#themeToggle")).toContainText("Тема");
    await expect(page.locator("#onboardingReplay")).toContainText("Обучение");
    await page.locator("#themeToggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.locator("#sidebarBackdrop").click({ position: { x: 310, y: 420 } });
    await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-open/);

    await page.locator("#addWishToggle").click();
    const title = page.locator("#wishInput");
    const description = page.locator("#wishDescriptionInput");
    const priority = page.locator(".wish-priority-field");
    const [titleBox, descriptionBox, priorityBox] = await Promise.all([
      title.boundingBox(), description.boundingBox(), priority.boundingBox()
    ]);
    expect(titleBox).toBeTruthy();
    expect(descriptionBox).toBeTruthy();
    expect(priorityBox).toBeTruthy();
    expect(descriptionBox.y).toBeGreaterThan(titleBox.y + titleBox.height - 1);
    expect(priorityBox.y).toBeGreaterThan(descriptionBox.y + descriptionBox.height - 1);
    expect(descriptionBox.width).toBeGreaterThanOrEqual(220);
    await expect(priority.locator("select")).toBeVisible();
    await expect(priority.locator("select")).toHaveCSS("min-height", "44px");
    await expect(page.locator("#addWishComposer")).toHaveCSS("animation-name", "composer-reveal");

    // A disconnected account has no real progress. Check the original
    // clipping invariant with real synthetic room data instead of a fake count.
    await page.locator("#closeAddWishComposer").click();
    await createConnectedRoom(page);
    await expect(page.locator("#progressCount")).toHaveText("0 из 6");
    const capsule = await page.locator("#progressCount").boundingBox();
    const progress = await page.locator("#wishProgress").boundingBox();
    expect(capsule).toBeTruthy();
    expect(progress).toBeTruthy();
    expect(capsule.x).toBeGreaterThanOrEqual(progress.x);
    expect(capsule.x + capsule.width).toBeLessThanOrEqual(progress.x + progress.width + 1);
    await expect(page.locator("#progressCount")).toHaveCSS("white-space", "nowrap");
    await noHorizontalOverflow(page);
    await screenshot(page, testInfo, "mobile-composer-three-rows-and-centered-brand.png");
  } finally { await context.close(); }
});

test("wish cards show title, optional description, then priority; popovers close on outside tap and layer above cards", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Проверка порядка карточки");
    await page.locator("#wishDescriptionInput").fill("Описание перед уровнем приоритета");
    await page.locator("#wishPriorityInput").selectOption("3");
    await page.locator('#addForm button[type="submit"]').click();

    const wish = page.locator("#wishList .wish").filter({ hasText: "Проверка порядка карточки" });
    await expect(wish).toBeVisible();
    const contentOrder = await wish.locator(".wish-content").evaluate(el =>
      [...el.children].map(node => node.classList.contains("wish-text") ? "title"
        : node.classList.contains("wish-description") ? "description"
        : node.classList.contains("wish-priority-badge") ? "priority"
        : node.classList.contains("wish-link") ? "link" : "other")
    );
    expect(contentOrder.slice(0, 3)).toEqual(["title", "description", "priority"]);

    const menu = wish.locator(".wish-menu");
    await wish.locator(".wish-more-button").click();
    await expect(menu).toHaveAttribute("open", "");
    const popover = wish.locator(".wish-menu-popover");
    await expect(popover).toBeVisible();
    const layering = await wish.evaluate(row => ({
      row: Number(getComputedStyle(row).zIndex),
      popover: Number(getComputedStyle(row.querySelector(".wish-menu-popover")).zIndex)
    }));
    expect(layering.row).toBeGreaterThanOrEqual(40);
    expect(layering.popover).toBeGreaterThanOrEqual(42);
    const editBounds = await popover.locator(".wish-menu-item").filter({ hasText: "Изменить" }).boundingBox();
    const hit = await page.evaluate(({ x, y }) => {
      const node = document.elementFromPoint(x, y);
      return Boolean(node && node.closest(".wish-menu-popover"));
    }, { x: editBounds.x + editBounds.width / 2, y: editBounds.y + editBounds.height / 2 });
    expect(hit).toBe(true);

    await page.locator("#premiumHeroTitle").click();
    await expect(menu).not.toHaveAttribute("open", "");

    const tools = page.locator("#wishlistTools");
    await tools.locator(":scope > summary").click();
    await expect(tools).toHaveAttribute("open", "");
    await page.locator("#premiumHeroTitle").click();
    await expect(tools).not.toHaveAttribute("open", "");
    await noHorizontalOverflow(page);
    await screenshot(page, testInfo, "mobile-wish-menu-layer-and-outside-close.png");
  } finally { await context.close(); }
});

test("dark priority hover and shared-list exit confirmation remain readable", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Тёмное меню приоритета");
    await page.locator("#wishDescriptionInput").fill("Проверка читаемости тёмной темы");
    await page.locator("#wishPriorityInput").selectOption("2");
    await page.locator('#addForm button[type="submit"]').click();
    const wish = page.locator("#wishList .wish").filter({ hasText: "Тёмное меню приоритета" });
    await expect(wish).toBeVisible();

    await toggleThemeFromSidebar(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await wish.locator(".wish-more-button").click();
    const priorityOption = wish.locator(".wish-menu-priority-option").first();
    await priorityOption.hover();
    await expect(priorityOption).toHaveCSS("color", "rgb(245, 240, 233)");
    await expect(priorityOption).toHaveCSS("background-color", "rgb(48, 49, 51)"); // --duet-field
    const hoverColors = await priorityOption.evaluate(el => {
      const style = getComputedStyle(el); return [style.color, style.backgroundColor];
    });
    expect(textContrast(...hoverColors)).toBeGreaterThanOrEqual(4.5);

    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="connection"]').click();
    await page.locator("#exitRoomButton").click();
    const confirmation = page.locator("#connectionExitConfirm");
    await expect(confirmation).toBeVisible();
    const colors = await confirmation.evaluate(el => ({
      background: getComputedStyle(el).backgroundColor,
      foreground: getComputedStyle(el).color,
      copy: getComputedStyle(el.querySelector(".connection-exit-copy")).color
    }));
    expect(colors.background).toBe("rgb(39, 40, 41)"); // --duet-surface
    expect(textContrast(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(textContrast(colors.copy, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(colors.foreground).toBe("rgb(245, 240, 233)");
    expect(colors.copy).toBe("rgb(189, 184, 185)");
    await screenshot(page, testInfo, "mobile-dark-exit-confirmation.png");
  } finally { await context.close(); }
});


test("Дуэт: empty mobile home opens the existing wish composer", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 320);
  try {
    await expect(page.getByRole("heading", { name: "Вместе", exact: true })).toBeVisible();
    await expect(page.locator("#homeActiveCount")).toHaveText("0");
    await expect(page.locator("#homeDoneCount")).toHaveText("0");
    await expect(page.locator("#homeHighlights")).toBeHidden();
    await expect(page.locator(".duet-preview-head h2")).toHaveCount(0);
    await expect(page.locator("#homeWishAction")).toHaveCount(0);
    await expect(page.locator("#addWishToggle")).toHaveAccessibleName("Заполнить черновик желания");
    await noHorizontalOverflow(page);
    await page.keyboard.press("Tab");
    await page.locator(".duet-start-primary").focus();
    await expect(page.locator(".duet-start-primary")).toHaveCSS("outline-color", "rgb(128, 71, 91)");
    await page.locator("#addWishToggle").tap();
    await expect(page.locator("#addWishToggle")).toBeHidden();
    await expect(page.locator("#wishInput")).toBeFocused();
  } finally { await context.close(); }
});

test("Дуэт: totals, important and recent wishes link to the current list", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 320);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createConnectedRoom(page);
    await expect(page.locator("#homeActiveCount")).toHaveText("6");
    const title = "Важное желание: выбрать уютное место за городом и встретить там закат вместе";
    const recentTitle = "Добавлено позже: " + "сверхдлинноеназвание".repeat(4);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill(title);
    await page.locator("#wishPriorityInput").selectOption("3");
    await page.locator('#addForm button[type="submit"]').click();
    const card = page.locator("#wishList .wish").filter({ hasText: title });
    await expect(page.locator("#homeActiveCount")).toHaveText("7");
    await page.locator("#homeActiveFilter").click();
    await expect(page.locator("#wishFilter")).toHaveValue("active");
    await expect(page.locator("#wishListTitle")).toBeFocused();
    await expect(page.locator("#homePriorityWish")).toHaveText(title);
    await expect(page.locator("#homeRecentList button").filter({ hasText: title })).toHaveCount(0);
    await expect(page.locator("#homeRecentList button")).toHaveCount(2);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill(recentTitle);
    await page.locator('#addForm button[type="submit"]').click();
    await expect(page.locator("#homeRecentList button").first()).toHaveAccessibleName(recentTitle);
    await expect(page.locator("#wishList .wish").first()).toContainText(title);
    const important = page.locator("#homePriorityWish");
    await expect(important).toHaveText(title);
    const recent = page.locator("#homeRecentList button").first();
    await recent.click();
    const recentCard = page.locator("#wishList .wish").filter({ hasText: recentTitle });
    await expect(recentCard).toBeFocused();
    await expect(recentCard).toHaveAttribute("data-preview-target", "");
    expect(await recentCard.evaluate(el => getComputedStyle(el, "::before").borderTopWidth)).toBe("2px");
    const [importantBox, recentBox] = await Promise.all([important.boundingBox(), recent.boundingBox()]);
    expect(recentBox.y).toBeGreaterThan(importantBox.y + importantBox.height);
    const homeBox = await page.locator(".duet-home").boundingBox();
    // Both vertical groups now use the same full-width tap target; important
    // wishes are no longer half-width carousel cards.
    for (const box of [importantBox, recentBox]) {
      expect(Math.abs(box.x - homeBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.width - homeBox.width)).toBeLessThanOrEqual(1);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    for (const preview of [important, recent]) {
      await expect(preview).toHaveCSS("white-space", "normal");
      expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    }
    await important.click();
    await expect(card).toBeFocused();
    await expect(card).toHaveAttribute("data-preview-target", "");
    await expect(recentCard).not.toHaveAttribute("data-preview-target", "");
    await expect(card).not.toHaveAttribute("data-preview-target", "", { timeout: 3500 });
    await card.locator(".check-button").click();
    await expect(page.locator("#homeDoneCount")).toHaveText("1");
    await expect(page.locator("#homeActiveCount")).toHaveText("7");
    await expect(page.locator("#homePriorityGroup button").filter({hasText:title})).toHaveCount(0);
    await page.locator("#homeDoneFilter").click();
    await expect(page.locator("#wishFilter")).toHaveValue("done");
    await expect(card).toBeVisible();
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});

test("list, priority and recent agree for wishes created within one millisecond", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      for (const [id, fraction] of [["c", "100100"], ["b", "100900"], ["a", "100900"]]) {
        const row = state.addRemoteWish({
          id, text: "Мечта " + id, priority: 3, created_at: "2099-01-01T10:00:00." + fraction + "Z"
        });
        state.emitDatabaseChange("INSERT", row);
      }
    });
    const first = page.locator("#wishList .wish").first();
    await expect(first).toHaveAttribute("data-wish-id", "a");
    await expect(page.locator("#homePriorityWish")).toHaveAttribute("data-wish-id", "a");
    await expect(page.locator("#homePriorityGroup button")).toHaveText(["Мечта a", "Мечта b"]);
    await expect(page.locator("#homeRecentList button").first()).toHaveAccessibleName("Мечта c");
  } finally { await context.close(); }
});

for (const [width, theme] of [[320, "light"], [320, "dark"], [390, "light"], [390, "dark"], [1280, "light"], [1280, "dark"]]) {
  test(`idea generator keeps the cycling target in place at ${width}px in ${theme}`, async ({ browser, browserName }) => {
    const mobile = width < 600;
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: mobile,
      isMobile: mobile && browserName !== "firefox", reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      if (await page.locator("html").getAttribute("data-theme") !== theme) {
        if (mobile) await toggleThemeFromSidebar(page); else await page.locator("#themeToggle").click();
      }
      // Make the sequence with different line lengths repeatable even when the catalog grows.
      await page.evaluate(() => { Math.random = () => 0; });
      const tools = page.locator("#wishlistTools"), next = tools.locator("#wishIdeaNext"), preview = tools.locator("#wishIdeaPreview");
      await tools.locator("summary").click();
      await tools.getByRole("combobox", { name: "Тема идей" }).selectOption("distance");
      if (mobile && theme === "dark") await page.addStyleTag({ content: "html[data-theme]{font-size:200% !important}" });
      await next.click();
      await expect(preview).not.toBeEmpty();
      await next.scrollIntoViewIfNeeded();
      const target = await next.boundingBox();
      const x = target.x + target.width / 2, y = target.y + target.height / 2;
      expect(Number(target.height.toFixed(2))).toBeGreaterThanOrEqual(44);
      const activateAtSamePoint = () => mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
      for (let i = 0; i < 6; i++) {
        const title = await preview.textContent();
        expect(await next.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y }),
          "The previous touch point must still hit the cycling button when the idea wraps differently").toBe(true);
        await activateAtSamePoint();
        await expect(preview).not.toHaveText(title);
        await expect(preview).not.toBeEmpty();
        await expect(page.locator("#wishInput")).not.toBeFocused();
      }
      await noHorizontalOverflow(page);
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishWriteCount)).toBe(0);
    } finally { await context.close(); }
  });
}

for (const width of [320, 1024]) {
  test(`idea generator at ${width}px previews, skips and saves only on explicit submit`, async ({ browser, browserName }) => {
    const mobile = width === 320;
    const context = await browser.newContext({
      viewport: { width, height: 800 }, hasTouch: mobile, isMobile: mobile && browserName !== "firefox"
    });
    try {
      const page = await context.newPage();
      await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      const tools = page.locator("#wishlistTools");
      const toggle = tools.locator("summary"), preview = page.locator("#wishIdeaPreview");
      const generate = page.getByRole("button", { name: "Придумать желание", exact: true });
      const again = page.getByRole("button", { name: "Другая идея", exact: true });
      const use = page.getByRole("button", { name: "Использовать идею", exact: true });
      const writes = () => page.evaluate(() => window.__ourWishlistTestState.wishWriteCount);
      const activate = el => mobile ? el.tap() : el.press("Enter");
      const before = await writes();
      await activate(toggle); await activate(generate);
      await expect(preview).not.toBeEmpty();
      const first = await preview.textContent();
      await activate(again);
      await expect(preview).not.toHaveText(first);
      const second = await preview.textContent();
      expect(second.trim().length).toBeGreaterThan(5);
      await noHorizontalOverflow(page);
      // Cancelling must not add anything or retain the preview after reopening.
      await page.keyboard.press("Escape");
      await expect(tools).not.toHaveAttribute("open", "");
      await expect(toggle).toBeFocused();
      expect(await writes()).toBe(before);
      await activate(toggle); await activate(generate);
      const title = await preview.textContent();
      expect([first, second]).not.toContain(title);
      await activate(use);
      await expect(tools).not.toHaveAttribute("open", "");
      await expect(page.locator("#wishInput")).toHaveValue(title);
      await expect(page.locator("#wishInput")).toBeFocused();
      expect(await writes()).toBe(before);
      const customTitle = title + " в субботу";
      await page.locator("#wishInput").fill(customTitle);
      const submit = page.locator('#addForm button[type="submit"]');
      await activate(submit);
      await expect(page.locator("#wishList .wish-text")).toHaveText([customTitle]);
      await expect.poll(writes).toBe(before + 1);
    } finally { await context.close(); }
  });
}

for (const [width, theme] of [[320, "dark"], [390, "light"], [1280, "light"]]) {
  test(`idea collections: no repeats across themes at ${width}px`, async ({ browser, browserName }) => {
    const mobile = width < 500;
    const context = await browser.newContext({
      viewport: { width, height: 800 }, hasTouch: mobile, isMobile: mobile && browserName !== "firefox"
    });
    try {
      const page = await context.newPage();
      await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
      if (await page.locator("html").getAttribute("data-theme") !== theme) await toggleThemeFromSidebar(page);
      const writes = () => page.evaluate(() => window.__ourWishlistTestState.wishWriteCount);
      const before = await writes();
      const tools = page.locator("#wishlistTools");
      await tools.locator("summary").click();
      const picker = page.getByRole("combobox", { name: "Тема идей" });
      const preview = page.locator("#wishIdeaPreview"), hint = page.locator("#wishIdeaHint");
      const draw = tools.getByRole("button", { name: "Придумать желание", exact: true });
      const again = tools.getByRole("button", { name: "Другая идея", exact: true });
      await expect(picker).toHaveValue("all");
      expect((await picker.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await picker.selectOption("kitchen");
      await expect(preview).toBeEmpty();
      await draw.click();
      const seen = new Set();
      for (let n = 0; n < 128; n++) {
        const title = await preview.textContent();
        if (!title) break;
        expect(seen.has(title)).toBe(false); seen.add(title);
        await again.click();
      }
      expect(seen.size).toBeGreaterThanOrEqual(5);
      await expect(preview).toBeEmpty(); await expect(hint).toContainText("Можно сменить тему");
      await picker.selectOption("all");
      await expect(preview).not.toBeEmpty(); expect(seen.has(await preview.textContent())).toBe(false);
      await picker.selectOption("kitchen"); // Changing themes did not reset the shared history.
      await expect(preview).toBeEmpty(); await expect(hint).toContainText("Можно сменить тему");
      await picker.selectOption("walk");
      await expect(preview).not.toBeEmpty();
      expect(seen.has(await preview.textContent())).toBe(false);
      await noHorizontalOverflow(page);
      await expect(tools).toHaveAttribute("open", "");
      expect(await writes()).toBe(before);
    } finally { await context.close(); }
  });
}

for (const width of [320, 1280]) for (const theme of ["light", "dark"]) {
  test(`idea entry and empty recovery at ${width}px in ${theme}`, async ({browser, browserName}) => {
    const mobile=width===320;
    const context=await browser.newContext({viewport:{width,height:800},deviceScaleFactor:1,
      hasTouch:mobile,isMobile:mobile&&browserName!=="firefox",reducedMotion:"reduce"});
    try {
      const page=await context.newPage();
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      if(await page.locator("html").getAttribute("data-theme")!==theme) {
        if(mobile) await toggleThemeFromSidebar(page); else await page.locator("#themeToggle").click();
      }
      const blank=page.locator("#wishList .wish-list-blank"), tools=page.locator("#wishlistTools");
      const entry=blank.getByRole("button",{name:"Подобрать идею"});
      const activate=l=>mobile?l.tap():l.press("Enter");
      const shot=async (locator,name)=>{
        if (!process.env.OWL_IDEA_SHOTS||browserName!=="chromium")return;
        await mkdir(process.env.OWL_IDEA_SHOTS,{recursive:true});
        await expect(page.locator("#toast.show")).toHaveCount(0);
        await locator.screenshot({path:`${process.env.OWL_IDEA_SHOTS}/${width}-${theme}-${name}.png`,animations:"disabled"});
      };
      await expect(blank).toContainText("С чего начнём?");
      await expect(blank).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
      expect((await entry.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await shot(blank,"empty");
      await activate(entry); await expect(tools).toHaveAttribute("open","");
      const preview=tools.locator("#wishIdeaPreview"), next=tools.locator("#wishIdeaNext");
      const picker=tools.getByRole("combobox",{name:"Тема идей"});
      await expect(preview).not.toBeEmpty(); await expect(next).toBeFocused();
      await picker.selectOption("distance");
      await expect(preview).not.toBeEmpty();
      const use=tools.getByRole("button",{name:"Использовать идею"});
      const back=tools.getByRole("button",{name:"Предыдущая идея"});
      await expect(use).toBeVisible();
      await expect(use).toHaveAccessibleDescription(/черновик/i);
      const palette=await page.locator("html").evaluate(el=>{
        const style=getComputedStyle(el), color=v=>"rgb("+v.trim().slice(1).match(/../g).map(x=>parseInt(x,16)).join(", ")+")";
        return {accent:color(style.getPropertyValue("--duet-pink")),neutral:color(style.getPropertyValue("--duet-field"))};
      });
      // Only using the preview is filled with the accent; cycling stays neutral.
      await expect(use).toHaveCSS("background-color",palette.accent);
      for(const action of [next,back]) {
        await expect(action).toHaveCSS("background-color",palette.neutral);
      }
      for(const action of [use,next,back]) {
        const rect=await action.boundingBox();
        // Firefox may report 43.999969px for a declared 44px hitbox.
        expect(Number(rect.height.toFixed(2))).toBeGreaterThanOrEqual(44);
        expect(Number(rect.width.toFixed(2))).toBeGreaterThanOrEqual(44);
      }
      await shot(tools.locator(".wish-idea"),"idea");
      const rootText=await page.addStyleTag({content:"html[data-theme]{font-size:200% !important}"});
      await expect.poll(()=>preview.evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(39);
      await expect.poll(()=>tools.locator('label[for="wishIdeaTheme"]').evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(26);
      await noHorizontalOverflow(page);
      const geometry=await preview.evaluate(n=>({height:n.getBoundingClientRect().height, scroll:n.scrollHeight, width:n.clientWidth, content:n.scrollWidth}));
      expect(geometry.height).toBeGreaterThanOrEqual(geometry.scroll-1);
      expect(geometry.width).toBeGreaterThanOrEqual(geometry.content-1);
      await rootText.evaluate(n=>n.remove());
      for(let step=0;step<9 && (await preview.textContent());step++) await activate(next);
      await expect(preview).toBeEmpty();
      await expect(next).toHaveText("Идея из другой темы"); await activate(next);
      await expect(picker).toHaveValue("all"); await expect(preview).not.toBeEmpty();
      await page.keyboard.press("Escape"); await expect(tools.locator("summary")).toBeFocused();
      await page.evaluate(()=>{const s=window.__ourWishlistTestState;
        s.emitDatabaseChange("INSERT",s.addRemoteWish({id:"idea-real",text:"Записать историю прогулки",done:false,priority:2}));});
      await expect(page.locator("#wishList .wish-text")).toHaveText("Записать историю прогулки");
      await page.locator("#wishSearch").fill("Несовпадающий запрос");
      await expect(blank).toContainText("Ничего не найдено");
      await activate(blank.getByRole("button",{name:"Показать все желания"}));
      await expect(page.locator("#wishSearch")).toHaveValue(""); await expect(page.locator("#wishListTitle")).toBeFocused();
      await activate(tools.locator("summary")); await page.locator("#wishFilter").selectOption("done");
      await page.keyboard.press("Escape"); await expect(blank).toContainText("Пока нет выполненных желаний");
      await activate(blank.getByRole("button",{name:"Показать все желания"}));
      await expect(page.locator("#wishFilter")).toHaveValue("all"); await expect(page.locator("#wishList .wish-text")).toHaveText("Записать историю прогулки");
      expect(await page.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(0);
    } finally { await context.close(); }
  });
}

test("Escape returns the visible tools button after reading an idea at 200% root text", async ({ page }) => {
  await page.setViewportSize({width:320,height:680});
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  // A populated list still has enough content to scroll after the inline menu closes.
  await page.evaluate(()=>{
    const s=window.__ourWishlistTestState;
    for(let i=0;i<10;i++) s.emitDatabaseChange("INSERT",s.addRemoteWish({text:"Название желания "+i}));
  });
  await expect(page.locator("#wishList [data-wish-id]")).toHaveCount(10);
  await page.locator("html").evaluate(el=>el.style.fontSize="200%");
  const tools=page.locator("#wishlistTools"), summary=tools.locator("summary");
  await summary.press("Enter");
  await tools.locator("#wishIdeaNext").press("Enter");
  await page.keyboard.press("Tab"); await expect(tools.locator(".wish-idea-use")).toBeFocused();
  await page.keyboard.press("Escape"); await expect(summary).toBeFocused();
  // Focus alone can succeed hundreds of pixels off screen after the panel collapses.
  await expect.poll(()=>summary.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })).toBe(true);
});

test("idea review: revisit a skipped distance idea without adding it or resetting the pool", async ({ page }) => {
  await page.setViewportSize({width:320,height:780});
  await installSafeAppMocks(page, { simulateSavedCurrentRoom:true, expectedConnected:true });
  await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
  const tools=page.locator("#wishlistTools"), preview=tools.locator("#wishIdeaPreview");
  const next=tools.getByRole("button",{name:"Другая идея",exact:true});
  const back=tools.getByRole("button",{name:"Предыдущая идея",exact:true});
  await tools.locator("summary").click();
  await tools.getByRole("combobox",{name:"Тема идей"}).selectOption("distance");
  await tools.getByRole("button",{name:"Придумать желание"}).click();
  const first=await preview.textContent();
  await expect(back).toHaveAttribute("aria-disabled","true");
  await next.click(); const second=await preview.textContent(); expect(second).not.toBe(first);
  expect((await back.boundingBox()).width).toBeGreaterThanOrEqual(44);
  await back.focus(); await back.press("Enter"); await expect(preview).toHaveText(first);
  await expect(back).toBeFocused();
  await expect(back).toHaveAttribute("aria-disabled","true");
  await next.click(); const third=await preview.textContent(); expect([first,second]).not.toContain(third);
  await page.evaluate(title => {
    const s=window.__ourWishlistTestState;
    s.emitDatabaseChange("INSERT",s.addRemoteWish({id:"partner-seen",text:title,done:true}));
  }, second);
  await expect(page.locator('#wishList [data-wish-id="partner-seen"]')).toHaveCount(1);
  await back.click(); await expect(preview).toHaveText(first);
  await tools.getByRole("combobox",{name:"Тема идей"}).selectOption("kitchen");
  await expect(back).toHaveAttribute("aria-disabled","true");
  await noHorizontalOverflow(page);
  expect(await page.evaluate(() => window.__ourWishlistTestState.wishWriteCount)).toBe(0);
});

test("idea generator protects an existing draft and rechecks partner changes before save", async ({ page }) => {
  await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
  await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
  const input = page.locator("#wishInput"), tools = page.locator("#wishlistTools > summary");
  const generate = page.getByRole("button", { name: "Придумать желание" });
  const use = page.getByRole("button", { name: "Использовать идею" });
  const preview = page.locator("#wishIdeaPreview"), hint = page.locator("#wishIdeaHint");
  const writes = () => page.evaluate(() => window.__ourWishlistTestState.wishWriteCount);
  async function partnerAdd(title, id) {
    await page.evaluate(({title, id}) => {
      const s = window.__ourWishlistTestState;
      s.emitDatabaseChange("INSERT", s.addRemoteWish({ id, text: title, done: true }));
    }, { title, id });
    await expect(page.locator(`#wishList .wish[data-wish-id="${id}"]`)).toBeVisible();
  }
  const before = await writes();
  await page.locator("#addWishToggle").click();
  await input.fill("Мой черновик");
  await page.locator("#closeAddWishComposer").click();
  await tools.click(); await generate.click(); await use.click();
  await expect(input).toHaveValue("Мой черновик");
  await expect(hint).toContainText("уже есть черновик");
  await tools.click(); await page.locator("#addWishToggle").click(); await input.fill("");
  await page.locator("#closeAddWishComposer").click();
  await tools.click(); await generate.click();
  await partnerAdd(await preview.textContent(), "partner-one");
  await use.click(); await expect(hint).toContainText("уже в списке");
  await page.getByRole("button", { name: "Другая идея" }).click();
  const next = await preview.textContent();
  await use.click(); await expect(input).toHaveValue(next);
  await partnerAdd(next, "partner-two");
  await page.locator('#addForm button[type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("уже в списке");
  await expect(input).toHaveValue(next);
  expect(await writes()).toBe(before);
});

test("250 wishes: clearing search and dashboard links keep distant cards reachable", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.items.length = 0;
      for (let i = 0; i < 250; i++) {
        state.addRemoteWish({
          id: "large-" + i, text: "Желание " + String(i).padStart(3, "0"),
          priority: i === 247 ? 3 : 2, done: i < 125,
          created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()
        });
      }
      window.dispatchEvent(new Event("focus"));
    });

    await expect(page.locator("#homeActiveCount")).toHaveText("125");
    await expect(page.locator("#homeDoneCount")).toHaveText("125");
    const rows = page.locator("#wishList .wish");
    const distant = rows.filter({ hasText: "Желание 249" });
    const priority = rows.filter({ hasText: "Желание 247" });
    const tools = page.locator("#wishlistTools > summary");
    const search = page.locator("#wishSearch");
    await tools.tap();
    await assertToolsPopoverPaint(page);
    await page.locator("#wishSort").selectOption("oldest");
    await tools.tap();
    await search.fill("Желание 249");
    await expect(rows).toHaveCount(1);
    await expect(distant).toBeVisible();
    await page.locator("#wishSearchClear").tap();
    await expect(search).toHaveValue("");
    await expect(rows).toHaveCount(250);
    await expect(rows.first()).toContainText("Желание 000");
    await expect(rows.last()).toContainText("Желание 249");

    await tools.tap();
    await page.locator("#wishFilter").selectOption("done");
    await expect(rows).toHaveCount(125);
    await expect(distant).toHaveCount(0);
    await tools.tap();
    await page.locator("#homeRecentList").getByRole("button", { name: "Желание 249" }).tap();
    await expect(page.locator("#wishFilter")).toHaveValue("all");
    await expect(distant).toBeFocused();
    await expect(distant).toHaveAttribute("data-preview-target", "");
    await expect(distant).toBeInViewport({ ratio: 0.5 });

    await page.locator("#homePriorityWish").press("Enter");
    await expect(priority).toBeFocused();
    await expect(priority).toHaveAttribute("data-preview-target", "");
    await expect(priority).toBeInViewport({ ratio: 0.5 });
    const menuButton = priority.locator(".wish-more-button");
    await menuButton.press("Enter");
    const edit = priority.getByRole("button", { name: /Изменить/ });
    await expect(edit).toBeVisible();
    await edit.press("Escape");
    await expect(menuButton).toBeFocused();
    await expect(edit).toBeHidden();
  } finally { await context.close(); }
});

test("swipe right completes a wish without intercepting scroll, drawer or card actions", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
    const row = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    const check = row.locator(".check-button");
    const done = () => page.evaluate(wishId =>
      window.__ourWishlistTestState.items.find(item => item.id === wishId).done, id);

    const swipe = (dx, dy, { edge = false, cancelled = false, action = false, pinch = false } = {}) => row.evaluate((card, opts) => {
      const target = card.querySelector(opts.action ? ".wish-more-button" : ".wish-content");
      const x = opts.edge ? 10 : 130;
      const send = (type, x, y, pointerId = 27, isPrimary = true) => target.dispatchEvent(new PointerEvent(type, {
        pointerId, pointerType: "touch", isPrimary, clientX: x, clientY: y, bubbles: true
      }));
      send("pointerdown", x, 360);
      if (opts.pinch) send("pointerdown", x + 20, 365, 28, false);
      send("pointermove", x + opts.dx, 360 + opts.dy);
      send(opts.cancelled ? "pointercancel" : "pointerup", x + opts.dx, 360 + opts.dy);
    }, { dx, dy, edge, cancelled, action, pinch });

    await swipe(120, 4, { edge: true });
    await swipe(24, 2);
    await swipe(50, 124);
    await swipe(-120, 6);
    await swipe(110, 4, { cancelled: true });
    await swipe(110, 4, { action: true });
    await swipe(110, 4, { pinch: true });
    expect(await done()).toBe(false);

    await page.evaluate(() => { window.__ourWishlistTestState.returnEmptyUpdateOnce = true; });
    await swipe(120, 5);
    await expect(page.locator("#toast")).toContainText("Не удалось изменить желание");
    await expect(check).toHaveAttribute("aria-pressed", "false");

    await swipe(120, 5);
    await expect.poll(done).toBe(true);
    await expect(check).toHaveAttribute("aria-pressed", "true");
    await expect(check.locator(".wish-check-mark")).toHaveText("✓");
    await swipe(120, 2);
    expect(await done()).toBe(true);

    await check.tap();
    await expect.poll(done).toBe(false);
    await expect(check).toHaveAttribute("aria-pressed", "false");
    await noHorizontalOverflow(page);
  } finally { await context.close(); }
});


test("React shows a recoverable error when its controller asset fails to load", async ({ page }) => {
  test.skip(process.env.OWL_TEST_REACT !== "1", "React startup behavior");
  await page.route("https://telegram.org/js/telegram-web-app.js", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1", route => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/react-assets/app-controller-*.js", route => route.abort());
  await page.goto("/our-wishlist/?v=react-preview");
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить OurWishlist");
  await expect(page.getByRole("button", { name: "Повторить загрузку" })).toBeVisible();
});

test("remote completion dismisses the updated card menu", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
    const card = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    await card.locator(".wish-more-button").click();
    await expect(card).toHaveClass(/menu-open/);
    await page.evaluate(wishId => {
      const state = window.__ourWishlistTestState;
      state.setRealtimeStatus("CHANNEL_ERROR");
      state.items.find(wish => wish.id === wishId).done = true;
      window.dispatchEvent(new Event("focus"));
    }, id);
    await expect(card).toHaveClass(/done/);
    await expect(card.locator(".wish-menu")).not.toHaveAttribute("open", "");
    await expect(card).not.toHaveClass(/menu-open/);
  } finally { await context.close(); }
});

test("progress numbers react once to confirmed changes and respect reduced motion", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const count = page.locator("#progressCount");
    const done = page.locator("#homeDoneCount");
    const fill = page.locator("#progressFill");
    await expect(fill).toHaveCSS("transition-property", "transform");
    await expect(count).toHaveText("0 из 6");
    await expect(done).toHaveText("0");
    await page.evaluate(() => {
      window.__progressMotion = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.id === "progressCount" || this.id === "homeDoneCount") {
          window.__progressMotion.push(this.id);
        }
        return animate.apply(this, args);
      };
    });

    const card = page.locator("#wishList .wish").filter({ hasText: "пикник" }).first();
    const check = card.locator(".check-button");
    await page.evaluate(() => { window.__ourWishlistTestState.returnEmptyUpdateOnce = true; });
    await check.click();
    await expect(page.locator("#toast")).toContainText("Не удалось");
    await expect(count).toHaveText("0 из 6");
    expect(await page.evaluate(() => window.__progressMotion)).toEqual([]);

    await check.click();
    await expect(count).toHaveText("1 из 6");
    await expect(done).toHaveText("1");
    await expect.poll(() => fill.evaluate(el => {
      const track = el.parentElement.getBoundingClientRect();
      return (el.getBoundingClientRect().right - track.left) / track.width;
    })).toBeCloseTo(1 / 6, 3);
    await expect.poll(() => page.evaluate(() => [...window.__progressMotion].sort())).toEqual(["homeDoneCount", "progressCount"]);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(fill).toHaveCSS("transition-property", "none");
    await check.click();
    await expect(count).toHaveText("0 из 6");
    await expect(done).toHaveText("0");
    expect(await page.evaluate(() => [...window.__progressMotion].sort())).toEqual(["homeDoneCount", "progressCount"]);
  } finally { await context.close(); }
});


test("reduced motion keeps wish composer keyboard focus and disables decoration", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".app-topbar-brand-mark")).toHaveCSS("animation-name", "none");
    const trigger = page.locator("#addWishToggle");
    await trigger.press("Enter");
    await expect(page.locator("#addWishComposer")).toBeVisible();
    await expect(page.locator("#addWishComposer")).toHaveCSS("animation-name", "none");
    await expect(page.locator("#wishInput")).toBeFocused();
    await page.locator("#closeAddWishComposer").click();
    await expect(page.locator("#addWishComposer")).toBeHidden();
    await expect(trigger).toBeFocused();
  } finally { await context.close(); }
});

test("mobile drawer accepts the first tap after an edge swipe and keeps keyboard focus", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    const shell = page.locator("#appShell");
    const trigger = page.locator("#sidebarToggle");
    await trigger.press("Enter");
    await expect(shell).toHaveClass(/sidebar-open/);
    await expect(page.locator('.sidebar-link[data-view="wishes"]')).toBeFocused();
    for (let index = 0; index < 8; index++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement.closest(".app-main")))).toBe(false);
    }
    await page.locator("#sidebarBackdrop").press("Escape");
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(trigger).toBeFocused();

    if (browserName !== "chromium") return;
    const cdp = await context.newCDPSession(page);
    const at = x => [{ x, y: 365, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(6) });
    for (const x of [33, 60, 87, 114, 140]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(x) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(shell).toHaveClass(/sidebar-open/);
    await page.touchscreen.tap(385, 365);
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(trigger).toBeFocused();
  } finally { await context.close(); }
});

for (const modalSelector of [true,false]) test("mobile edge swipe leaves native wishlist modals and their focus intact" +
    (modalSelector ? "" : " without :modal selector support"), async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CDP delivers real browser touch input");
  const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,colorScheme:"light"});
  try {
    const page = await context.newPage();
    if (!modalSelector) await page.addInitScript(() => {
      // Emulate the older WebView capability for this controller's selector.
      // Keep native dialog APIs working; the other form integrations have their own tests.
      const supports = CSS.supports.bind(CSS), query = Document.prototype.querySelector;
      CSS.supports = (...args) => args[0] === "selector(:modal)" ? false : supports(...args);
      Document.prototype.querySelector = function(selector) {
        if (selector.includes(":modal")) throw new DOMException("Unsupported selector","SyntaxError");
        return query.call(this,selector);
      };
    });
    await installSafeAppMocks(page);
    await page.emulateMedia({ reducedMotion:"reduce" });
    await createConnectedRoom(page);
    const shell = page.locator("#appShell"), main = shell.locator(".app-main");
    const drawer = page.locator("#sidebarToggle"), trigger = page.locator("#addWishToggle");
    const composer = page.locator("#addWishComposer"), title = page.locator("#wishInput");
    const cdp = await context.newCDPSession(page);
    async function edgeSwipe(y) {
      const touch = x => [{x,y,id:1}];
      await cdp.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:touch(6)});
      for(const x of [33,60,87,114,140])
        await cdp.send("Input.dispatchTouchEvent", {type:"touchMove",touchPoints:touch(x)});
      await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
    }
    await trigger.tap();
    await expect(composer).toHaveAttribute("open","");
    await expect.poll(()=>composer.evaluate(el=>el.matches(":modal"))).toBe(true);
    await title.fill("Не терять черновик");
    const sheet=await composer.boundingBox();
    const sheetY=Math.ceil(sheet.y+20);
    const hit=await page.evaluate(y=>document.elementFromPoint(6,y)?.closest("dialog")?.id,sheetY);
    expect(hit).toBe("addWishComposer");
    await edgeSwipe(sheetY);
    await expect(composer).toHaveAttribute("open","");
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(main).not.toHaveAttribute("inert","");
    await expect(title).toHaveValue("Не терять черновик");
    // A programmatic click must obey the same focus boundary as a gesture.
    await drawer.evaluate(button=>button.click());
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await page.locator("#closeAddWishComposer").tap();
    await expect(composer).toBeHidden();
    await expect(trigger).toBeFocused();
    await edgeSwipe(365);
    await expect(shell).toHaveClass(/sidebar-open/);
    const bin=page.locator('#appSidebar [data-shortcut="trash"]');
    await expect(bin).toBeVisible();
    await bin.tap();
    const trash=page.locator(".wish-trash-dialog");
    await expect.poll(()=>trash.evaluate(el=>el.matches(":modal"))).toBe(true);
    const trashBox=await trash.boundingBox();
    await edgeSwipe(Math.ceil(trashBox.y+20));
    await expect(trash).toHaveAttribute("open","");
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(main).not.toHaveAttribute("inert","");
    await trash.getByRole("button",{name:"Закрыть",exact:true}).tap();
    await expect(trash).toBeHidden();
    await edgeSwipe(365);
    await expect(shell).toHaveClass(/sidebar-open/);
    await page.touchscreen.tap(385,365);
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(drawer).toBeFocused();
  } finally { await context.close(); }
});

test("Escape returns focus to the wish actions trigger", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const card = page.locator("#wishList .wish").first();
    const trigger = card.locator(".wish-more-button");
    const menu = card.locator(".wish-menu");
    await trigger.press("Enter");
    await expect(menu).toHaveAttribute("open", "");
    await card.locator(".wish-menu-priority-option").first().focus();
    await menu.evaluate(details => {
      window.__wishMenuKeyboardClosed = new Promise(resolve => {
        details.addEventListener("toggle", () => requestAnimationFrame(resolve), { once: true });
      });
    });
    await page.keyboard.press("Escape");
    await expect(menu).not.toHaveAttribute("open", "");
    await page.evaluate(() => window.__wishMenuKeyboardClosed);
    await expect(trigger).toBeFocused();
  } finally { await context.close(); }
});

test("tap closes the wish composer with a link open and keeps its draft", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const trigger = page.locator("#addWishToggle");
    const title = page.locator("#wishInput");
    const url = page.locator("#wishUrlInput");
    await trigger.tap();
    await expect(title).toBeFocused();
    await title.fill("Сходить в библиотеку");
    await page.setViewportSize({ width: 390, height: 420 });
    await page.locator("#wishUrlToggle").tap();
    await url.fill("https://example.com/books");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(url).toBeFocused();
    await page.locator("#closeAddWishComposer").tap();
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await expect(title).toHaveValue("Сходить в библиотеку");
    await expect(url).toHaveValue("https://example.com/books");
  } finally { await context.close(); }
});


test("Telegram toast clears bottom controls without exceeding the phone viewport", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => document.documentElement.style.setProperty("--tg-content-safe-area-inset-bottom", "56px"));
    await createConnectedRoom(page);
    const toast = page.locator("#toast");
    await expect(toast).toHaveClass(/show/);
    await expect(toast).toHaveCSS("bottom", "66px");
    await expect(toast).toHaveCSS("backdrop-filter", "none");
    const box = await toast.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  } finally { await context.close(); }
});

test("slow SDK downloads show a loading message before the app starts", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await page.route("https://telegram.org/js/telegram-web-app.js", async route => {
      await gate;
      await route.fulfill({ contentType: "application/javascript", body: 'window.__sdkOrder = ["Telegram"];' });
    });
    await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1", async route => {
      await gate;
      await route.fulfill({ contentType: "application/javascript", body: `
        window.__sdkOrder.push("Supabase");
        window.supabase = { createClient() {
          window.__sdkOrder.push("Controller");
          return { auth: { getSession: async () => ({ data: { session: { user: { id: "local-test" } } } }) } };
        } };
      ` });
    });
    await page.goto("/our-wishlist/?v=react-preview", { waitUntil: "commit" });
    await expect(page.getByRole("status").filter({ hasText: "Открываем ваш вишлист" })).toBeVisible({ timeout: 2500 });
  } finally {
    release();
  }
  await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
  await expect(page.getByText("Открываем ваш вишлист", { exact: false })).toHaveCount(0);
  expect(await page.evaluate(() => window.__sdkOrder)).toEqual(["Telegram", "Supabase", "Controller"]);
});

for (const failure of ["sdk", "room"]) {
  test(`startup failure keeps Retry available on the first visit: ${failure}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.route("https://telegram.org/js/telegram-web-app.js", route =>
      route.fulfill({ contentType: "application/javascript", body: "" }));
    const sdk = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1";
    if (failure === "sdk") {
      await page.route(sdk, route => route.abort());
    } else {
      await page.addInitScript(() => localStorage.setItem("our-wishlist-room-v2",
        JSON.stringify({ roomId: "test-room", inviteCode: "LOCAL" })));
      await page.route(sdk, route => route.fulfill({ contentType: "application/javascript", body: `
        window.supabase = { createClient: () => ({
          auth: { getSession: async () => ({ data: { session: { user: { id: "local-test" } } } }) },
          from() { throw new Error("Network request failed"); }
        }) };
      ` }));
    }
    await page.goto("/our-wishlist/?v=react-preview");
    const retry = page.getByRole("button", { name: "Повторить загрузку" });
    await expect(page.locator("#wishList .state-retry")).toBeAttached();
    // Give scheduled first-run coach frames a chance to run before checking reachability.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator("#onboardingOverlay")).toBeHidden();
    await expect(retry).toBeVisible();
    await retry.focus();
    await expect(retry).toBeFocused();
    await Promise.all([page.waitForNavigation(), retry.press("Enter")]);
  });
}

test("support textarea yields space in a short mobile viewport", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 320, 480);
  try {
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="support"]').click();
    const message = page.locator("#supportMessage");
    const submit = page.locator("#supportForm button[type=submit]");
    for (const theme of ["light", "dark"]) {
      const current = await page.locator("html").getAttribute("data-theme");
      if (current !== theme) await toggleThemeFromSidebar(page);
      const shortHeight = parseFloat(await message.evaluate(el => getComputedStyle(el).minHeight));
      expect(shortHeight).toBeGreaterThanOrEqual(72);
      expect(shortHeight).toBeLessThanOrEqual(120);
      await expect(message).toHaveCSS("font-size", "16px");
      expect((await submit.boundingBox()).height).toBeGreaterThanOrEqual(48);
      await noHorizontalOverflow(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => message.evaluate(el => parseFloat(getComputedStyle(el).minHeight))).toBeGreaterThanOrEqual(128);
  } finally { await context.close(); }
});


test("phone onboarding keeps navigation reachable and does not cover its highlight", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installSafeAppMocks(page, { dismissOnboarding: false });
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--tg-content-safe-area-inset-top", "28px");
    document.documentElement.style.setProperty("--tg-content-safe-area-inset-bottom", "44px");
  });
  const card = page.getByRole("dialog");
  const next = page.locator("#onboardingNext");
  const halo = page.locator("#onboardingSpotlight");
  // Telegram may report content insets after the initial intro has painted.
  await expect.poll(async () => {
    const panel = await card.boundingBox();
    return !!panel && panel.y >= 28 && panel.y + panel.height <= 606;
  }).toBe(true);
  await next.click();
  await expect(halo).toBeVisible();
  for (let step = 1; step <= 4; step++) {
    await expect(next).toBeInViewport({ ratio: 1 });
    const [panel, spotlight] = await Promise.all([card.boundingBox(), halo.boundingBox()]);
    expect(panel.y).toBeGreaterThanOrEqual(28);
    expect(panel.y + panel.height).toBeLessThanOrEqual(606);
    if (spotlight) {
      expect(panel.y >= spotlight.y + spotlight.height || panel.y + panel.height <= spotlight.y).toBe(true);
    }
    if (step < 4) await next.click();
  }
  await page.setViewportSize({ width: 320, height: 375 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#onboardingBack")).toBeInViewport({ ratio: 1 });
  await noHorizontalOverflow(page);
  await next.click();
  await expect(card).toBeHidden();
});

test("replaying onboarding restores the previous screen, scroll and menu focus", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390, 510);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="support"]').click();
    await page.locator("#supportMessage").fill("Несохранённый черновик");
    await page.locator("#sidebarToggle").click();
    await page.evaluate(() => {
      document.querySelector(".support-card").style.minHeight = "1000px";
      window.scrollTo({ top: 150, behavior: "instant" });
    });
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await page.locator("#onboardingReplay").click();
    await expect(page.locator("#appShell")).toHaveAttribute("inert", "");
    await expect(page.locator("#onboardingNext")).toBeFocused();
    await page.locator("#onboardingNext").click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator("#viewSupport")).toBeVisible();
    await expect(page.locator("#supportMessage")).toHaveValue("Несохранённый черновик");
    await expect(page.locator("#sidebarToggle")).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
  } finally { await context.close(); }
});


test("a healthy ID scan recovers a missed insert and returns to compact polling", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.wishReads.length = 0;
      state.addRemoteWish({ text: "Без события вставки" });
      window.dispatchEvent(new Event("focus"));
    });
    const recovered = page.getByText("Без события вставки", { exact: true }).last();
    await expect(recovered).toBeVisible({ timeout: 3000 });
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["id", "full"]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["id", "full", "id"]);
  } finally { await context.close(); }
});

for (const source of ["visibility", "telegram", "both"]) {
  test(`returning from ${source} inactivity recovers missed edits and resumes compact polling`, async ({ browser, browserName }) => {
    const { context, page } = await newMobilePage(browser, browserName, 390);
    try {
      await createConnectedRoom(page);
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      await page.evaluate(source => {
        const state = window.__ourWishlistTestState;
        state.wishReads.length = 0;
        if (source === "both") {
          state.holdWishRead = "id";
          window.dispatchEvent(new Event("focus"));
        }
      }, source);
      if (source === "both") {
        await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
      }
      const readsBeforeResume = source === "both" ? ["id"] : [];
      await page.evaluate(source => {
        if (source !== "telegram") {
          Object.defineProperty(document, "hidden", { configurable: true, value: true });
          document.dispatchEvent(new Event("visibilitychange"));
        }
        if (source !== "visibility") window.__setTelegramMockActive(false);
        // Same IDs, no Realtime event, and no channel status change during suspension.
        window.__ourWishlistTestState.items[0].text = "Правка во время паузы";
        window.dispatchEvent(new Event("focus"));
      }, source);
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(readsBeforeResume);
      await page.evaluate(source => {
        if (source !== "telegram") {
          delete document.hidden;
          document.dispatchEvent(new Event("visibilitychange"));
        }
        if (source !== "visibility") window.__setTelegramMockActive(true);
        // Duplicate lifecycle notifications are not a second actual return.
        if (source !== "visibility") window.__setTelegramMockActive(true);
        if (source === "both") window.__ourWishlistTestState.releaseWishRead();
      }, source);
      await expect(page.locator("#wishList .wish-text").filter({ hasText: "Правка во время паузы" })).toBeVisible({ timeout: 3000 });
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.wishReads))
        .toEqual([...readsBeforeResume, "full", "id"]);
    } finally { await context.close(); }
  });
}

test("resuming with an open editor keeps the draft and defers the missed update", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
    const row = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    await row.locator(".wish-more-button").click();
    await row.locator(".wish-menu-item").filter({ hasText: "Изменить" }).click();
    const draft = row.locator(".wish-edit-input");
    await draft.fill("Ещё не сохранено");
    await page.evaluate(id => {
      const state = window.__ourWishlistTestState;
      state.wishReads.length = 0;
      window.__setTelegramMockActive(false);
      state.items.find(wish => wish.id === id).text = "Правка от партнёра";
      window.__setTelegramMockActive(true);
    }, id);
    await expect(draft).toHaveValue("Ещё не сохранено");
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual([]);
    await row.getByRole("button", { name: "Отменить редактирование" }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(row.locator(".wish-text")).toHaveText("Правка от партнёра");
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["full"]);
  } finally { await context.close(); }
});

test("a confirmed delete is not resurrected by an older full response", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const first = page.locator("#wishList .wish").first();
    const id = await first.getAttribute("data-wish-id");
    const removed = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.holdDelete = true;
      state.missDeleteEvent = true;
    });
    await removed.locator(".wish-more-button").click();
    await removed.getByRole("button",{name:"В корзину",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(removed).toHaveCount(1); // No optimistic removal before the server commits.
    await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseDelete))).toBe(true);
    await page.evaluate(() => {
      window.__ourWishlistTestState.holdWishRead = "full";
      window.__setTelegramMockActive(false);window.__setTelegramMockActive(true);
    });
    await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
    await page.evaluate(() => window.__ourWishlistTestState.releaseDelete());
    await expect(page.getByRole("status").filter({hasText:"Желание в корзине"})).toBeVisible();
    await expect(removed).toHaveCount(0);
    await page.evaluate(async () => {
      window.__ourWishlistTestState.releaseWishRead();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(removed).toHaveCount(0);
    await expect(page.locator("#wishList")).toHaveAttribute("aria-busy", "false");
  } finally { await context.close(); }
});

runPrioritySyncScenarios({ test, expect, newMobilePage, createConnectedRoom });
rapidActionScenarios({ test, expect, newMobilePage, createConnectedRoom });

test("a delayed ID reconciliation does not remove a newer Realtime wish", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      window.__ourWishlistTestState.holdWishRead = "id";
      window.dispatchEvent(new Event("focus"));
    });
    await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.emitDatabaseChange("INSERT", state.addRemoteWish({ text: "Новая мечта после запроса сверки" }));
    });
    const newWish = page.locator("#wishList .wish").filter({ hasText: "Новая мечта после запроса сверки" });
    await expect(newWish).toBeVisible();
    await page.evaluate(async () => {
      window.__ourWishlistTestState.releaseWishRead();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(newWish).toBeVisible();
  } finally { await context.close(); }
});

test("reconnection retries a full snapshot invalidated by a newer event", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.setRealtimeStatus("CHANNEL_ERROR");
      state.items[0].text = "Правка получена после переподключения";
      state.holdWishRead = "full";
      state.setRealtimeStatus("SUBSCRIBED");
    });
    await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
    await page.evaluate(async () => {
      const state = window.__ourWishlistTestState;
      state.emitDatabaseChange("INSERT", state.addRemoteWish({ text: "Одновременная новая мечта" }));
      state.releaseWishRead();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.dispatchEvent(new Event("focus"));
    });
    await expect(page.locator("#wishList .wish").filter({ hasText: "Правка получена после переподключения" })).toBeVisible();
    await expect(page.locator("#wishList .wish").filter({ hasText: "Одновременная новая мечта" })).toBeVisible();
  } finally { await context.close(); }
});

for (const width of [390, 1280]) {
  test(`wish editor keyboard and cancel at ${width}px`, async ({ browser, browserName, page: desktop }) => {
    const mobile = width === 390 ? await newMobilePage(browser, browserName, width) : null;
    const page = mobile?.page ?? desktop;
    try {
      if (mobile) {
        await createConnectedRoom(page);
      } else {
        await page.setViewportSize({ width, height: 844 });
        await installSafeAppMocks(page);
        await page.locator('.sidebar-link[data-view="connection"]').click();
        await page.locator("#createRoomButton").click();
        await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
        await page.locator('.sidebar-link[data-view="wishes"]').click();
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      const id = await page.locator("#wishList .wish").last().getAttribute("data-wish-id");
      const row = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
      const menu = row.locator(".wish-more-button");
      const title = row.locator(".wish-edit-input");
      const description = row.locator(".wish-edit-description-input");
      const url = row.locator(".wish-edit-url-input");
      const edit = async () => {
        await menu.click();
        await row.getByRole("button", { name: /Изменить/ }).click();
        await expect(title).toBeFocused();
      };

      await edit();
      await description.fill("Первая строка");
      await description.press("End");
      await description.press("Enter");
      await expect(description).toHaveValue("Первая строка\n");
      await page.keyboard.insertText("Вторая строка");
      await description.press(width === 390 ? "Control+Enter" : "Meta+Enter");
      await expect(row.locator(".wish-description")).toHaveJSProperty("textContent", "Первая строка\nВторая строка");

      await edit();
      await title.fill("Новое название");
      for (const ime of [{ isComposing: true, keyCode: 13 }, { isComposing: false, keyCode: 229 }]) {
        await title.dispatchEvent("keydown", { key: "Enter", ...ime });
        await expect(title).toHaveValue("Новое название");
      }
      await title.press("Enter");
      await expect(row.locator(".wish-text")).toHaveText("Новое название");
      await edit();
      await row.locator(".wish-edit-fields summary").click();
      await url.fill("https://example.com/wish");
      await url.press("Enter");
      await expect(row.locator(".wish-link")).toHaveAttribute("href", "https://example.com/wish");

      const paintedScrollY = () => page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.scrollY)))));
      for (const top of [0, 96]) {
        await edit();
        await title.fill("Не сохранять");
        // Firefox can finish scrolling the newly typed caret into view at the next paint.
        // Set the reader's scroll *after* that, with the input still focused and offscreen.
        await paintedScrollY();
        await page.evaluate(y => window.scrollTo({ top: y, behavior: "instant" }), top);
        expect(await paintedScrollY()).toBe(top);
        await expect(title).toBeFocused();
        expect(await title.evaluate(input => input.getBoundingClientRect().top >= window.innerHeight)).toBe(true);
        await page.keyboard.press("Escape");
        await expect(menu).toBeFocused();
        expect(await paintedScrollY()).toBe(top);
        await expect(row.locator(".wish-text")).toHaveText("Новое название");
      }
      await edit();
      await row.getByRole("button", { name: "Отменить редактирование" }).click();
      await expect(menu).toBeFocused();
    } finally { await mobile?.context.close(); }
  });
}

test("editing preserves an unsaved draft and remote changes to untouched fields", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const card = page.locator("#wishList .wish").first();
    const id = await card.getAttribute("data-wish-id");
    const row = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    await row.locator(".wish-more-button").click();
    await row.locator(".wish-menu-item").filter({ hasText: "Изменить" }).click();
    const title = row.locator(".wish-edit-input");
    await title.fill("Новый заголовок");
    await page.evaluate(id => {
      const state = window.__ourWishlistTestState;
      const item = state.items.find(wish => wish.id === id);
      item.description = "Добавлено вторым участником";
      state.emitDatabaseChange("UPDATE", item);
      state.returnEmptyUpdateOnce = true;
    }, id);
    await row.locator(".wish-edit-action.save").click();
    await expect(page.locator("#toast")).toContainText("Не удалось сохранить изменение");
    await expect(title).toHaveValue("Новый заголовок");
    await row.locator(".wish-edit-action.save").click();
    await expect(row.locator(".wish-text")).toHaveText("Новый заголовок");
    await expect(row.locator(".wish-description")).toHaveText("Добавлено вторым участником");
  } finally { await context.close(); }
});

test("a newer partner undo wins over the acknowledged completion", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const done = page.locator("#homeDoneCount");
    const check = page.locator("#wishList .wish").first().locator(".check-button");
    await page.evaluate(() => { window.__ourWishlistTestState.undoNextCompletionBeforeRefresh = true; });
    await check.click();
    await expect(check).toHaveAttribute("aria-busy", "false");
    await expect(done).toHaveText("0");
    await expect(check).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#wishList [data-wish-confirmed]")).toHaveCount(0);
  } finally { await context.close(); }
});

test("presence reports the connection state instead of leaving a stale online label", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const presence = page.locator("#homeParticipantList .home-participant-state").first();
    await expect(presence).toBeVisible();
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      state.emitPresence(["ourwishlist-playwright-user"]);
      state.emitPresence(["ourwishlist-playwright-user"]);
      state.emitPresence(["ourwishlist-playwright-user"]);
    });
    await expect(presence).toHaveText("● Сейчас онлайн");
    await page.evaluate(() => {
      window.__ourWishlistTestState.setRealtimeStatus("CHANNEL_ERROR");
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    await expect(presence).toHaveText("Статус недоступен");
    await page.locator("#sidebarToggle").click();
    await page.locator('.sidebar-link[data-view="connection"]').click();
    await expect(page.locator("#connectionStatus")).toHaveText("Нет сети");
  } finally { await context.close(); }
});

import {runAccessScenarios} from "../connection-stage/scenarios.mjs";
runAccessScenarios({test,expect,installSafeAppMocks});

test("a full invitation can be pasted into the room code field", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  await expect(page.locator("#wishList")).toHaveAttribute("aria-busy", "false");
  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="connection"]').click();
  const code = page.locator("#inviteInput");
  await code.evaluate(input => {
    // Inject the clipboard interface rather than an OS clipboard. Firefox drops
    // clipboardData on constructed ClipboardEvent instances in this fixture.
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: {
      getData: type => type === "text/plain" || type === "text"
        ? "Открой наш список\nКод приглашения:\nabcdef1234\nВведи его в приложении."
        : ""
    } });
    input.dispatchEvent(paste);
  });
  await expect(code).toHaveValue("ABCDEF1234");
  await code.press("Enter");
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
  expect(await page.evaluate(() => window.__supabaseMockCalls.filter(call => call.type === "rpc" && call.name === "join_wishlist_room").length)).toBe(1);
});

test("an obsolete local room does not override verified Telegram membership", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, { simulateStaleVerifiedRoom: true, expectedConnected: true });
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("our-wishlist-room-v2")));
  expect(persisted.roomId).toBe("verified-room");
  expect(persisted.inviteCode).toBe("ABCDEF1234");
});

// Duet uses actual room profiles. The action in the vacant slot is not a participant.
test("Duet: explicit start creates once; no fabricated member, optional invite, top search", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  await expect(page.getByRole("heading", { name: "Вместе", exact: true })).toBeVisible();
  const home = page.locator("#homeParticipantList");
  await expect(home.locator(".home-participant")).toHaveCount(0);
  const creations = () => page.evaluate(() => window.__supabaseMockCalls.filter(c => c.type === "rpc" && c.name === "create_wishlist_room").length);
  expect(await creations()).toBe(0);
  await page.evaluate(() => { window.__ourWishlistTestState.holdRoomCreation = true; });
  await home.getByRole("button", { name: "Создать список", exact: true }).click();
  await expect(page.locator("#viewConnection")).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.__ourWishlistTestState.releaseRoomCreation)).toBe("function");
  await expect(page.locator("#connectionHeading")).toBeFocused();
  expect(await creations()).toBe(1);
  await page.evaluate(() => window.__ourWishlistTestState.releaseRoomCreation());
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
  await expect(page.locator("#shareInviteButton")).toBeFocused();
  await page.locator("#sidebarToggle").click();
  await page.locator('.sidebar-link[data-view="wishes"]').click();
  await expect(page.locator("#homeParticipantList .home-participant")).toHaveCount(1);
  await expect(page.locator("#homeParticipantList").getByRole("button", { name: "Пригласить" })).toBeVisible();
  await expect(page.locator("#wishlistTools input")).toHaveCount(0);
  const search = page.getByRole("textbox", { name: "Поиск по желаниям" });
  await expect(search).toHaveCount(1);
  await search.scrollIntoViewIfNeeded();
  const top = await page.evaluate(() => window.scrollY);
  await search.click();
  await expect(page.locator("#wishSearch")).toBeFocused();
  await search.fill("пикник");
  await expect(page.locator("#wishList .wish")).toHaveCount(1);
  await expect(page.locator("#wishSearchStatus")).toHaveText("Найдено: 1");
  await expect(page.locator("#wishlistTools")).not.toHaveAttribute("open", "");
  expect(Math.abs(await page.evaluate(() => window.scrollY) - top)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("#wishlistTools")).not.toHaveAttribute("open", "");
  await noHorizontalOverflow(page);
});

test("Duet: two supplied profiles surround progress, retaining independently accessible names", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page,{ simulateCanonicalProfiles: true });
  await createConnectedRoom(page);
  const members=page.locator("#homeParticipantList .home-participant");
  await expect(members).toHaveCount(2);
  await expect(members.nth(0)).toContainText("Первый аккаунт");
  await expect(members.nth(1)).toContainText("Второй аккаунт");
  await expect(page.locator("#homeParticipantList").getByRole("button",{name:"Пригласить"})).toHaveCount(0);
  const [a,c,b]=await Promise.all([members.first().locator('.home-participant-avatar').boundingBox(),page.locator('#progressCount').boundingBox(),members.last().locator('.home-participant-avatar').boundingBox()]);
  expect(a.x+a.width).toBeLessThan(c.x); expect(c.x+c.width).toBeLessThan(b.x);
  expect(Math.abs(a.y-b.y)).toBeLessThanOrEqual(2);
  await noHorizontalOverflow(page);
});

test("Duet: one continuous progress track gives the exact fraction for empty and large lists", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await page.emulateMedia({ reducedMotion: "reduce" });
  const meter = page.locator("#progressTrack");
  const count = page.locator("#progressCount");
  const assertProgress = async (done, total) => {
    await expect(count).toHaveText(`${done} из ${total}`);
    expect(await count.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const ratio = total ? done / total : 0;
    await expect(meter).toHaveAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    await expect(meter).toHaveAttribute("aria-valuetext", new RegExp(`^${done} из ${total} `));
    const metrics = await meter.evaluate(el => {
      const fill = el.querySelector("#progressFill"), bar = el.getBoundingClientRect(), ink = fill.getBoundingClientRect();
      const overlap = Math.max(0, Math.min(ink.right, bar.right) - Math.max(ink.left, bar.left));
      return { relative: overlap / bar.width, height: bar.height, divider: getComputedStyle(el, "::after").backgroundImage,
        track: getComputedStyle(el).backgroundColor, ink: getComputedStyle(fill).backgroundColor,
        radius: parseFloat(getComputedStyle(el).borderRadius), fillRadius: parseFloat(getComputedStyle(fill).borderRadius),
        border: getComputedStyle(el).borderTopWidth, shadow: getComputedStyle(el).boxShadow };
    });
    expect(metrics.divider).toBe("none");
    expect(metrics.relative).toBeCloseTo(ratio, 4);
    expect(metrics.height).toBe(3);
    expect(metrics.radius).toBeGreaterThanOrEqual(metrics.height / 2);
    expect(metrics.fillRadius).toBeGreaterThanOrEqual(metrics.height / 2);
    expect(metrics.border).toBe("0px"); expect(metrics.shadow).toBe("none");
    expect(textContrast(metrics.ink, metrics.track)).toBeGreaterThanOrEqual(3);
    await noHorizontalOverflow(page);
  };
  await assertProgress(0, 0);
  await toggleThemeFromSidebar(page);
  await assertProgress(0, 0);
  await toggleThemeFromSidebar(page);
  for (const done of [0, 133, 250]) {
    await page.evaluate(done => {
      const state = window.__ourWishlistTestState;
      state.items.length = 0;
      for (let i = 0; i < 250; i++) state.addRemoteWish({ id: `scale-${done}-${i}`, text: `Пример ${i + 1}`, done: i < done });
      window.__setTelegramMockActive(false);
      window.__setTelegramMockActive(true);
    }, done);
    for (const theme of ["light", "dark"]) {
      if (await page.locator("html").getAttribute("data-theme") !== theme) await toggleThemeFromSidebar(page);
      await assertProgress(done, 250);
    }
  }
  await expect(count).toHaveCSS("white-space", "nowrap");
});

test("Duet: a 250 count reflows without clipping at 200 percent text size on 320px", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ reducedMotion:"reduce" });
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await page.evaluate(() => {
    const state=window.__ourWishlistTestState;
    state.items.length=0;
    for (let i=0;i<250;i++) state.addRemoteWish({id:`large-text-${i}`,text:`Пример ${i + 1}`,done:true});
    window.__setTelegramMockActive(false);
    window.__setTelegramMockActive(true);
  });
  const count=page.locator("#progressCount"), meter=page.locator("#progressTrack");
  await expect(count).toHaveText("250 из 250");
  await expect(count).toHaveCSS("white-space","nowrap");
  expect(await count.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const normalSize=await count.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  await page.locator("html").evaluate(el=>el.style.setProperty("font-size","200%"));
  await expect(page.locator(".duet-intro h1")).toHaveCSS("font-size","44px");
  if(await page.evaluate(()=>CSS.supports("container-type:inline-size"))) {
    await expect.poll(()=>count.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(normalSize);
  }
  await expect(count).toHaveText("250 из 250");
  await expect(meter).toHaveAttribute("aria-valuenow","100");
  await expect(meter).toHaveCSS("height","3px");
  expect(await count.evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    const outer=el.getBoundingClientRect();
    const group=el.closest("#wishProgress").getBoundingClientRect();
    const textRects=Array.from(range.getClientRects());
    // Typographic Range rects can include glyph ascent/descent beyond a short
    // line box. Check inline bounds and the actual visible panel vertically.
    return textRects.length>0&&textRects.every(rect=>rect.width>0&&rect.left>=outer.left-1&&rect.right<=outer.right+1&&rect.top>=group.top-1&&rect.bottom<=group.bottom+1);
  })).toBe(true);
  await noHorizontalOverflow(page);
  if(process.env.OWL_COUNT_SHOT) await page.screenshot({path:process.env.OWL_COUNT_SHOT,animations:"disabled"});
});

for (const nativeGraphemes of [true, false]) {
  test(`Duet: long names fit at 320px and initials preserve ${nativeGraphemes ? "graphemes" : "whole Unicode code points"}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    if (!nativeGraphemes) await page.addInitScript(() => Object.defineProperty(Intl, "Segmenter", { value: undefined, configurable: true }));
    await installSafeAppMocks(page);
    await page.evaluate(() => { window.__ourWishlistTestState.profiles = [
      { user_id: "ourwishlist-playwright-user", display_name: "👩🏽‍💻 Екатерина-ДлинноеДемонстрационноеИмя" },
      { user_id: "demo-second", display_name: "ДемонстрационноеИмяБезПробелов" }
    ]; });
    await createConnectedRoom(page);
    const people = page.locator("#homeParticipantList .home-participant");
    await expect(people).toHaveCount(2);
    await expect(people.first().locator(".home-participant-avatar")).toHaveText(nativeGraphemes ? "👩🏽‍💻Е" : "👩Е");
    await expect(people.first().locator(".home-participant-avatar")).toHaveAttribute("aria-hidden", "true");
    for (const person of await people.all()) {
      const limits = await person.boundingBox();
      for (const part of [".home-participant-info", ".home-participant-name", ".home-participant-state"]) {
        const box = await person.locator(part).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(limits.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(limits.x + limits.width + 1);
      }
    }
    await noHorizontalOverflow(page);
  });
}

test("Duet: top search preserves focus and shrinking the keyboard viewport keeps the field visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page);
  await createConnectedRoom(page);
  const summary = page.locator("#wishlistTools > summary");
  const search = page.locator("#wishSearch"), url = page.locator("#wishUrlInput");
  async function shrinkOver(field, maximum) {
    await field.focus();
    // Put the focused control in a real, visible position which the keyboard will cover.
    await field.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - 460, behavior: "instant" }));
    const r = await field.boundingBox();
    // A compact dashboard can put search above 390px already. Pick a height
    // that actually covers this rendered field while leaving usable space.
    const bottom = r.y + r.height;
    const reducedHeight = Math.min(maximum, Math.floor(bottom - 48));
    expect(reducedHeight).toBeGreaterThanOrEqual(250); expect(bottom).toBeLessThan(845);
    await page.setViewportSize({ width: 390, height: reducedHeight });
    return reducedHeight;
  }
  async function visiblyFocused(field) {
    await expect(field).toBeFocused();
    await expect.poll(() => field.evaluate(el => {
      const r = el.getBoundingClientRect(), vv = window.visualViewport;
      const bottom = (vv?.offsetTop ?? 0) + (vv?.height ?? innerHeight);
      return r.top >= document.querySelector(".app-topbar").getBoundingClientRect().bottom && r.bottom <= bottom;
    })).toBe(true);
  }
  await search.click();
  await shrinkOver(search, 390);
  await visiblyFocused(search);
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport();
  await expect(page.locator("#wishlistTools")).not.toHaveAttribute("open", "");
  await page.setViewportSize({ width: 390, height: 844 });
  await summary.press("Enter"); await page.locator("#wishFilter").focus(); await page.keyboard.press("Escape");
  await expect(summary).toBeFocused();
  await page.locator("#addWishToggle").click();
  await page.locator("#wishInput").fill("Черновик для проверки");
  await page.locator("#wishUrlToggle").click();
  const urlHeight = await shrinkOver(url, 414);
  await visiblyFocused(url);
  // An ordinary small resize while the field is visible must not move the document.
  await url.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - 110, behavior: "instant" }));
  const before = await page.evaluate(() => window.scrollY);
  await page.setViewportSize({ width: 390, height: urlHeight - 14 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(1);
  await page.locator("#closeAddWishComposer").click();
  await expect(page.locator("#addWishToggle")).toBeFocused();
  await page.locator("#addWishToggle").click();
  await expect(page.locator("#wishInput")).toHaveValue("Черновик для проверки");
});

test("Telegram keyboard burst keeps an optional price in sight and restores the add action", async ({page}) => {
  await page.setViewportSize({width:390,height:742});
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  // Model a host that leaves the layout viewport in place and updates only the visual viewport.
  await page.evaluate(() => {
    const vv=window.visualViewport;
    let height=vv.height;
    Object.defineProperty(vv,"height",{get:()=>height,configurable:true});
    window.resizeKeyboard=(size,bottom) => {
      height=size;
      const root=document.documentElement;
      root.style.setProperty("--tg-viewport-height",size+"px");
      root.style.setProperty("--tg-content-safe-area-inset-bottom",bottom+"px");
      window.Telegram.WebApp.viewportHeight=size;
      window.Telegram.WebApp.contentSafeAreaInset={top:0,bottom,left:0,right:0};
      window.__emitTelegramViewport("viewportChanged",{isStateStable:true});
      window.__emitTelegramViewport("contentSafeAreaChanged");
      vv.dispatchEvent(new Event("resize"));
    };
    window.resizeKeyboard(742,24);
  });
  const add=page.locator("#addWishToggle"), price=page.locator("#wishPriceInput");
  await add.click();
  await page.locator("#wishInput").fill("Тест доступности");
  await page.locator("#wishUrlToggle").click();
  await price.fill("1200");
  await expect(price).toBeFocused();
  await price.evaluate(el=>{
    const scroller = el.closest("#addWishComposer:modal") || window;
    scroller.scrollBy({top:el.getBoundingClientRect().top-510,behavior:"instant"});
  });
  const rect=await price.boundingBox();
  expect(rect.y).toBeGreaterThan(480);
  expect(rect.y+rect.height).toBeLessThan(742);
  await page.evaluate(()=>{
    window.resizeKeyboard(464,12);
    window.resizeKeyboard(334,0);
  });
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const visible = await price.boundingBox();
  expect(visible.y).toBeGreaterThanOrEqual(0);
  expect(visible.y + visible.height).toBeLessThanOrEqual(334);
  await expect(price).toBeFocused();
  await page.evaluate(()=>window.resizeKeyboard(742,24));
  await page.locator("#closeAddWishComposer").click();
  await expect(add).toBeFocused();
  const button=await add.boundingBox();
  expect(button.y+button.height).toBeLessThanOrEqual(742-24);
  const search=page.locator("#wishSearch");
  await search.click(); await search.fill("Пикник");
  await page.locator("#wishSearchClear").click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.getByRole("heading",{name:"Все желания", exact:true}).click();
  // The outside search click collapsed the link group, not its draft. Capture
  // what the user sees on the opening click, before a queued native toggle.
  const linkDisclosure=page.locator("#wishUrlDisclosure");
  await expect(linkDisclosure).toHaveJSProperty("open",false);
  await add.evaluate(button => {
    document.addEventListener("click", event => {
      if (button.contains(event.target)) {
        window.__priceOpenOnReturn = document.querySelector("#wishUrlDisclosure").open;
      }
    }, {once:true});
  });
  await add.click();
  expect(await page.evaluate(()=>window.__priceOpenOnReturn)).toBe(true);
  await expect(price).toBeVisible();
  await expect(price).toHaveValue("1200");
});

test("Duet secondary surfaces share the theme, retain reachable actions and stay unclipped", async ({ browser, browserName }, testInfo) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createConnectedRoom(page);
    async function checkActions(selectors) {
      for (const selector of selectors) {
        const control = page.locator(selector).first();
        await expect(control).toBeVisible();
        const size = await control.boundingBox();
        expect(size.height, selector + " hit target").toBeGreaterThanOrEqual(44);
      }
      await noHorizontalOverflow(page);
    }
    for (const theme of ["light", "dark"]) {
      if (await page.locator("html").getAttribute("data-theme") !== theme) await toggleThemeFromSidebar(page);
      await page.locator("#sidebarToggle").click();
      await checkActions(["#appSidebar [data-view=wishes]", "#appSidebar [data-view=connection]", "#themeToggle", "#onboardingReplay", "#appSidebar [data-view=support]"]);
      await page.screenshot({path:testInfo.outputPath(`duet-drawer-${theme}.png`)});
      await page.locator('#appSidebar [data-view="connection"]').click();
      await checkActions(["#copyInviteButton", "#shareInviteButton", "#exitRoomButton"]);
      await page.screenshot({path:testInfo.outputPath(`duet-connection-${theme}.png`)});
      await page.locator("#sidebarToggle").click();
      await page.locator('#appSidebar [data-view="support"]').click();
      await checkActions(["#supportTopic", "#supportMessage", "#supportForm button[type=submit]"]);
      await page.screenshot({path:testInfo.outputPath(`duet-support-${theme}.png`)});
      await page.locator("#sidebarToggle").click();
      await page.locator('#appSidebar [data-view="wishes"]').click();
      await page.locator("#homeWishAction").click();
      await checkActions([".wish .check-button", ".wish .wish-more-button"]);
      await page.screenshot({path:testInfo.outputPath(`duet-full-list-${theme}.png`)});
    }
  } finally { await context.close(); }
});


test("focused shared-access and support fields stay visible when the mobile keyboard shrinks the viewport", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const check = async selector => {
      const field = page.locator(selector);
      await field.focus();
      await expect(field).toBeFocused();
      await page.setViewportSize({ width: 390, height: 360 });
      await expect.poll(async () => {
        const box = await field.boundingBox();
        return !!box && box.y + box.height <= 361 && box.y >= 0;
      }).toBe(true);
      await expect(field).toBeFocused();
      await page.setViewportSize({ width: 390, height: 844 });
    };
    await page.locator("#sidebarToggle").click();
    await page.locator('#appSidebar [data-view="connection"]').click();
    await check("#inviteInput");
    await page.locator("#sidebarToggle").click();
    await page.locator('#appSidebar [data-view="support"]').click();
    await check("#supportMessage");
  } finally { await context.close(); }
});

for (const recoveredBy of ["online", "channel rejoin"]) {
  test(`recovery: ${recoveredBy} during a held ID read picks up a partner edit without waiting for the timer`, async ({ browser, browserName }) => {
    const { context, page } = await newMobilePage(browser, browserName, 390);
    try {
      await createConnectedRoom(page);
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      await page.evaluate(() => {
        const s = window.__ourWishlistTestState;
        s.wishReads.length = 0;
        s.holdWishRead = "id";
        window.dispatchEvent(new Event("focus"));
      });
      await expect.poll(() => page.evaluate(() => !!window.__ourWishlistTestState.releaseWishRead)).toBe(true);
      await page.evaluate(source => {
        const s = window.__ourWishlistTestState;
        // The list of IDs is unchanged. An edit happened while this client had a network gap.
        s.items[0].text = "Правка с другого устройства";
        if (source === "online") {
          window.dispatchEvent(new Event("offline"));
          window.dispatchEvent(new Event("online"));
          window.dispatchEvent(new Event("online"));
        } else {
          s.setRealtimeStatus("CHANNEL_ERROR");
          s.setRealtimeStatus("SUBSCRIBED");
        }
        s.releaseWishRead();
      }, recoveredBy);
      await expect(page.locator("#wishList .wish-text").filter({ hasText: "Правка с другого устройства" })).toBeVisible({ timeout: 2400 });
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["id", "full"]);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["id", "full", "id"]);
    } finally { await context.close(); }
  });
}

test("edit conflict: received changes to the same field do not overwrite either partner's draft", async ({ browser, browserName }) => {
  const { context, page } = await newMobilePage(browser, browserName, 390);
  try {
    await createConnectedRoom(page);
    const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
    const row = page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    await row.locator(".wish-more-button").click();
    await row.getByRole("button", { name: /Изменить/ }).click();
    const draft = row.locator(".wish-edit-input");
    await draft.fill("Мой несохранённый вариант");
    const writes = await page.evaluate(id => {
      const s = window.__ourWishlistTestState;
      const item = s.items.find(wish => wish.id === id);
      item.text = "Уже сохранённый вариант партнёра";
      s.emitDatabaseChange("UPDATE", item);
      return s.wishWriteCount;
    }, id);
    await row.locator(".wish-edit-action.save").click();
    await expect(page.locator("#toast")).toContainText("Партнёр изменил");
    await expect(draft).toHaveValue("Мой несохранённый вариант");
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishWriteCount)).toBe(writes);
    await row.getByRole("button", { name: "Отменить редактирование" }).click();
    await expect(row.locator(".wish-text")).toHaveText("Уже сохранённый вариант партнёра");
  } finally { await context.close(); }
});


test("startup: a verified list is usable without waiting for profiles or an invitation code", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSafeAppMocks(page, { simulateCrossDeviceRoomRestore: true, slowRestore: true, expectedConnected: true, dismissOnboarding: false });
  await expect(page.locator("#wishList")).toContainText("Проверенное желание");
  await expect(page.locator("#wishList")).not.toContainText("Другая комната");
  await expect(page.locator("#inviteCodeText")).toHaveText("ABCDEF1234");
  await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.startupTimes.profiles))).toBe(true);
  const times = await page.evaluate(() => window.__ourWishlistTestState.startupTimes);
  console.log("Simulated startup (ms):", { firstRows: Math.round(times.rows - times.start), ready: Math.round(times.ready - times.start) });
  expect(times.ready).toBeLessThan(times.profiles);
});


// Cold account restore and warm, same-account room restore must both verify the room
// before displaying rows. Hold Realtime's ACK to cover the otherwise very short gap.
for (const mode of ["cold","warm"]) test(`startup: ${mode} restore reads once before and once after the Realtime handshake`, async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await installSafeAppMocks(page, {simulateSavedCurrentRoom:true, startupProbe:mode, slowRestore:true,
    expectedConnected:true, dismissOnboarding:false});
  await expect(page.locator("#wishList")).toContainText("Проверенное желание");
  await expect(page.locator("#wishList")).not.toContainText("Другая комната");
  const before = await page.evaluate(() => {
    const s = window.__ourWishlistTestState;
    const before = s.wishReads.slice();
    // Server added a wish after the displayed snapshot and before the channel ACK.
    // No event reaches the client in this gap: its post-handshake snapshot must recover it.
    s.addRemoteWish({text:"Между снимком и подпиской"});
    return before;
  });
  await page.evaluate(() => window.__ourWishlistTestState.releaseHandshake());
  await expect(page.locator("#wishList")).toContainText("Между снимком и подпиской");
  const data = await page.evaluate(() => {
    const s = window.__ourWishlistTestState, t = s.startupTimes;
    return {reads:s.wishReads.slice(),signIns:window.__authMockState.anonymousSignIns,
      register:window.__supabaseMockCalls.filter(c=>c.options?.body?.action==="register").length,
      rowsMs:Math.round(t.rows-t.start), readyMs:Math.round(t.ready-t.start)};
  });
  console.log("Synthetic verified startup",mode,{before,...data});
  expect(data.signIns).toBe(mode === "cold" ? 1 : 0);
  expect(data.register).toBe(1);
  expect(before).toEqual(["full"]);
  expect(data.reads).toEqual(["full","full"]);
});

test("startup: a stalled initial Realtime handshake is recovered by the existing polling interval", async ({ page }) => {
  await page.clock.install();
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true, startupProbe:"warm",expectedConnected:true,dismissOnboarding:false});
  await page.evaluate(() => window.__ourWishlistTestState.addRemoteWish({text:"При недоступной подписке"}));
  await page.clock.fastForward(15000);
  await expect(page.locator("#wishList")).toContainText("При недоступной подписке");
  expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["full","full"]);
});

test("startup: metadata arriving after leaving a room cannot restore its code or names", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await installSafeAppMocks(page, { simulateCrossDeviceRoomRestore: true, slowRestore: "hold", expectedConnected: true });
  await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.metadataWaiters.length)).toBe(2);
  await page.locator('.sidebar-link[data-view="connection"]').click();
  await page.locator("#exitRoomButton").click();
  await page.locator("#confirmExitRoomButton").click();
  await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
  await page.evaluate(async () => {
    window.__ourWishlistTestState.metadataWaiters.splice(0).forEach(release => release());
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await expect(page.locator("#inviteCodeWrap")).toBeHidden();
  await expect(page.locator("#connectionParticipantsCount")).toHaveText("0 из 2");
  expect(await page.evaluate(() => localStorage.getItem("our-wishlist-room-v2"))).toBeNull();
});


// Serializing the 1000-row DOM into a Playwright trace took 32 s on Firefox.
// Keep its action log and screenshots; measure URL parsing, not the trace recorder.
const largeLinkListTest = test.extend({ trace: { mode: "retain-on-failure", snapshots: false } });
for (const [width, count, check] of [[390, 100, test], [1280, 1000, largeLinkListTest]]) check(`one remote URL edit does not reparse ${count} visible wish links at ${width}px`, async({page}) => {
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await page.evaluate(n => {
    const s=window.__ourWishlistTestState;
    for (let i=0;i<n;i++) s.addRemoteWish({id:`linked-${i}`,text:`Тест ссылки ${i}`,url:`https://ourwishlist-metric.test/${i}`});
    window.dispatchEvent(new Event("focus"));
  },count);
  await expect(page.locator("#wishList .wish-link")).toHaveCount(count);
  const changed=page.locator('#wishList [data-wish-id="linked-0"] .wish-link');
  const neighbor=page.locator('#wishList [data-wish-id="linked-1"] .wish-link');
  await neighbor.focus();
  const measured=await page.evaluate(() => {
    // Count only canonicalization of fixture URLs, not timing or the browser's own anchor resolution.
    const s=window.__ourWishlistTestState, OriginalURL=window.URL;
    let changedParses=0, unaffectedParses=0;
    window.URL=new Proxy(OriginalURL,{construct(target,args,newTarget){
      const input=args[0];
      if(typeof input==="string" && input.startsWith("https://ourwishlist-metric.test/")){
        if(input.endsWith("/updated"))changedParses++; else unaffectedParses++;
      }
      return Reflect.construct(target,args,newTarget);
    }});
    try {
      const wish=s.items.find(r=>r.id==="linked-0"); wish.url="ourwishlist-metric.test/updated";
      s.emitDatabaseChange("UPDATE",wish); // The controller renders this verified synthetic event synchronously.
      return {changedParses,unaffectedParses};
    } finally {window.URL=OriginalURL;}
  });
  await expect(changed).toHaveAttribute("href","https://ourwishlist-metric.test/updated");
  await expect(neighbor).toHaveAttribute("href","https://ourwishlist-metric.test/1");
  await expect(neighbor).toBeFocused();
  console.log(`URL parse counts, ${count} visible links:`,measured);
  expect(measured.changedParses).toBe(1);
  expect(measured.unaffectedParses).toBe(0);
  // The parsed value, never the raw value, still controls link visibility.
  await page.evaluate(()=>{const s=window.__ourWishlistTestState,w=s.items.find(r=>r.id==="linked-0");w.url="ftp://ourwishlist-metric.test/blocked";s.emitDatabaseChange("UPDATE",w);});
  await expect(changed).toHaveCount(0);
});

test("wish link is normalized on create and edit and removed when cleared", async ({page}) => {
  await installSafeAppMocks(page, {simulateSavedCurrentRoom:true, expectedConnected:true});
  await page.locator("#addWishToggle").click();
  await page.locator("#wishInput").fill("Посмотреть подарок");
  await page.locator("#wishUrlToggle").click();
  await page.locator("#wishUrlInput").fill("example.com/gift?id=3#pink");
  await page.locator("#addForm button[type=submit]").click();
  const row = page.locator("#wishList .wish").filter({hasText:"Посмотреть подарок"});
  const link = row.locator(".wish-link");
  await expect(link).toHaveAttribute("href", "https://example.com/gift?id=3#pink");
  const id = await row.getAttribute("data-wish-id");
  const storedUrl = () => page.evaluate(id => window.__ourWishlistTestState.items.find(wish => wish.id === id).url, id);
  expect(await storedUrl()).toBe("https://example.com/gift?id=3#pink");
  const card = page.locator(`#wishList [data-wish-id="${id}"]`);
  const edit = async () => {
    await card.locator(".wish-more-button").click();
    await card.getByRole("button", {name:"Изменить", exact:true}).click();
    return card.getByLabel("Изменить ссылку желания");
  };
  const save = () => card.getByRole("button", {name:"Сохранить желание"}).click();
  const editLink = await edit();
  await editLink.fill("https://member@example.com/gift");
  await save();
  await expect(editLink).toBeFocused();
  expect(await storedUrl()).toBe("https://example.com/gift?id=3#pink");
  await editLink.fill("HTTP://EXAMPLE.ORG:80/wish");
  await save();
  await expect(link).toHaveAttribute("href", "http://example.org/wish");
  expect(await storedUrl()).toBe("http://example.org/wish");
  await (await edit()).fill("");
  await save();
  await expect(card.locator(".wish-text")).toBeVisible();
  await expect(link).toHaveCount(0);
  expect(await storedUrl()).toBeNull();
});

if (process.env.OWL_PRICE_FIXTURE === "1") test.describe("estimate rollout", () => {
  async function expectPriceBelow(link, price) {
    await expect(price).toBeVisible();
    expect(await link.evaluate(el => el.nextElementSibling?.classList.contains("wish-price-field"))).toBe(true);
    const [above, below] = await Promise.all([link.boundingBox(), price.boundingBox()]);
    expect(below.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
  }
  for (const [width,theme] of [[320,"dark"],[390,"light"],[1280,"light"]]) test("create, edit, clear, conflict at "+width+" "+theme, async ({page})=>{
    await page.setViewportSize({width,height:820});await page.emulateMedia({colorScheme:theme,reducedMotion:"reduce"});
    await page.addInitScript(t=>localStorage.setItem("our-wishlist-theme-v1",t),theme);
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.locator("#addWishToggle").click();
    const price=page.getByLabel("Примерная цена, ₽",{exact:true});
    await page.locator("#wishInput").fill("Пикник в парке");await page.locator("#wishCategoryInput").selectOption("outdoors");
    await page.locator("#wishPlannedFor").fill("2028-08-03");
    const disclosure=page.locator("#wishUrlDisclosure"), toggle=page.locator("#wishUrlToggle"), url=page.locator("#wishUrlInput");
    await expect(url).toBeHidden();await expect(price).toBeHidden();await expect(toggle).toHaveText(/Ссылка и цена/);
    await toggle.click();await url.fill("https://example.com/picnic");await expectPriceBelow(url,price);
    await url.press("Tab");await expect(price).toBeFocused();
    if (width < 400) {
      await price.fill("1 200,50");await price.blur();
      await page.locator("#addWishComposer").screenshot({path:test.info().outputPath("price-below-link.png"),animations:"disabled"});
    }
    const box=await price.boundingBox();expect(box.height).toBeGreaterThanOrEqual(44);
    await price.fill("12,149");await toggle.click();await expect(url).toBeHidden();await expect(price).toBeHidden();

    await page.locator("#addForm button[type=submit]").click();
    await expect(price).toBeFocused();expect(await page.evaluate(()=>window.__ourWishlistTestState.wishInsertCount)).toBe(0);
    await price.fill("1 200,50");await toggle.click();await page.locator("#addForm button[type=submit]").click();
    await expect(price).toHaveValue("");await expect(url).toHaveValue("");await expect(disclosure).toHaveJSProperty("open",false);
    const row=page.locator("#wishList .wish").filter({hasText:"Пикник в парке"});
    await expect(row.locator(".wish-price-note")).toHaveText(/≈\s*1\s*200,50\s*₽/);
    await expect(row.locator(".wish-category-tag")).toHaveText("Прогулки");
    const id=await row.getAttribute("data-wish-id"), data=()=>page.evaluate(id=>window.__ourWishlistTestState.items.find(w=>w.id===id),id);
    expect(await data()).toMatchObject({estimated_price_kopecks:120050,planned_for:"2028-08-03",category_id:"outdoors"});
    const card=page.locator('#wishList [data-wish-id="'+id+'"]');
    const edit=async()=>{await card.locator(".wish-more-button").click();await card.getByRole("button",{name:"Изменить",exact:true}).click();return card.getByLabel("Примерная цена, ₽");};
    const save=()=>card.getByRole("button",{name:"Сохранить желание"}).click();
    const cancel=()=>card.getByRole("button",{name:"Отменить редактирование"}).click();
    const partner=(value,emit)=>page.evaluate(({id,value,emit})=>{const s=window.__ourWishlistTestState,w=s.items.find(w=>w.id===id);
      w.estimated_price_kopecks=value;if(emit)s.emitDatabaseChange("UPDATE",w);},{id,value,emit});
    const p=await edit(), editLink=card.getByLabel("Изменить ссылку желания");
    await expect(editLink).toHaveValue("https://example.com/picnic");await expectPriceBelow(editLink,p);
    await editLink.press("Tab");await expect(p).toBeFocused();
    await expect(p).toHaveValue("1200,50");await p.fill("0");await card.locator(".wish-edit-fields summary").click();await expect(p).toBeHidden();await save();
    await expect(card.locator(".wish-price-note")).toHaveText(/≈\s*0\s*₽/);expect((await data()).estimated_price_kopecks).toBe(0);
    await (await edit()).fill("");await save();await expect(card.locator(".wish-text")).toBeVisible();await expect(card.locator(".wish-price-note")).toHaveCount(0);expect((await data()).estimated_price_kopecks).toBeNull();
    await (await edit()).fill("52");await partner(1340,true);await save();await expect(card.getByLabel("Примерная цена, ₽")).toHaveValue("52");expect((await data()).estimated_price_kopecks).toBe(1340);await cancel();
    await (await edit()).fill("53");await partner(1460,false);await save();await expect(card.getByLabel("Примерная цена, ₽")).toHaveValue("53");expect((await data()).estimated_price_kopecks).toBe(1460);await cancel();
    await edit();await card.getByLabel("Изменить текст желания").fill("На двоих");await partner(15000,true);await save();
    await expect(card.locator(".wish-text")).toHaveText("На двоих");await expect(card.locator(".wish-price-note")).toHaveText(/≈\s*150\s*₽/);
    await expect(card.locator(".wish-category-tag")).toHaveText("Прогулки");
    const remoteDay=(day,emit)=>page.evaluate(({id,day,emit})=>{const s=window.__ourWishlistTestState,w=s.items.find(w=>w.id===id);
      w.planned_for=day;if(emit)s.emitDatabaseChange("UPDATE",w);},{id,day,emit});
    // Change only price while an independent date update is observed or still in flight.
    for(const [newPrice,day,emit] of [["225","2028-08-04",true],["226","2028-08-05",false]]){
      await (await edit()).fill(newPrice);await remoteDay(day,emit);await save();await expect(card.locator(".wish-text")).toBeVisible();
      expect(await data()).toMatchObject({estimated_price_kopecks:Number(newPrice)*100,planned_for:day,category_id:"outdoors"});
    }
    // Change only date while a partner estimates the cost, with and without Realtime delivery.
    for(const [updated,cost,emit] of [["2028-08-06",111,true],["2028-08-07",222,false]]){
      await edit();await card.locator('input[type=date]').fill(updated);await partner(cost,emit);await save();await expect(card.locator(".wish-text")).toBeVisible();
      expect(await data()).toMatchObject({estimated_price_kopecks:cost,planned_for:updated,category_id:"outdoors"});
    }
    // One stale guard on a combined update prevents all three changes.
    await (await edit()).fill("999");await card.locator('input[type=date]').fill("2028-08-12");
    await card.getByLabel("Категория (необязательно)").selectOption("food");await remoteDay("2028-08-10",false);
    await save();await expect(card.getByLabel("Примерная цена, ₽")).toHaveValue("999");
    expect(await data()).toMatchObject({estimated_price_kopecks:222,planned_for:"2028-08-10",category_id:"outdoors"});await cancel();
    await noHorizontalOverflow(page);
  });
  test("price-only wish; collapsed errors reopen the right editor",async({page})=>{
    await page.setViewportSize({width:320,height:680});await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.locator("#addWishToggle").click();
    const title=page.locator("#wishInput"),link=page.locator("#wishUrlInput"),price=page.locator("#wishPriceInput"),toggle=page.locator("#wishUrlToggle");
    await title.fill("Вечер вдвоём");await toggle.click();await price.fill("0");await link.fill("bad://wish");await toggle.click();
    await page.locator("#addForm button[type=submit]").click();await expect(link).toBeFocused();
    await link.fill("");await toggle.click();await page.locator("#addForm button[type=submit]").click();
    const row=page.locator("#wishList .wish").filter({hasText:"Вечер вдвоём"});
    await expect(row.locator(".wish-price-note")).toHaveText(/0\s*₽/);await expect(row.locator(".wish-link")).toHaveCount(0);
    const id=await row.getAttribute("data-wish-id"),card=page.locator('#wishList [data-wish-id="'+id+'"]');
    const edit=async()=>{await card.locator(".wish-more-button").click();await card.getByRole("button",{name:"Изменить",exact:true}).click();};
    const editLink=card.getByLabel("Изменить ссылку желания"),editPrice=card.getByLabel("Примерная цена, ₽"),toggleEdit=card.locator(".wish-edit-fields summary");
    const save=()=>card.getByRole("button",{name:"Сохранить желание"}).click();
    await edit();await expect(editLink).toBeVisible();await expect(editPrice).toHaveValue("0");
    await editPrice.fill("-1");await toggleEdit.click();await save();await expect(editPrice).toBeFocused();await editPrice.fill("");
    await editLink.fill("bad://wish");await toggleEdit.click();await save();await expect(editLink).toBeFocused();
    await editLink.fill("");await toggleEdit.click();await save();await expect(card.locator(".wish-price-note")).toHaveCount(0);
    await edit();await expect(editLink).toBeHidden();await expect(editPrice).toBeHidden();
    await toggleEdit.click();await expectPriceBelow(editLink,editPrice);await expect(editPrice).toHaveValue("");
  });
  test("stale URL blocks the whole combined edit, including an unseen partner link or a cleared URL", async ({page}) => {
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Наш чай");
    await page.locator("#addForm button[type=submit]").click();
    const card=page.getByRole("article",{name:"Наш чай",exact:true});
    const id=await card.getAttribute("data-wish-id");
    const link=card.getByLabel("Изменить ссылку желания"), price=card.getByLabel("Примерная цена, ₽");
    // First race starts from a SQL NULL; second starts from a nonempty URL and attempts to clear it.
    for (const [draft,partner] of [["https://example.com/ours","https://example.com/partner"],["","https://example.com/latest"]]) {
      await card.locator(".wish-more-button").click();
      await card.getByRole("button",{name:"Изменить",exact:true}).click();
      const toggle=card.locator(".wish-edit-fields summary");
      if (!await link.isVisible()) await toggle.click();
      await link.fill(draft); await price.fill("5"); await toggle.click();
      await page.evaluate(({id,partner}) => {
        window.__ourWishlistTestState.items.find(w=>w.id===id).url=partner; // before Realtime
      },{id,partner});
      await card.getByRole("button",{name:"Сохранить желание"}).click();
      await expect(page.locator("#toast")).toContainText("Изменения не сохранены");
      const stored=await page.evaluate(id=>window.__ourWishlistTestState.items.find(w=>w.id===id),id);
      expect(stored.url).toBe(partner);
      expect(stored.estimated_price_kopecks??null).toBeNull();
      await toggle.click(); await expect(link).toHaveValue(draft); await expect(price).toHaveValue("5");
      await card.getByRole("button",{name:"Отменить редактирование"}).click();
      await expect(card.locator(".wish-link")).toHaveAttribute("href",partner);
    }
  });
  // All eight schema shapes plus the default-off client on a fully capable DB.
  const shapes=[...Array.from({length:8},(_,mask)=>[!!(mask&1),!!(mask&2),!!(mask&4),true]),[false,false,false,false]];
  for (const [missingPrice,missingCategory,missingDay,enabled] of shapes) test("schema price="+!missingPrice+" category="+!missingCategory+" date="+!missingDay+" flag="+enabled,async({browser})=>{
    const context=await browser.newContext({baseURL:"http://127.0.0.1:"+(enabled?"4390":"4391"),serviceWorkers:"block"});
    try {
      await context.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
      await context.addInitScript(([p,c,d])=>{window.__mockMissingWishPrice=p;window.__mockMissingWishCategory=c;window.__mockMissingPlans=d;window.__traceWishProjections=true;},[missingPrice,missingCategory,missingDay]);
      const page=await context.newPage();await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await page.locator("#addWishToggle").click();await page.locator("#wishInput").fill("Старая форма");
      await expect(page.locator("#wishCategoryInput")).toHaveCount(missingCategory?0:1);
      await expect(page.locator("#wishPriceInput")).toHaveCount(enabled&&!missingPrice?1:0);
      await expect(page.locator("#wishPlannedFor")).toHaveCount(missingDay?0:1);
      const initial=await page.evaluate(()=>window.__ourWishlistTestState.projectionTrace);
      const bits=[missingCategory,missingDay,enabled&&missingPrice].filter(Boolean).length;
      // Normal refreshes may repeat the successful projection, never retries of the same failed shape.
      const good=initial.at(-1),failed=initial.filter(c=>c!==good);
      expect(failed).toHaveLength(bits);expect(new Set(failed).size).toBe(bits);
      if(!missingDay) await page.locator("#wishPlannedFor").fill("2028-07-14");
      if(!missingCategory) await page.locator("#wishCategoryInput").selectOption("food");
      const linkToggle=page.locator("#wishUrlToggle");
      if(enabled&&!missingPrice){await linkToggle.click();await page.locator("#wishPriceInput").fill("10");await linkToggle.click();}
      else await expect(linkToggle).not.toContainText("цена");
      await page.locator("#addForm button[type=submit]").click();await expect(page.locator("#wishList .wish-text")).toContainText("Старая форма");
      const state=await page.evaluate(()=>({row:window.__ourWishlistTestState.items[0],probes:window.__ourWishlistTestState.priceProbes||0}));
      if(missingDay)expect(state.row).not.toHaveProperty("planned_for");else expect(state.row.planned_for).toBe("2028-07-14");
      if(missingCategory)expect(state.row).not.toHaveProperty("category_id");else expect(state.row.category_id).toBe("food");
      const later=await page.evaluate(()=>window.__ourWishlistTestState.projectionTrace.slice());
      expect(later.filter(c=>c!==good)).toEqual(failed);
      if(enabled&&!missingPrice)expect(state.row.estimated_price_kopecks).toBe(1000);
      else{expect(state.row).not.toHaveProperty("estimated_price_kopecks");expect(state.probes).toBe(enabled?1:0);}
    }finally{await context.close();}
  });
});

// Run `npm run test:categories` to exercise the separately gated rollout against both schemas.
if (process.env.OWL_CATEGORY_FIXTURE === "1") test.describe("category rollout", () => {
  test("enabled build on an old schema keeps the list usable and makes only one failed projection per room", async ({page}) => {
    await page.addInitScript(()=>{window.__mockMissingWishCategory=true;});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await expect(page.locator("#wishCategoryInput, #wishCategoryFilter, #clearWishCategory")).toHaveCount(0);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Клиент со старой схемой");
    await page.locator('#addForm button[type=submit]').click();
    await expect(page.locator("#wishList .wish-text")).toContainText("Клиент со старой схемой");
    const state=await page.evaluate(()=>({row:window.__ourWishlistTestState.items[0],
      probes:window.__ourWishlistTestState.categoryProjectionCount}));
    expect(state.row).not.toHaveProperty("category_id"); expect(state.probes).toBe(1);
  });
  test("explicitly disabled rollback build never exposes the UI or reads/writes category_id", async ({browser}) => {
    const context = await browser.newContext({baseURL:"http://127.0.0.1:4298",serviceWorkers:"block"});
    try {
      await context.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1" ? route.continue() : route.abort());
      const page=await context.newPage();
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await expect(page.locator("#wishCategoryInput, #wishCategoryFilter, #clearWishCategory")).toHaveCount(0);
      await page.locator("#addWishToggle").click();
      await page.locator("#wishInput").fill("Обычная сборка");
      await page.locator('#addForm button[type=submit]').click();
      await expect(page.locator("#wishList .wish-text")).toContainText("Обычная сборка");
      const state=await page.evaluate(()=>({row:window.__ourWishlistTestState.items[0],
        projection:window.__ourWishlistTestState.lastWishProjection}));
      expect(state.row).not.toHaveProperty("category_id");
      expect(state.projection.split(",").map(s=>s.trim())).not.toContain("category_id");
    } finally {await context.close();}
  });
  for (const [width, theme] of [[320,"dark"], [320,"light"], [1280,"dark"], [1280,"light"]]) test(`create, reclassify, filter and sync at ${width}px / ${theme}`, async ({browser}) => {
    const context = await browser.newContext({viewport:{width,height:800}, hasTouch:width===320,
      isMobile:width===320, colorScheme:theme, reducedMotion:"reduce", serviceWorkers:"block"});
    try {
      await context.route("**/*",route => new URL(route.request().url()).hostname === "127.0.0.1"
        ? route.continue() : route.abort());
      await context.addInitScript(t => localStorage.setItem("our-wishlist-theme-v1",t),theme);
      const page = await context.newPage();
      const unexpected = []; page.on("pageerror",err=>unexpected.push(String(err)));
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
      await page.evaluate(() => {
        const s=window.__ourWishlistTestState;
        s.emitDatabaseChange("INSERT",s.addRemoteWish({id:"old",text:"Старая запись",priority:3}));
      });
      const wish = id => page.locator('#wishList [data-wish-id="'+id+'"]');
      const old = wish("old");
      await expect(old.locator(".wish-text")).toHaveText("Старая запись");
      await expect(old.locator(".wish-category-tag")).toHaveCount(0);
      await expect(page.locator("#clearWishCategory")).toBeHidden();
      await page.locator("#addWishToggle").click();
      const picker = page.locator("#wishCategoryInput");
      await expect(picker).toHaveValue("");
      const size = await picker.boundingBox(); expect(size.height).toBeGreaterThanOrEqual(44);
      expect(size.x).toBeGreaterThanOrEqual(0); expect(size.x+size.width).toBeLessThanOrEqual(width+1);
      expect(await picker.locator("option").evaluateAll(nodes=>nodes.map(n=>n.value)))
        .toEqual(["","outdoors","food","culture","creative","travel","things"]);
      await page.locator("#wishInput").fill("Домашняя пицца");
      await picker.selectOption("food");
      await page.locator('#addForm button[type=submit]').click();
      const created = page.locator("#wishList .wish").filter({hasText:"Домашняя пицца"});
      await expect(created.locator(".wish-category-tag")).toHaveText("Еда");
      const id = await created.getAttribute("data-wish-id");
      const row = wish(id);
      const dropdown = page.locator("#wishCategoryFilter");
      const menu = page.locator("#wishlistTools > summary");
      const filter = async value => {
        await menu.click(); await dropdown.selectOption(value); await menu.click();
      };
      const edit = async card => {
        await card.locator(".wish-more-button").click();
        await card.getByRole("button",{name:"Изменить",exact:true}).click();
        return card.getByLabel("Категория (необязательно)");
      };
      const save = card => card.getByRole("button",{name:"Сохранить желание"}).click();
      const remote = (id,category,emit=true) => page.evaluate(({id,category,emit})=>{
        const s=window.__ourWishlistTestState, row=s.items.find(r=>r.id===id);
        row.category_id=category;if(emit)s.emitDatabaseChange("UPDATE",row);
      },{id,category,emit});
      await filter("food");
      await expect(row).toBeVisible(); await expect(old).toHaveCount(0);
      await expect(page.locator("#clearWishCategory")).toHaveText(/Еда/);
      await filter("creative"); await expect(page.getByText("Нет желаний в этой выборке")).toBeVisible();
      await filter(""); await expect(old).toBeVisible(); await expect(row).toHaveCount(0);
      await remote("old","travel"); await expect(old).toHaveCount(0);
      await page.locator("#clearWishCategory").click();
      await expect(old.locator(".wish-category-tag")).toHaveText("Поездки");

      const oldPicker=await edit(old);
      await expect(oldPicker).toHaveValue("travel");
      await oldPicker.selectOption("culture"); await save(old);
      await expect(old.locator(".wish-category-tag")).toHaveText("Культура");
      await (await edit(old)).selectOption(""); await save(old);
      await expect(old.locator(".wish-text")).toBeVisible(); await expect(old.locator(".wish-category-tag")).toHaveCount(0);
      await (await edit(old)).selectOption("outdoors"); await save(old);
      await expect(old.locator(".wish-category-tag")).toHaveText("Прогулки");
      // A category-only partner event while our title input is dirty must not be overwritten.
      await edit(row); await row.getByLabel("Изменить текст желания").fill("Ужин дома");
      await remote(id,"things"); await save(row);
      await expect(row.locator(".wish-text")).toHaveText("Ужин дома");
      await expect(row.locator(".wish-category-tag")).toHaveText("Покупки");
      // Partner moves edited row out of our category view. Preserve draft and reject collision.
      await filter("things");
      await (await edit(row)).selectOption("creative"); await remote(id,"food");
      await save(row); await expect(row.getByLabel("Категория (необязательно)")).toHaveValue("creative");
      await row.getByRole("button",{name:"Отменить редактирование"}).click(); await expect(row).toHaveCount(0);
      await page.locator("#clearWishCategory").click();
      await expect(row.locator(".wish-category-tag")).toHaveText("Еда");
      // A missed change never overwrites the other member's unseen category either.
      await (await edit(row)).selectOption("travel"); await remote(id,"culture",false); await save(row);
      await expect(row.getByLabel("Категория (необязательно)")).toHaveValue("travel");
      expect(await page.evaluate(id=>window.__ourWishlistTestState.items.find(r=>r.id===id).category_id,id)).toBe("culture");
      await noHorizontalOverflow(page); expect(unexpected).toEqual([]);
    } finally {await context.close();}
  });
});

for (const [width, theme, reducedMotion] of [[320, "light", "reduce"], [390, "dark", "no-preference"], [1280, "dark", "reduce"]]) {
  test(`wish actions keep keyboard position through removal and empty results at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion });
    await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    if (await page.locator("html").getAttribute("data-theme") !== theme) {
      if (width <= 760) await toggleThemeFromSidebar(page); else await page.locator("#themeToggle").click();
    }
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.evaluate(() => {
      const t = window.__ourWishlistTestState;
      for (const [id, text] of [["a", "Первое"], ["b", "Второе"], ["c", "Третье"]]) {
        t.emitDatabaseChange("INSERT", t.addRemoteWish({ id, text, done: false, priority: id === "c" ? 2 : 3, created_at: "2030-01-01T00:00:00Z" }));
      }
    });
    const row = id => page.locator(`#wishList .wish[data-wish-id="${id}"]`);
    const heading = page.locator("#wishListTitle");
    await page.locator("#homeActiveFilter").click();
    await expect(page.locator("#wishFilter")).toHaveValue("active");

    // Delete a middle row with the keyboard. Do not select or invoke the
    // adjacent destructive action; focus a neutral row instead.
    await row("b").locator(".wish-more-button").press("Enter");
    await row("b").getByRole("button", { name: "В корзину", exact:true }).press("Enter");
    await page.getByRole("dialog").getByRole("button",{name:"Переместить",exact:true}).press("Enter");
    await expect(row("b")).toHaveCount(0);
    await expect(row("c")).toBeFocused();
    await expect(row("c")).toHaveAccessibleName("Третье");
    await expect(row("c").locator(".check-button")).toHaveAccessibleName("Отметить выполненным: Третье");
    await page.keyboard.press("Tab");
    await expect(row("c").locator(".check-button")).toBeFocused();
    await row("c").locator(".check-button").press("Enter");
    await expect(row("c")).toHaveCount(0);
    await expect(row("a")).toBeFocused();
    await row("a").locator(".check-button").press("Enter");
    await expect(page.locator("#wishList .wish")).toHaveCount(0);
    await expect(heading).toBeFocused();
    await expect(page.locator("#wishList .empty")).toContainText("Все желания уже выполнены");
    await noHorizontalOverflow(page);

    // Updates in the shared list must not steal focus while typing elsewhere.
    const search = page.locator("#wishSearch");
    await search.fill("партнёр");
    await page.evaluate(() => {
      const t = window.__ourWishlistTestState;
      t.emitDatabaseChange("INSERT", t.addRemoteWish({id:"partner",text:"Идея партнёра",done:false}));
    });
    await expect(row("partner")).toBeVisible();
    await expect(search).toBeFocused();
    expect(await page.evaluate(() => window.__ourWishlistTestState.wishWriteCount)).toBe(3);
  });
}

runAgendaScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow,toggleThemeFromSidebar});

if(process.env.OWL_PLANS_FIXTURE==="1") test.describe("plans rollout",()=>{
  for(const [width,theme,timezoneId] of [[320,"dark","Pacific/Honolulu"],[1280,"light","Pacific/Kiritimati"]]) test("calendar CRUD, scheduled date across timezones, partner changes and explicit clearing at "+width,async({browser})=>{
    const context=await browser.newContext({viewport:{width,height:820},baseURL:"http://127.0.0.1:4307",colorScheme:theme,timezoneId,hasTouch:width===320,serviceWorkers:"block"});
    try {
      await context.route("**/*",r=>new URL(r.request().url()).hostname==="127.0.0.1"?r.continue():r.abort());
      await context.addInitScript(t=>localStorage.setItem("our-wishlist-theme-v1",t),theme);
      const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(String(e)));
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      const calendar=page.locator(".shared-plans");await calendar.locator("summary").click();
      await expect(calendar).toContainText("Пока нет планов");
      await calendar.getByRole("button",{name:"Месяц",exact:true}).click();
      await page.locator("#addWishToggle").click();
      const date=page.locator("#wishPlannedFor");await expect.poll(async()=>(await date.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await page.locator("#wishInput").fill("Встретить весну");await date.fill("2028-02-29");
      await page.locator("#wishCategoryInput").selectOption("outdoors");
      await page.locator("#addForm button[type=submit]").click();
      const id=await page.locator(".wish").filter({has:page.getByText("Встретить весну",{exact:true})}).getAttribute("data-wish-id");
      const row=page.locator('.wish[data-wish-id="'+id+'"]');
      await expect(row.locator("time")).toContainText("29 февраля 2028");await expect(row.locator(".wish-category-tag")).toHaveText("Прогулки");
      await expect(calendar.locator("time")).toHaveAttribute("datetime","2028-02-29");
      await expect(page.locator("#toast")).toHaveCSS("opacity","0");
      await calendar.screenshot({path:test.info().outputPath("calendar-"+width+"-"+theme+".png"),animations:"disabled"});
      await calendar.getByRole("button",{name:/Встретить весну/}).click();await expect(row).toBeFocused();
      const edit=async()=>{await row.locator(".wish-more-button").click();await row.getByRole("button",{name:"Изменить",exact:true}).click();return row.getByLabel("Дата плана");};
      const save=()=>row.getByRole("button",{name:"Сохранить желание"}).click();
      const field=await edit();await field.fill("2028-03-01");await save();await expect(row.locator("time")).toHaveAttribute("datetime","2028-03-01");
      await row.getByRole("button",{name:"Отметить выполненным"}).click();await expect(calendar.locator("li")).toHaveCount(0);
      await row.getByRole("button",{name:"Снять отметку выполнения"}).click();await expect(calendar.locator("time")).toHaveAttribute("datetime","2028-03-01");
      await(await edit()).fill("2028-04-01");
      await page.evaluate(id=>{const s=window.__ourWishlistTestState;s.items.find(w=>w.id===id).planned_for="2028-05-01";},id);
      await save();await expect(row.getByLabel("Дата плана")).toHaveValue("2028-04-01");
      expect(await page.evaluate(id=>window.__ourWishlistTestState.items.find(w=>w.id===id).planned_for,id)).toBe("2028-05-01");
      await row.getByRole("button",{name:"Отменить редактирование"}).click();
      await expect(calendar.locator("time")).toHaveAttribute("datetime","2028-05-01");
      await(await edit()).fill("");await save();await expect(calendar.locator("li")).toHaveCount(0);
      await expect(row.locator("time")).toHaveCount(0);await expect(row.locator(".wish-category-tag")).toHaveText("Прогулки");
      await noHorizontalOverflow(page);expect(errors).toEqual([]);
    }finally{await context.close();}
  });
  test("month selection, tied dates, bounded list, and a partner changing the day",async({page})=>{
    await page.setViewportSize({width:320,height:820});
    await page.addInitScript(()=>localStorage.setItem("our-wishlist-theme-v1","dark"));
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.evaluate(()=>{
      const s=window.__ourWishlistTestState,add=w=>s.emitDatabaseChange("INSERT",s.addRemoteWish(w));
      for(const [id,title,day] of [["d","Пойти на выставку","2028-02-14"],["b","Кофе в новом месте","2028-02-03"],["a","Сходить на каток","2028-02-03"]])add({id,text:title,planned_for:day});
      add({id:"old",text:"Без даты"});add({id:"done",text:"Уже выполнено",done:true,planned_for:"2028-02-03"});
      for(let i=1;i<=15;i++)add({id:"march"+i,text:"План "+i,planned_for:"2028-03-"+String(i).padStart(2,"0")});
    });
    const calendar=page.locator(".shared-plans");await calendar.locator("summary").click();
    await calendar.getByRole("button",{name:"Месяц",exact:true}).click();
    const month=calendar.getByLabel("Месяц планов");await month.selectOption("2028-02");
    await expect(calendar.locator("li button span")).toHaveText(["Сходить на каток","Кофе в новом месте","Пойти на выставку"]);
    await expect(page.locator("#toast")).toHaveCSS("opacity","0");
      await calendar.screenshot({path:test.info().outputPath("agenda-mobile.png"),animations:"disabled"});
    await month.selectOption("2028-03");await expect(calendar.locator("li")).toHaveCount(12);
    await calendar.getByRole("button",{name:"Показать ещё"}).click();await expect(calendar.locator("li")).toHaveCount(15);
    await page.evaluate(()=>{const s=window.__ourWishlistTestState,w=s.items.find(x=>x.id==="b");w.planned_for="2028-03-16";s.emitDatabaseChange("UPDATE",w);});
    await expect(calendar.locator("li")).toHaveCount(16);await month.selectOption("2028-02");await expect(calendar.locator("li")).toHaveCount(2);
    await noHorizontalOverflow(page);
  });
  test("pre-category schema falls back for both optional fields without losing active list", async({page})=>{
    await page.addInitScript(()=>{window.__mockMissingPlans=true;window.__mockMissingWishCategory=true;});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.locator("#addWishToggle").click();
    await expect(page.locator("#wishPlannedFor,#wishCategoryInput,.shared-plans")).toHaveCount(0);
    await page.locator("#wishInput").fill("Старая схема");await page.locator("#addForm button[type=submit]").click();
    await expect(page.locator("#wishList .wish-text")).toContainText("Старая схема");
    const state=await page.evaluate(()=>({row:window.__ourWishlistTestState.items[0],plans:window.__ourWishlistTestState.planProbes,categories:window.__ourWishlistTestState.categoryProjectionCount}));
    expect(state.plans).toBe(1);expect(state.categories).toBe(1);expect(state.row).not.toHaveProperty("planned_for");expect(state.row).not.toHaveProperty("category_id");
  });
  for (const [mode,port] of [["missing",4307],["off",4308]]) test("older schema or disabled flag retains categories and old wish writes: "+mode,async({browser})=>{
    const c=await browser.newContext({baseURL:"http://127.0.0.1:"+port,serviceWorkers:"block"});
    try{
      await c.route("**/*",r=>new URL(r.request().url()).hostname==="127.0.0.1"?r.continue():r.abort());
      const page=await c.newPage();await page.addInitScript(()=>{window.__mockMissingPlans=true;});
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      await expect(page.locator(".shared-plans")).toHaveCount(0);await page.locator("#addWishToggle").click();
      await expect(page.locator("#wishPlannedFor")).toHaveCount(0);await page.locator("#wishInput").fill("Желание без даты");await page.locator("#wishCategoryInput").selectOption("food");await page.locator("#addForm button[type=submit]").click();
      const s=await page.evaluate(()=>({row:window.__ourWishlistTestState.items[0],probes:window.__ourWishlistTestState.planProbes||0}));
      expect(s.probes).toBe(mode==="missing"?1:0);expect(s.row).not.toHaveProperty("planned_for");expect(s.row.category_id).toBe("food");
    }finally{await c.close();}
  });
});

if(process.env.OWL_TRASH_FIXTURE==="1")runTrashScenarios(test,expect,installSafeAppMocks);

for (const width of [320, 390, 1280]) {
  test(`home wish groups at ${width}px have full-width rows, full names and exact targets`, async ({page, browserName}, info) => {
    await page.setViewportSize({width, height:844});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page, {simulateSavedCurrentRoom:true, expectedConnected:true, simulateCanonicalProfiles:true});
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state=window.__ourWishlistTestState;
      for(const [id, text, category_id, priority, done, day] of [
        ["earlier-1","Написать письма друг другу",null,1,false,1],
        ["earlier-2","Увидеть море","travel",3,false,2],
        ["earlier-3","Разобрать старые снимки","creative",2,true,3],
        ["first","Встретить закат у озера","outdoors",3,false,4],
        ["second","Поехать на выходные в маленький город у моря","travel",2,false,6],
        ["third","Сварить кофе вдвоём","food",2,true,5]
      ]) state.emitDatabaseChange("INSERT",state.addRemoteWish({id,text,category_id,priority,done,created_at:`2099-01-0${day}T08:00:00Z`}));
    });
    const shelf=page.locator("#homeHighlights"), buttons=shelf.getByRole("button");
    const names=["Встретить закат у озера","Увидеть море","Поехать на выходные в маленький город у моря","Сварить кофе вдвоём"];
    await expect(buttons).toHaveCount(names.length);
    for (let index=0; index<names.length; index++) await expect(buttons.nth(index)).toHaveAccessibleName(names[index]);
    await expect(page.locator("#homeWishAction")).toHaveAccessibleName("Все желания (6)");
    await expect(page.locator("#homeParticipantList .home-participant")).toHaveCount(2);
    for(const theme of ["light", "dark"]) {
      // The app's theme control updates the real theme; don't restyle the fixture DOM.
      if(await page.locator("html").getAttribute("data-theme")!==theme) {
        if(width<=760) await toggleThemeFromSidebar(page);
        else await page.locator("#themeToggle").click();
      }
      await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
      await shelf.scrollIntoViewIfNeeded();
      const separated=await shelf.locator(".duet-preview-row").evaluateAll(cards=>cards.every(card=>{
        const title=card.querySelector(".duet-preview-title").getBoundingClientRect();
        const status=card.querySelector(".duet-preview-meta").getBoundingClientRect();
        return status.top>=title.bottom-.5 && status.bottom<=card.getBoundingClientRect().bottom+1;
      }));
      expect(separated).toBe(true);
      const gaps = await shelf.locator(".duet-preview-row").evaluateAll(cards => cards.map(card =>
        card.querySelector(".duet-preview-meta").getBoundingClientRect().top -
        card.querySelector(".duet-preview-title").getBoundingClientRect().bottom
      ));
      for (const gap of gaps) expect(gap).toBeLessThanOrEqual(8);
      const home = await page.locator(".duet-home").boundingBox();
      const list = await page.locator("#wishlistSection").boundingBox();
      const add = await page.locator("#addWishToggle").boundingBox();
      const action = await page.locator("#homeWishAction").boundingBox();
      const label = await page.locator(".duet-preview-head h2").boundingBox();
      expect(action.width).toBeGreaterThanOrEqual(home.width - 1);
      expect(action.height).toBeGreaterThanOrEqual(44);
      expect(action.y + action.height).toBeLessThan(label.y);
      const groupColor = theme === "dark" ? "rgb(39, 40, 41)" : "rgb(255, 253, 249)";
      await expect(page.locator("#wishProgress")).toHaveCSS("background-color", groupColor);
      await expect(page.locator("#homeRecentList")).toHaveCSS("background-color", groupColor);
      for(const selector of ["#homeWishAction .duet-all-label", "#homeRecentList .duet-preview-meta", "#homeParticipantList .home-participant-state"]) {
        const foreground=await page.locator(selector).first().evaluate(el=>getComputedStyle(el).color);
        expect(textContrast(foreground, groupColor)).toBeGreaterThanOrEqual(4.5);
      }
      const titleSize = await page.locator(".duet-intro h1").evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
      expect(titleSize).toBe(22);
      const avatars = await page.locator("#homeParticipantList .home-participant-avatar").evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
      expect(avatars[0].width).toBeGreaterThanOrEqual(49);expect(avatars[1].width).toBeGreaterThanOrEqual(49);
      expect(avatars[0].right).toBeLessThan(avatars[1].left);expect(Math.abs(avatars[0].top-avatars[1].top)).toBeLessThanOrEqual(2);
      expect(Math.abs(home.x - list.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(home.x + home.width / 2 - add.x - add.width / 2)).toBeLessThanOrEqual(1);
      await expect(page.locator(".duet-preview-head h2")).toHaveText("Очень хочется");
      await expect(shelf.locator(".duet-recent-head")).toHaveText("Недавние");
      const statusHit=await shelf.locator(".duet-preview-meta").first().evaluate(status=>{
        status.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
        const r=status.getBoundingClientRect();
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return hit?.closest("button[data-wish-id]")===status.closest("button");
      });
      expect(statusHit).toBe(true);
      await expect(page.locator("#progressTrack")).toHaveCSS("height","3px");
      const priorityGroup=page.locator("#homePriorityGroup");
      async function expectCompactPriorityRows() {
        const {clientWidth,scrollWidth}=await priorityGroup.evaluate(el=>({clientWidth:el.clientWidth,scrollWidth:el.scrollWidth}));
        expect(scrollWidth).toBe(clientWidth);
        const rowBoxes=await priorityGroup.locator("button").evaluateAll(rows=>rows.map(row=>{
          const box=row.getBoundingClientRect();
          function measureText(selector) {
            const node=row.querySelector(selector), bounds=node.getBoundingClientRect(), style=getComputedStyle(node);
            const range=document.createRange();
            range.selectNodeContents(node);
            const fragments=[...range.getClientRects()].filter(rect=>rect.width>0);
            return {
              lines:new Set(fragments.map(rect=>Math.round(rect.top))).size,
              lineHeight:parseFloat(style.lineHeight), fontSize:parseFloat(style.fontSize),
              visible:fragments.length>0 && fragments.every(rect=>
                rect.left>=bounds.left-1 && rect.right<=bounds.right+1 &&
                rect.top>=box.top-1 && rect.bottom<=box.bottom+1) &&
                node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1
            };
          }
          return {...box.toJSON(),title:measureText(".duet-preview-title"),meta:measureText(".duet-preview-meta")};
        }));
        expect(rowBoxes).toHaveLength(2);
        for(const row of rowBoxes) {
          expect(row.width).toBeGreaterThanOrEqual(clientWidth-1);
          expect(row.height).toBeGreaterThanOrEqual(44);
          expect(row.title.fontSize).toBe(16);
          expect(row.meta.fontSize).toBe(12);
          expect(row.title.visible && row.meta.visible).toBe(true);
          // Compactness is relative to actual rendered lines, not one font's
          // metrics. The visible text may wrap, but extra vertical chrome may
          // not exceed 22px (18px padding + 2px gap + 2px rounding).
          const textHeight=row.title.lines*row.title.lineHeight+row.meta.lines*row.meta.lineHeight;
          expect(row.height).toBeLessThanOrEqual(Math.max(44,textHeight+22));
        }
        // The genuinely short second example must still be a compact row.
        expect(rowBoxes[1].title.lines).toBe(1);
        expect(rowBoxes[1].meta.lines).toBe(1);
        expect(rowBoxes[1].height).toBeLessThanOrEqual(64);
        expect(rowBoxes[1].top).toBeGreaterThanOrEqual(rowBoxes[0].bottom-1);
      }
      await expectCompactPriorityRows();
      if(width===320) {
        // Wider system fallback glyphs can require two lines even at 16px.
        // Exercise that layout without changing the shipped type scale.
        await priorityGroup.evaluate(el=>el.style.setProperty("--duet-font-ui","DejaVu Sans, monospace"));
        try { await expectCompactPriorityRows(); }
        finally { await priorityGroup.evaluate(el=>el.style.removeProperty("--duet-font-ui")); }
      }
      await expect(shelf.locator(".duet-cover")).toHaveCount(0);
      await noHorizontalOverflow(page);
      const rect=await buttons.nth(1).boundingBox();
      expect(rect.height).toBeGreaterThanOrEqual(44);
      await expect(buttons.nth(1)).toHaveAccessibleName(names[1]);
      for(const rowButton of await page.locator("#homeRecentList button").all()) {
        const box=await rowButton.boundingBox();expect(box.height).toBeGreaterThanOrEqual(44);
        await expect(rowButton.locator(".duet-preview-meta")).toBeVisible();
      }
      if(process.env.OWL_EDITORIAL_SHOTS && browserName==="chromium") {
        await mkdir(process.env.OWL_EDITORIAL_SHOTS,{recursive:true});
        await expect(page.locator("#toast.show")).toHaveCount(0);
        await page.locator(".duet-intro h1").scrollIntoViewIfNeeded();
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:`${process.env.OWL_EDITORIAL_SHOTS}/${width}-${theme}-home.png`,animations:"disabled"});
        await page.locator("#wishListTitle").scrollIntoViewIfNeeded();
        await page.locator("#wishListTitle").evaluate(el=>el.scrollIntoView({block:"start"}));
        await page.screenshot({path:`${process.env.OWL_EDITORIAL_SHOTS}/${width}-${theme}-list.png`,animations:"disabled"});
      }
      if(process.env.OWL_SHELF_SHOTS && browserName==="chromium") {
        await shelf.evaluate(el=>{el.scrollLeft=0;});
        const h=await page.locator(".duet-preview-head").boundingBox(), g=await shelf.boundingBox();
        await mkdir(process.env.OWL_SHELF_SHOTS,{recursive:true});
        await page.screenshot({path:`${process.env.OWL_SHELF_SHOTS}/${width}-${theme}.png`,animations:"disabled", clip:{x:h.x,y:h.y,width:h.width,height:g.y+g.height-h.y}});
      }
    }
    if(width===320) {
      // Changing the root size (not scaling a screenshot) exercises reflow and the final cascade.
      await page.locator("html").evaluate(el=>el.style.setProperty("font-size","200%"));
      // Chromium can present one frame at the old text size after the root style changes.
      const title = shelf.locator(".duet-preview-title").first();
      await expect.poll(() => title.evaluate(el => parseFloat(getComputedStyle(el).fontSize)), {
        message: "the first priority title scales to at least 32px at 200% root text size",
      }).toBeGreaterThanOrEqual(32);
      await expect(shelf.locator(".duet-preview-meta").first()).toHaveCSS("font-size","24px");
      await expect(page.locator(".duet-intro h1")).toHaveCSS("font-size","44px");
      expect(await page.locator("#progressCount").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await expect(page.locator("#wishList .wish-text").first()).toHaveCSS("font-size","32px");
      expect(await shelf.locator(".duet-preview-row").evaluateAll(cards=>cards.every(card=>{
        const title=card.querySelector(".duet-preview-title").getBoundingClientRect();
        const status=card.querySelector(".duet-preview-meta").getBoundingClientRect();
        return title.height>0 && status.height>0 && status.top>=title.bottom-.5 && status.bottom<=card.getBoundingClientRect().bottom+1;
      }))).toBe(true);
      await noHorizontalOverflow(page);
    }
    await buttons.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(buttons.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(buttons.nth(2)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(buttons.nth(3)).toBeFocused();
    await page.keyboard.press("Enter");
    const target=page.locator('#wishList [data-wish-id="third"]');
    await expect(target).toBeFocused();
    await expect(target).toHaveAttribute("data-preview-target","");
    await page.evaluate(() => {
      const state = window.__ourWishlistTestState;
      for (const wish of state.items.filter(wish => !wish.done)) {
        const updated = {...wish, done: true};
        Object.assign(wish, updated);
        state.emitDatabaseChange("UPDATE", updated);
      }
    });
    await expect(page.locator("#homePriorityGroup")).toBeHidden();
    await expect(page.locator(".duet-preview-head h2")).toHaveText("Недавние");
    await expect(page.locator("#homeRecentList")).toHaveAccessibleName("Недавние желания");
  });
}

test("home postcards keep ordinary wishes in recents and stay bounded with 100 real rows", async({page})=>{
  await page.setViewportSize({width:320,height:780});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
  const priority=page.locator("#homePriorityGroup"), recent=page.locator("#homeRecentList");
  await expect(page.locator("#homeHighlights")).toBeHidden();
  await page.evaluate(()=>{
    const state=window.__ourWishlistTestState;
    state.emitDatabaseChange("INSERT",state.addRemoteWish({id:"only",text:"Пойти в парк",priority:2,created_at:"2099-01-01T10:00:00Z"}));
  });
  await expect(priority).toBeHidden();
  await expect(recent.getByRole("button")).toHaveCount(1);
  await page.evaluate(()=>{
    const state=window.__ourWishlistTestState;
    for(let i=1;i<100;i++)
      state.emitDatabaseChange("INSERT",state.addRemoteWish({id:"home-scale-"+i,text:"Желание "+i,priority:i%33===0?3:2,created_at:new Date(Date.UTC(2099,0,1,11,0,i)).toISOString()}));
  });
  await expect(page.locator("#homeWishAction")).toHaveAccessibleName("Все желания (100)");
  await expect(priority.getByRole("button")).toHaveText(["Желание 99","Желание 66"]);
  await expect(recent.getByRole("button")).toHaveCount(2);
  await expect(recent.getByRole("button").first()).toHaveAccessibleName("Желание 98");
  await expect(recent.getByRole("button").last()).toHaveAccessibleName("Желание 97");
  await recent.getByRole("button",{name:"Желание 98",exact:true}).click();
  await expect(page.locator('#wishList [data-wish-id="home-scale-98"]')).toBeFocused();
  await noHorizontalOverflow(page);
});

test("native vertical swipe over home priorities scrolls the page without activating a wish or the drawer", async({browser,browserName})=>{
  test.skip(browserName!=="chromium","Native touch input in this test uses CDP");
  const {context,page}=await newMobilePage(browser,browserName,320);
  try {
    await createConnectedRoom(page);
    await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(() => {
      const state=window.__ourWishlistTestState;
      for (const id of ["swipe-a","swipe-b"]) state.emitDatabaseChange("INSERT",state.addRemoteWish({id,text:id,priority:3,created_at:"2099-01-01T10:00:00Z"}));
    });
    const shelf=page.locator("#homePriorityGroup"), shell=page.locator("#appShell");
    await shelf.scrollIntoViewIfNeeded();
    const box=await shelf.boundingBox(), client=await context.newCDPSession(page);
    const x=box.x+box.width/2, y=box.y+Math.min(50,box.height/2);
    const before=await page.evaluate(()=>window.scrollY);
    await client.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y,id:1}]});
    for(let step=1;step<=8;step++) await client.send("Input.dispatchTouchEvent",{
      type:"touchMove",touchPoints:[{x,y:y-12*step,id:1}]
    });
    await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(before+20);
    await noHorizontalOverflow(page);
    await expect(shell).not.toHaveClass(/sidebar-open/);
    await expect(page.locator("#wishList [data-preview-target]")).toHaveCount(0);
  } finally {await context.close();}
});

runMemoryScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow});

completionMotionScenarios({test,expect,installSafeAppMocks});
runWishFormScenarios({test,expect,installSafeAppMocks});

for (const width of [320, 1280]) test(`activation: invite by code without room creation, ${width}px`, async ({page}) => {
  await page.setViewportSize({width, height:780});
  await installSafeAppMocks(page);
  const home = page.locator("#homeParticipantList");
  for (const theme of ["light", "dark"]) {
    if (await page.locator("html").getAttribute("data-theme")!==theme) {
      if (width < 640) await toggleThemeFromSidebar(page); else await page.locator("#themeToggle").click();
    }
    if (process.env.OWL_ACTIVATION_SHOTS) {
      await mkdir(process.env.OWL_ACTIVATION_SHOTS, {recursive:true});
      await page.screenshot({path:`${process.env.OWL_ACTIVATION_SHOTS}/${width}-${theme}.png`,animations:"disabled"});
    }
    const join = home.getByRole("button",{name:"У меня есть код"});
    for (const item of [join, home.getByRole("button", { name:"Создать список", exact:true })]) {
      await expect(item).toBeVisible(); const box = await item.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await noHorizontalOverflow(page);
  }
  await page.context().setOffline(true);
  await expect(home.getByRole("button",{name:"Создать список",exact:true})).toBeDisabled();
  await home.getByRole("button",{name:"У меня есть код"}).press("Enter");
  await expect(page.locator("#viewConnection")).toBeVisible();
  await expect(page.locator("#inviteInput")).toBeFocused();
  expect(await page.evaluate(()=>window.__supabaseMockCalls.filter(c => c.type === "rpc" && /^(create|join)_wishlist_room$/.test(c.name)))).toEqual([]);
  await page.locator("#inviteInput").fill("C0FFEE1234");
  await expect(page.locator("#joinRoomButton")).toBeDisabled();
  await page.context().setOffline(false);
  await expect(page.locator("#joinRoomButton")).toBeEnabled();
  await page.locator("#inviteInput").press("Enter");
  await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
});

for (const [action, width, theme] of [["create", 390, "light"], ["join", 1280, "dark"]]) {
  test(`activation: explicit path from ${action} success to the wish list`, async ({page}) => {
    await page.setViewportSize({width, height:844});
    await page.addInitScript(t => localStorage.setItem("our-wishlist-theme-v1",t),theme);
    await installSafeAppMocks(page);
    const home=page.locator("#homeParticipantList"), access=page.locator("#viewConnection");
    const back=access.getByRole("button",{name:"Перейти к желаниям",exact:true});
    const rpc=action==="create"?"create_wishlist_room":"join_wishlist_room";
    await page.evaluate(rpc=>{window.__ourWishlistTestState.rejectNextRoomAction=rpc;},rpc);
    if(action==="create") {
      await home.getByRole("button",{name:"Создать список",exact:true}).click();
    } else {
      await home.getByRole("button",{name:"У меня есть код"}).click();
      await access.locator("#inviteInput").fill("C0FFEE1234");
      await access.locator("#joinRoomButton").click();
    }
    await expect(access.getByRole("alert")).toBeVisible();
    await expect(back).toHaveCount(0);
    await access.locator(action==="create"?"#createRoomButton":"#joinRoomButton").click();
    await expect(back).toBeVisible();
    await expect(access.locator("#shareInviteButton")).toBeVisible();
    await expect(access.getByRole("alert")).toHaveCount(0);
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const count=()=>page.evaluate(()=>window.__supabaseMockCalls.filter(c=>c.type==="rpc" &&
      ["create_wishlist_room","join_wishlist_room"].includes(c.name)).length);
    const before=await count();
    await back.focus();await back.press("Enter");
    await expect(page.locator("#viewWishes")).toBeVisible();
    await expect(page.locator("#viewWishes h1").first()).toBeFocused();
    expect(await count()).toBe(before);
    await page.locator("#addWishToggle").click();
    await page.locator("#wishInput").fill("Сходить на каток");
    await page.locator("#addForm button[type=submit]").click();
    await expect(page.locator("#wishList .wish").filter({hasText:"Сходить на каток"})).toHaveCount(1);
  });
}

test("activation: connected empty list offers adding, never room setup", async ({page}) => {
  await page.setViewportSize({width:375,height:720});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await expect(page.locator("#wishList .wish")).toHaveCount(0);
  await expect(page.locator("#homeWishAction")).toHaveCount(0);
  await expect(page.locator("#addWishToggle")).toHaveAccessibleName("Добавить желание");
  await expect(page.locator("#progressCount")).toHaveText("0 из 0");
  await expect(page.locator("#homeParticipantList").getByRole("button",{name:"Создать список",exact:true})).toHaveCount(0);
  await page.locator("#addWishToggle").click();
  await expect(page.locator("#wishInput")).toBeFocused();
});

test("activation: failed saved room never looks empty or invites creating a replacement",async({page})=>{
  await page.setViewportSize({width:320,height:680});
  await page.addInitScript(()=>{window.__activationReadGate=new Promise(r=>{window.__releaseActivationRead=r;});});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectRestoreFailure:true,dismissOnboarding:false,duringStartup:async()=>{
    await expect(page.locator("#homeParticipantList")).toContainText("Проверяем подключение");
    await expect(page.locator("#homeParticipantList").getByRole("button")).toHaveCount(0);
    await expect(page.locator("#progressTrack")).toBeHidden();
    await page.evaluate(()=>window.__releaseActivationRead());
  }});
  await expect(page.locator("#homeParticipantList")).toContainText("Не удалось открыть список");
  await expect(page.locator("#wishList")).toContainText("Сохранённый список не удалён");
  await expect(page.locator("#homeParticipantList").getByRole("button",{name:"Создать список"})).toHaveCount(0);
  await page.locator("#homeParticipantList").getByRole("button",{name:"Проверить подключение"}).click();
  await expect(page.locator("#viewConnection")).toBeVisible();
  expect(await page.evaluate(()=>window.__supabaseMockCalls.filter(c=>c.type==="rpc"&&/^(create|join)_wishlist_room$/.test(c.name)))).toEqual([]);
});

test("long list keeps native, lean, keyboard-operable actions even on the last row", async ({page}) => {
  await page.setViewportSize({width:320,height:660});
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await page.evaluate(()=>{
    const s=window.__ourWishlistTestState;
    for(let i=0;i<100;i++) s.addRemoteWish({id:`action-${i}`,text:`Запись ${i}`});
    window.dispatchEvent(new Event("focus"));
  });
  const rows=page.locator("#wishList article.wish");
  await expect(rows).toHaveCount(100);
  await expect(rows.locator("details.wish-menu > summary")).toHaveCount(100);
  // Every row stays in the document (including offscreen search/AT targets),
  // but a collapsed action slot only needs its native details and summary.
  const budget=await rows.evaluateAll(items=>items.reduce((count,row)=>count+row.querySelectorAll('.wish-actions, .wish-actions *').length,0));
  expect(budget).toBeLessThanOrEqual(200);
  const last=rows.last(), summary=last.locator("details.wish-menu > summary"), name=await last.getAttribute("aria-label");
  await expect(summary).toHaveAccessibleName(`Действия с желанием: ${name}`);
  // Scroll the article as a user would. WebKit skips the layout of its
  // offscreen children under content-visibility:auto until the row is shown.
  await last.evaluate(row=>row.scrollIntoView({block:"center",behavior:"instant"}));
  await expect(summary).toBeInViewport();
  const box=await summary.boundingBox();expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);
  const glyph=await summary.evaluate(el=>{const style=getComputedStyle(el,"::before");return {width:parseFloat(style.width),color:style.backgroundColor,shadow:style.boxShadow};});
  expect(glyph.width).toBeGreaterThan(0);expect(glyph.color).not.toBe("rgba(0, 0, 0, 0)");expect(glyph.shadow).not.toBe("none");
  await summary.focus();await summary.press("Enter");
  const edit=last.getByRole("button",{name:"Изменить",exact:true});await expect(edit).toBeVisible();
  await edit.focus();await edit.press("Escape");await expect(summary).toBeFocused();
  await expect(last.locator("details")).not.toHaveAttribute("open","");
  await noHorizontalOverflow(page);
});

for (const [width,theme] of [[390,"dark"],[1280,"light"]]) test(`unchanged search projection retains a draft, and filtered partner changes reappear at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.addInitScript(value=>localStorage.setItem("our-wishlist-theme-v1",value),theme);
  await page.emulateMedia({reducedMotion:"reduce"});
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  await page.evaluate(()=>{
    const s=window.__ourWishlistTestState;
    for (const wish of [
      {id:"projection-a",text:"План вдвоём: кино",description:"Первая заметка"},
      {id:"projection-b",text:"План вдвоём: прогулка",description:"Вторая заметка"},
      {id:"projection-hidden",text:"Отдельная идея",description:"Старая заметка"}
    ]) s.emitDatabaseChange("INSERT",s.addRemoteWish(wish));
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
  const rows=page.locator("#wishList .wish"), search=page.locator("#wishSearch");
  await expect(rows).toHaveCount(3);
  await search.fill("План"); await expect(rows).toHaveCount(2);
  await search.fill("План вдвоём"); await expect(rows).toHaveCount(2);
  await expect(page.locator("#wishSearchStatus")).toHaveText("Найдено: 2");
  await expect(search).toBeFocused();
  const a=page.locator('#wishList [data-wish-id="projection-a"]');
  await a.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await a.locator(".wish-more-button").click();
  await a.getByRole("button",{name:"Изменить",exact:true}).click();
  const draft=a.locator(".wish-edit-input");
  await draft.fill("Черновик без сохранения");
  await page.evaluate(()=>{
    const s=window.__ourWishlistTestState, row=s.items.find(r=>r.id==="projection-hidden");
    row.description="Обновлено партнёром"; s.emitDatabaseChange("UPDATE",row);
  });
  await expect(draft).toHaveValue("Черновик без сохранения");
  await expect(draft).toBeFocused();
  await draft.press("Escape"); await expect(draft).toHaveCount(0);
  await page.evaluate(()=>{
    const s=window.__ourWishlistTestState, row=s.items.find(r=>r.id==="projection-b");
    row.description="Видимое изменение"; s.emitDatabaseChange("UPDATE",row);
  });
  await expect(rows.filter({hasText:"План вдвоём: прогулка"})).toContainText("Видимое изменение");
  await page.locator("#wishSearchClear").click();
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({hasText:"Отдельная идея"})).toContainText("Обновлено партнёром");
  await expect(search).toBeFocused();
  await noHorizontalOverflow(page);
});
