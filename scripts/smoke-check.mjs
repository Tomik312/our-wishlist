import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

// Git may check out text files with CRLF on Windows.
function readSource(url) {
  return readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
}

const liveHtml = readSource(new URL('../index.html', import.meta.url));
const reactIsLive = liveHtml.includes('id="react-root"');
const html = reactIsLive ? readSource(new URL('../backup/pre-react/index.html', import.meta.url)) : liveHtml;

const edgeApi = readSource(new URL('../supabase/functions/ourwishlist-api/index.ts', import.meta.url));
assert.ok(edgeApi.includes('canonicalUserId,'), 'Telegram registration must return the canonical cross-device participant identity');
assert.ok(html.includes('let presenceUserId = null;'), 'Presence must have a canonical participant identity');
assert.ok(html.includes('presenceUserId = (registration && registration.canonicalUserId) || currentUserId;'), 'The client must use the server-confirmed canonical participant identity');
assert.ok(html.includes('config: { presence: { key: presenceUserId || currentUserId || "guest" } }'), 'Presence keys must match the canonical profile identity');
assert.ok(html.includes('user_id: presenceUserId || currentUserId,'), 'Presence metadata must use the canonical profile identity');

const setupSql = readSource(new URL('../supabase_setup.sql', import.meta.url));
const apiSource = readSource(new URL('../supabase/functions/ourwishlist-api/index.ts', import.meta.url));
const telegramWebhookSource = readSource(new URL('../supabase/functions/ourwishlist-telegram/index.ts', import.meta.url));
const supabaseConfig = readSource(new URL('../supabase/config.toml', import.meta.url));
assert.match(telegramWebhookSource, /x-telegram-bot-api-secret-token/, 'Telegram webhook must validate the secret header');
assert.match(telegramWebhookSource, /constantTimeEqual/, 'Telegram webhook secret comparison must not use a direct string equality check');
assert.match(telegramWebhookSource, /MAX_WEBHOOK_BODY_BYTES = 64 \* 1024/, 'Telegram webhook request bodies must have a finite size limit');
assert.match(telegramWebhookSource, /AbortSignal\.timeout\(TELEGRAM_REQUEST_TIMEOUT_MS\)/, 'Telegram API calls must have finite timeouts');
assert.match(telegramWebhookSource, /\?v=d5718e9d65e5f040d74a628dbb271485a9324b29/, 'The Telegram start button and menu must target the audited main release');
assert.match(supabaseConfig, /\[functions\.ourwishlist-api\][\s\S]*?verify_jwt = false[\s\S]*?\[functions\.ourwishlist-telegram\][\s\S]*?verify_jwt = false/, 'Both Edge Functions must explicitly preserve their custom authentication contracts');
assert.match(apiSource, /deviceIdentity[\s\S]*?String\(deviceIdentity\.telegram_id\) !== String\(telegramUser\.id\)/, 'Non-registration API actions must match Telegram initData to the session identity');
const registerActionStart = apiSource.indexOf('if (action === "register")');
const registerActionEnd = apiSource.indexOf('// Every non-registration action', registerActionStart);
assert.ok(registerActionStart >= 0 && registerActionEnd > registerActionStart, 'Telegram account registration must exist');
const registerAction = apiSource.slice(registerActionStart, registerActionEnd);
assert.match(registerAction, /from\("wishlist_device_identities"\)[\s\S]*?eq\("telegram_id", telegramUser\.id\)/, 'Registration must discover all verified sessions for the Telegram account');
assert.match(registerAction, /from\("wishlist_members"\)[\s\S]*?\.in\("user_id", accountUserIds\)/, 'Registration must reconcile memberships across every device session');
assert.match(registerAction, /active_room_id[\s\S]*?accountRoomIds\.includes/, 'The account-level active room must be restricted to a verified member room');
assert.match(registerAction, /if \(!activeRoomId && requestedActiveRoomId/, 'A stale device cache must not overwrite an established account-level room selection');
assert.match(registerAction, /activeRoomId,[\s\S]*?rooms:/, 'Registration must return the account-level active room and current device memberships');
assert.match(apiSource, /if \(action === "set_active_room"\)[\s\S]*?\.eq\("telegram_id", telegramUser\.id\)/, 'Changing the active room must update only the verified Telegram profile');

const profilesActionStart = apiSource.indexOf('if (action === "profiles")');
const profilesActionEnd = apiSource.indexOf('if (action === "notify")', profilesActionStart);
assert.ok(profilesActionStart >= 0 && profilesActionEnd > profilesActionStart, 'The room profiles action must exist');
const profilesAction = apiSource.slice(profilesActionStart, profilesActionEnd);
assert.match(profilesAction, /from\("wishlist_device_identities"\)/, 'Room profiles must resolve membership sessions through their Telegram identity');
assert.match(profilesAction, /\.in\("telegram_id", Array\.from\(telegramIds\)\)/, 'Room profiles must load the canonical profile by Telegram ID, not only by device user_id');
assert.match(profilesAction, /seenTelegramIds\.has/, 'Room profiles must deduplicate repeated sessions for the same Telegram account');
const notifyActionStart = profilesActionEnd;
const notifyActionEnd = apiSource.indexOf('return json({ error: "Unknown action" }, 400)', notifyActionStart);
const notifyAction = apiSource.slice(notifyActionStart, notifyActionEnd);
assert.match(notifyAction, /from\("wishlist_device_identities"\)/, 'Telegram notifications must resolve recipients through their Telegram identities');
assert.match(notifyAction, /\.in\("telegram_id", Array\.from\(recipientTelegramIds\)\)/, 'Telegram notifications must load recipient chats by Telegram ID');
assert.match(apiSource, /authDate > now \+ 30 \|\| now - authDate > 86400/, 'Telegram initData must reject future timestamps and expired signatures');
assert.match(apiSource, /\^\[0-9a-f\]\{64\}\$/i, 'Telegram initData must use a valid SHA-256 hexadecimal hash');
assert.match(apiSource, /16 \* 1024/, 'The Edge Function must cap request body size');
assert.match(apiSource, /Не удалось выполнить запрос\. Попробуйте позже\./, 'Internal provider and database errors must not be exposed to clients');
assert.doesNotMatch(apiSource, /return json\(\{ error: detail \|\| "Internal error" \}, 400\)/, 'Internal diagnostics must stay in server logs');
assert.doesNotMatch(setupSql, /\bdo\s+\$(?:\r?\n|;)/i, 'Bootstrap SQL DO blocks must use a complete dollar-quote delimiter');
const wishUrlMigration = readSource(new URL('../supabase/migrations/20261220223557_add_wishlist_item_url.sql', import.meta.url));
const wishPriorityMigration = readSource(new URL('../supabase/migrations/20261220235359_add_wishlist_item_priority.sql', import.meta.url));
const grantsMigration = readSource(new URL('../supabase/migrations/20261221012703_harden_wishlist_table_grants.sql', import.meta.url));
const activeRoomMigration = readSource(new URL('../supabase/migrations/20261221093437_add_account_active_room.sql', import.meta.url));
assert.match(activeRoomMigration, /add column if not exists active_room_id uuid[\s\S]*?references public\.wishlist_rooms\(id\) on delete set null/i, 'The account active room migration must add a nullable room reference');
assert.match(setupSql, /active_room_id uuid references public\.wishlist_rooms\(id\) on delete set null/, 'Fresh Supabase setup must include the account-level active room');
assert.ok(grantsMigration.includes("revoke all on table\n  public.wishlist_rooms,") && grantsMigration.includes("from anon, authenticated;"), 'The grants hardening migration must revoke excessive table privileges');
assert.ok(grantsMigration.includes("alter default privileges for role postgres in schema public\n  revoke all on tables from anon, authenticated;"), 'Future public tables must not inherit excess Data API grants');
assert.ok(grantsMigration.includes("drop index if exists public.wishlist_profiles_telegram_id_idx;"), 'The redundant Telegram profile index must be removed while preserving its unique constraint');
assert.ok(grantsMigration.includes("grant select, insert, update, delete on table public.wishlist_items to authenticated;"), 'Authenticated users must retain only the wishlist item operations required by the app');
assert.ok(setupSql.includes("revoke all on table public.wishlist_rooms, public.wishlist_members, public.wishlist_items\n  from anon, authenticated;"), 'The bootstrap script must apply least-privilege table grants');
assert.ok(setupSql.includes("alter default privileges for role postgres in schema public\n  revoke all on tables from anon, authenticated;"), 'The bootstrap script must harden default grants for future public tables');
const joinRoomSqlStart = setupSql.indexOf('create or replace function public.join_wishlist_room');
const joinRoomSqlEnd = setupSql.indexOf('revoke all on function public.create_wishlist_room()', joinRoomSqlStart);
const joinRoomSql = setupSql.slice(joinRoomSqlStart, joinRoomSqlEnd);
assert.ok(joinRoomSqlStart >= 0 && joinRoomSqlEnd > joinRoomSqlStart, 'join_wishlist_room SQL function must exist');
assert.ok(/as \$\$\s+declare/.test(joinRoomSql), 'join_wishlist_room must open a valid dollar-quoted function body');
assert.ok(joinRoomSql.trimEnd().endsWith('$$;'), 'join_wishlist_room must close the dollar-quoted function body');

assert.ok(html.length > 10000, 'index.html should not be unexpectedly empty');

const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(([, attributes, body]) => !/\bsrc\s*=/.test(attributes) && body.trim());
const themeBootstrapScripts = inlineScripts.filter(([, attributes]) => /\bid=["']themePreferenceBootstrap["']/.test(attributes));
const applicationScripts = inlineScripts.filter(([, attributes]) => !/\bid=["']themePreferenceBootstrap["']/.test(attributes));

assert.equal(themeBootstrapScripts.length, 1, 'Expected one early theme preference bootstrap script');
assert.equal(applicationScripts.length, 1, 'Expected exactly one inline application script');
new Script(themeBootstrapScripts[0][2], { filename: 'index.html:theme-bootstrap' });
new Script(applicationScripts[0][2], { filename: 'index.html:inline-script' });

const openingScripts = (html.match(/<script\b/gi) || []).length;
const closingScripts = (html.match(/<\/script>/gi) || []).length;
assert.equal(openingScripts, closingScripts, 'Script tags must be balanced');

const openingStyles = (html.match(/<style\b/gi) || []).length;
const closingStyles = (html.match(/<\/style>/gi) || []).length;
assert.equal(openingStyles, closingStyles, 'Style tags must be balanced');

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
assert.equal(ids.length, new Set(ids).size, 'HTML IDs must be unique');

const requiredIds = [
  'wishList',
  'progressTrack',
  'createRoomButton',
  'joinRoomButton',
  'inviteInput',
  'addForm',
  'wishInput',
  'wishUrlDisclosure',
  'wishUrlInput',
  'connectionStatus',
  'wishSearchClear',
  'shareInviteButton',
  'onboardingOverlay',
  'onboardingReplay',
  'onboardingNext',
  'onboardingBack',
  'onboardingSkip',
  'onboardingClose',
  'onboardingSpotlight',
  'connectionExitActions',
  'exitRoomButton',
  'connectionExitConfirm',
  'cancelExitRoomButton',
  'confirmExitRoomButton',
];

for (const id of requiredIds) {
  assert.ok(ids.includes(id), 'Missing required element ID: ' + id);
}

const requiredFlows = [
  'ensureSignedIn',
  'createRoom',
  'joinRoom',
  'registerTelegramProfile',
  'subscribeToRoom',
  'addWish',
  'toggleWish',
  'deleteWish',
  'setWishFilter',
  'setWishSort',
  'getSortedWishes',
  'updateFilterControls',
  'setWishFilter',
  'startEditingWish',
  'cancelEditingWish',
  'saveWishEdit',
  'shareInvite',
  'disconnectFromRoom',
  'getRestorableRoom',
  'openOnboarding',
  'renderOnboardingStep',
  'finishOnboarding',
  'maybeStartOnboarding',
];

for (const flow of requiredFlows) {
  assert.ok(
    html.includes('function ' + flow + '(') || html.includes('function ' + flow + ' ('),
    'Missing required application flow: ' + flow,
  );
}

assert.match(html, /our-wishlist-room-v2/, 'Existing room storage key must be preserved');
assert.match(html, /wishlist_items/, 'Supabase wishlist table integration must remain');
assert.match(html, /postgres_changes/, 'Realtime subscription must remain');
assert.match(html, /\.on\("postgres_changes", \{\s*event: "INSERT",\s*schema: "public",\s*table: "wishlist_items",\s*filter: "room_id=eq\." \+ requestedRoomId\s*\}/, 'INSERT events must stay scoped to the current room');
assert.match(html, /\.on\("postgres_changes", \{\s*event: "UPDATE",\s*schema: "public",\s*table: "wishlist_items",\s*filter: "room_id=eq\." \+ requestedRoomId\s*\}/, 'UPDATE events must stay scoped to the current room');
assert.match(html, /\.on\("postgres_changes", \{\s*event: "DELETE",\s*schema: "public",\s*table: "wishlist_items"\s*\}/, 'DELETE events must not use a room_id filter because RLS delete payloads only expose the primary key');
assert.match(html, /function applyRealtimeChange\(payload\)/, 'Realtime events must update the local list directly');
assert.match(html, /const \[removedWish\] = wishes\.splice\(wishIndex, 1\)/, 'Delete must be optimistic');
assert.match(html, /listLoadSequence/, 'Outdated list loads must not restore stale wishes');
assert.match(html, /payload\.eventType/, 'Realtime INSERT, UPDATE and DELETE events must be handled');
assert.match(html, /id="wishFilter"[\s\S]*?option value="all"[\s\S]*?option value="active"[\s\S]*?option value="done"/, "Wishlist must provide one filter with all, unfinished and completed options");
assert.match(html, /#viewWishes \.wishlist-tools-popover \.wish-tools-filter select[\s\S]*?min-height:\s*44px/, "The tucked-away filter must retain a comfortable mobile touch target");
assert.match(html, /\.wishlist-tools-toggle:focus:not\(:focus-visible\)[\s\S]*?outline:\s*none[\s\S]*?box-shadow:\s*none/, "Pointer dismissal must not leave a stale focus outline on the filter trigger");
assert.match(html, /details\.contains\(activeElement\)[\s\S]*?activeElement\.blur\(\)[\s\S]*?details\.open = false/, "Closing a popover from outside must release focus from its hidden controls");
assert.match(html, /id="wishlistTools"[\s\S]*?class="wishlist-tools-popover"[\s\S]*?class="wish-tools-filter"[\s\S]*?id="wishFilter"/, "The filter must live inside the existing tools popover");
assert.doesNotMatch(html, /class="wish-filter-control"/, "The standalone filter row must be removed");

assert.match(html, /id="wishFilter"[^>]*aria-label="Фильтр желаний"/, "Filter select must have an accessible label");
assert.match(html, /id="wishSearch"[\s\S]*?type="text"[\s\S]*?inputmode="search"[\s\S]*?aria-label="Поиск по желаниям"/, 'Wishlist must provide an accessible search field');
assert.match(html, /matchesSearch = !searchTerm[\s\S]*?includes\(searchTerm\)/, 'Search must match wish text without changing stored data');
assert.match(html, /elements\.searchInput\.addEventListener\("input"/, 'Search must update immediately while typing');
assert.match(html, /id="wishSearchClear"[\s\S]*?aria-label="Очистить поиск"[\s\S]*?hidden/, 'Search must provide an accessible clear button hidden until needed');
assert.match(html, /elements\.searchClear\.addEventListener\("click"/, 'Clear button must reset the search without reloading the page');
assert.match(html, /elements\.searchInput\.value = "";[\s\S]*?activeWishSearch = "";[\s\S]*?elements\.searchInput\.focus\(\)/, 'Clearing search must reset results and return focus to the search field');
assert.match(html, /\.wish-search-clear[\s\S]*?width: 44px[\s\S]*?height: 44px/, 'Mobile clear-search button must have a 44px touch target');
assert.match(html, /Ничего не найдено/, 'Search must show a useful empty state when no wishes match');
assert.match(html, /empty\.className = "empty empty-wishlist"/, 'The first-run wishlist state must have its dedicated visual treatment');
assert.match(html, /desc\.className = "empty-description"/, 'The first-wish explanation must have an explicit style hook');
assert.match(html, /\.app-view \.empty-wishlist\s*\{[^}]*min-height:\s*166px/s, 'The first-wish state must keep a compact first-wish layout');
assert.match(html, /\.app-view \.empty-wishlist \.empty-action\s*\{[^}]*min-height:\s*44px/s, 'The first-wish action must meet the mobile touch-target minimum');
assert.match(html, /\.app-view \.empty-wishlist\s*\{[^}]*background:\s*var\(--ios-secondary-surface\)/, 'The first-wish state must have a light-theme treatment');
assert.match(html, /@media \(max-width: 430px\)[\s\S]*?\.app-view \.empty-wishlist \.empty-action\s*\{[^}]*width:/s, 'The first-wish action must remain usable on narrow phones');

assert.match(html, /@media \(max-width: 430px\)[\s\S]*?\.wish-search input \{[\s\S]*?min-height: 52px[\s\S]*?font-size: 16px[\s\S]*?touch-action: manipulation/, 'Mobile search must use a full-width 52px touch target and prevent iOS focus zoom');
assert.match(html, /\.wish-search input \{[\s\S]*?min-height: 44px/, 'Search field must have a comfortable control height');
assert.match(html, /id="wishSort"[\s\S]*?value="newest"[\s\S]*?value="oldest"[\s\S]*?value="active-first"[\s\S]*?value="done-first"[\s\S]*?value="priority-first"/, 'Wishlist must provide all five sorting modes, including priority');
assert.match(html, /id="wishPriorityInput"/, 'New wishes must allow a priority to be selected');
assert.match(html, /elements\.input\.disabled = addBusy;[\s\S]*?elements\.wishUrlInput\.disabled = addBusy;[\s\S]*?elements\.priorityInput\.disabled = addBusy;/, 'Wish title, URL and priority must remain editable without a connected room');
assert.match(html, /id="wishRoomHint"[^>]*role="status"/, 'The composer must explain when a shared room is required to save a wish');
assert.match(html, /priority: cleanPriority/, 'The selected priority must be persisted when adding a wish');
assert.match(html, /priority: \[1, 2, 3\]\.includes\(Number\(item\.priority\)\) \? Number\(item\.priority\) : 2/, 'Older wishes without a priority must default to normal');
assert.match(html, /priority: \[1, 2, 3\]\.includes\(Number\(row\.priority\)\) \? Number\(row\.priority\) : 2/, 'Realtime changes must carry normalized priority to both participants');
assert.match(html, /function updateWishPriority\(id, priorityValue\)/, 'Priority must be editable directly from a wish card');
assert.match(html, /\.update\(\{ priority: nextPriority \}\)[\s\S]*?\.eq\("id", id\)[\s\S]*?\.eq\("room_id", targetRoomId\)/, 'Priority updates must target the selected wish inside the active room');
assert.match(html, /optionButton\.addEventListener\("click", \(\) => \{[\s\S]*?updateWishPriority\(wish\.id, optionData\.value\)/, "Priority choices in the overflow menu must persist the selected value");
assert.match(html, /async function addWish\(textValue, urlValue = "", descriptionValue = "", priorityValue = 2\)/, 'New wishes must default to normal priority');
assert.match(html, /\.select\("id, text, done, url, description, priority, created_at"\)/, 'Wish URL, priority and creation timestamps must be loaded for list rendering and sorting');
assert.match(html, /created_at: item\.created_at \|\| null/, 'Loaded wishes must retain their creation timestamps');
assert.match(html, /visibleWishes = getSortedWishes\(wishes\.filter/, 'Sorting must be applied after the current wish filter');
assert.match(html, /elements\.sortSelect\.addEventListener\("change", \(\) => setWishSort\(elements\.sortSelect\.value\)\)/, 'Sorting control must update the visible list');
assert.match(html, /aria-pressed/, 'Wishlist filter selection must be accessible');
assert.match(html, /class="app-shell"/, 'Application must use the new app shell');
assert.match(html, /class="app-sidebar"/, 'Application must include a persistent desktop sidebar');
assert.match(html, /data-view="wishes"[\s\S]*?data-view="connection"/, 'Sidebar must provide Wishes and Connection views');
assert.doesNotMatch(html, /data-view="participants"|id="viewParticipants"|id="participantList"|id="participantsCount"/, 'The separate Participants tab and screen must be removed');

assert.match(html, /id="viewWishes"[\s\S]*?id="viewConnection"/, 'Each remaining navigation destination must have a matching view container');
assert.match(html, /const appViews = \{\s*wishes: \$\("viewWishes"\),\s*connection: \$\("viewConnection"\),\s*support: \$\("viewSupport"\)\s*\}/, 'Wishes, connection and support must have matching navigation views');

assert.match(html, /aria-controls="appSidebar"[\s\S]*?aria-expanded="false"/, 'Mobile menu toggle must expose its controlled drawer state');
assert.match(html, /function setAppView\(viewName\)/, 'Sidebar navigation must switch between views');
assert.match(html, /appSidebar\.inert = hiddenOnMobile/, 'Closed mobile drawer must not remain keyboard-focusable');
assert.match(html, /if \(event\.key !== "Escape"\) return;[\s\S]{0,100}closeAppSidebar\(\);[\s\S]{0,80}closeTransientMenus\(true\)/, 'Escape must close the mobile drawer and restore focus from open popovers');
const popoverPointerHandler = html.match(/document\.addEventListener\("pointerdown", event => \{([\s\S]*?)\n      \}, true\);/)?.[1] || "";
assert.match(popoverPointerHandler, /#wishlistTools\[open\]/, 'Outside-tap handler must monitor open wishlist popovers');
assert.match(popoverPointerHandler, /details\.open = false/, 'Outside taps must close open wishlist popovers');
assert.match(html, /function syncWishlistToolsPopover\(\)[\s\S]*?wishlistToolsPopover\.hidden = !isOpen[\s\S]*?wishlistToolsToggle\.setAttribute\("aria-expanded", String\(isOpen\)\)/, 'The search popover visibility and expanded state must follow the native disclosure state');
assert.match(html, /#wishlistTools > \.wishlist-tools-popover\[hidden\]\s*\{\s*display:\s*none !important/s, 'The hidden search popover must not override its hidden state with display:grid');

assert.match(html, /menuDetails\.className = "wish-menu"/, 'Each wish must provide one contextual action menu');
assert.match(html, /menuTrigger\.className = "wish-more-button"/, 'Wish actions must be grouped behind the ellipsis button');
assert.match(html, /menuTrigger\.textContent = "⋯"/, 'Wish action menu trigger must use a visible ellipsis');
assert.match(html, /menuPopover\.className = "wish-menu-popover"/, 'Wish action menu must render a popover');
assert.match(html, /edit\.className = "wish-menu-item"/, 'Wish edit action must be inside the ellipsis menu');
assert.match(html, /edit\.textContent = "✎ Изменить"/, 'Wish action menu must preserve the edit label');
assert.match(html, /remove\.className = "wish-menu-item danger"/, 'Wish delete action must be inside the ellipsis menu and marked as destructive');
assert.match(html, /menuPopover\.append\(priorityGroup, edit, remove\)/, "The contextual menu must include priority, edit and delete actions");
assert.match(html, /className = "wish-edit-input"/, 'Inline wish editor must be available');
assert.match(html, /editor\.maxLength = 500/, 'Edited wishes must retain the 500 character limit');
assert.match(html, /event\.key === "Enter"/, 'Enter must save an edited wish');
assert.match(html, /event\.key === "Escape"/, 'Escape must cancel wish editing');
assert.match(html, /\.update\(\{ text: cleanText, url: nextUrl, description: nextDescription \|\| null \}\)[\s\S]*?\.eq\("id", id\)[\s\S]*?\.eq\("room_id", targetRoomId\)/, 'Wish edits must persist text, description and optional URL only for the selected item in the active room');
assert.match(html, /\.wish-more-button \{[\s\S]*?width: 42px[\s\S]*?height: 42px/, 'Ellipsis action trigger must have a comfortable touch target');
assert.match(html, /\.wish-menu-item \{[\s\S]*?min-height: 42px/, 'Contextual menu actions must be comfortable to tap');
assert.match(html, /@media \(max-width: 760px\)[\s\S]*?\.wish-menu-item \{ min-height: 44px; \}/, 'Contextual menu actions must be at least 44px tall on mobile');
assert.match(html, /@media \(max-width: 380px\)[\s\S]*?\.wish-more-button \{ width: 44px; height: 44px; \}/, 'Ellipsis trigger must retain a 44px touch target on narrow phones');
assert.match(html, /Не удалось сохранить изменение[\s\S]*?loadRoomItems\(\)/, 'Failed edits must show an error and reconcile from the database');
assert.match(html, /async function syncDeletedWishes\(\)/, 'Missed deletes must be reconciled automatically');
assert.match(html, /const useFullSnapshot = !realtimeSubscribed/, 'Fallback sync must use a complete snapshot when Realtime is disconnected');
assert.match(html, /\.select\(useFullSnapshot[\s\S]*?id, text, done, url, description, priority, created_at[\s\S]*?\.eq\("room_id", requestedRoomId\)/, 'Disconnected fallback sync must fetch all wish fields in the current room');
assert.match(html, /if \(!realtimeSubscribed && \(editingWishId \|\| pendingWishActions\.size > 0\)\) return/, 'Snapshot sync must avoid replacing an active inline edit or optimistic mutation');
assert.match(html, /realtimeSubscribed = status === "SUBSCRIBED"/, 'The client must track the actual Realtime channel state');
assert.match(html, /channel === roomChannel && roomId === requestedRoomId/, 'Stale channel callbacks must not update a different room');
assert.match(html, /if \(roomId !== requestedRoomId\) return/, 'Delayed participant profile responses must be scoped to the room that requested them');
assert.match(html, /\.select\("id"\)\s*\.maybeSingle\(\)/, 'Wish updates must request the affected row from Supabase');
assert.match(html, /if \(!updatedRow\) throw new Error\("Желание уже удалено или изменено/, 'A zero-row update must not be reported as a successful save');
assert.match(html, /if \(!deletedRow\) throw new Error\("Желание уже удалено/, 'Wish deletion must verify that the database returned an affected row');
assert.ok(html.includes('void notifyRoom("new_wish", cleanText);'), 'Optional notifications must not block wish creation');
assert.ok(html.includes('void notifyRoom(nextDone ? "completed_wish" : "reopened_wish", wish.text);'), 'Optional notifications must not block completion changes');
assert.ok(apiSource.includes('signal: AbortSignal.timeout(10_000)'), 'Telegram notification requests must have a finite timeout');
assert.match(html, /cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.120\.1/, 'The production Supabase JS dependency must be pinned to a verified version');
assert.doesNotMatch(html, /\.innerHTML\s*=/, 'Application UI must not use innerHTML to inject dynamic interface content');
assert.match(html, /setInterval\(syncDeletedWishes, DELETE_SYNC_INTERVAL_MS\)/, 'Fallback sync must run periodically while the room is open');
assert.match(html, /const DELETE_SYNC_INTERVAL_MS = 15000;/, 'Fallback polling must stay lightweight; Realtime remains the primary sync path');
assert.match(html, /document\.addEventListener\("visibilitychange"/, 'Fallback sync must run when the Mini App becomes visible');
assert.match(html, /startDeletionSync\(\)/, 'Fallback sync must start after connecting to a room');
assert.match(html, /telegram-web-app\.js/, 'Telegram Mini App SDK must remain');
assert.match(html, /@media\s*\(max-width:\s*430px\)/, 'Narrow-phone layout must remain');
assert.match(html, /env\(safe-area-inset-top/, 'Top safe-area padding must remain');
assert.match(html, /prefers-reduced-motion/, 'Reduced-motion support must remain');
assert.match(html, /our-wishlist-onboarding-v1/, 'First-run coaching completion must persist on the device');
assert.match(html, /onboarding\.replay\.addEventListener\("click", openOnboarding\)/, 'The onboarding must be manually replayable from the app top bar');
assert.match(html, /maybeStartOnboarding\(\)/, 'First-run coaching must start automatically after app initialization');
assert.match(html, /role="dialog" aria-modal="true"/, 'Onboarding must be exposed as an accessible modal dialog');
assert.match(html, /body\.onboarding-active \.app-shell \{ pointer-events:none/, 'Underlying app controls must be inert while the coach is open');
assert.match(html, /onboarding\.root\.addEventListener\("keydown"[\s\S]*?event\.key !== "Tab"/, 'Onboarding must keep keyboard focus inside the dialog');
assert.match(html, /onboarding\.spotlight\.style\.top/, 'Guided steps must position a spotlight over the relevant interface control');
assert.match(html, /html\[data-theme="dark"\] \.onboarding-card/, 'The guided tour must support dark theme styling');
assert.match(html, /Повторить загрузку/, 'Startup retry state must remain');
assert.match(html, /setHeaderColor/, 'Telegram header color integration must remain');
assert.match(html, /setBackgroundColor/, 'Telegram background color integration must remain');

assert.ok(
  !/sb_secret_|service_role|SUPABASE_SECRET_KEYS/i.test(html),
  'Server-only Supabase credentials must never appear in the public HTML',
);

console.log('OurWishlist smoke checks passed.');
console.log('Inline JavaScript syntax: OK');
console.log('HTML structure and unique IDs: OK');
console.log('Core wishlist, Supabase, Realtime and Telegram flows: OK');
console.log('Responsive, accessibility and startup recovery markers: OK');
console.log('No server-only Supabase credentials in frontend: OK');

assert.match(html, /\.wish-search-clear\[hidden\] \{ display: none !important; \}/, "Clear button must stay hidden when the search is empty");
assert.match(html, /\.wish-search-clear:not\(\[hidden\]\) \{ display: grid; \}/, "Clear button must appear when the search has text");
assert.doesNotMatch(html, /id="wishSearch"[^>]*type="search"/, "Search must not show the browser-native duplicate clear icon");

assert.match(html, /id="shareInviteButton"[\s\S]*?Поделиться/, 'Room invitation must provide a share action');
assert.match(html, /typeof navigator\.share === "function"[\s\S]*?navigator\.share\(\{ title: "Приглашение в OurWishlist 💗", text: inviteMessage \}\)/, 'Share action must use the native share sheet when available');
const inviteBuilderMatch = html.match(/function buildInviteMessage\(code\) \{[\s\S]*?\n      \}/);
assert.ok(inviteBuilderMatch, 'A dedicated invitation message builder must exist');
const inviteBuilder = inviteBuilderMatch[0];
assert.match(inviteBuilder, /Давай вести общий список желаний вместе в OurWishlist/, 'Invite copy must have a clear and friendly opening');
assert.match(inviteBuilder, /Открой Telegram-бота и нажми «Открыть наш вишлист»/, 'Invite copy must explain how to open the app');
assert.match(inviteBuilder, /https:\/\/t\.me\/OurWishlist812Bot/, 'Invite copy must include the official bot link');
assert.match(inviteBuilder, /"Код приглашения:"[\s\S]*?code/, 'Invite copy must put the invite code on its own line');
assert.match(inviteBuilder, /Введи его в приложении, чтобы присоединиться/, 'Invite copy must explain where to enter the code');
assert.match(inviteBuilder, /отмечать исполненные/, 'Invite copy must explain the shared-list benefit');
const inviteMessageForTest = new Script(`(${inviteBuilderMatch[0]})("TEST-CODE")`).runInNewContext();
assert.ok(inviteMessageForTest.includes("TEST-CODE"), 'Generated invitation must contain the actual invite code');
assert.ok(inviteMessageForTest.includes("\nhttps://t.me/OurWishlist812Bot"), 'Generated invitation must keep the bot link on a separate line');
assert.match(html, /navigator\.clipboard\.writeText\(inviteMessage\)/, 'Share action must fall back to copying the full invitation');
assert.match(html, /\.invite-actions[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, 'Invitation actions must fit side by side on narrow phone screens');
assert.match(html, /\.invite-actions \.connection-button[\s\S]*?min-height: 48px/, 'Mobile invitation actions must have comfortable touch targets');

assert.doesNotMatch(html.slice(html.indexOf('async function shareInvite'), html.indexOf('elements.shareInvite.addEventListener')), /\\\\n/, 'Shared invitation must contain real newline escapes, not literal backslash-n text');


// Cute refresh — phase 3: shared app surfaces and mobile touch comfort.
assert.match(html, /--cute-surface:/, 'Cute app theme must define a shared surface token');
assert.match(html, /--cute-border:/, 'Cute app theme must define a shared border token');
assert.match(html, /\.page-heading::after/, 'Page headings must use the subtle decorative accent');
assert.match(html, /\.app-view \.panel\s*\{[^}]*box-shadow:/s, 'All app panels must share a consistent elevated surface');
assert.match(html, /#viewWishes \.wish-progress \.progress-track\s*\{[^}]*height:\s*6px/s, 'The inline progress track must be slim and compact');
assert.match(html, /\.app-view \.connection-help\s*\{[^}]*background:/s, 'Connection guidance must be presented as a distinct soft surface');
assert.match(html, /\.sidebar-toggle\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'Mobile navigation toggle must meet the 44px touch target');
assert.match(html, /@media \(max-width: 430px\)[\s\S]*?\.page-heading::after\s*\{\s*display:\s*none/s, 'Decorative heading accent must be hidden on narrow screens');


// Narrow mobile polish — assert the latest responsive overrides, not older breakpoints.
const narrowMobilePolishStart = html.lastIndexOf('/* Narrow-phone finishing touches');
assert.notEqual(narrowMobilePolishStart, -1, 'Dedicated narrow-phone CSS overrides must be present');
const narrowMobilePolish = html.slice(narrowMobilePolishStart);
assert.match(narrowMobilePolish, /@media \(max-width: 760px\)[\s\S]*?\.app-view \.wish-more-button\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'Wish action menu must keep a 44px touch target on mobile');
assert.match(narrowMobilePolish, /@media \(max-width: 760px\)[\s\S]*?\.app-view \.check-button\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'Wish completion control must keep a 44px touch target on mobile');
assert.match(narrowMobilePolish, /@media \(max-width: 430px\)[\s\S]*?\.app-topbar-tag\s*\{\s*display:\s*none/s, 'The secondary topbar tag must be hidden on narrow phones');


// Home screen consolidation and compact add-wish entry.
const homeViewStart = html.indexOf('<section class="app-view" id="viewWishes"');
const connectionViewStart = html.indexOf('<section class="app-view" id="viewConnection"');
assert.notEqual(homeViewStart, -1, 'The home view must remain available');
assert.notEqual(connectionViewStart, -1, 'The shared access view must remain available');
const homeMarkup = html.slice(homeViewStart, connectionViewStart);
assert.match(html, /data-view="wishes"[\s\S]*?<strong>Желания<\/strong>/, 'The first sidebar destination must be labelled Желания');
assert.doesNotMatch(html, /data-view="progress"|id="viewProgress"/, 'Progress must no longer be a standalone navigation destination');
assert.match(homeMarkup, /id="progressTrack"/, 'Progress must be displayed on the home view');
assert.match(homeMarkup, /id="wishlistSection"[\s\S]*?class="wish-progress"[\s\S]*?id="progressTrack"/, 'Progress must be integrated inside the wishlist card, not rendered as a separate panel');
assert.doesNotMatch(homeMarkup, /class="panel progress-card"/, 'The old standalone progress panel must be removed');
assert.match(homeMarkup, /<details class="add-wish-disclosure" id="addWishDisclosure">\s*<summary class="add-wish-toggle" id="addWishToggle"[^>]*aria-expanded="false"[^>]*aria-controls="addWishComposer"/, 'The compact plus action must use a native collapsed disclosure');
assert.doesNotMatch(homeMarkup, /<details class="add-wish-disclosure" id="addWishDisclosure"[^>]*\sopen(?:[=>\s])/, 'The add-wish composer must start collapsed');
const composerStart = homeMarkup.indexOf('id="addWishComposer"');
const composerEnd = homeMarkup.indexOf("</section>", composerStart);
const composerForm = homeMarkup.indexOf('id="addForm"', composerStart);
assert.ok(composerStart >= 0 && composerForm > composerStart && composerForm < composerEnd, 'The existing add form must remain inside the native disclosure');
assert.match(html, /elements\.addWishDisclosure\.addEventListener\("toggle"/, 'The native disclosure must keep its accessible expanded state in sync');
assert.match(homeMarkup, /<button class="add-wish-close" id="closeAddWishComposer" type="button" aria-label="Закрыть форму добавления"/, 'The open composer must offer an accessible close action after the trigger is hidden');
assert.match(html, /#wishlistSection \.add-wish-disclosure\[open\] > \.add-wish-toggle\s*\{[^}]*display:\s*none\s*!important/s, 'The add-wish trigger must disappear while the composer is open');
assert.match(html, /elements\.addWishDisclosure\.addEventListener\("toggle", \(\) => \{\s*const isOpen = elements\.addWishDisclosure\.open;[\s\S]*?elements\.addWishToggle\.hidden = isOpen;\s*elements\.addWishToggle\.setAttribute\("aria-expanded", String\(isOpen\)\);/, 'The add-wish trigger must be hidden in the actual disclosure state');
assert.match(html, /elements\.addWishDisclosure\.addEventListener\("toggle"[\s\S]*?else\s*\{\s*elements\.addWishToggle\.focus\(\);\s*\}/, 'Closing the composer must restore focus after the trigger becomes visible');
assert.match(html, /elements\.closeAddWish\.addEventListener\("click", \(\) => \{\s*elements\.addWishDisclosure\.open = false;\s*\}\)/, 'The composer close action must collapse the form and let the disclosure restore the trigger');
assert.match(html, /if \(added\)\s*\{[\s\S]*?elements\.addWishDisclosure\.open = false;\s*\}/, 'A successful add must close the composer without attempting to focus a hidden trigger');
assert.match(html, /#viewWishes \.add-wish-close\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'The composer close control must retain a 44px touch target');
assert.match(html, /html\[data-theme="light"\] #viewWishes \.add-wish-close/, 'The composer close control must be styled in the light theme');
assert.match(html, /elements\.addWishDisclosure\.classList\.toggle\("is-composing", isOpen\)/, 'The add-wish disclosure must track its expanded composer state');
assert.match(html, /#viewWishes #wishlistSection > \.add-wish-disclosure\.is-composing > \.add-wish-composer\s*\{[^}]*width:\s*100% !important/s, 'The opened composer must use the full wishlist section width');
assert.match(html, /#viewWishes \.add-wish-composer \.add-form\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) 44px 44px/s, 'Composer input, checkmark, and close control must fill one row');
assert.match(html, /#viewWishes \.add-wish-composer \.add-button\s*\{[^}]*width:\s*44px[^}]*min-height:\s*44px/s, 'Checkmark submit button must retain a 44px touch target');
assert.match(html, /#viewWishes \.add-wish-composer \.wish-input\s*\{[^}]*min-height:\s*44px/s, 'Compact composer input must retain a usable 44px height');
assert.match(html, /@media \(hover: hover\) and \(pointer: fine\)\s*\{\s*\.app-view \.wish:hover/, 'Wish row hover styling must only apply to mouse/trackpad devices');
assert.match(html, /\.app-view \.wish:active\s*\{[^}]*transform:\s*none !important/s, 'Tapping a wish must not scale the row and expose dark slivers');

assert.match(html, /elements\.addWishDisclosure\.addEventListener\("toggle"[\s\S]*?else\s*\{\s*elements\.addWishToggle\.focus\(\)/, 'Any close path must restore focus only after the add-wish trigger is visible');
assert.doesNotMatch(html, /wishes: "Главная"|id="appTopbarTitle"/, 'The redundant home title must not be added to the top bar');


// Add-wish action placement: keep the disclosure after the entire wish list.
const placementWishList = homeMarkup.indexOf('id="wishList"');
const placementAddWish = homeMarkup.indexOf('id="addWishDisclosure"');
assert.ok(placementWishList >= 0 && placementAddWish > placementWishList, 'Add-wish action must be placed at the bottom of the wishlist card');
assert.doesNotMatch(homeMarkup, /<div class="section-heading">\s*<details class="add-wish-disclosure"/, 'The add-wish action must not remain in the top heading');
assert.doesNotMatch(
  homeMarkup,
  /<div class="add-wish-entry">/,
  'The old standalone add-wish row must not return',
);


// Cute dashboard — phase 4: desktop workspace composition and mobile fallback.
const dashboardPhaseFour = html.slice(html.lastIndexOf('/* Cute dashboard — phase 4'));
assert.notEqual(html.lastIndexOf('/* Cute dashboard — phase 4'), -1, 'Dashboard phase 4 styles must be present');
assert.match(dashboardPhaseFour, /@media \(min-width: 1180px\)[\s\S]*?#viewWishes\s*\{[^}]*display:\s*grid/s, 'Wide desktop home must use the dashboard grid');
assert.match(dashboardPhaseFour, /grid-template-areas:[\s\S]*?"heading"[\s\S]*?"wishlist"/s, 'Desktop dashboard must keep progress integrated inside the wishlist instead of a separate column');
assert.doesNotMatch(dashboardPhaseFour, /"footer footer"/, 'The removed footer tagline must not leave an empty desktop grid row');
assert.doesNotMatch(homeMarkup, /Все желания и общий прогресс — в одном месте/, 'The home subtitle must remain removed');
assert.doesNotMatch(homeMarkup, /Создано с любовью для вас двоих/, 'The footer tagline must remain removed');
assert.doesNotMatch(html, /footer-note/, 'Obsolete footer tagline styles must remain removed');
assert.match(dashboardPhaseFour, /#wishlistSection > \.wish-search\s*\{[^}]*grid-column:\s*1/s, 'Desktop search must occupy the first controls column');
assert.match(dashboardPhaseFour, /#wishlistSection > \.wish-sort\s*\{[^}]*grid-column:\s*2/s, 'Desktop sorting must align beside search');
assert.match(homeMarkup, /class="wish-progress"[\s\S]*?class="wish-search"/, 'Mobile and Telegram layout must place the inline progress before the wish controls');
assert.doesNotMatch(dashboardPhaseFour, /#viewWishes > \.progress-card/, 'Desktop layout must not reserve a standalone progress column');
assert.match(dashboardPhaseFour, /@media \(max-width: 380px\)[\s\S]*?\.add-wish-toggle[\s\S]*?font-size:\s*9px/s, 'The add-wish action must compact at very narrow phone widths');


// iOS-inspired visual system — visual hierarchy, grouped wishes, and mobile tap targets.
const iosVisualStart = html.lastIndexOf('/* OurWishlist — iOS-inspired visual system');
assert.notEqual(iosVisualStart, -1, 'The iOS-inspired visual system must be present');
const iosVisual = html.slice(iosVisualStart);
assert.match(iosVisual, /--ios-background:\s*#101014/, 'The iOS surface palette must define the neutral dark background');
assert.match(iosVisual, /font-family:\s*-apple-system, BlinkMacSystemFont, "SF Pro Display"/, 'Page titles must use system-style typography');
assert.match(iosVisual, /\.app-view \.wish-list\s*\{[^}]*gap:\s*0/s, 'Wish cards must form a grouped list rather than separate floating tiles');
assert.match(iosVisual, /\.app-view \.wish\s*\{[^}]*border-bottom:\s*1px solid var\(--ios-separator\)/s, 'Grouped wish rows must use subtle separators');
assert.match(html, /checkMark\.textContent = "✓"/, 'Wish completion must use a checkmark');
assert.match(html, /isSidebarSwipeEdge\(event\.clientX\)/, 'Wish swipes must not take over the drawer edge');
assert.match(html, /#viewWishes \.wish \.check-button\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'Heart icon must remain inside a 44px touch target');
assert.match(html, /#viewWishes \.wish\.done \.check-button\s*\{[^}]*filter:\s*drop-shadow/s, 'Completed checkmark must have a restrained glow');

assert.match(html, /#viewWishes \.wishlist-tools-popover \.wish-tools-filter select[\s\S]*?border-radius:\s*12px/, "The tucked-away filter must use the compact rounded control style");
assert.match(iosVisual, /@media \(max-width: 760px\)[\s\S]*?\.app-view \.check-button,\s*\.wish-more-button\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s, 'Mobile wish actions must retain 44px touch targets');
assert.match(iosVisual, /@media \(prefers-reduced-motion: reduce\)/, 'The iOS refresh must respect reduced-motion preferences');
assert.match(iosVisual, /\.app-view \.connection-button:not\(\.secondary\)\s*\{/, 'Primary connection actions must share the refreshed action styling');


// iOS polish — phase 6: responsive CTA, touch ergonomics and consistent secondary screens.
const iosPolishStart = html.lastIndexOf('/* iOS polish — phase 6');
assert.notEqual(iosPolishStart, -1, 'The iOS polish phase 6 styles must be present');
const iosPolish = html.slice(iosPolishStart);
assert.ok(iosPolish.includes('min-height: 44px'), 'The add-wish action must keep a 44px minimum target');
assert.ok(iosPolish.includes('white-space: nowrap'), 'Mobile wishlist title must stay on one line beside the CTA');
assert.ok(iosPolish.includes('font-size: 10.5px'), 'Narrow phone CTA must retain a legible compact label');
assert.ok(iosPolish.includes('border-radius: 17px'), 'The add-wish composer must match the iOS grouped-surface treatment');
assert.ok(iosPolish.includes('border-radius: 16px'), 'Participant cards must use consistent iOS radii');
assert.ok(iosPolish.includes('touch-action: manipulation'), 'Primary touch controls must use direct manipulation handling');


// Regression: the mobile add-wish summary must size to its contents, not stretch across the card.
const addWishFixStart = html.lastIndexOf('/* Mobile correction: keep the add-wish disclosure');
assert.notEqual(addWishFixStart, -1, 'Mobile add-wish sizing correction must exist');
const addWishFix = html.slice(addWishFixStart);
assert.match(addWishFix, /\.add-wish-toggle\s*\{[^}]*width:\s*auto/s, 'Add-wish summary must not be forced to full width');
assert.match(addWishFix, /\.add-wish-toggle\s*\{[^}]*max-width:\s*max-content/s, 'Add-wish summary must remain content-sized');
assert.match(addWishFix, /\.add-wish-toggle\s*\{[^}]*min-height:\s*44px/s, 'Compact add-wish summary must retain accessible tap height');
assert.match(addWishFix, /@media \(max-width: 430px\)[\s\S]*?\.add-wish-toggle\s*\{[^}]*font-size:\s*10px/s, 'Narrow mobile add-wish summary must use compact text sizing');


// Wish action popover visibility — menus must escape the grouped-list clipping and flip near viewport edges.
const wishMenuFixStart = html.lastIndexOf('/* Wish action menu visibility');
assert.notEqual(wishMenuFixStart, -1, 'Wish action menu visibility styles must be present');
const wishMenuFix = html.slice(wishMenuFixStart);
assert.match(wishMenuFix, /\.app-view \.wish-list\s*\{[^}]*overflow:\s*visible/s, 'Wish menus must not be clipped by the grouped list');
assert.match(wishMenuFix, /\.wish-menu\.opens-upward \.wish-menu-popover\s*\{[^}]*bottom:\s*calc\(100% \+ 7px\)/s, 'Wish action menus must support upward placement');
const wishMenuRenderStart = html.indexOf('const menuDetails = document.createElement("details")');
assert.notEqual(wishMenuRenderStart, -1, 'Wish action menu rendering must remain present');
const wishMenuRender = html.slice(wishMenuRenderStart, wishMenuRenderStart + 6000);
assert.match(wishMenuRender, /menuDetails\.addEventListener\("toggle"/, 'Wish action menus must calculate placement when opened');
assert.match(wishMenuRender, /window\.visualViewport/, 'Wish menu placement must account for the visible Telegram/mobile viewport');
assert.match(wishMenuRender, /spaceBelow < popoverHeight && spaceAbove >= popoverHeight/, 'Wish menu must flip upward when there is insufficient room below');
assert.match(wishMenuRender, /otherMenu\.open = false/, 'Only one wish action menu may remain open at a time');
assert.match(wishMenuRender, /row\.classList\.toggle\("menu-open", isOpen\)/, 'The open wish row must appear above neighboring rows');


// Secondary screens — room-sharing design system.
const secondaryDesignStart = html.lastIndexOf('/* Secondary screens — complete iOS treatment');
assert.notEqual(secondaryDesignStart, -1, 'Secondary screen iOS styles must be present');
const secondaryDesign = html.slice(secondaryDesignStart);
const connectionSectionStart = html.indexOf('<section class="app-view" id="viewConnection"');
assert.notEqual(connectionSectionStart, -1, 'Shared access screen must remain present');
assert.match(secondaryDesign, /#viewConnection \.connection-card\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*\.9fr\) minmax\(320px,\s*1\.1fr\)/s, 'Desktop connection screen must balance guidance and actions in two columns');
assert.match(secondaryDesign, /@media \(max-width: 760px\)[\s\S]*?#viewConnection \.connection-card\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s, 'Mobile connection screen must stack all sections');
assert.match(secondaryDesign, /#viewConnection \.connection-status\[data-state="connected"\]/, 'Connected status must have its own visual treatment');
assert.match(secondaryDesign, /#viewConnection \.connection-status\[data-state="error"\]/, 'Connection errors must have a distinct visual treatment');
assert.match(secondaryDesign, /#viewConnection \.invite-actions\s*\{[^}]*display:\s*grid/s, 'Mobile invitation actions must fit into equal-width controls');
assert.match(secondaryDesign, /min-height:\s*48px/, 'Connection actions must retain comfortable tap targets');
assert.match(secondaryDesign, /\.app-view \.empty\s*\{/, 'Empty states must match the shared application surfaces');
assert.match(secondaryDesign, /\.app-view \.loading-state\s*\{/, 'Loading states must match the shared application surfaces');

assert.match(secondaryDesign, /@supports selector\(\.connection-card:has\(#connectionActions\[hidden\]\)\)[\s\S]*?grid-column:\s*1 \/ -1/s, 'Connected shared access must use the full content width when room actions are hidden');


// Home controls polish — native-feeling sorting, equal filter segments and long-text safety.
const homePolishStart = html.lastIndexOf('/* Home screen refinement');
assert.notEqual(homePolishStart, -1, 'Home screen refinement styles must be present');
const homePolish = html.slice(homePolishStart);
assert.match(homePolish, /#viewWishes \.wish-sort select\s*\{[^}]*appearance:\s*none/s, 'Sort control must use a consistent custom appearance');
assert.match(homePolish, /#viewWishes \.wish-sort::after\s*\{[^}]*pointer-events:\s*none/s, 'Custom sort indicator must not block select interaction');
assert.match(homePolish, /#viewWishes \.wish-sort select/, "Sort control styling must remain present");
assert.match(homePolish, /#viewWishes \.wish-text\s*\{[^}]*overflow-wrap:\s*anywhere/s, 'Long wish names must wrap without breaking the row layout');
assert.match(homePolish, /@media \(max-width: 760px\)[\s\S]*?#viewWishes \.wish-search input,[\s\S]*?font-size:\s*16px/s, 'Mobile text controls must avoid automatic focus zoom');
assert.match(homePolish, /#viewWishes \.add-wish-composer \.add-form\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s, 'Mobile composer must stack its controls without horizontal overflow');
assert.match(homePolish, /\.toast\s*\{[^}]*max-width:\s*calc\(100vw - 28px\)/s, 'Toast messages must remain within narrow viewport width');


// Navigation shell polish — desktop rail, compact mobile topbar and Telegram safe areas.
const navigationShellStart = html.lastIndexOf('/* Navigation shell — cohesive desktop rail');
assert.notEqual(navigationShellStart, -1, 'Navigation shell polish styles must be present');
const navigationShell = html.slice(navigationShellStart);
assert.match(navigationShell, /\.app-topbar-breadcrumb > span:last-child\s*\{[^}]*text-overflow:\s*ellipsis/s, 'Long route names must not push the mobile menu control off-screen');
assert.match(navigationShell, /\.sidebar-toggle,[\s\S]*?min-width:\s*44px/s, 'Navigation toggle must retain a 44px touch target');
assert.match(navigationShell, /\.sidebar-toggle,\s*\.sidebar-close\s*\{[^}]*min-height:\s*44px/s, 'Drawer close action must retain a 44px touch target');
assert.match(navigationShell, /@media \(max-width: 760px\)[\s\S]*?env\(safe-area-inset-top, 0px\)/s, 'Mobile shell must respect the iOS top safe area');
assert.match(navigationShell, /@media \(max-width: 760px\)[\s\S]*?env\(safe-area-inset-bottom, 0px\)/s, 'Mobile drawer and content must respect the iOS bottom safe area');
assert.match(html, /--our-safe-area-bottom:\s*max\([\s\S]*?--tg-safe-area-inset-bottom[\s\S]*?--tg-content-safe-area-inset-bottom/s, 'Mobile layout must account for Telegram safe-area insets as well as browser insets');
assert.match(html, /telegram\.disableVerticalSwipes\(\)/, 'Telegram vertical swipes must not compete with app content scrolling');
assert.match(navigationShell, /\.app-sidebar\s*\{[^}]*overscroll-behavior:\s*contain/s, 'Mobile navigation drawer must contain its scroll area');
assert.match(navigationShell, /@media \(max-width: 760px\)[\s\S]*?\.sidebar-backdrop\s*\{[^}]*backdrop-filter:\s*blur\(3px\)/s, 'Mobile drawer backdrop must match the glass surface treatment');


// Darker app canvas: keep content cards white while increasing background/surface separation.
const iosThemeStart = html.lastIndexOf('/* OurWishlist — iOS-inspired visual system');
assert.notEqual(iosThemeStart, -1, 'iOS visual token block must remain present');
const iosTheme = html.slice(iosThemeStart);
assert.match(iosTheme, /--ios-background:\s*#101014/i, 'App background must use the neutral dark canvas');
assert.match(iosTheme, /--ios-surface:\s*#1c1c22/i, 'Primary cards must use the dark card token');
assert.match(iosTheme, /--ios-secondary-surface:\s*#272730/i, 'Secondary controls must use a raised dark surface');
assert.match(iosTheme, /\.app-shell\s*\{[^}]*background:\s*var\(--ios-background\)/s, 'Desktop and mobile app canvas must use the shared dark canvas token');
assert.match(iosTheme, /body\s*\{[^}]*background:\s*var\(--ios-background\)/s, 'Outer page background must use the darker app token');


// Full dark theme regression: major app surfaces, native controls and Telegram chrome.
const darkThemeStart = html.lastIndexOf('/* OurWishlist — Dark theme:');
assert.notEqual(darkThemeStart, -1, 'Full dark theme overrides must be present');
const darkTheme = html.slice(darkThemeStart);
assert.match(darkTheme, /color-scheme:\s*dark/i, 'Native controls must follow the dark color scheme');
assert.match(darkTheme, /\.app-view \.panel\s*\{[^}]*background:\s*var\(--ios-surface\)\s*!important/s, 'Main content cards must use dark surfaces');
assert.match(darkTheme, /\.app-sidebar\s*\{[^}]*background:\s*rgba\(32, 26, 37, \.97\)\s*!important/s, 'Sidebar must use the dark navigation surface');
assert.match(darkTheme, /\.app-topbar\s*\{[^}]*background:\s*rgba\(31, 26, 36, \.9\)\s*!important/s, 'Topbar must use the dark navigation surface');
assert.match(darkTheme, /\.wish-search input,[\s\S]*?background:\s*var\(--ios-secondary-surface\)\s*!important/s, 'Search, sort and edit fields must use dark input surfaces');
assert.match(darkTheme, /\.wish-menu-popover\s*\{[^}]*background:\s*rgba\(43, 35, 48, \.98\)\s*!important/s, 'Context menus must use dark surfaces');
assert.match(darkTheme, /data-state="connected"\]\s*\{[^}]*background:\s*#20392e\s*!important/s, 'Connected status must retain a readable dark-green state');
assert.match(html, /telegram\.setHeaderColor\(isLight \? "#fff5f8" : "#101014"\)/, 'Telegram header color must follow the selected theme');
assert.match(html, /telegram\.setBackgroundColor\(isLight \? "#fff5f8" : "#101014"\)/, 'Telegram background color must follow the selected theme');


assert.match(html, /color-scheme:\s*light/i, 'The app must include a light native-control color scheme');
assert.match(html, /color-scheme:\s*dark/i, 'The app must retain a dark native-control color scheme');


// Persistent theme switch — desktop/mobile control, light/dark palettes and Telegram chrome.
assert.match(html, /<html lang="ru" data-theme="light">/, 'Light mode must be the first-run default theme');
assert.match(html, /id="themeToggle"[\s\S]*?aria-pressed="true"/, 'A labelled theme toggle must be available in the top navigation');
assert.match(html, /id="themeToggleIcon"/, 'The theme toggle must expose its current icon');
assert.match(html, /our-wishlist-theme-v1/, 'Theme preference must use a dedicated local storage key');
assert.match(html, /function applyTheme\(theme, options = \{\}\)/, 'Theme changes must be handled through one theme controller');
assert.match(html, /localStorage\.getItem\("our-wishlist-theme-v1"\)/, 'Saved theme must be restored before rendering the page');
assert.match(html, /localStorage\.setItem\(THEME_STORAGE_KEY, nextTheme\)/, 'Theme selection must persist across app restarts');
assert.match(html, /themeToggle\.addEventListener\("click"/, 'Theme toggle must respond to a direct click or tap');
assert.match(html, /window\.addEventListener\("storage"/, 'Theme selection must synchronize across open tabs');
assert.match(html, /applyTelegramTheme\(\)[\s\S]*?setHeaderColor\(isLight \? "#fff5f8" : "#101014"\)/, 'Telegram header color must track the active theme');
assert.match(html, /setBackgroundColor\(isLight \? "#fff5f8" : "#101014"\)/, 'Telegram background color must track the active theme');
assert.match(html, /document\.documentElement\.dataset\.theme === "light"/, 'Theme-aware UI must read the active document theme');

const themeStylesStart = html.lastIndexOf('/* Theme switch control');
assert.notEqual(themeStylesStart, -1, 'Theme toggle and light theme styles must be present');
const themeStyles = html.slice(themeStylesStart);
assert.match(themeStyles, /\.theme-toggle\s*\{[^}]*min-width:\s*44px/s, 'Theme toggle must have a comfortable touch target');
assert.match(themeStyles, /html\[data-theme="light"\]\s+body\s*\{[^}]*background:[^}]*var\(--ios-background\)/s, 'Light mode must restore a light page canvas');
assert.match(themeStyles, /html\[data-theme="light"\]\s+\.app-view \.panel\s*\{[^}]*background:\s*#ffffff\s*!important/s, 'Light mode must restore white content cards');
assert.match(themeStyles, /html\[data-theme="light"\]\s+\.app-sidebar\s*\{[^}]*background:\s*rgba\(255, 255, 255, \.97\)\s*!important/s, 'Light mode must restore a light navigation drawer');
assert.match(themeStyles, /html\[data-theme="light"\]\s+\.wish-search input,[\s\S]*?background:\s*var\(--ios-secondary-surface\)\s*!important/s, 'Light mode must restore light input surfaces');
assert.match(themeStyles, /@media \(max-width: 380px\)[\s\S]*?\.theme-toggle[\s\S]*?min-height:\s*42px/s, 'Theme toggle must remain usable on narrow mobile screens');


// Mobile-first foundation: phone/Telegram layout is the primary interaction target.
const mobileFirstStart = html.lastIndexOf('/* Mobile-first foundation: Telegram Mini App and phone layouts are the primary surface. */');
assert.notEqual(mobileFirstStart, -1, 'A final mobile-first foundation block must be present');
const mobileFirstStyles = html.slice(mobileFirstStart, html.lastIndexOf('</style>'));
assert.match(mobileFirstStyles, /@media \(max-width: 760px\)[\s\S]*?\.app-shell\s*\{[^}]*display:\s*block/s, 'Mobile layout must use a full-width single-column app shell');
assert.match(mobileFirstStyles, /\.app-content\s*\{[^}]*width:\s*100%[\s\S]*?max-width:\s*none/s, 'Mobile content must use the available phone width');
assert.match(mobileFirstStyles, /\.sidebar-toggle,[\s\S]*?\.theme-toggle,[\s\S]*?min-width:\s*44px/s, 'Mobile navigation and theme controls must have 44px touch targets');
assert.match(mobileFirstStyles, /\.app-view \.wish\s*\{[^}]*min-height:\s*60px/s, 'Wish rows must retain a comfortable mobile touch surface');
assert.match(mobileFirstStyles, /\.app-view \.wish:active\s*\{\s*transform:\s*none/s, 'Wish rows must not expose dark gaps while being tapped');
assert.match(html, /#viewWishes \.wishlist-tools-popover \.wish-tools-filter select[\s\S]*?width:\s*100%[\s\S]*?min-width:\s*0/, "The filter must fit the tools popover on narrow phone screens");
assert.match(mobileFirstStyles, /\.home-participant-avatar\s*\{[^}]*width:\s*48px[^}]*height:\s*48px/s, 'Home participant avatars must remain large and mobile-friendly');
assert.match(mobileFirstStyles, /env\(safe-area-inset-bottom, 0px\)/, 'Mobile content must respect the device bottom safe area');


// Edge API error responses must not disclose raw provider/database exception details.
const edgeErrorHandler = edgeApi.slice(edgeApi.lastIndexOf('} catch {'));
assert.ok(edgeErrorHandler.includes('console.error("OurWishlist API request failed");'), 'Edge API must retain a diagnostic event without serializing upstream data');
assert.match(edgeErrorHandler, /return json\(\{ error: "Не удалось выполнить запрос\. Попробуйте позже\." \}, 500\)/, 'Edge API must return a generic server error instead of leaking internal details');
assert.doesNotMatch(edgeErrorHandler, /return json\(\{ error: detail/, 'Raw internal error details must never be returned to the client');


// Inline shared progress and checkmark completion control — mobile-first behavior.
const inlineProgressStart = html.lastIndexOf('/* Inline shared-progress summary and compact completion controls. */');
assert.notEqual(inlineProgressStart, -1, 'The final inline progress and completion-control styles must be present');
const inlineProgressStyles = html.slice(inlineProgressStart, html.lastIndexOf('</style>'));
assert.match(homeMarkup, /Сбывается вместе/, 'The progress summary must use the selected new title');
assert.match(homeMarkup, /aria-valuetext="0 из 0 желаний выполнено"/, 'The progress bar must expose a readable textual value');
assert.match(html, /elements\.count\.textContent = `\$\{completed\}\/\$\{total\}`/, 'Progress count must use compact completed/total notation');
assert.match(html, /elements\.track\.setAttribute\("aria-valuetext"/, 'Progress must update its accessible value text dynamically');
assert.match(inlineProgressStyles, /\.wish-progress \.progress-track\s*\{[^}]*height:\s*6px/s, 'Inline progress must remain a slim six-pixel line');
assert.match(inlineProgressStyles, /html\[data-theme="light"\] #viewWishes \.wish-progress/, 'Inline progress must have light-theme colors');
assert.match(inlineProgressStyles, /#viewWishes \.wish-progress \.progress-fill\s*\{[^}]*transition:\s*width/s, 'Progress fill must animate smoothly when its value changes');
assert.match(inlineProgressStyles, /#viewWishes \.wish \.check-button\s*\{[^}]*flex:\s*0 0 44px/s, 'Heart control must preserve its 44px touch target');
assert.match(inlineProgressStyles, /#viewWishes \.wish\.done \.check-button\s*\{[^}]*filter:\s*drop-shadow/s, 'Completed checkmark must use a subtle glow');
assert.match(inlineProgressStyles, /@keyframes wish-check-complete/, 'Completing a wish must have a restrained checkmark animation');
assert.match(inlineProgressStyles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#viewWishes \.wish\.just-completed \.check-button\s*\{[^}]*animation:\s*none/s, 'Reduced-motion preferences must disable the completion animation');
assert.match(html, /recentlyCompletedWishIds\.add\(id\)/, 'The subtle completion animation must be limited to a newly completed wish');
assert.match(html, /recentlyCompletedWishIds\.delete\(id\)/, 'The completion animation state must be cleared after playing');


// Narrow phone viewport width propagation — protect the mobile-first layout from grid/flex shrink.
const mobileWidthRepairStart = html.lastIndexOf('/* Repair narrow Telegram viewport width propagation across the home view. */');
assert.notEqual(mobileWidthRepairStart, -1, 'The mobile width propagation repair must be present');
const mobileWidthRepair = html.slice(mobileWidthRepairStart, html.lastIndexOf('</style>'));
assert.match(mobileWidthRepair, /\.app-shell\s*\{[^}]*width:\s*100%\s*!important[^}]*min-width:\s*0\s*!important/s, 'Mobile app shell must fill the phone width without a desktop minimum');
assert.match(mobileWidthRepair, /\.app-main\s*\{[^}]*width:\s*100%\s*!important[^}]*min-width:\s*0\s*!important/s, 'Mobile app main must not shrink below available width');
assert.match(mobileWidthRepair, /\.app-content\s*\{[^}]*width:\s*100%\s*!important[^}]*max-width:\s*none\s*!important/s, 'Mobile content must span the phone viewport');
assert.match(mobileWidthRepair, /#viewWishes\s*\{[^}]*display:\s*block\s*!important[^}]*width:\s*100%\s*!important/s, 'The home view must reset to a full-width block on phones');
assert.match(mobileWidthRepair, /#viewWishes > #wishlistSection\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)\s*!important[^}]*width:\s*100%\s*!important/s, 'The wishlist card must use a single full-width grid column on phones');
assert.match(mobileWidthRepair, /#wishlistSection > \.section-heading,[\s\S]*?#wishlistSection > \.wish-list\s*\{[^}]*width:\s*100%\s*!important/s, 'Every primary wishlist row must span the available mobile width');
assert.match(mobileWidthRepair, /#wishlistSection \.wish-search-control,[\s\S]*?#wishlistSection \.wish-progress\s*\{[^}]*width:\s*100%/s, 'Search, filters, list and progress must not overflow or collapse inside the phone card');


// Expanded wish composer — reduce the visual footprint while preserving useful control sizes.
const compactComposerStart = html.lastIndexOf('/* Smaller expanded wish composer — compact dimensions without collapsing its controls. */');
assert.notEqual(compactComposerStart, -1, 'Compact expanded composer overrides must be present');
const compactComposer = html.slice(compactComposerStart, html.lastIndexOf('</style>'));
assert.match(compactComposer, /max-width:\s*360px/s, 'Desktop expanded composer must have a restrained maximum width');
assert.match(compactComposer, /@media \(max-width: 760px\)[\s\S]*?max-width:\s*290px/s, 'Phone composer must be narrower and centered');
assert.match(compactComposer, /padding:\s*8px 9px/s, 'Expanded composer padding must be compact');
assert.match(compactComposer, /\.add-wish-composer \.wish-input,[\s\S]*?\.add-wish-composer \.add-button\s*\{[^}]*min-height:\s*42px/s, 'Composer fields and action must retain a comfortable compact height');
assert.match(compactComposer, /\.add-wish-composer-heading\s*\{[^}]*margin-bottom:\s*6px/s, 'Composer heading spacing must be reduced');
assert.match(compactComposer, /@media \(max-width: 350px\)[\s\S]*?max-width:\s*100%/s, 'Composer must still fit the narrowest supported phone widths');


// Strong compact wish composer dimensions — keep the expanded card visibly smaller.
const tighterComposerStart = html.lastIndexOf('/* Strongly compact wish composer: visibly smaller card and controls. */');
assert.notEqual(tighterComposerStart, -1, 'The stronger compact composer overrides must be present');
const tighterComposer = html.slice(tighterComposerStart, html.lastIndexOf('</style>'));
assert.match(tighterComposer, /max-width:\s*300px/s, 'Desktop expanded composer must stay within 300px');
assert.match(tighterComposer, /@media \(max-width: 760px\)[\s\S]*?max-width:\s*250px/s, 'Mobile expanded composer must stay within 250px');
assert.match(tighterComposer, /\.add-wish-close\s*\{[^}]*flex:\s*0 0 32px[^}]*width:\s*32px[^}]*height:\s*32px/s, 'Composer close button must be reduced to 32px');
assert.match(tighterComposer, /\.add-wish-composer \.wish-input,[\s\S]*?\.add-wish-composer \.add-button\s*\{[^}]*min-height:\s*36px[^}]*height:\s*36px/s, 'Composer fields and action must be reduced to 36px');
assert.match(tighterComposer, /padding:\s*7px 8px/s, 'Composer padding must be tightened');
assert.match(tighterComposer, /\.add-wish-composer-heading\s*\{[^}]*margin-bottom:\s*4px/s, 'Composer header spacing must be compact');


// Ultra-compact single-row composer — remove the redundant title row and reduce the card footprint.
const oneRowComposerStart = html.lastIndexOf('/* Ultra-compact one-row wish composer. */');
assert.notEqual(oneRowComposerStart, -1, 'The ultra-compact one-row composer styles must be present');
const oneRowComposerStyles = html.slice(oneRowComposerStart, html.lastIndexOf('</style>'));
const composerMarkup = html.slice(html.indexOf('id="addWishComposer"'), html.indexOf('</section>', html.indexOf('id="addWishComposer"')) + 10);
assert.doesNotMatch(composerMarkup, /add-wish-composer-heading|<h2/, 'The redundant composer heading must be removed from the compact card');
assert.match(composerMarkup, /id="addForm"[\s\S]*?id="wishInput"[\s\S]*?class="add-button"[\s\S]*?id="closeAddWishComposer"/, 'The compact row must retain input, submit, and close controls');
assert.match(oneRowComposerStyles, /@media \(max-width: 760px\)[\s\S]*?max-width:\s*236px/s, 'Mobile composer must be restricted to 236px');
assert.ok(oneRowComposerStyles.includes("grid-template-columns: minmax(0, 1fr) 68px 44px"), 'The compact composer must fit input, submit, and close in one row');
assert.match(oneRowComposerStyles, /\.add-wish-composer \.add-form\s*\{[^}]*margin:\s*0/s, 'The one-row composer must not reserve space for a header');
assert.ok(oneRowComposerStyles.includes("height: 44px"), 'Compact input height must remain 44px');


// Full-width wishlist entry row and icon-only submit action.
assert.doesNotMatch(homeMarkup, /<h2>Список желаний<\/h2>/, 'The redundant wishlist section heading must be removed');
assert.match(homeMarkup, /id="addForm"[^>]*aria-label="Добавить желание"/, 'The full-width composer must retain its accessible form label');
assert.match(homeMarkup, /class="add-button" type="submit" aria-label="Добавить желание"[^>]*><span aria-hidden="true">✓<\/span>/, 'The submit action must use a checkmark instead of the Добавить label');
const fullWidthComposerStart = html.lastIndexOf('/* Full-width wishlist composer: no section title, input fills the row, checkmark submits. */');
assert.notEqual(fullWidthComposerStart, -1, 'Full-width composer overrides must exist');
const fullWidthComposer = html.slice(fullWidthComposerStart, html.lastIndexOf('</style>'));
assert.match(fullWidthComposer, /\.add-wish-disclosure\s*\{[^}]*width:\s*100%/s, 'The add-wish disclosure must use the full wishlist section width');
assert.match(fullWidthComposer, /\.add-wish-composer\s*\{[^}]*width:\s*100% !important/s, 'The open composer must span the full wishlist section');
assert.match(fullWidthComposer, /grid-template-columns:\s*minmax\(0, 1fr\) 44px 44px/s, 'The input must take the remaining row width beside the icon controls');
assert.match(fullWidthComposer, /\.add-wish-composer \.add-button span\s*\{[^}]*font-size:\s*22px/s, 'The checkmark must remain visibly legible');


// The submit controller must preserve the icon-only checkmark after app initialization.
assert.match(html, /const submitGlyph = elements\.submit\.querySelector\("span"\)[\s\S]*?submitGlyph\.textContent = addBusy \? "…" : "✓"/, 'App initialization and busy-state changes must preserve the checkmark glyph');
assert.doesNotMatch(html, /elements\.submit\.textContent = addBusy \? "Добавляем…" : "Добавить"/, 'The submit controller must not replace the checkmark with a text label');


// Bottom placement: the disclosure is the final direct child of the wishlist card.
const wishListMarkupPosition = homeMarkup.indexOf('id="wishList"');
const disclosureMarkupPosition = homeMarkup.indexOf('<details class="add-wish-disclosure" id="addWishDisclosure">');
assert.ok(disclosureMarkupPosition > wishListMarkupPosition, 'The add-wish control must follow the rendered wish list');
assert.match(html, /#viewWishes #wishlistSection > \.add-wish-disclosure\s*\{[^}]*grid-column:\s*1 \/ -1/s, 'The bottom add-wish control must span the full width of the desktop grid');
assert.match(html, /#viewWishes #wishlistSection > \.add-wish-disclosure\.is-composing > \.add-wish-composer/, 'The composer must expand from the bottom position');


// Wishlist tools menu, compact wish rows, home presence and reliable view switching.
assert.match(homeMarkup, /<details class="wishlist-tools" id="wishlistTools">[\s\S]*?id="wishSearch"[\s\S]*?id="wishSort"/, 'The legacy backup preserves its original search and sorting menu');
assert.match(html, /\.app-view \.wish\s*\{[^}]*min-height:\s*54px/s, 'Wish cards must use a more compact row height');
assert.match(html, /\.app-view \.wish-more-button\s*\{[^}]*border:\s*0 !important[^}]*background:\s*transparent !important[^}]*box-shadow:\s*none !important/s, 'Wish overflow control must not have a highlighted tile');
assert.match(homeMarkup, /id="homeParticipantList"/, 'Participant avatars and online status must be visible on the home screen');
assert.match(html, /function renderParticipants\(\)\s*\{\s*const nodes = \[\$\("homeParticipantList"\), \$\("connectionParticipantList"\)\]\.filter\(Boolean\);[\s\S]*?nodes\.forEach\(node => \{[\s\S]*?node\.appendChild\(card\);[\s\S]*?\n      \}/, 'Participant profiles and presence must render in sync on the home and sharing screens');
assert.match(html, /node\.hidden = !isActive;[\s\S]*?node\.setAttribute\("aria-hidden", String\(!isActive\)\);[\s\S]*?node\.inert = !isActive;/, 'View switching must hide and deactivate every inactive view');
assert.match(html, /#viewWishes\[hidden\],[\s\S]*?#viewConnection\[hidden\]\s*\{\s*display:\s*none !important/s, 'Hidden navigation views must remain hidden despite later layout styles');


// Keep the overflow menu clear of the progress counter in the wishlist header.
assert.match(html, /#wishProgress \.progress-count\s*\{[^}]*margin-right:\s*44px/s, 'The progress counter must reserve space for the top-right tools menu');
assert.match(html, /@media \(max-width: 760px\)[\s\S]*?#wishProgress \.progress-count\s*\{[^}]*margin-right:\s*46px/s, 'Mobile progress counter must reserve space for the top-right tools menu');


// The empty-state CTA must not duplicate the add-wish button above the bottom action.
assert.doesNotMatch(html, /addFirstWish|Добавить первую мечту/, 'The empty state must not render a second add-wish CTA above the bottom action');
assert.match(homeMarkup, /<details class="add-wish-disclosure" id="addWishDisclosure">[\s\S]*?<span>Добавить мечту<\/span>/, 'The single add-wish action must remain at the bottom of the wishlist block');


// Closed details must keep the menu panel out of layout and hit-testing on every viewport.
assert.match(html, /#wishlistTools:not\(\[open\]\) > \.wishlist-tools-popover\s*\{\s*display:\s*none !important/s, 'Search and sort must be hidden until the three-dot menu is opened');
assert.match(html, /#wishlistTools\[open\] > \.wishlist-tools-popover\s*\{\s*display:\s*grid\s*;?\s*\}/s, 'Search and sort must be shown when the three-dot menu is opened');


// Mobile-first visual and gesture refinements.
assert.doesNotMatch(html, /id="sidebarClose"|class="sidebar-close"/, 'The sidebar brand row must not contain a close cross');
assert.match(html, /data-view="wishes"[\s\S]*?<strong>Желания<\/strong>/, 'The sidebar home destination must use a neutral wishes label');
assert.doesNotMatch(html, /<h1>Главная<\/h1>|id="appTopbarTitle"|>Главная<\//, 'The redundant Главная heading must be removed from the interface');
assert.match(html, /#viewWishes #wishlistSection > \.add-wish-disclosure > \.add-wish-toggle\s*\{[^}]*align-items:\s*center[^}]*justify-content:\s*center/s, 'The bottom add-wish button contents must be centered both vertically and horizontally');
assert.match(html, /\.home-participant-avatar\s*\{[^}]*width:\s*48px[^}]*height:\s*48px/s, 'Home participant avatars must use the restored larger size');
assert.match(html, /document\.addEventListener\("touchstart"[\s\S]*?document\.addEventListener\("touchmove"[\s\S]*?document\.addEventListener\("touchend"/, 'Mobile sidebar must support edge-swipe opening and swipe closing');
assert.match(html, /function isSidebarSwipeEdge\(x\)\s*\{\s*return x <= Math\.min\(64, window\.innerWidth \* 0\.18\)/, 'The drawer must accept a practical 64px left-edge swipe zone');
assert.match(html, /\.app-shell, \.app-main, \.app-content, \.app-sidebar, \.sidebar-backdrop \{ touch-action: pan-y pinch-zoom; \}/, 'App surfaces must preserve vertical pan and pinch zoom while avoiding horizontal page gestures');
assert.match(html, /if \(!isHorizontalSwipe \|\| !isCorrectDirection\) return;/, 'Sidebar must ignore vertical gestures and horizontal swipes in the wrong direction');
assert.match(html, /suppressSidebarClickTarget = start\.target \|\| null/, 'A swipe must suppress the synthetic click on its original touch target');
assert.match(html, /\.app-shell, \.app-main, \.app-content, \.app-sidebar, \.sidebar-backdrop\s*\{\s*touch-action:\s*pan-y pinch-zoom\s*;\s*\}/, 'Mobile horizontal gestures must be handled while vertical scrolling and pinch zoom remain available');
assert.match(html, /if \(start\.mode === "open"\) openAppSidebar\(\);[\s\S]*?else closeAppSidebar\(\);/, 'Swipe direction must open and close the drawer predictably');


// Participants are represented by the home presence block; no separate tab/view remains.
assert.match(html, /id="homeParticipantList"/, 'The home screen must retain participant avatars');
assert.match(html, /id="homeParticipantsCount"/, 'The home screen must retain the participant count');
assert.match(html, /home-participant-state/, 'The home screen must retain online/offline participant status');
assert.doesNotMatch(html, /elements\.participantList|elements\.participantsCount/, 'No script logic may depend on the removed Participants screen');

// Optional external links: validation, persistence, editing and rendering.
assert.match(html, /id="wishUrlDisclosure"[\s\S]*?id="wishUrlInput"[^>]*maxlength="2048"/, 'The add form must expose an optional URL field with a length limit');
assert.match(html, /addWish\(elements\.input\.value, elements\.wishUrlInput\.value, elements\.descriptionInput\.value, elements\.priorityInput\.value\)/, 'New wishes must pass URL, description and selected priority through the add flow');
assert.match(html, /elements\.wishUrlInput\.value = ""[\s\S]*?elements\.wishUrlDisclosure\.open = false/, 'Successful wish creation must clear and collapse the optional URL field');
assert.match(html, /url: cleanUrl \|\| null/, 'Wishes without a URL must be stored with a nullable URL');
assert.match(html, /wish\.url = nextUrl[\s\S]*?\.update\(\{ text: cleanText, url: nextUrl, description: nextDescription \|\| null \}\)/, 'Wish editing must update or clear the optional URL and description');
assert.match(html, /url: item\.url \|\| null/, 'Older wishes without URLs must load as null URL values');
assert.match(html, /url: row\.url \|\| null/, 'Realtime updates must propagate the URL to every participant');
assert.match(html, /const safeWishUrl = normalizeWishUrl\(wish\.url\);[\s\S]*?if \(safeWishUrl\) \{[\s\S]*?link\.target = "_blank";[\s\S]*?link\.rel = "noopener noreferrer";/s, 'A wish must render an external link only when a valid URL exists');
assert.match(html, /function normalizeWishUrl\(value\)/, 'Wish URLs must be normalized before persistence and rendering');
assert.match(html, /if \(parsed\.username \|\| parsed\.password\) return null/, 'Wish URLs must reject embedded credentials');
assert.match(html, /if \(isEditing\) row\.classList\.add\("is-editing"\)/, 'Wish editing must expose a dedicated layout state');
assert.match(html, /\.app-view \.wish-link\s*\{[^}]*min-height:\s*44px/s, 'The external link must have a comfortable mobile tap target');
assert.match(html, /@media \(max-width: 760px\)[\s\S]*?\.app-view \.wish\.is-editing\s*\{[^}]*display:\s*grid[\s\S]*?grid-template-columns:\s*44px minmax\(0, 1fr\)/s, 'The mobile edit form must give both input fields enough width');

assert.match(html, /telegram\.openLink|telegram\.openTelegramLink/, 'Telegram Mini Apps must open supported external and Telegram links through their native methods');
assert.match(html, /const telegramHosts = \["t\.me", "telegram\.me", "telegram\.dog"\]/, 'Telegram invite links must be detected separately from ordinary external websites');
assert.match(html, /const openMethod = isTelegramLink\s*\?\s*telegram\.openTelegramLink\s*:\s*telegram\.openLink/, 'Telegram links must open in Telegram while product and website links use the external-link method');

assert.match(setupSql, /alter table public\.wishlist_items add column if not exists url text;[\s\S]*?add constraint wishlist_items_url_http_check[\s\S]*?url ~\* '\^https\?:\/\//, 'The bootstrap schema must add an optional URL column and an HTTP(S)-only constraint idempotently');
assert.match(setupSql, /add column if not exists priority smallint not null default 2[\s\S]*?check \(priority between 1 and 3\)/, 'Fresh installations must include safe wish priority values');
assert.match(wishPriorityMigration, /add column if not exists priority smallint not null default 2[\s\S]*?check \(priority between 1 and 3\)/, 'The production migration must safely add constrained wish priorities');
assert.match(wishUrlMigration, /alter table public\.wishlist_items\s+add column if not exists url text;/, 'The production database migration must add the nullable URL column idempotently');
assert.match(wishUrlMigration, /add constraint wishlist_items_url_http_check[\s\S]*?url ~\* '\^https\?:\/\//, 'The production migration must constrain stored wish URLs to HTTP and HTTPS');
const credentialMigration = readSource(new URL('../supabase/migrations/20261220223856_tighten_wishlist_item_url_constraint.sql', import.meta.url));
assert.match(credentialMigration, /drop constraint if exists wishlist_items_url_http_check[\s\S]*?add constraint wishlist_items_url_http_check/, 'The second migration must replace the initial URL check safely');
assert.match(credentialMigration, /https\?:\/\/\[\^\/@\?#\[:space:\]\]/, 'The database URL constraint must reject credentials in the authority');
assert.match(setupSql, /https\?:\/\/\[\^\/@\?#\[:space:\]\]/, 'New installations must use the final credential-free HTTP(S) URL constraint');



const urlNormalizerMatch = html.match(/function normalizeWishUrl\(value\) \{[\s\S]*?\n      \}/);
assert.ok(urlNormalizerMatch, 'A dedicated URL normalizer must exist for unit-level validation');
const normalizeWishUrl = new Script(`(${urlNormalizerMatch[0]})`).runInNewContext({ URL });
assert.equal(normalizeWishUrl(""), "", 'A blank wish URL must remain optional');
assert.equal(normalizeWishUrl("  "), "", 'Whitespace-only wish URLs must remain optional');
assert.equal(normalizeWishUrl("example.com/product?id=123"), "https://example.com/product?id=123", 'A host pasted without a scheme must be normalized to HTTPS');
assert.equal(normalizeWishUrl("http://example.com/product"), "http://example.com/product", 'Valid HTTP links must remain usable');
assert.equal(normalizeWishUrl("javascript:alert(1)"), null, 'JavaScript URLs must be rejected');
assert.equal(normalizeWishUrl("data:text/html,test"), null, 'Data URLs must be rejected');
assert.equal(normalizeWishUrl("ftp://example.com/file"), null, 'Unsupported URL schemes must be rejected');
assert.equal(normalizeWishUrl("https://user:pass@example.com"), null, 'URLs with embedded credentials must be rejected');
assert.equal(normalizeWishUrl("https://"), null, 'URLs without a hostname must be rejected');
assert.equal(normalizeWishUrl("x".repeat(2049)), null, 'URLs longer than 2048 characters must be rejected');



// Safe exit from shared mode: local session teardown only, never deletes room data or membership.
assert.match(html, /id="connectionExitActions"[\s\S]*?id="exitRoomButton"/, 'The connected state must expose a dedicated exit action');
assert.match(html, /id="connectionExitConfirm"[\s\S]*?id="cancelExitRoomButton"[\s\S]*?id="confirmExitRoomButton"/, 'The exit action must require an explicit confirmation with a cancel option');
assert.match(html, /Список и все желания останутся сохранены[\s\S]*?Отключение произойдёт только на этом устройстве/, 'The confirmation must clearly explain that only this device disconnects and shared data remains');
assert.match(html, /elements\.connectionExitActions\.hidden = !connected/, 'The exit action must be visible only while connected');
assert.match(html, /\.connection-exit-actions\s*\{[^}]*grid-column:\s*1 \/ -1/s, 'The exit confirmation must span the full width of the connection card grid');
assert.match(html, /elements\.exitRoom\.addEventListener\("click"/, 'The exit action must open its confirmation');
assert.match(html, /elements\.cancelExitRoom\.addEventListener\("click"/, 'The user must be able to cancel the exit');
assert.match(html, /elements\.confirmExitRoom\.addEventListener\("click"/, 'The confirmed action must invoke the local disconnect');
assert.match(html, /elements\.create\.focus\(\)[\s\S]*?Ты вышел из общего режима/, 'After leaving, keyboard focus must move to the available create-list action');
assert.match(html, /localStorage\.setItem\(DISMISSED_ROOM_STORAGE_KEY, disconnectedRoomId\)[\s\S]*?localStorage\.removeItem\(ROOM_STORAGE_KEY\)/, 'The exited room must be remembered locally so it does not auto-restore');
assert.match(html, /localStorage\.removeItem\(DISMISSED_ROOM_STORAGE_KEY\)[\s\S]*?localStorage\.setItem\(ROOM_STORAGE_KEY/, 'Connecting to a room again must clear its local dismissal marker');
assert.match(html, /registration && registration\.activeRoomId/, 'Startup must restore the room selected by the same Telegram account on another device');
assert.match(html, /preferredRoomId && preferredRoomId !== dismissedRoomId[\s\S]*?return \{ roomId: preferredRoomId/, 'The account-level room selection must take precedence over a stale local room pointer');
assert.match(html, /apiCall\("set_active_room", \{ roomId: id \}\)/, 'Selecting a room must persist the active room across devices');
assert.match(html, /clearInterval\(deletionSyncTimer\)[\s\S]*?deletionSyncTimer = null/, 'Leaving must stop the background deletion-check timer');
assert.match(html, /const previousChannel = channel;\s*channel = null;[\s\S]*?supabaseClient\.removeChannel\(previousChannel\)/, 'Leaving must detach the local realtime and presence channel');
const disconnectFunctionMatch = html.match(/async function disconnectFromRoom\(\) \{[\s\S]*?\n      \}/);
assert.ok(disconnectFunctionMatch, 'The local disconnect routine must exist');
const disconnectFunction = disconnectFunctionMatch[0];
assert.doesNotMatch(disconnectFunction, /\.from\(["'](?:wishlist_items|wishlist_rooms|wishlist_members)["']\)/, 'Leaving must not access shared room, membership or wish tables');
assert.doesNotMatch(disconnectFunction, /\.delete\(|\.update\(|rpc\(/, 'Leaving must not delete or mutate any server-side data');
assert.match(disconnectFunction, /roomId = null[\s\S]*?wishes = \[\][\s\S]*?roomProfiles = \[\][\s\S]*?presenceUsers = new Set\(\)/, 'Leaving must clear only the local room view and cached participant state');

const restorableMatch = html.match(/function getRestorableRoom\(saved, registeredRooms, dismissedRoomId, activeRoomId\) \{[\s\S]*?\n      \}/);
assert.ok(restorableMatch, 'Room restoration decision must be a dedicated pure helper');
const getRestorableRoom = new Script(`(${restorableMatch[0]})`).runInNewContext();
assert.deepEqual(JSON.parse(JSON.stringify(getRestorableRoom({ roomId: "room-A", inviteCode: "CODE-A" }, [{ room_id: "room-A" }], null))), {
  roomId: "room-A", inviteCode: "CODE-A", source: "saved"
}, 'An ordinary saved room must still be restored');
assert.deepEqual(JSON.parse(JSON.stringify(getRestorableRoom(
  { roomId: "room-A", inviteCode: "CODE-A" },
  [{ room_id: "room-A" }, { room_id: "room-B" }],
  null,
  "room-B"
))), {
  roomId: "room-B", inviteCode: null, source: "account"
}, 'The latest account-level selection must override a stale room saved on this device');
assert.deepEqual(JSON.parse(JSON.stringify(getRestorableRoom(
  { roomId: "room-A", inviteCode: "CODE-A" },
  [{ room_id: "room-A" }, { room_id: "room-B" }],
  null,
  "room-A"
))), {
  roomId: "room-A", inviteCode: "CODE-A", source: "account"
}, 'An account restore of the same room must preserve its known invitation code');
assert.equal(getRestorableRoom({ roomId: "room-A", inviteCode: "CODE-A" }, [{ room_id: "room-A" }], "room-A"), null,
  'The room explicitly left by the user must not be auto-restored from saved state or registration');
assert.deepEqual(JSON.parse(JSON.stringify(getRestorableRoom(null, [{ room_id: "room-B" }], "room-A"))), {
  roomId: "room-B", inviteCode: null, source: "registered"
}, 'A different sole registered room may still be restored');
assert.equal(getRestorableRoom(null, [{ room_id: "room-A" }, { room_id: "room-B" }], null), null,
  'Multiple registered rooms must not trigger an arbitrary auto-restore');
assert.deepEqual(JSON.parse(JSON.stringify(getRestorableRoom(
  null,
  [{ room_id: "room-A" }, { room_id: "room-B" }, { room_id: "room-C" }],
  null,
  "room-B"
))), {
  roomId: "room-B", inviteCode: null, source: "account"
}, 'A preferred Telegram-account room must restore even when several device memberships exist');
assert.equal(getRestorableRoom(
  null,
  [{ room_id: "room-A" }, { room_id: "room-B" }],
  "room-B",
  "room-B"
), null, 'A device-local exit must override the account-level active room');
assert.equal(getRestorableRoom(
  null,
  [{ room_id: "room-A" }, { room_id: "room-B" }],
  null,
  "room-C"
), null, 'A preferred room must belong to a verified membership before it can restore');

const disconnectStorage = new Map([
  ["our-wishlist-room-v2", JSON.stringify({ roomId: "room-A", inviteCode: "CODE-A" })]
]);
const disconnectHarness = new Script(`
(async () => {
  const ROOM_STORAGE_KEY = "our-wishlist-room-v2";
  const DISMISSED_ROOM_STORAGE_KEY = "our-wishlist-dismissed-room-v1";
  let roomId = "room-A";
  let inviteCode = "CODE-A";
  let appReady = true;
  let busy = false;
  let disconnectBusy = false;
  let addBusy = false;
  let copyBusy = false;
  let shareBusy = false;
  const pendingWishActions = new Set();
  let listLoadSequence = 12;
  let wishes = [{ id: "wish-1", text: "Сохранить старое желание" }];
  let roomProfiles = [{ user_id: "user-1" }];
  let presenceUsers = new Set(["user-1"]);
  let deletionSyncTimer = 99;
  let channel = { id: "realtime-channel" };
  const timerClears = [];
  const removedChannels = [];
  const databaseCalls = [];
  const toasts = [];
  let rendered = 0;
  let connectedState = true;
  let createFocusCount = 0;
  const elements = { help: { textContent: "" }, create: { focus() { createFocusCount += 1; } } };
  const localStorage = {
    getItem(key) { return disconnectStorage.get(key) ?? null; },
    setItem(key, value) { disconnectStorage.set(key, String(value)); },
    removeItem(key) { disconnectStorage.delete(key); }
  };
  const supabaseClient = {
    async removeChannel(value) { removedChannels.push(value); return "ok"; },
    from(table) { databaseCalls.push(table); throw new Error("A local exit must not write database tables"); },
    rpc(name) { databaseCalls.push(name); throw new Error("A local exit must not call database functions"); }
  };
  const clearInterval = value => timerClears.push(value);
  const updateActionButtons = () => {};
  const updateConnectionUI = connected => { connectedState = connected; };
  const render = () => { rendered += 1; };
  const showToast = message => toasts.push(message);
  const console = { warn() {}, error() {} };
  ${disconnectFunctionMatch[0]}
  const result = await disconnectFromRoom();
  return {
    result, roomId, inviteCode, appReady, disconnectBusy, listLoadSequence,
    wishes, roomProfiles, presenceUsers: [...presenceUsers], deletionSyncTimer,
    channel, timerClears, removedChannels, databaseCalls, toasts, rendered, connectedState,
    help: elements.help.textContent,
    createFocusCount,
    storage: [...disconnectStorage.entries()]
  };
})()
`);
const disconnectResult = JSON.parse(JSON.stringify(await disconnectHarness.runInNewContext({ disconnectStorage })));
assert.equal(disconnectResult.result, true, 'A connected user must be able to leave after confirmation');
assert.equal(disconnectResult.roomId, null, 'Leaving must clear the local room ID');
assert.equal(disconnectResult.inviteCode, null, 'Leaving must clear the local invite code');
assert.equal(disconnectResult.disconnectBusy, false, 'The disconnect lock must be released afterward');
assert.deepEqual(disconnectResult.wishes, [], 'Leaving must clear the local wish view without deleting the database rows');
assert.deepEqual(disconnectResult.roomProfiles, [], 'Leaving must clear the local participant profile cache');
assert.deepEqual(disconnectResult.presenceUsers, [], 'Leaving must clear the local presence cache');
assert.equal(disconnectResult.deletionSyncTimer, null, 'The background timer must be stopped');
assert.deepEqual(disconnectResult.timerClears, [99], 'The existing timer must be cleared exactly once');
assert.deepEqual(disconnectResult.removedChannels.map(channel => channel.id), ["realtime-channel"], 'Only this client realtime channel must be removed');
assert.deepEqual(disconnectResult.databaseCalls, [], 'No database table, membership or room mutation is allowed');
assert.ok(disconnectResult.storage.some(([key, value]) => key === "our-wishlist-dismissed-room-v1" && value === "room-A"),
  'The local dismissal marker must retain the exact disconnected room ID');
assert.ok(!disconnectResult.storage.some(([key]) => key === "our-wishlist-room-v2"),
  'The active local room pointer must be removed');
assert.equal(disconnectResult.connectedState, false, 'The UI must return to the disconnected state');
assert.equal(disconnectResult.rendered, 1, 'The local view must be re-rendered after leaving');
assert.equal(disconnectResult.createFocusCount, 1, 'Focus must return to the create-list button after leaving');
assert.match(disconnectResult.help, /на этом устройстве[\s\S]*список и желания сохранены/, 'The disconnected view must explain that shared data remains intact');
assert.ok(disconnectResult.toasts.some(message => /Список сохранён/.test(message)), 'The user must receive a successful exit confirmation');


// Mobile gesture handling: disable double-tap zoom without disabling pinch zoom or scrolling.
const viewportMeta = html.match(/<meta\s+name=["']viewport["']\s+content=["']([^"']+)["']/i)?.[1] || "";
assert.match(viewportMeta, /width=device-width/, 'The viewport must remain responsive');
assert.match(viewportMeta, /initial-scale=1/, 'The viewport must keep its normal initial scale');
assert.doesNotMatch(viewportMeta, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i,
  'The viewport must not block user zoom for accessibility');
assert.match(html, /@media \(max-width: 760px\)[\s\S]*?html, body \{\s*touch-action: manipulation;\s*\}/,
  'Mobile root surfaces must use manipulation to prevent double-tap zoom');
assert.match(html, /\.app-shell, \.app-main, \.app-content, \.app-sidebar, \.sidebar-backdrop \{\s*touch-action: pan-y pinch-zoom;\s*\}/,
  'Mobile app surfaces must preserve vertical scrolling and pinch zoom while custom horizontal swipes continue to work');
assert.match(html, /\.wish-filters\s*\{[^}]*touch-action:\s*pan-y pinch-zoom/s,
  'The filter group must preserve vertical scrolling and pinch zoom');
assert.doesNotMatch(html, /touch-action:\s*none\s*;/i,
  'The app must not globally disable touch gestures and zoom');
assert.doesNotMatch(html, /touch-action:\s*pan-y\s*;/i,
  'No mobile pan-y restriction may unintentionally block pinch zoom');


// Premium mobile-first home shell regression coverage.
assert.match(html, /class="premium-hero"/, "The home screen must include the premium welcome hero");
assert.match(html, /data-theme="light"/, "The first-run visual default must be the light theme");


// Wish description must be persisted and synchronized without changing room RLS.
assert.match(html, /id="wishDescriptionInput"/, "The add form must expose an optional description field");
assert.match(html, /async function addWish\(textValue, urlValue = "", descriptionValue = "", priorityValue = 2\)/, "Adding a wish must accept its description and priority");
assert.match(html, /room_id: targetRoomId, text: cleanText, done: false, url: cleanUrl \|\| null,\s*description: cleanDescription \|\| null, priority: cleanPriority/, "Wish descriptions and priority must be saved with the existing room item");
assert.match(html, /select\("id, text, done, url, description, priority, created_at"\)/, "Wish descriptions and priority must load with the existing list");
assert.match(html, /description: item\.description \|\| ""/, "Loaded wish descriptions must be normalized");
assert.match(html, /description: row\.description \|\| ""/, "Realtime wish updates must include descriptions");
assert.match(html, /\.update\(\{ text: cleanText, url: nextUrl, description: nextDescription \|\| null \}\)/, "Editing a wish must persist its description");
assert.match(html, /className = "wish-description"/, "Wish cards must render an optional description");
assert.match(html, /className = "wish-priority-badge " \+ priorityMeta\.className/, "Wish cards must show a compact read-only priority badge");
assert.match(html, /className = "wish-menu-priority"/, "Priority changes must live inside the wish overflow menu");
assert.match(html, /wish-menu-priority-option/, "The overflow menu must offer all priority choices");
assert.doesNotMatch(html, /className = "wish-priority-select"/, "Wish cards must not expose an inline priority editor");


// The connection screen must expose the same live member list as the home presence block.
assert.match(html, /id="connectionParticipantList"/, "The sharing screen must show both list participants");
assert.match(html, /id="connectionParticipantsCount"/, "The sharing screen must show the participant count");
assert.match(html, /const nodes = \[\$\("homeParticipantList"\), \$\("connectionParticipantList"\)\]/, "Home and sharing participant views must share one renderer");
assert.match(html, /nodes\.forEach\(node => \{/, "Participant updates must refresh both views together");
assert.match(html, /class="connection-members"/, "The sharing screen must group members in a dedicated section");
assert.match(html, /\.connection-members[\s\S]*?\.connection-member-list/, "The member section must have responsive styling");
assert.match(html, /navigator\.share/, "Invitation sharing must continue using the system share sheet when available");
assert.match(html, /elements\.copyInvite\.addEventListener\("click"/, "Invitation code copying must remain available");
assert.match(html, /elements\.confirmExitRoom\.addEventListener\("click"/, "Leaving the shared mode must retain explicit confirmation");


// Mobile keyboard, offline recovery, loading and empty/error states.
assert.match(html, /id="networkStatus"/, "Offline state must be announced in the app shell");
assert.match(html, /window\.addEventListener\("offline"/, "The app must detect loss of connectivity");
assert.match(html, /window\.addEventListener\("online"/, "The app must recover after connectivity returns");
assert.match(html, /await loadRoomItems\(\)[\s\S]*?await refreshRoomProfiles\(\)/, "Reconnect must refresh wishes and participant profiles");
assert.match(html, /className = "wish-skeleton"/, "Wishlist loading must use animated skeleton rows");
assert.match(html, /retry\.className = "state-retry"/, "Loading errors must retain a retry action");
assert.match(html, /prefers-reduced-motion: reduce/, "Motion must respect the reduced-motion preference");

assert.match(html, /id="ambientGarden"[^>]*aria-hidden="true"/, "The animated background must be decorative and hidden from assistive technology");
assert.match(html, /\.ambient-garden\s*\{[^}]*pointer-events:\s*none/s, "Ambient decorations must never intercept taps");
assert.match(html, /\.ambient-garden\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*0/s, "Ambient decorations must stay behind the interactive app");
assert.match(html, /@keyframes garden-glide[\s\S]*?transform:\s*translate3d/, "Ambient glows must use transform-based low-cost motion");
assert.match(html, /@keyframes garden-bloom-drift[\s\S]*?transform:\s*translate3d/, "Background flowers must drift gently using transforms");
assert.match(html, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.garden-bloom[\s\S]*?animation:\s*none/s, "Reduced-motion preferences must stop ambient background movement");
assert.match(html, /@keyframes wish-card-celebrate/, "A completed wish must receive a single soft card celebration");
assert.match(html, /@keyframes wish-petal-burst/, "A completed wish must emit a short floral particle burst");
assert.match(html, /sparkleAt\(completionOrigin\)/, "The floral celebration must run only after the completion change is saved");
assert.match(html, /const completionOrigin = originButton[\s\S]*?getBoundingClientRect/, "Completion particles must originate from the completion button position");
assert.match(html, /if \(window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches \|\| document\.visibilityState === "hidden"\) return/, "Particles must be suppressed for reduced motion and hidden tabs");
assert.match(html, /recentlyCompletedWishIds\.add\(id\)[\s\S]*?render\(\)[\s\S]*?sparkleAt\(completionOrigin\)/, "Visual completion effects must follow the persisted update and render");


assert.doesNotMatch(html, /class="mobile-bottom-nav"/, "The extra mobile bottom navigation must stay removed");
assert.match(html, /\.premium-hero\s*\{[^}]*background:\s*var\(--ios-surface\)/, "The welcome hero must have the shared theme surface");
assert.match(html, /\.premium-hero h1\s*\{[^}]*color:\s*var\(--ios-label\)/, "The welcome hero title must adapt its text color in dark mode");
assert.match(html, /\.app-content\{padding:22px 13px max\(30px,env\(safe-area-inset-bottom,0px\)\)\}/, "Mobile content padding must not reserve space for a removed bottom bar");
assert.match(html, /id="sidebarToggle"/, "The original mobile hamburger navigation control must remain available");
assert.match(html, /class="sidebar-nav"/, "The mobile app must continue to use the original slide-out sidebar navigation");
assert.doesNotMatch(html, /keyboard-open/, "No keyboard visibility hooks should remain solely for the removed bottom navigation");
assert.doesNotMatch(html, /mobile-bottom-nav/, "No bottom navigation markup or styling should remain in the app");



const sparkleFunctionMatch = html.match(/function sparkleAt\(targetOrRect\) \{[\s\S]*?\n      \}/);
assert.ok(sparkleFunctionMatch, "A dedicated completion particle function must exist");
function emittedParticles({ compact = false, reduced = false, visibilityState = "visible" } = {}) {
  const particleNodes = [];
  const sparkleFunction = new Script(`(${sparkleFunctionMatch[0]})`).runInNewContext({
    window: {
      matchMedia: query => ({ matches: query.includes("reduced-motion") ? reduced : compact }),
      setTimeout: () => 0,
    },
    document: {
      visibilityState,
      createDocumentFragment: () => ({
        children: [],
        appendChild(node) { this.children.push(node); },
      }),
      createElement: () => ({
        className: "",
        textContent: "",
        style: { setProperty() {} },
        addEventListener() {},
        remove() {},
      }),
    },
    elements: {
      sparkles: { appendChild(fragment) { particleNodes.push(...fragment.children); } },
    },
  });
  sparkleFunction({ left: 100, top: 200, width: 44, height: 44 });
  return particleNodes;
}
const particleNodes = emittedParticles();
assert.equal(particleNodes.length, 7, "Desktop completion can show the full floral effect");
assert.ok(particleNodes.every(node => node.className === "celebration-particle"), "Particles must use the dedicated animation class");
assert.equal(emittedParticles({ compact: true }).length, 4, "Touch screens should use fewer particles");
assert.equal(emittedParticles({ reduced: true }).length, 0, "Reduced motion should not create particles");
assert.equal(emittedParticles({ visibilityState: "hidden" }).length, 0, "Hidden tabs should not create particles");

// Priority ordering unit checks.

const priorityComparatorMatch = html.match(/function compareWishPriority\(a, b\) \{[\s\S]*?\n      \}/);
assert.ok(priorityComparatorMatch, 'A deterministic wish-priority comparator must exist');
const compareWishPriority = new Script(`(${priorityComparatorMatch[0]})`).runInNewContext();
assert.equal(compareWishPriority({ priority: 3 }, { priority: 2 }), -1, 'High priority must sort before normal');
assert.equal(compareWishPriority({ priority: 2 }, { priority: 1 }), -1, 'Normal priority must sort before low');
assert.equal(compareWishPriority({ priority: 3 }, { priority: 3 }), 0, 'Equal priorities must preserve their secondary sort');
assert.equal(compareWishPriority({ priority: undefined }, { priority: 2 }), 0, 'Legacy wishes without a stored priority must be treated as normal');

// Telegram support forum routing must remain private and opt-in.
const { resolveSupportForum, resolveSupportOwnerId } = await import('../supabase/functions/ourwishlist-api/support-forum.mjs');
const forumId = "-1001234567890";
const ownerId = 123456;
assert.equal(resolveSupportOwnerId(undefined, ownerId), ownerId);
assert.equal(resolveSupportOwnerId("567890", ownerId), 567890);
assert.equal(resolveSupportOwnerId("@nickname", ownerId), ownerId);
assert.equal(resolveSupportOwnerId("9007199254740992", ownerId), ownerId);

const forumConfig = JSON.stringify({ chat_id: forumId, topics: { bug: 3, idea: 4, usability: 5 } });
const verifiedForum = { id: Number(forumId), type: "supergroup", is_forum: true };
function forumRequest({ chat = verifiedForum, members = 2, admins = [{ status: "creator", user: { id: ownerId } }] } = {}) {
  const values = { getChat: chat, getChatMemberCount: members, getChatAdministrators: admins };
  return async (method, chatId) => {
    assert.equal(chatId, forumId);
    return values[method];
  };
}
assert.equal(await resolveSupportForum(undefined, "bug", ownerId, () => assert.fail("Unconfigured routing must not call Telegram")), null);
for (const [topic, thread] of [["bug", 3], ["idea", 4], ["usability", 5]]) {
  assert.deepEqual(await resolveSupportForum(forumConfig, topic, ownerId, forumRequest()), { chat_id: forumId, message_thread_id: thread });
}
assert.equal(await resolveSupportForum(forumConfig, "bug", ownerId, forumRequest({ members: 3 })), null);
assert.equal(await resolveSupportForum(forumConfig, "bug", ownerId, forumRequest({ chat: { ...verifiedForum, username: "public_group" } })), null);
assert.equal(await resolveSupportForum(forumConfig, "bug", ownerId, forumRequest({ admins: [{ status: "creator", user: { id: 7 } }] })), null);
assert.equal(await resolveSupportForum(forumConfig, "bug", ownerId, async () => { throw new Error("offline"); }), null);
assert.equal(await resolveSupportForum(JSON.stringify({ chat_id: forumId, topics: { bug: 3, idea: 3, usability: 5 } }), "bug", ownerId, forumRequest()), null);

if (reactIsLive) {
  const dashboard = readSource(new URL("../react-preview/src/components/Dashboard.tsx", import.meta.url));
  const tools = readSource(new URL("../react-preview/src/components/WishesScreen.tsx", import.meta.url));
  assert.match(dashboard, /role="search"[\s\S]*?<input id="wishSearch" type="text"/, "The live top search must be a real input");
  assert.doesNotMatch(tools, /id=\{?"wishSearch"/, "The overflow must not duplicate the top search");
  assert.match(tools, /id=\{"wishSort"\}[\s\S]*?<WishIdeaGenerator \/>/, "The menu must keep sorting and idea generation");
}
