export const dashboard = String.raw`
      function focusWishTarget(target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
      }

      function showWishes(filter, wishId) {
        if (activeWishFilter !== filter || activeWishSearch) {
          activeWishSearch = "";
          elements.searchInput.value = "";
          setWishFilter(filter);
        }
        const target = wishId && Array.from(elements.list.children).find(row => row.dataset.wishId === wishId);
        focusWishTarget(target || $("wishListTitle"));
      }

      bindDashboard(showWishes, () => {
        elements.addWishDisclosure.open = true;
        if (!elements.input.disabled) elements.input.focus();
      });

      function wishCreatedTime(wish) {
        return Date.parse(wish.created_at || "") || 0;
      }

      function updateProgress() {
        let priority;
        let completed = 0;
        const latest = [];
        for (const wish of wishes) {
          if (wish.done) completed++;
          const time = wishCreatedTime(wish);
          const first = latest[0];
          if (!first || time >= wishCreatedTime(first)) latest.unshift(wish);
          else if (!latest[1] || time >= wishCreatedTime(latest[1])) latest[1] = wish;
          if (latest.length > 2) latest.length = 2;
          const rank = priority ? compareWishPriority(wish, priority) : -1;
          if (!wish.done && (!priority || rank < 0 || (rank === 0 && time >= wishCreatedTime(priority)))) priority = wish;
        }
        updateDashboard({ total: wishes.length, completed, priority, recent: latest });
      }`;
