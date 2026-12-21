export const renderListLoading = String.raw`
      function renderListLoading(message = "Загружаем ваши желания…") {
        paintWishList(elements.list, { kind: "loading", message });
        elements.list.setAttribute("aria-busy", "true");
      }`;

export const renderListError = String.raw`
      function renderListError(message = "Проверь подключение и попробуй открыть приложение снова.") {
        paintWishList(elements.list, { kind: "error", message });
        elements.list.setAttribute("aria-busy", "false");
      }`;

export const render = String.raw`
      function render() {
        updateSearchClearButton();
        if (elements.sidebarWishCount) elements.sidebarWishCount.textContent = String(wishes.length);
        updateFilterControls();
        if (elements.sortSelect) elements.sortSelect.value = activeWishSort;
        const searchTerm = activeWishSearch.trim().toLocaleLowerCase();
        if (!wishes.length) {
          paintWishList(elements.list, {
            kind: "empty", initial: true, icon: "🌷", title: "Пока пусто…",
            message: "Добавьте желание, которое хотите исполнить вместе."
          });
          updateProgress();
          return;
        }
        const visibleWishes = getSortedWishes(wishes.filter(wish => {
          const matchesFilter = activeWishFilter === "all" ||
            (activeWishFilter === "active" && !wish.done) ||
            (activeWishFilter === "done" && wish.done);
          return matchesFilter && (!searchTerm ||
            (String(wish.text || "") + " " + String(wish.description || "")).toLocaleLowerCase().includes(searchTerm));
        }));
        if (!visibleWishes.length) {
          paintWishList(elements.list, {
            kind: "empty", initial: false,
            icon: searchTerm ? "🔎" : (activeWishFilter === "active" ? "🎉" : "🌱"),
            title: searchTerm ? "Ничего не найдено"
              : (activeWishFilter === "active" ? "Все желания уже выполнены!" : "Пока нет выполненных желаний"),
            message: searchTerm ? "Попробуй изменить запрос или переключить фильтр."
              : (activeWishFilter === "active" ? "Можно добавить новую мечту или посмотреть выполненные."
                : "Отмечайте желания галочкой, когда они исполнятся.")
          });
          updateProgress();
          return;
        }
        paintWishList(elements.list, {
          kind: "rows",
          rows: visibleWishes.map(wish => ({
            wish,
            editing: editingWishId === wish.id,
            pending: pendingWishActions.has(wish.id),
            completed: recentlyCompletedWishIds.has(wish.id),
            url: normalizeWishUrl(wish.url) || ""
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
      }`;

export const renderParticipants = String.raw`
      function renderParticipants() {
        const profiles = roomProfiles.slice();
        for (const id of ["homeParticipantsCount", "connectionParticipantsCount"]) {
          const node = $(id);
          if (node) node.textContent = profiles.length + " из 2";
        }
        for (const id of ["homeParticipantList", "connectionParticipantList"]) {
          const node = $(id);
          if (node) paintParticipants(node, profiles, presenceUsers);
        }
      }`;
